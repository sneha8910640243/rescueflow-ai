import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { decryptSecret } from "@/lib/security/crypto";
import { TmsClient } from "@/lib/tms/client";
import { syncNdrEventsFromTms } from "@/lib/tms/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { maxPages?: number; startPage?: number } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const db = await getDb();
  const tenantRes = await db.query<{ encrypted_api_key: string }>(
    `SELECT encrypted_api_key FROM tenants WHERE id = $1 LIMIT 1`,
    [session.tenantId]
  );

  const rawEnvKey = process.env.TMS_API_KEY?.trim();
  let apiKey = rawEnvKey || "";
  if (!apiKey && tenantRes.rows[0]?.encrypted_api_key) {
    const decrypted = decryptSecret(tenantRes.rows[0].encrypted_api_key);
    if (decrypted !== "unconfigured-demo-key") {
      apiKey = decrypted;
    }
  }

  if (!apiKey) {
    return NextResponse.json(
      { error: "TMS_API_KEY is not configured. Add a sandbox key in environment variables to sync live NDRs." },
      { status: 400 }
    );
  }

  const tms = new TmsClient({ apiKey, db });
  try {
    const result = await syncNdrEventsFromTms(db, tms, session.tenantId, {
      maxPages: Math.min(body.maxPages ?? 1, 5),
      startPage: body.startPage,
      perPage: 50,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "TMS sync failed" },
      { status: 502 }
    );
  }
}
