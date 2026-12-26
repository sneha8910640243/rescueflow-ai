import type { DbExecutor } from "@/lib/db";
import { randomId } from "@/lib/security/crypto";
import type { NdrCaseRecord, TmsNdrEvent, TmsShipment } from "@/lib/types";
import type { TmsClient } from "@/lib/tms/client";

export async function upsertNdrCaseFromEvent(
  db: DbExecutor,
  tenantId: string,
  event: TmsNdrEvent,
  shipment?: TmsShipment | null
): Promise<NdrCaseRecord> {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM ndr_cases WHERE tenant_id = $1 AND awb = $2 LIMIT 1`,
    [tenantId, event.awb]
  );
  const id = existing.rows[0]?.id ?? randomId("ndr");

  const res = await db.query<NdrCaseRecord>(
    `INSERT INTO ndr_cases (
      id, tenant_id, ndr_id, awb, brand, reason_code, courier_remark,
      attempt_no, attempted_at, payment_mode, cod_amount,
      customer_name, customer_phone, preferred_lang,
      address_line1, address_landmark, address_city, address_pincode,
      items, tms_status, next_attempt, payment_link, opted_out, tms_timeline, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9::timestamptz,$10,$11,
      $12,$13,$14,
      $15,$16,$17,$18,
      $19::jsonb,$20,$21::jsonb,$22,$23,$24::jsonb,NOW()
    )
    ON CONFLICT (tenant_id, awb) DO UPDATE SET
      ndr_id = COALESCE(EXCLUDED.ndr_id, ndr_cases.ndr_id),
      brand = EXCLUDED.brand,
      reason_code = EXCLUDED.reason_code,
      courier_remark = EXCLUDED.courier_remark,
      attempt_no = GREATEST(ndr_cases.attempt_no, EXCLUDED.attempt_no),
      attempted_at = COALESCE(EXCLUDED.attempted_at, ndr_cases.attempted_at),
      payment_mode = CASE WHEN $25 THEN EXCLUDED.payment_mode ELSE ndr_cases.payment_mode END,
      cod_amount = EXCLUDED.cod_amount,
      customer_name = COALESCE(EXCLUDED.customer_name, ndr_cases.customer_name),
      customer_phone = COALESCE(EXCLUDED.customer_phone, ndr_cases.customer_phone),
      preferred_lang = COALESCE(EXCLUDED.preferred_lang, ndr_cases.preferred_lang),
      address_line1 = COALESCE(EXCLUDED.address_line1, ndr_cases.address_line1),
      address_landmark = COALESCE(EXCLUDED.address_landmark, ndr_cases.address_landmark),
      address_city = COALESCE(EXCLUDED.address_city, ndr_cases.address_city),
      address_pincode = COALESCE(EXCLUDED.address_pincode, ndr_cases.address_pincode),
      items = EXCLUDED.items,
      tms_status = CASE WHEN $25 THEN EXCLUDED.tms_status ELSE ndr_cases.tms_status END,
      next_attempt = COALESCE(EXCLUDED.next_attempt, ndr_cases.next_attempt),
      opted_out = ndr_cases.opted_out OR EXCLUDED.opted_out,
      tms_timeline = CASE WHEN $25 THEN EXCLUDED.tms_timeline ELSE ndr_cases.tms_timeline END,
      updated_at = NOW()
    RETURNING *`,
    [
      id,
      tenantId,
      event.ndr_id,
      event.awb,
      event.brand || "Unknown",
      event.reason_code,
      event.courier_remark ?? null,
      event.attempt_no ?? 1,
      event.attempted_at ?? null,
      shipment?.payment_mode ?? event.payment_mode ?? "COD",
      Math.round(event.cod_amount ?? 0),
      event.customer?.name ?? null,
      event.customer?.phone ?? null,
      event.customer?.preferred_language ?? null,
      shipment?.address?.line1 ?? event.address?.line1 ?? null,
      shipment?.address?.landmark ?? event.address?.landmark ?? null,
      shipment?.address?.city ?? event.address?.city ?? null,
      shipment?.address?.pincode ?? event.address?.pincode ?? null,
      JSON.stringify(event.items ?? []),
      shipment?.status ?? "NDR",
      shipment?.next_attempt ? JSON.stringify(shipment.next_attempt) : null,
      shipment?.payment_link ?? null,
      Boolean(shipment?.opted_out),
      JSON.stringify(shipment?.timeline ?? []),
      Boolean(shipment),
    ]
  );

  if (existing.rows.length === 0) {
    await db.query(
      `INSERT INTO shipment_events (id, tenant_id, awb, event_type, actor, summary, metadata)
       VALUES ($1, $2, $3, 'DELIVERY_FAILED', 'tms', $4, $5::jsonb)`,
      [
        randomId("evt"),
        tenantId,
        event.awb,
        `Attempt #${event.attempt_no}: ${event.reason_code}${event.courier_remark ? ` — ${event.courier_remark}` : ""}`,
        JSON.stringify({ ndr_id: event.ndr_id, reason_code: event.reason_code }),
      ]
    );
  }

  return res.rows[0];
}

export interface SyncResult {
  pagesFetched: number;
  imported: number;
  totalReported: number;
  nextPage: number | null;
}

/**
 * Durable incremental polling of GET /v1/ndr (50/page, follows next_page).
 * Persists cursor in `tms_sync_state` so webhooks dropping events never cause loss.
 */
export async function syncNdrEventsFromTms(
  db: DbExecutor,
  tms: TmsClient,
  tenantId: string,
  options?: { maxPages?: number; startPage?: number; perPage?: number; status?: "open" | "closed" }
): Promise<SyncResult> {
  const maxPages = options?.maxPages ?? 2;
  const perPage = options?.perPage ?? 50;
  const status = options?.status ?? "open";

  let page = options?.startPage ?? 1;
  if (!options?.startPage) {
    const stateRes = await db.query<{ last_page: number }>(
      `SELECT last_page FROM tms_sync_state WHERE tenant_id = $1`,
      [tenantId]
    );
    if (stateRes.rows[0]?.last_page && stateRes.rows[0].last_page > 1) {
      page = stateRes.rows[0].last_page;
    }
  }

  let pagesFetched = 0;
  let imported = 0;
  let totalReported = 0;
  let nextPage: number | null = page;

  while (pagesFetched < maxPages && nextPage !== null) {
    const res = await tms.listNdr({ status, page: nextPage, perPage });
    pagesFetched++;
    totalReported = res.total;
    for (const evt of res.data) {
      await upsertNdrCaseFromEvent(db, tenantId, evt);
      imported++;
    }
    nextPage = res.next_page;
  }

  await db.query(
    `INSERT INTO tms_sync_state (tenant_id, last_page, last_total, last_synced_at, last_error, updated_at)
     VALUES ($1, $2, $3, NOW(), NULL, NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET
       last_page = EXCLUDED.last_page,
       last_total = EXCLUDED.last_total,
       last_synced_at = NOW(),
       last_error = NULL,
       updated_at = NOW()`,
    [tenantId, nextPage ?? 1, totalReported]
  );

  return { pagesFetched, imported, totalReported, nextPage };
}
