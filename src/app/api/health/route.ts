import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isEvalApiEnabled } from "@/lib/security/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let dbOk = false;
  let dbKind = "unknown";
  try {
    const db = await getDb();
    dbKind = db.kind;
    await db.query("SELECT 1 AS ok");
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const healthy = dbOk;
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      service: "rescueflow-ai",
      timestamp: new Date().toISOString(),
      checks: {
        database: { ok: dbOk, engine: dbKind },
        tms_configured: Boolean(process.env.TMS_API_KEY?.trim()),
        gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        eval_api_enabled: isEvalApiEnabled(),
      },
    },
    { status: healthy ? 200 : 503 }
  );
}
