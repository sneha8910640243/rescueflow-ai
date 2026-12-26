import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { startConversation } from "@/lib/engine/orchestrator";
import type { NdrCaseRecord } from "@/lib/types";

const StartSchema = z.object({
  ndr_case_id: z.string().min(1),
  language: z.enum(["en", "hi", "hinglish", "ta"]).optional(),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = StartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid ndr_case_id required" }, { status: 400 });
  }

  const db = await getDb();
  const ndrRes = await db.query<NdrCaseRecord>(
    `SELECT * FROM ndr_cases WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [parsed.data.ndr_case_id, session.tenantId]
  );
  if (ndrRes.rows.length === 0) {
    return NextResponse.json({ error: "NDR case not found" }, { status: 404 });
  }

  const existing = await db.query<{ id: string }>(
    `SELECT id FROM conversations WHERE ndr_case_id = $1 AND tenant_id = $2 ORDER BY started_at DESC LIMIT 1`,
    [parsed.data.ndr_case_id, session.tenantId]
  );
  if (existing.rows.length > 0) {
    return NextResponse.json({ conversation_id: existing.rows[0].id, reused: true });
  }

  const started = await startConversation(db, {
    tenantId: session.tenantId,
    ndrCase: ndrRes.rows[0],
    initialLanguageOverride: parsed.data.language,
  });

  return NextResponse.json({
    conversation_id: started.conversation.id,
    messages: started.messages,
    reused: false,
  });
}
