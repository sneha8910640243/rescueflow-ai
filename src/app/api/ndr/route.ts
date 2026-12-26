import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/security/auth";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const awb = sp.get("awb")?.trim();
  const reason = sp.get("reason")?.trim();
  const status = sp.get("status")?.trim();
  const language = sp.get("language")?.trim();
  const brand = sp.get("brand")?.trim();
  const from = sp.get("from")?.trim();
  const to = sp.get("to")?.trim();
  const limit = Math.min(Number(sp.get("limit") || 100), 250);

  const conditions: string[] = ["n.tenant_id = $1"];
  const params: unknown[] = [session.tenantId];

  if (awb) {
    params.push(`%${awb}%`);
    conditions.push(`n.awb ILIKE $${params.length}`);
  }
  if (reason) {
    params.push(reason);
    conditions.push(`n.reason_code = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conditions.push(`COALESCE(c.state, 'UNCONTACTED') = $${params.length}`);
  }
  if (language) {
    params.push(language);
    conditions.push(`COALESCE(c.language, n.preferred_lang, 'en') = $${params.length}`);
  }
  if (brand) {
    params.push(brand);
    conditions.push(`n.brand = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`COALESCE(n.attempted_at, n.created_at) >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    conditions.push(`COALESCE(n.attempted_at, n.created_at) <= $${params.length}::timestamptz`);
  }

  params.push(limit);

  const db = await getDb();
  const sql = `
    SELECT
      n.*,
      c.id AS conversation_id,
      c.state AS conversation_state,
      c.outcome AS conversation_outcome,
      c.language AS conversation_language,
      c.human_takeover,
      c.opted_out AS conv_opted_out,
      c.in_flight_action_id,
      c.reminder_sent_at,
      c.last_message_at,
      c.llm_cost_inr
    FROM ndr_cases n
    LEFT JOIN LATERAL (
      SELECT * FROM conversations c2
      WHERE c2.ndr_case_id = n.id AND c2.tenant_id = n.tenant_id
      ORDER BY c2.started_at DESC
      LIMIT 1
    ) c ON TRUE
    WHERE ${conditions.join(" AND ")}
    ORDER BY COALESCE(c.last_message_at, n.attempted_at, n.created_at) DESC
    LIMIT $${params.length}
  `;

  const [rowsRes, facetsRes] = await Promise.all([
    db.query(sql, params),
    db.query<{ brands: string[]; reasons: string[] }>(
      `SELECT
         COALESCE(ARRAY_AGG(DISTINCT brand ORDER BY brand), '{}') AS brands,
         COALESCE(ARRAY_AGG(DISTINCT reason_code ORDER BY reason_code), '{}') AS reasons
       FROM ndr_cases WHERE tenant_id = $1`,
      [session.tenantId]
    ),
  ]);

  return NextResponse.json({
    items: rowsRes.rows,
    facets: facetsRes.rows[0] ?? { brands: [], reasons: [] },
  });
}
