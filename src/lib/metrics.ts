import type { DbExecutor } from "@/lib/db";

export interface DashboardMetrics {
  totalNdrCases: number;
  contactedShipments: number;
  resolvedShipments: number;
  rescuedShipments: number; // Scheduled recovery (reattempt / address_update / prepaid)
  confirmedDeliveries: number; // Distinct from scheduled recovery!
  rescuePercentage: number;
  rtoConfirmations: number;
  optOuts: number;
  humanInterventions: number;
  humanInterventionRate: number;
  avgResolutionTimeMinutes: number;
  medianResolutionTimeMinutes: number;
  estimatedRtoCostAvoidedInr: number;
  totalLlmCostInr: number;
  costPerRescuedShipmentInr: number;
  formulas: Record<string, string>;
  byReason: Array<{ reason_code: string; count: number }>;
  byLanguage: Array<{ language: string; count: number }>;
  byOutcome: Array<{ outcome: string; count: number }>;
}

/**
 * Computes ALL dashboard KPIs strictly from persisted PostgreSQL records.
 * Clearly distinguishes scheduled recoveries (reattempt/address/prepaid)
 * from TMS-confirmed DELIVERED status.
 */
export async function computeDashboardMetrics(
  db: DbExecutor,
  tenantId: string
): Promise<DashboardMetrics> {
  const rtoCostInr = Number(process.env.RTO_COST_INR || 175);
  const waCostInr = Number(process.env.WHATSAPP_SESSION_COST_INR || 0);
  const infraCostInr = Number(process.env.INFRA_AMORTIZED_COST_INR || 0.8);

  const [ndrTotalRes, convStatsRes, resTimesRes, byReasonRes, byLangRes, byOutcomeRes] =
    await Promise.all([
      db.query<{ total: string; delivered: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE UPPER(tms_status) = 'DELIVERED')::text AS delivered
         FROM ndr_cases WHERE tenant_id = $1`,
        [tenantId]
      ),
      db.query<{
        contacted: string;
        resolved: string;
        rescued: string;
        rto: string;
        opt_out: string;
        takeover: string;
        llm_cost: string;
      }>(
        `SELECT
           COUNT(*)::text AS contacted,
           COUNT(*) FILTER (WHERE state IN ('RESOLVED','OPTED_OUT','CLOSED'))::text AS resolved,
           COUNT(*) FILTER (WHERE outcome IN ('reattempt','address_update','prepaid'))::text AS rescued,
           COUNT(*) FILTER (WHERE outcome = 'rto')::text AS rto,
           COUNT(*) FILTER (WHERE opted_out = TRUE OR outcome = 'opt_out')::text AS opt_out,
           COUNT(*) FILTER (WHERE human_takeover = TRUE)::text AS takeover,
           COALESCE(SUM(llm_cost_inr), 0)::text AS llm_cost
         FROM conversations
         WHERE tenant_id = $1`,
        [tenantId]
      ),
      db.query<{ mins: number }>(
        `SELECT EXTRACT(EPOCH FROM (resolved_at - started_at)) / 60.0 AS mins
         FROM conversations
         WHERE tenant_id = $1 AND resolved_at IS NOT NULL
         ORDER BY mins ASC`,
        [tenantId]
      ),
      db.query<{ reason_code: string; count: string }>(
        `SELECT reason_code, COUNT(*)::text AS count
         FROM ndr_cases WHERE tenant_id = $1
         GROUP BY reason_code ORDER BY COUNT(*) DESC`,
        [tenantId]
      ),
      db.query<{ language: string; count: string }>(
        `SELECT language, COUNT(*)::text AS count
         FROM conversations WHERE tenant_id = $1
         GROUP BY language ORDER BY COUNT(*) DESC`,
        [tenantId]
      ),
      db.query<{ outcome: string; count: string }>(
        `SELECT COALESCE(outcome, state) AS outcome, COUNT(*)::text AS count
         FROM conversations WHERE tenant_id = $1
         GROUP BY COALESCE(outcome, state) ORDER BY COUNT(*) DESC`,
        [tenantId]
      ),
    ]);

  const totalNdrCases = Number(ndrTotalRes.rows[0]?.total || 0);
  const confirmedDeliveries = Number(ndrTotalRes.rows[0]?.delivered || 0);
  const stats = convStatsRes.rows[0];
  const contactedShipments = Number(stats?.contacted || 0);
  const resolvedShipments = Number(stats?.resolved || 0);
  const rescuedShipments = Number(stats?.rescued || 0);
  const rtoConfirmations = Number(stats?.rto || 0);
  const optOuts = Number(stats?.opt_out || 0);
  const humanInterventions = Number(stats?.takeover || 0);
  const totalLlmCostInr = Number(stats?.llm_cost || 0);

  const rescuePercentage =
    contactedShipments > 0 ? Math.round((rescuedShipments / contactedShipments) * 1000) / 10 : 0;
  const humanInterventionRate =
    contactedShipments > 0 ? Math.round((humanInterventions / contactedShipments) * 1000) / 10 : 0;

  const times = resTimesRes.rows.map((r) => Math.max(0, Number(r.mins || 0)));
  const avgResolutionTimeMinutes =
    times.length > 0
      ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 100) / 100
      : 0;
  const medianResolutionTimeMinutes =
    times.length > 0 ? Math.round(times[Math.floor(times.length / 2)] * 100) / 100 : 0;

  const estimatedRtoCostAvoidedInr = rescuedShipments * rtoCostInr;
  const totalVariableCostInr =
    totalLlmCostInr + contactedShipments * (waCostInr + infraCostInr);
  const costPerRescuedShipmentInr =
    rescuedShipments > 0
      ? Math.round((totalVariableCostInr / rescuedShipments) * 100) / 100
      : 0;

  return {
    totalNdrCases,
    contactedShipments,
    resolvedShipments,
    rescuedShipments,
    confirmedDeliveries,
    rescuePercentage,
    rtoConfirmations,
    optOuts,
    humanInterventions,
    humanInterventionRate,
    avgResolutionTimeMinutes,
    medianResolutionTimeMinutes,
    estimatedRtoCostAvoidedInr,
    totalLlmCostInr: Math.round(totalLlmCostInr * 10000) / 10000,
    costPerRescuedShipmentInr,
    formulas: {
      rescuePercentage: "rescued_shipments / contacted_shipments × 100 (outcomes: reattempt, address_update, prepaid — scheduled, NOT yet delivered)",
      humanInterventionRate: "human_takeover_conversations / contacted_shipments × 100",
      avgResolutionTimeMinutes: "AVG(resolved_at - started_at) in minutes over resolved/closed/opted-out conversations",
      estimatedRtoCostAvoidedInr: `rescued_shipments × INR ${rtoCostInr} (client RTO range INR 150–200, midpoint assumption)`,
      costPerRescuedShipmentInr: `(total_llm_cost_inr + contacted × (wa_cost ${waCostInr} + infra_cost ${infraCostInr})) / rescued_shipments`,
    },
    byReason: byReasonRes.rows.map((r) => ({ reason_code: r.reason_code, count: Number(r.count) })),
    byLanguage: byLangRes.rows.map((r) => ({ language: r.language, count: Number(r.count) })),
    byOutcome: byOutcomeRes.rows.map((r) => ({ outcome: r.outcome, count: Number(r.count) })),
  };
}
