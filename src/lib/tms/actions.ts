import type { DbAdapter } from "@/lib/db";
import { buildIdempotencyKey, randomId, safeLog } from "@/lib/security/crypto";
import type { ActionType, TmsShipment, TmsWriteResponse } from "@/lib/types";
import { TmsApiError, type TmsClient } from "@/lib/tms/client";

export interface ExecuteActionInput {
  tenantId: string;
  conversationId: string;
  awb: string;
  actionType: ActionType;
  payload: Record<string, unknown>;
}

export interface ExecuteActionResult {
  ok: boolean;
  actionId: string;
  idempotencyKey: string;
  status: "SUCCEEDED" | "AMBIGUOUS" | "FAILED_RETRYABLE" | "FAILED_PERMANENT";
  reconciled: boolean;
  deduplicated: boolean;
  response?: TmsWriteResponse | null;
  shipment?: TmsShipment | null;
  errorMessage?: string;
}

interface TmsActionRow {
  id: string;
  idempotency_key: string;
  payload: Record<string, unknown>;
  status: string;
  response_body: TmsWriteResponse | null;
  attempt_count: number;
  reconciled: boolean;
}

function buildLogicalDiscriminator(
  actionType: ActionType,
  payload: Record<string, unknown>
): string {
  // Stable discriminator so duplicate customer confirmations map to the exact same key
  switch (actionType) {
    case "reattempt":
      return `reattempt:${String(payload.date || "")}:${String(payload.slot || "")}`;
    case "address_update":
      return `address:${String(payload.pincode || "")}:${String(payload.line1 || "").trim().toLowerCase().slice(0, 40)}`;
    case "prepaid":
      return "payment_mode:prepaid";
    case "rto":
      return "rto_confirmed";
    case "opt_out":
      return "opt_out";
  }
}

function doesShipmentMatchAction(
  shipment: TmsShipment,
  actionType: ActionType,
  payload: Record<string, unknown>
): boolean {
  switch (actionType) {
    case "reattempt":
      return (
        shipment.status === "REATTEMPT_SCHEDULED" &&
        shipment.next_attempt?.date === String(payload.date) &&
        shipment.next_attempt?.slot === String(payload.slot)
      );
    case "address_update":
      return (
        shipment.address?.pincode === String(payload.pincode) &&
        (shipment.address?.landmark ?? "").toLowerCase().trim() ===
          String(payload.landmark ?? "").toLowerCase().trim()
      );
    case "prepaid":
      return (
        shipment.payment_mode === "PREPAID_PENDING" ||
        shipment.payment_mode === "PREPAID" ||
        Boolean(shipment.payment_link) ||
        shipment.timeline.some((t) => t.event.toUpperCase().includes("PREPAID") || t.event.toUpperCase().includes("PAYMENT"))
      );
    case "rto":
      return shipment.status === "RTO_CONFIRMED";
    case "opt_out":
      return shipment.opted_out === true;
  }
}

function shipmentToWriteResponse(shipment: TmsShipment): TmsWriteResponse {
  return {
    awb: shipment.awb,
    status: shipment.status,
    next_attempt: shipment.next_attempt ?? null,
    address: shipment.address,
    payment_mode: shipment.payment_mode,
    payment_link: shipment.payment_link ?? null,
    opted_out: shipment.opted_out ?? false,
  };
}

/**
 * Executes a TMS write with strict lost-response safety:
 * 1. Atomically claims/persists the logical action and its stable Idempotency-Key BEFORE calling TMS.
 * 2. Database partial unique index prevents concurrent or duplicate active/succeeded logical actions.
 * 3. On ambiguous failure (timeout, 5xx, dropped HTTP response), NEVER generates a new key:
 *    - Checks shipment timeline/state first to reconcile whether the write actually landed.
 *    - If not landed yet, retries using the EXACT SAME idempotency_key and persisted payload.
 * 4. Never claims success without either a verified 2xx response or timeline reconciliation.
 */
export async function executeIdempotentTmsAction(
  db: DbAdapter,
  tms: TmsClient,
  input: ExecuteActionInput
): Promise<ExecuteActionResult> {
  const discriminator = buildLogicalDiscriminator(input.actionType, input.payload);
  const stableKey = buildIdempotencyKey(
    input.tenantId,
    input.awb,
    input.actionType,
    discriminator
  );

  // Step 1: Atomically claim or load existing logical action
  let actionRow: TmsActionRow;
  let deduplicated = false;

  const claimResult = await db.withTransaction(async (tx) => {
    const existing = await tx.query<TmsActionRow>(
      `SELECT id, idempotency_key, payload, status, response_body, attempt_count, reconciled
       FROM tms_actions
       WHERE tenant_id = $1 AND awb = $2 AND action_type = $3
         AND status IN ('PENDING', 'IN_FLIGHT', 'AMBIGUOUS', 'SUCCEEDED')
       LIMIT 1`,
      [input.tenantId, input.awb, input.actionType]
    );

    if (existing.rows.length > 0) {
      return { row: existing.rows[0], isNew: false };
    }

    const newId = randomId("act");
    try {
      const inserted = await tx.query<TmsActionRow>(
        `INSERT INTO tms_actions
          (id, tenant_id, conversation_id, awb, action_type, idempotency_key, logical_key, payload, status, attempt_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'IN_FLIGHT', 0)
         RETURNING id, idempotency_key, payload, status, response_body, attempt_count, reconciled`,
        [
          newId,
          input.tenantId,
          input.conversationId,
          input.awb,
          input.actionType,
          stableKey,
          discriminator,
          JSON.stringify(input.payload),
        ]
      );
      return { row: inserted.rows[0], isNew: true };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "23505") {
        // Concurrent request won the unique index race — reload its row
        const raced = await tx.query<TmsActionRow>(
          `SELECT id, idempotency_key, payload, status, response_body, attempt_count, reconciled
           FROM tms_actions
           WHERE tenant_id = $1 AND awb = $2 AND action_type = $3
             AND status IN ('PENDING', 'IN_FLIGHT', 'AMBIGUOUS', 'SUCCEEDED')
           LIMIT 1`,
          [input.tenantId, input.awb, input.actionType]
        );
        if (raced.rows.length > 0) {
          return { row: raced.rows[0], isNew: false };
        }
      }
      throw err;
    }
  });

  actionRow = claimResult.row;
  if (!claimResult.isNew && actionRow.status === "SUCCEEDED") {
    deduplicated = true;
    return {
      ok: true,
      actionId: actionRow.id,
      idempotencyKey: actionRow.idempotency_key,
      status: "SUCCEEDED",
      reconciled: actionRow.reconciled,
      deduplicated,
      response: actionRow.response_body,
    };
  }

  // Always use the persisted idempotency key and persisted payload — NEVER regenerate
  const effectiveKey = actionRow.idempotency_key;
  const effectivePayload = actionRow.payload;

  // Mark conversation as executing with in_flight_action_id so UI surfaces it even during human takeover
  await db.query(
    `UPDATE conversations SET in_flight_action_id = $1, updated_at = NOW() WHERE id = $2`,
    [actionRow.id, input.conversationId]
  );

  await db.query(
    `UPDATE tms_actions SET status = 'IN_FLIGHT', attempt_count = attempt_count + 1, updated_at = NOW() WHERE id = $1`,
    [actionRow.id]
  );

  // If resuming an AMBIGUOUS action, reconcile with shipment timeline BEFORE retrying write
  if (!claimResult.isNew && actionRow.status === "AMBIGUOUS") {
    const reconciled = await tryReconcile(db, tms, input, actionRow, effectivePayload);
    if (reconciled) {
      return reconciled;
    }
  }

  // Step 2: Execute the write with the exact stable key and payload
  try {
    let writeRes: { data: TmsWriteResponse; httpStatus: number; attempts: number };
    switch (input.actionType) {
      case "reattempt":
        writeRes = await tms.scheduleReattempt(
          input.awb,
          {
            date: String(effectivePayload.date),
            slot: effectivePayload.slot as "morning" | "afternoon" | "evening",
            note: String(effectivePayload.note || "Customer confirmed via RescueFlow AI"),
          },
          effectiveKey
        );
        break;
      case "address_update":
        writeRes = await tms.updateAddress(
          input.awb,
          {
            line1: String(effectivePayload.line1),
            landmark: String(effectivePayload.landmark),
            city: String(effectivePayload.city || ""),
            pincode: String(effectivePayload.pincode),
          },
          effectiveKey
        );
        break;
      case "prepaid":
        writeRes = await tms.switchToPrepaid(input.awb, effectiveKey);
        break;
      case "rto":
        writeRes = await tms.confirmRto(
          input.awb,
          { reason: String(effectivePayload.reason || "Customer requested return") },
          effectiveKey
        );
        break;
      case "opt_out":
        writeRes = await tms.optOut(input.awb, effectiveKey);
        break;
    }

    await persistSuccess(db, input, actionRow.id, writeRes.data, writeRes.httpStatus, false);
    return {
      ok: true,
      actionId: actionRow.id,
      idempotencyKey: effectiveKey,
      status: "SUCCEEDED",
      reconciled: false,
      deduplicated: !claimResult.isNew,
      response: writeRes.data,
    };
  } catch (err) {
    const tmsErr = err instanceof TmsApiError ? err : null;
    const isAmbiguous = Boolean(tmsErr?.ambiguousWrite) || !tmsErr;

    if (isAmbiguous) {
      // CRITICAL: Response was lost or server errored after accepting request.
      // Mark AMBIGUOUS and immediately reconcile via GET /v1/shipments/{awb}.
      await db.query(
        `UPDATE tms_actions
         SET status = 'AMBIGUOUS',
             http_status = $1,
             error_code = $2,
             error_message = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [
          tmsErr?.httpStatus ?? null,
          tmsErr?.kind ?? "UNKNOWN",
          (err as Error)?.message?.slice(0, 300) ?? "Ambiguous write error",
          actionRow.id,
        ]
      );

      await db.query(
        `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary, metadata)
         VALUES ($1, $2, $3, $4, 'TMS_WRITE_AMBIGUOUS', 'system', $5, $6::jsonb)`,
        [
          randomId("evt"),
          input.tenantId,
          input.awb,
          input.conversationId,
          `Write response lost/ambiguous for ${input.actionType}; reconciling against TMS timeline`,
          JSON.stringify({ action_id: actionRow.id, error_kind: tmsErr?.kind ?? "UNKNOWN" }),
        ]
      );

      const reconciled = await tryReconcile(db, tms, input, actionRow, effectivePayload);
      if (reconciled) {
        return reconciled;
      }

      // Clear in_flight pointer while preserving AMBIGUOUS row with same key for safe later retry
      await db.query(
        `UPDATE conversations SET in_flight_action_id = NULL, updated_at = NOW() WHERE id = $1`,
        [input.conversationId]
      );

      return {
        ok: false,
        actionId: actionRow.id,
        idempotencyKey: effectiveKey,
        status: "AMBIGUOUS",
        reconciled: false,
        deduplicated: false,
        errorMessage: "TMS response could not be confirmed yet. Action saved safely with original idempotency key for reconciliation.",
      };
    }

    // Non-ambiguous failure (e.g., 400 validation, 401 auth, 429 exhausted before sending)
    const terminalStatus = tmsErr?.retryable ? "FAILED_RETRYABLE" : "FAILED_PERMANENT";
    await db.query(
      `UPDATE tms_actions
       SET status = $1,
           http_status = $2,
           error_code = $3,
           error_message = $4,
           updated_at = NOW()
       WHERE id = $5`,
      [
        terminalStatus,
        tmsErr?.httpStatus ?? null,
        tmsErr?.kind ?? "UNKNOWN",
        tmsErr?.message?.slice(0, 300) ?? "TMS write failed",
        actionRow.id,
      ]
    );
    await db.query(
      `UPDATE conversations SET in_flight_action_id = NULL, updated_at = NOW() WHERE id = $1`,
      [input.conversationId]
    );
    safeLog("error", "tms_write_failed", {
      actionType: input.actionType,
      status: terminalStatus,
      httpStatus: tmsErr?.httpStatus ?? null,
    });
    return {
      ok: false,
      actionId: actionRow.id,
      idempotencyKey: effectiveKey,
      status: terminalStatus,
      reconciled: false,
      deduplicated: false,
      errorMessage: tmsErr?.message || "TMS rejected the action",
    };
  }
}

async function tryReconcile(
  db: DbAdapter,
  tms: TmsClient,
  input: ExecuteActionInput,
  actionRow: TmsActionRow,
  effectivePayload: Record<string, unknown>
): Promise<ExecuteActionResult | null> {
  try {
    const shipment = await tms.getShipment(input.awb);
    if (doesShipmentMatchAction(shipment, input.actionType, effectivePayload)) {
      const synthesized = shipmentToWriteResponse(shipment);
      await persistSuccess(db, input, actionRow.id, synthesized, 200, true, shipment);
      await db.query(
        `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary, metadata)
         VALUES ($1, $2, $3, $4, 'TMS_WRITE_RECONCILED', 'system', $5, $6::jsonb)`,
        [
          randomId("evt"),
          input.tenantId,
          input.awb,
          input.conversationId,
          `Reconciled ${input.actionType} via TMS shipment timeline (zero duplicate write)`,
          JSON.stringify({ action_id: actionRow.id }),
        ]
      );
      return {
        ok: true,
        actionId: actionRow.id,
        idempotencyKey: actionRow.idempotency_key,
        status: "SUCCEEDED",
        reconciled: true,
        deduplicated: true,
        response: synthesized,
        shipment,
      };
    }
  } catch (err) {
    safeLog("warn", "tms_reconcile_failed", {
      actionType: input.actionType,
      error: (err as Error)?.message?.slice(0, 120),
    });
  }
  return null;
}

async function persistSuccess(
  db: DbAdapter,
  input: ExecuteActionInput,
  actionId: string,
  response: TmsWriteResponse,
  httpStatus: number,
  reconciled: boolean,
  shipment?: TmsShipment
): Promise<void> {
  await db.withTransaction(async (tx) => {
    await tx.query(
      `UPDATE tms_actions
       SET status = 'SUCCEEDED',
           http_status = $1,
           response_body = $2::jsonb,
           reconciled = $3,
           reconciled_at = CASE WHEN $3 THEN NOW() ELSE reconciled_at END,
           updated_at = NOW()
       WHERE id = $4`,
      [httpStatus, JSON.stringify(response), reconciled, actionId]
    );

    await tx.query(
      `UPDATE ndr_cases
       SET tms_status = $1,
           next_attempt = COALESCE($2::jsonb, next_attempt),
           payment_mode = COALESCE($3, payment_mode),
           payment_link = COALESCE($4, payment_link),
           opted_out = opted_out OR $5,
           address_line1 = COALESCE($6, address_line1),
           address_landmark = COALESCE($7, address_landmark),
           address_city = COALESCE($8, address_city),
           address_pincode = COALESCE($9, address_pincode),
           tms_timeline = CASE WHEN $10::jsonb IS NOT NULL THEN $10::jsonb ELSE tms_timeline END,
           updated_at = NOW()
       WHERE tenant_id = $11 AND awb = $12`,
      [
        response.status,
        response.next_attempt ? JSON.stringify(response.next_attempt) : null,
        response.payment_mode ?? null,
        response.payment_link ?? null,
        Boolean(response.opted_out),
        response.address?.line1 ?? null,
        response.address?.landmark ?? null,
        response.address?.city ?? null,
        response.address?.pincode ?? null,
        shipment?.timeline ? JSON.stringify(shipment.timeline) : null,
        input.tenantId,
        input.awb,
      ]
    );

    await tx.query(
      `UPDATE conversations SET in_flight_action_id = NULL, updated_at = NOW() WHERE id = $1`,
      [input.conversationId]
    );

    await tx.query(
      `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary, metadata)
       VALUES ($1, $2, $3, $4, $5, 'ai', $6, $7::jsonb)`,
      [
        randomId("evt"),
        input.tenantId,
        input.awb,
        input.conversationId,
        `TMS_${input.actionType.toUpperCase()}_${reconciled ? "RECONCILED" : "CONFIRMED"}`,
        `Verified TMS action: ${input.actionType} (status: ${response.status})`,
        JSON.stringify({
          action_id: actionId,
          reconciled,
          next_attempt: response.next_attempt ?? null,
          payment_link: response.payment_link ?? null,
          opted_out: response.opted_out ?? false,
        }),
      ]
    );
  });
}
