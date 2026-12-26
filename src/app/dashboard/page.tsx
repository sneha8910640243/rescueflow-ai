"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  RefreshCw,
  ArrowRight,
  Info,
  TrendingUp,
  Clock,
  ShieldAlert,
  CheckCircle2,
  IndianRupee,
  Users,
  MessageSquare,
  ArrowUpRight,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatInr, formatRelativeTime } from "@/lib/utils";
import type { DashboardMetrics } from "@/lib/metrics";

interface RecentCase {
  id: string;
  awb: string;
  brand: string;
  reason_code: string;
  cod_amount: number;
  conversation_id: string | null;
  conversation_state: string | null;
  conversation_language: string | null;
  tms_status: string;
  attempted_at: string | null;
  last_message_at: string | null;
}

export default function DashboardPage() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme !== "light";

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recent, setRecent] = useState<RecentCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFormulas, setShowFormulas] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, qRes] = await Promise.all([
        fetch("/api/metrics"),
        fetch("/api/ndr?limit=6"),
      ]);
      if (!mRes.ok) throw new Error("Failed to load live dashboard metrics");
      setMetrics(await mRes.json());
      if (qRes.ok) {
        const qJson = await qRes.json();
        setRecent(qJson.items || []);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxPages: 1 }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "TMS sync unavailable");
      } else {
        toast.success(
          `Synced ${data.imported} NDR events from TMS (${data.totalReported} total)`
        );
        await loadData();
      }
    } catch {
      toast.error("Network error while polling TMS");
    } finally {
      setSyncing(false);
    }
  };

  const chartPalette = isDark
    ? ["#B8F77C", "#38BDF8", "#4ADE80", "#FBBF24", "#FB7185"]
    : ["#397949", "#0369A1", "#15803D", "#B45309", "#BE123C"];
  const axisColor = isDark ? "#94A3B8" : "#64748B";
  const gridColor = isDark ? "#26313E" : "#E2E8F0";
  const tooltipStyle = {
    backgroundColor: isDark ? "#151D27" : "#FFFFFF",
    border: `1px solid ${isDark ? "#26313E" : "#E2E8F0"}`,
    borderRadius: "10px",
    color: isDark ? "#F1F5F9" : "#111827",
    fontSize: "12px",
  };

  const shortReason = (code: string) =>
    code
      .replace("CUSTOMER_NOT_REACHABLE", "Not Reachable")
      .replace("FUTURE_DELIVERY_REQUESTED", "Future Slot")
      .replace("ADDRESS_ISSUE", "Address Issue")
      .replace("CUSTOMER_REFUSED", "Refused")
      .replace("COD_NOT_READY", "COD Not Ready");

  const reasonChartData = (metrics?.byReason ?? []).map((r) => ({
    name: shortReason(r.reason_code),
    full: r.reason_code,
    count: r.count,
  }));

  const langChartData = (metrics?.byLanguage ?? []).map((l) => ({
    name: l.language.toUpperCase(),
    value: l.count,
  }));

  const shortOutcome = (code: string) =>
    code
      .replace("AWAITING_CONFIRMATION", "Awaiting Confirm")
      .replace("AWAITING_RESPONSE", "Awaiting Reply")
      .replace("HUMAN_TAKEOVER", "Human Takeover")
      .replace("COLLECTING_DETAILS", "Collecting Info")
      .replace("ACTION_FAILED", "Action Failed")
      .replace("OPTED_OUT", "Opted Out")
      .replace(/_/g, " ");

  const outcomeChartData = (metrics?.byOutcome ?? []).map((o) => ({
    name: shortOutcome(o.outcome),
    count: o.count,
  }));

  const budgetPct = metrics
    ? Math.min(100, Math.round((metrics.costPerRescuedShipmentInr / 10) * 100))
    : 0;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-accent">
              Dellivery Pilot Operations
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-rf-text sm:text-[28px]">
              Recovery Overview
            </h1>
            <p className="mt-1 text-sm text-rf-muted">
              Real persisted database telemetry. Scheduled recoveries are strictly separated from TMS-confirmed deliveries.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFormulas((v) => !v)}
            >
              <Info className="h-3.5 w-3.5" />
              {showFormulas ? "Hide Formulas" : "Metric Formulas"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSync}
              disabled={syncing}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Syncing…" : "Poll TMS"}
            </Button>
            <Link href="/queue">
              <Button size="sm">
                Shipment Queue
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        {/* Transparent metric formulas drawer */}
        {showFormulas && metrics && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            <Card className="border-rf-accent/30 bg-rf-accent-soft">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Info className="h-4 w-4 text-rf-accent" />
                  Metric Formulas & Denominators (No Fabricated Growth Stats)
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(metrics.formulas).map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-rf-border bg-rf-surface p-3"
                  >
                    <div className="font-mono font-semibold text-rf-accent">{k}</div>
                    <div className="mt-1 leading-relaxed text-rf-muted">{v}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </motion.div>
        )}

        {loading && !metrics ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="rf-skeleton h-[116px] rounded-xl border border-rf-border" />
            ))}
          </div>
        ) : metrics ? (
          <>
            {metrics.totalNdrCases === 0 && (
              <Card className="border-amber-500/30 bg-amber-500/10">
                <CardContent className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-sm font-semibold text-rf-text">
                      Queue is empty in this database
                    </div>
                    <p className="mt-1 text-xs text-rf-muted">
                      Poll live NDRs from your TMS sandbox key or run <code className="font-mono text-rf-text">npm run db:seed</code> to import pilot-pack events.
                    </p>
                  </div>
                  <Button size="sm" onClick={handleSync} disabled={syncing}>
                    Poll TMS Now
                  </Button>
                </CardContent>
              </Card>
            )}

            {/* KPI Grid */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="Contacted Shipments"
                value={metrics.contactedShipments.toLocaleString("en-IN")}
                sub={`${metrics.totalNdrCases.toLocaleString("en-IN")} total NDRs ingested`}
                icon={<MessageSquare className="h-4 w-4 text-rf-muted" />}
              />
              <KpiCard
                label="Scheduled Rescues"
                value={metrics.rescuedShipments.toLocaleString("en-IN")}
                sub={`${metrics.confirmedDeliveries} confirmed DELIVERED in TMS`}
                icon={<CheckCircle2 className="h-4 w-4 text-rf-accent" />}
                highlight
              />
              <KpiCard
                label="Rescue Rate"
                value={`${metrics.rescuePercentage}%`}
                sub={`${metrics.resolvedShipments} resolved / closed total`}
                icon={<TrendingUp className="h-4 w-4 text-rf-accent" />}
              />
              <KpiCard
                label="Est. RTO Cost Avoided"
                value={formatInr(metrics.estimatedRtoCostAvoidedInr)}
                sub="INR 175 midpoint × rescued"
                icon={<IndianRupee className="h-4 w-4 text-rf-accent" />}
                highlight
              />
              <KpiCard
                label="RTO Confirmations"
                value={metrics.rtoConfirmations.toLocaleString("en-IN")}
                sub={`${metrics.optOuts} STOP opt-outs enforced`}
                icon={<ShieldAlert className="h-4 w-4 text-rf-warning" />}
              />
              <KpiCard
                label="Human Intervention"
                value={`${metrics.humanInterventionRate}%`}
                sub={`${metrics.humanInterventions} operator takeovers`}
                icon={<Users className="h-4 w-4 text-rf-muted" />}
              />
              <KpiCard
                label="Median Resolution"
                value={`${metrics.medianResolutionTimeMinutes}m`}
                sub={`Avg ${metrics.avgResolutionTimeMinutes}m · target < 120m`}
                icon={<Clock className="h-4 w-4 text-rf-muted" />}
              />
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-rf-muted">
                      Cost / Rescued
                    </span>
                    <IndianRupee className="h-4 w-4 text-rf-muted" />
                  </div>
                  <div className="mt-2 font-mono text-[26px] font-semibold tracking-tight text-rf-text tabular-nums">
                    {formatInr(metrics.costPerRescuedShipmentInr)}
                  </div>
                  <div className="mt-2">
                    <div className="h-1.5 overflow-hidden rounded-full bg-rf-elevated">
                      <div
                        className="h-full rounded-full bg-rf-accent transition-all duration-500"
                        style={{ width: `${Math.max(4, budgetPct)}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-rf-muted">
                      <span>LLM ₹{metrics.totalLlmCostInr}</span>
                      <span>Cap ₹10</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Interactive Charts Row */}
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Failure Reason Bar Chart */}
              <Card className="lg:col-span-7">
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>Failure-Reason Distribution</CardTitle>
                    <p className="mt-0.5 text-xs text-rf-muted">
                      Actual TMS reason codes across ingested NDR shipments
                    </p>
                  </div>
                  <Badge variant="default">{metrics.totalNdrCases} total</Badge>
                </CardHeader>
                <CardContent className="h-[270px] pt-2">
                  {reasonChartData.length === 0 ? (
                    <EmptyChart text="No NDR reason records yet." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={reasonChartData}
                        margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis
                          dataKey="name"
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={{ stroke: gridColor }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.03)" }} />
                        <Bar
                          dataKey="count"
                          name="Shipments"
                          fill={chartPalette[0]}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={48}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              {/* Language Donut Chart */}
              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle>Language Distribution</CardTitle>
                  <p className="mt-0.5 text-xs text-rf-muted">
                    Active conversation scripts across EN, HI, Hinglish & TA
                  </p>
                </CardHeader>
                <CardContent className="flex h-[270px] flex-col items-center justify-center pt-2">
                  {langChartData.length === 0 ? (
                    <EmptyChart text="Start outreach to populate language telemetry." />
                  ) : (
                    <div className="grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-2">
                      <div className="flex h-[210px] w-full items-center justify-center">
                        <ResponsiveContainer width="100%" height={200}>
                          <PieChart>
                            <Pie
                              data={langChartData}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              innerRadius={52}
                              outerRadius={80}
                              paddingAngle={3}
                              stroke="none"
                              isAnimationActive={false}
                            >
                              {langChartData.map((_, idx) => (
                                <Cell
                                  key={idx}
                                  fill={chartPalette[idx % chartPalette.length]}
                                />
                              ))}
                            </Pie>
                            <Tooltip contentStyle={tooltipStyle} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="space-y-2 pr-2">
                        {langChartData.map((entry, idx) => (
                          <div
                            key={entry.name}
                            className="flex items-center justify-between rounded-lg border border-rf-border bg-rf-elevated px-3 py-2 text-xs"
                          >
                            <span className="flex items-center gap-2 font-medium text-rf-text">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor:
                                    chartPalette[idx % chartPalette.length],
                                }}
                              />
                              {entry.name}
                            </span>
                            <span className="font-mono text-rf-muted tabular-nums">
                              {entry.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Outcomes + Recent Shipment Queue */}
            <div className="grid gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle>Outcomes & State Breakdown</CardTitle>
                  <p className="mt-0.5 text-xs text-rf-muted">
                    Persisted conversation resolution states
                  </p>
                </CardHeader>
                <CardContent className="h-[240px]">
                  {outcomeChartData.length === 0 ? (
                    <EmptyChart text="No conversation outcomes yet." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={outcomeChartData}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 12, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={122}
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar
                          dataKey="count"
                          name="Conversations"
                          fill={chartPalette[1]}
                          radius={[0, 6, 6, 0]}
                          maxBarSize={20}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              <Card className="overflow-hidden lg:col-span-7">
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>Recent Activity Queue</CardTitle>
                    <p className="mt-0.5 text-xs text-rf-muted">
                      Jump directly into the 3-panel command centre
                    </p>
                  </div>
                  <Link
                    href="/queue"
                    className="inline-flex items-center gap-1 text-xs font-medium text-rf-accent hover:underline"
                  >
                    View all
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-rf-border bg-rf-elevated text-[10px] font-semibold uppercase tracking-[0.06em] text-rf-muted">
                      <tr>
                        <th className="px-4 py-2.5">AWB / Brand</th>
                        <th className="px-4 py-2.5">Reason</th>
                        <th className="px-4 py-2.5">COD</th>
                        <th className="px-4 py-2.5">State</th>
                        <th className="px-4 py-2.5 text-right">Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rf-border">
                      {recent.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-10 text-center text-rf-muted"
                          >
                            No shipments ingested yet.
                          </td>
                        </tr>
                      ) : (
                        recent.map((row) => (
                          <tr
                            key={row.id}
                            className="transition-colors hover:bg-rf-elevated/70"
                          >
                            <td className="px-4 py-2.5">
                              {row.conversation_id ? (
                                <Link
                                  href={`/conversations/${row.conversation_id}`}
                                  className="font-mono font-semibold text-rf-text hover:text-rf-accent"
                                >
                                  {row.awb}
                                </Link>
                              ) : (
                                <span className="font-mono font-semibold text-rf-text">
                                  {row.awb}
                                </span>
                              )}
                              <div className="text-[11px] text-rf-muted">
                                {row.brand}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-rf-muted">
                              {shortReason(row.reason_code)}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-rf-text tabular-nums">
                              {formatInr(row.cod_amount)}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge
                                variant={
                                  row.conversation_state === "RESOLVED"
                                    ? "emerald"
                                    : row.conversation_state === "HUMAN_TAKEOVER"
                                    ? "amber"
                                    : row.conversation_state === "OPTED_OUT"
                                    ? "rose"
                                    : "default"
                                }
                              >
                                {row.conversation_state || "UNCONTACTED"}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 text-right text-rf-muted">
                              {formatRelativeTime(
                                row.last_message_at || row.attempted_at
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  highlight,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <Card
      className={
        highlight
          ? "border-rf-accent/30 bg-rf-accent-soft hover:border-rf-accent/50"
          : "hover:border-[var(--rf-border-strong)]"
      }
    >
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-rf-muted">{label}</span>
          {icon}
        </div>
        <div className="mt-2 font-mono text-[26px] font-semibold leading-tight tracking-tight text-rf-text tabular-nums">
          {value}
        </div>
        <div className="mt-1.5 text-[11px] text-rf-muted">{sub}</div>
      </CardContent>
    </Card>
  );
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-rf-border text-xs text-rf-muted">
      {text}
    </div>
  );
}
