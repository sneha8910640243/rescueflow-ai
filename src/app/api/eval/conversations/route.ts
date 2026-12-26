import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getOrCreateEvalTenant, isEvalApiEnabled } from "@/lib/security/auth";
import { safeLog } from "@/lib/security/crypto";
import { TmsClient, TmsApiError } from "@/lib/tms/client";
import { upsertNdrCaseFromEvent } from "@/lib/tms/sync";
import { startConversation } from "@/lib/engine/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const EvalCreateSchema = z.object({
  awb: z.string().min(3).max(80),
  tms_api_key: z.string().min(8).max(300),
});

/**
 * Exact evaluation contract:
 * POST /api/eval/conversations
 * Request:  {"awb", "tms_api_key"}
 * Response: {"conversation_id", "messages": [{"text"}]}
 */
export async function POST(req: NextRequest) {
  if (!isEvalApiEnabled()) {
    return NextResponse.json(
      { error: "Evaluation API is disabled (set EVAL_API_ENABLED=true)" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = EvalCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Request must include valid 'awb' and 'tms_api_key'" },
      { status: 400 }
    );
  }

  const { awb, tms_api_key } = parsed.data;

  try {
    const db = await getDb();
    // Strict tenant isolation per supplied TMS API key (stored encrypted, never logged)
    const tenantId = await getOrCreateEvalTenant(db, tms_api_key);
    const tms = new TmsClient({ apiKey: tms_api_key, db });

    // Fetch live NDR + shipment state from TMS using the SUPPLIED key (never app default!)
    const [ndrPage, shipment] = await Promise.all([
      tms.listNdr({ awb, perPage: 10 }).catch(() => null),
      tms.getShipment(awb),
    ]);

    const ndrEvent = ndrPage?.data?.[0] ?? {
      ndr_id: `NDR_EVAL_${awb}`,
      awb: shipment.awb,
      brand: shipment.brand || "Unknown",
      reason_code:
        shipment.timeline?.[0]?.detail &&
        [
          "CUSTOMER_NOT_REACHABLE",
          "ADDRESS_ISSUE",
          "FUTURE_DELIVERY_REQUESTED",
          "CUSTOMER_REFUSED",
          "COD_NOT_READY",
        ].includes(shipment.timeline[0].detail)
          ? shipment.timeline[0].detail
          : "CUSTOMER_NOT_REACHABLE",
      courier_remark: null,
      attempt_no: 1,
      attempted_at: shipment.timeline?.[0]?.at ?? new Date().toISOString(),
      payment_mode: shipment.payment_mode || "COD",
      cod_amount: shipment.cod_amount ?? 0,
      customer: { name: null, phone: null, preferred_language: null },
      address: {
        line1: shipment.address?.line1 ?? null,
        landmark: shipment.address?.landmark ?? null,
        city: shipment.address?.city ?? null,
        pincode: shipment.address?.pincode ?? null,
      },
      items: [],
    };

    const ndrCase = await upsertNdrCaseFromEvent(db, tenantId, ndrEvent, shipment);
    const started = await startConversation(db, {
      tenantId,
      ndrCase,
      isEval: true,
    });

    safeLog("info", "eval_conversation_started", {
      tenantId,
      conversationId: started.conversation.id,
      reasonCode: ndrCase.reason_code,
    });

    return NextResponse.json(
      {
        conversation_id: started.conversation.id,
        messages: started.messages,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof TmsApiError) {
      safeLog("warn", "eval_create_tms_error", {
        kind: err.kind,
        httpStatus: err.httpStatus,
      });
      return NextResponse.json(
        { error: err.message, code: err.kind },
        { status: err.httpStatus && err.httpStatus >= 400 && err.httpStatus < 500 ? err.httpStatus : 502 }
      );
    }
    safeLog("error", "eval_create_failed", {
      error: (err as Error)?.name || "Error",
    });
    return NextResponse.json(
      { error: "Failed to initialize evaluation conversation" },
      { status: 500 }
    );
  }
}
