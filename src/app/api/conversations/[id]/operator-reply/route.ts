import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";
import { sendOperatorReply } from "@/lib/engine/orchestrator";

const ReplySchema = z.object({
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
  const parsed = ReplySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Non-empty text required" }, { status: 400 });
  }

  const db = await getDb();
  try {
    await sendOperatorReply(db, {
      tenantId: session.tenantId,
      conversationId: id,
      operatorName: session.name,
      text: parsed.data.text,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not send operator reply" },
      { status: 400 }
    );
  }
}
