import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { listBrandConfigs, seedBrandConfigs, upsertBrandConfig } from "@/lib/brands/config";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  await seedBrandConfigs(db);
  const configs = await listBrandConfigs(db);
  return NextResponse.json({ items: configs });
}

export async function PUT(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role === "viewer") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  const db = await getDb();
  try {
    const saved = await upsertBrandConfig(db, body);
    return NextResponse.json({ item: saved });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Invalid brand config" },
      { status: 400 }
    );
  }
}
