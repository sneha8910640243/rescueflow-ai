import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { processDueReminders } from "@/lib/engine/reminders";
import { requireCronAuth } from "@/lib/security/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function run(req: NextRequest) {
  if (!requireCronAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  const result = await processDueReminders(db);
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
