import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { computeDashboardMetrics } from "@/lib/metrics";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  const metrics = await computeDashboardMetrics(db, session.tenantId);
  return NextResponse.json(metrics);
}
