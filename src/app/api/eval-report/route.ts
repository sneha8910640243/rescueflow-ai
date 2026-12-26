import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import baselineReport from "@/data/eval-report-baseline.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const res = await db.query(
    `SELECT id, name, mode, total_cases, summary, breakdown, created_at
     FROM eval_runs ORDER BY created_at DESC LIMIT 5`
  );

  if (res.rows.length > 0) {
    return NextResponse.json({ runs: res.rows });
  }

  // Static bundled baseline (real measured 2026-12-26 deterministic_offline run — zero fs dependency on Vercel)
  return NextResponse.json({ runs: [baselineReport] });
}
