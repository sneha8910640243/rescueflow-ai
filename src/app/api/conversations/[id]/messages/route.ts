import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { decryptSecret } from "@/lib/security/crypto";
import { TmsClient } from "@/lib/tms/client";
import { handleCustomerMessage } from "@/lib/engine/orchestrator";

const MsgSchema = z.object({
  text: z.string().min(1).max(2000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = MsgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Non-empty text required" }, { status: 400 });
  }

  const db = await getDb();
  const tenantRes = await db.query<{ encrypted_api_key: string }>(
    `SELECT encrypted_api_key FROM tenants WHERE id = $1 LIMIT 1`,
    [session.tenantId]
  );
  const envKey = process.env.TMS_API_KEY?.trim();
  const key =
    envKey ||
    (tenantRes.rows[0]?.encrypted_api_key
      ? decryptSecret(tenantRes.rows[0].encrypted_api_key)
      : "unconfigured-demo-key");

  // If TMS_API_KEY isn't configured yet in local preview, surface pincode/write status cleanly
  const tms = new TmsClient({ apiKey: key, db });

  try {
    const result = await handleCustomerMessage(db, tms, {
      tenantId: session.tenantId,
      conversationId: id,
      text: parsed.data.text,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Failed to process message" },
      { status: 400 }
    );
  }
}
