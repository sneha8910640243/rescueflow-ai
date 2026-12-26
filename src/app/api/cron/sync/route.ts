import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  DEFAULT_TENANT_ID,
  ensureDefaultTenantAndDemoUser,
  requireCronAuth,
} from "@/lib/security/auth";
import { decryptSecret, safeLog } from "@/lib/security/crypto";
import { TmsClient } from "@/lib/tms/client";
import { syncNdrEventsFromTms } from "@/lib/tms/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Secured scheduled endpoint invoked by Supabase pg_cron + pg_net (every 15 min).
 * Performs durable, quota-gentle incremental polling (1 page × 50 NDRs = 1 TMS request/run).
 * Uses `tms_sync_state` cursor so concurrent runs never lose events.
 */
async function handleSync(req: NextRequest) {
  if (!requireCronAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  await ensureDefaultTenantAndDemoUser(db);

  const tenantRes = await db.query<{ encrypted_api_key: string }>(
    `SELECT encrypted_api_key FROM tenants WHERE id = $1 LIMIT 1`,
    [DEFAULT_TENANT_ID]
  );

  let apiKey = process.env.TMS_API_KEY?.trim() || "";
  if (!apiKey && tenantRes.rows[0]?.encrypted_api_key) {
    try {
      const dec = decryptSecret(tenantRes.rows[0].encrypted_api_key);
      if (dec !== "unconfigured-demo-key") apiKey = dec;
    } catch {
      apiKey = "";
    }
  }

  if (!apiKey) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: "TMS_API_KEY not configured",
    });
  }

  try {
    const tms = new TmsClient({ apiKey, db });
    const result = await syncNdrEventsFromTms(db, tms, DEFAULT_TENANT_ID, {
      maxPages: 1,
      perPage: 50,
      status: "open",
    });
    safeLog("info", "cron_tms_sync_completed", {
      imported: result.imported,
      pagesFetched: result.pagesFetched,
      nextPage: result.nextPage,
    });
    return NextResponse.json({ ok: true, skipped: false, ...result });
  } catch (err) {
    const msg = (err as Error)?.message?.slice(0, 200) || "TMS sync error";
    await db.query(
      `UPDATE tms_sync_state SET last_error = $1, updated_at = NOW() WHERE tenant_id = $2`,
      [msg, DEFAULT_TENANT_ID]
    );
    safeLog("warn", "cron_tms_sync_failed", { error: (err as Error)?.name || "Error" });
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  return handleSync(req);
}

export async function POST(req: NextRequest) {
  return handleSync(req);
}
