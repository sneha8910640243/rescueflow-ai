import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { setHumanTakeover } from "@/lib/engine/orchestrator";

const TakeoverSchema = z.object({
  enabled: z.boolean(),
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
  const parsed = TakeoverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Boolean 'enabled' required" }, { status: 400 });
  }

  const db = await getDb();
  const conv = await setHumanTakeover(db, {
    tenantId: session.tenantId,
    conversationId: id,
    enabled: parsed.data.enabled,
    operatorName: session.name,
  });

  return NextResponse.json({
    ok: true,
    state: conv.state,
    human_takeover: conv.human_takeover,
    in_flight_action_id: conv.in_flight_action_id,
  });
}
