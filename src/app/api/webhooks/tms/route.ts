import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { DEFAULT_TENANT_ID, ensureDefaultTenantAndDemoUser } from "@/lib/security/auth";
import { randomId, sha256Hex, safeLog } from "@/lib/security/crypto";
import { TmsNdrEventSchema } from "@/lib/types";
import { upsertNdrCaseFromEvent } from "@/lib/tms/sync";

/**
 * Webhook ingestion endpoint for TMS `ndr.created` events.
 * Deduplicates via unique `event_hash`. Because the TMS kickoff noted webhooks
 * can drop events, this complements durable incremental polling (`POST /api/sync`).
 */
export async function POST(req: NextRequest) {
  let rawText = "";
  let body: Record<string, unknown>;
  try {
    rawText = await req.text();
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const db = await getDb();
  await ensureDefaultTenantAndDemoUser(db);

  const eventHash = sha256Hex(rawText);
  const eventType = String(body.event || body.type || "ndr.created");
  const candidate = (body.data && typeof body.data === "object"
    ? body.data
    : body) as Record<string, unknown>;
  const awb = typeof candidate.awb === "string" ? candidate.awb : null;

  const insertRes = await db.query<{ id: string }>(
    `INSERT INTO webhook_events (id, tenant_id, event_hash, event_type, awb, payload, processed)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, FALSE)
     ON CONFLICT (event_hash) DO NOTHING
     RETURNING id`,
    [randomId("wh"), DEFAULT_TENANT_ID, eventHash, eventType, awb, JSON.stringify(body)]
  );

  if (insertRes.rows.length === 0) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  const parsedNdr = TmsNdrEventSchema.safeParse(candidate);
  if (parsedNdr.success) {
    await upsertNdrCaseFromEvent(db, DEFAULT_TENANT_ID, parsedNdr.data);
    await db.query(`UPDATE webhook_events SET processed = TRUE WHERE id = $1`, [
      insertRes.rows[0].id,
    ]);
  }

  safeLog("info", "tms_webhook_received", {
    eventType,
    parsed: parsedNdr.success,
  });

  return NextResponse.json({ ok: true, deduplicated: false, parsed: parsedNdr.success });
}
