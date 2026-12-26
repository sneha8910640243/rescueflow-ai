import type { DbAdapter } from "@/lib/db";
import { buildReminderMessage } from "@/lib/engine/templates";
import { randomId } from "@/lib/security/crypto";
import type { Language } from "@/lib/types";

export interface ReminderBatchResult {
  claimed: number;
  sent: number;
  escalatedToOps: number;
}

interface ClaimedReminderRow {
  id: string;
  tenant_id: string;
  awb: string;
  language: Language;
  brand: string;
  reminder_attempts: number;
}

/**
 * Persistent single-reminder scheduler with atomic claiming.
 * Safe across concurrent serverless cron invocations:
 * - Uses PostgreSQL `FOR UPDATE SKIP LOCKED` inside a transaction.
 * - Sets `reminder_claimed_at` and increments `reminder_attempts` atomically.
 * - Enforces EXACTLY ONE reminder per unanswered conversation (never spams).
 * - Hands unanswered conversations to ops (`HUMAN_TAKEOVER`) after the reminder window elapses.
 */
export async function processDueReminders(
  db: DbAdapter,
  options?: { now?: Date; batchSize?: number; escalateAfterMinutes?: number }
): Promise<ReminderBatchResult> {
  const now = options?.now ?? new Date();
  const batchSize = options?.batchSize ?? 25;
  const escalateAfterMinutes = options?.escalateAfterMinutes ?? 120;

  // Step 1: Atomically claim due unsent reminders (max 1 reminder ever!)
  const claimed = await db.withTransaction(async (tx) => {
    const pick = await tx.query<ClaimedReminderRow>(
      `SELECT c.id, c.tenant_id, c.awb, c.language, n.brand, c.reminder_attempts
       FROM conversations c
       JOIN ndr_cases n ON n.id = c.ndr_case_id
       WHERE c.state = 'AWAITING_RESPONSE'
         AND c.opted_out = FALSE
         AND c.human_takeover = FALSE
         AND c.reminder_sent_at IS NULL
         AND c.reminder_claimed_at IS NULL
         AND c.reminder_attempts = 0
         AND c.reminder_due_at IS NOT NULL
         AND c.reminder_due_at <= $1::timestamptz
       ORDER BY c.reminder_due_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [now.toISOString(), batchSize]
    );

    if (pick.rows.length === 0) return [];

    const ids = pick.rows.map((r) => r.id);
    const updated = await tx.query<{ id: string }>(
      `UPDATE conversations
       SET reminder_claimed_at = $1::timestamptz,
           reminder_sent_at = $1::timestamptz,
           reminder_attempts = reminder_attempts + 1,
           updated_at = NOW()
       WHERE id = ANY($2::text[])
         AND reminder_sent_at IS NULL
         AND reminder_attempts = 0
       RETURNING id`,
      [now.toISOString(), ids]
    );
    const confirmedIds = new Set(updated.rows.map((u) => u.id));
    return pick.rows.filter((r) => confirmedIds.has(r.id));
  });

  let sent = 0;
  for (const row of claimed) {
    const text = buildReminderMessage(row.language, row.brand, row.awb);
    await db.query(
      `INSERT INTO messages (id, tenant_id, conversation_id, direction, sender, text, language, intent, metadata)
       VALUES ($1, $2, $3, 'outbound', 'ai', $4, $5, 'SINGLE_REMINDER', $6::jsonb)`,
      [
        randomId("msg"),
        row.tenant_id,
        row.id,
        text,
        row.language,
        JSON.stringify({ attempt: 1 }),
      ]
    );
    await db.query(
      `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary)
       VALUES ($1, $2, $3, $4, 'REMINDER_SENT', 'ai', 'Sent single polite follow-up reminder (no reply yet)')`,
      [randomId("evt"), row.tenant_id, row.awb, row.id]
    );
    sent++;
  }

  // Step 2: Escalate still-unanswered conversations to ops desk after grace period
  const cutoff = new Date(now.getTime() - escalateAfterMinutes * 60 * 1000).toISOString();
  const escalated = await db.query<{ id: string; tenant_id: string; awb: string }>(
    `UPDATE conversations
     SET state = 'HUMAN_TAKEOVER',
         outcome = 'no_reply',
         human_takeover = TRUE,
         takeover_by = 'System (No Reply SLA)',
         takeover_at = $1::timestamptz,
         reminder_due_at = NULL,
         updated_at = NOW()
     WHERE state = 'AWAITING_RESPONSE'
       AND opted_out = FALSE
       AND human_takeover = FALSE
       AND reminder_sent_at IS NOT NULL
       AND reminder_sent_at <= $2::timestamptz
     RETURNING id, tenant_id, awb`,
    [now.toISOString(), cutoff]
  );

  for (const row of escalated.rows) {
    await db.query(
      `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary)
       VALUES ($1, $2, $3, $4, 'NO_REPLY_ESCALATED', 'system', 'Handed off to Gurugram ops desk after 1 reminder with no reply')`,
      [randomId("evt"), row.tenant_id, row.awb, row.id]
    );
  }

  return {
    claimed: claimed.length,
    sent,
    escalatedToOps: escalated.rows.length,
  };
}
