import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { isEvalApiEnabled } from "@/lib/security/auth";
import { decryptSecret, safeLog } from "@/lib/security/crypto";
import { TmsClient } from "@/lib/tms/client";
import { handleCustomerMessage } from "@/lib/engine/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const EvalMessageSchema = z.object({
  text: z.string().min(1).max(2000),
});

/**
 * Exact evaluation contract:
 * POST /api/eval/conversations/{id}/messages
 * Request:  {"text"}
 * Response: {"messages": [{"text"}]}
 *
 * Awaits required TMS write-back BEFORE returning a successful action response.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isEvalApiEnabled()) {
    return NextResponse.json(
      { error: "Evaluation API is disabled (set EVAL_API_ENABLED=true)" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!id || id.length < 4) {
    return NextResponse.json({ error: "Invalid conversation id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = EvalMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Request must include non-empty 'text'" }, { status: 400 });
  }

  try {
    const db = await getDb();
    // Look up conversation strictly bound to its own eval tenant and decrypt THAT tenant's TMS key
    const lookup = await db.query<{
      id: string;
      tenant_id: string;
      encrypted_api_key: string;
    }>(
      `SELECT c.id, c.tenant_id, t.encrypted_api_key
       FROM conversations c
       JOIN tenants t ON t.id = c.tenant_id
       WHERE c.id = $1 AND c.is_eval = TRUE
       LIMIT 1`,
      [id]
    );

    if (lookup.rows.length === 0) {
      return NextResponse.json({ error: "Evaluation conversation not found" }, { status: 404 });
    }

    const row = lookup.rows[0];
    const tenantApiKey = decryptSecret(row.encrypted_api_key);
    const tms = new TmsClient({ apiKey: tenantApiKey, db });

    const result = await handleCustomerMessage(db, tms, {
      tenantId: row.tenant_id,
      conversationId: row.id,
      text: parsed.data.text,
    });

    safeLog("info", "eval_message_processed", {
      tenantId: row.tenant_id,
      conversationId: row.id,
      state: result.state,
      outcome: result.outcome,
      actionOk: result.actionResult?.ok ?? null,
    });

    return NextResponse.json({
      messages: result.messages,
    });
  } catch (err) {
    safeLog("error", "eval_message_failed", {
      error: (err as Error)?.name || "Error",
    });
    return NextResponse.json(
      { error: "Failed to process evaluation message" },
      { status: 500 }
    );
  }
}
