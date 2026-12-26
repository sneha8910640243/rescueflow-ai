import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const db = await getDb();

  const convRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM conversations WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [id, session.tenantId]
  );
  if (convRes.rows.length === 0) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }
  const conversation = convRes.rows[0];

  const [ndrRes, messagesRes, eventsRes, actionsRes] = await Promise.all([
    db.query(`SELECT * FROM ndr_cases WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [
      conversation.ndr_case_id,
      session.tenantId,
    ]),
    db.query(
      `SELECT id, direction, sender, text, masked_text, language, intent, metadata, created_at
       FROM messages WHERE conversation_id = $1 AND tenant_id = $2 ORDER BY created_at ASC`,
      [id, session.tenantId]
    ),
    db.query(
      `SELECT id, event_type, actor, summary, metadata, occurred_at
       FROM shipment_events WHERE awb = $1 AND tenant_id = $2 ORDER BY occurred_at ASC`,
      [conversation.awb, session.tenantId]
    ),
    db.query(
      `SELECT id, action_type, idempotency_key, status, http_status, attempt_count, reconciled, error_code, error_message, payload, response_body, created_at, updated_at
       FROM tms_actions WHERE conversation_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`,
      [id, session.tenantId]
    ),
  ]);

  return NextResponse.json({
    conversation,
    ndrCase: ndrRes.rows[0] ?? null,
    messages: messagesRes.rows,
    timeline: eventsRes.rows,
    actions: actionsRes.rows,
  });
}
