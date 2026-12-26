import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/security/auth";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    user: {
      email: session.email,
      name: session.name,
      role: session.role,
      tenantId: session.tenantId,
    },
  });
}
