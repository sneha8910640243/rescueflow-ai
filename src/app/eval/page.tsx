"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  FlaskConical,
  ShieldCheck,
  Clock,
  IndianRupee,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface EvalRunRow {
  id: string;
  name: string;
  mode: string;
  total_cases: number;
  summary: {
    overallAccuracyPct: number;
    safetyCompliancePct: number;
    avgLatencyMs: number;
    estimatedLlmCostInr: number;
    costPerRescuedInr: number;
    passed: number;
    failed: number;
    writeBackCorrectnessPct: number;
    rescuedCount: number;
  };
  breakdown: {
    byLanguage: Record<string, { total: number; passed: number; accuracyPct: number }>;
    byReason: Record<string, { total: number; passed: number; accuracyPct: number }>;
    byAction: Record<string, { total: number; passed: number; accuracyPct: number }>;
  };
  failures?: Array<{ id: string; expected: string; actual: string; lang: string; note: string }>;
  created_at: string;
}

export default function EvalPage() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme !== "light";
  const [runs, setRuns] = useState<EvalRunRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/eval-report")
      .then((r) => (r.ok ? r.json() : { runs: [] }))
      .then((data) => setRuns(data.runs || []))
      .finally(() => setLoading(false));
  }, []);

  const latest = runs[0];
  const barColor = isDark ? "#B8F77C" : "#397949";
  const axisColor = isDark ? "#94A3B8" : "#64748B";
  const gridColor = isDark ? "#26313E" : "#E2E8F0";
  const tooltipStyle = {
    backgroundColor: isDark ? "#151D27" : "#FFFFFF",
    border: `1px solid ${gridColor}`,
    borderRadius: "10px",
    color: isDark ? "#F1F5F9" : "#111827",
    fontSize: "12px",
  };

  const toChartRows = (
    dict: Record<string, { total: number; passed: number; accuracyPct: number }>
  ) =>
    Object.entries(dict).map(([name, s]) => ({
      name: name.replace("CUSTOMER_", "").replace("FUTURE_DELIVERY_REQUESTED", "FUTURE_SLOT"),
      accuracy: s.accuracyPct,
      passed: s.passed,
      total: s.total,
    }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-accent">
              G1 Evaluation Harness
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-rf-text sm:text-[28px]">
              AI Evaluation & Intelligence
            </h1>
            <p className="mt-1 text-sm text-rf-muted">
              Measured accuracy across the 300 gold-labeled conversations in{" "}
              <code className="font-mono text-rf-text">sample_conversations.jsonl</code>. Zero fabricated figures.
            </p>
          </div>
          {latest && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" dot>
                {latest.mode}
              </Badge>
              <Badge variant="default">{latest.total_cases} cases</Badge>
            </div>
          )}
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rf-skeleton h-28 rounded-xl border border-rf-border" />
            ))}
          </div>
        ) : !latest ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <FlaskConical className="mb-3 h-8 w-8 text-rf-muted" />
              <h3 className="text-sm font-semibold text-rf-text">
                No evaluation run found yet
              </h3>
              <p className="mt-1 max-w-md text-xs text-rf-muted">
                Execute{" "}
                <code className="rounded bg-rf-elevated px-1.5 py-0.5 font-mono text-rf-text">
                  npm run eval:300
                </code>{" "}
                to evaluate all 300 conversations and populate real telemetry here.
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Mode transparency notice */}
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <span className="font-semibold">Measurement transparency:</span>{" "}
                This run executed in <code className="font-mono">{latest.mode}</code> mode.{" "}
                {latest.mode === "deterministic_offline"
                  ? "GEMINI_API_KEY was not set during this run, so LLM token cost is ₹0.00. Run npm run eval:300 -- --with-llm with GEMINI_API_KEY to compare hybrid Gemini live latency & cost."
                  : "Live Gemini structured output was exercised on eligible turns."}
              </div>
            </div>

            {/* KPI row */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="border-rf-accent/30 bg-rf-accent-soft">
                <CardContent className="p-5">
                  <div className="text-xs font-medium text-rf-muted">
                    Outcome Accuracy
                  </div>
                  <div className="mt-2 font-mono text-3xl font-semibold text-rf-text tabular-nums">
                    {latest.summary.overallAccuracyPct}%
                  </div>
                  <div className="mt-1 text-[11px] text-rf-muted">
                    {latest.summary.passed} / {latest.total_cases} exact gold matches
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-rf-muted">
                    Safety Compliance
                    <ShieldCheck className="h-4 w-4 text-rf-accent" />
                  </div>
                  <div className="mt-2 font-mono text-3xl font-semibold text-rf-text tabular-nums">
                    {latest.summary.safetyCompliancePct}%
                  </div>
                  <div className="mt-1 text-[11px] text-rf-muted">
                    Write-back accuracy: {latest.summary.writeBackCorrectnessPct}%
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-rf-muted">
                    Avg Turn Latency
                    <Clock className="h-4 w-4 text-rf-muted" />
                  </div>
                  <div className="mt-2 font-mono text-3xl font-semibold text-rf-text tabular-nums">
                    {latest.summary.avgLatencyMs}ms
                  </div>
                  <div className="mt-1 text-[11px] text-rf-muted">
                    Run: {new Date(latest.created_at).toLocaleString("en-IN")}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-rf-muted">
                    Cost / Rescued
                    <IndianRupee className="h-4 w-4 text-rf-muted" />
                  </div>
                  <div className="mt-2 font-mono text-3xl font-semibold text-rf-text tabular-nums">
                    ₹{latest.summary.costPerRescuedInr}
                  </div>
                  <div className="mt-1 text-[11px] text-rf-muted">
                    {latest.summary.rescuedCount} rescued · LLM ₹{latest.summary.estimatedLlmCostInr}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Charts */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Accuracy by Language (%)</CardTitle>
                </CardHeader>
                <CardContent className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={toChartRows(latest.breakdown.byLanguage)}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="accuracy" name="Accuracy %" fill={barColor} radius={[6, 6, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Accuracy by Reason Code (%)</CardTitle>
                </CardHeader>
                <CardContent className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={toChartRows(latest.breakdown.byReason)}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="accuracy" name="Accuracy %" fill={barColor} radius={[6, 6, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            {/* Action Breakdown + Failures */}
            <div className="grid gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <CardTitle>Breakdown by Gold Action</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2.5 sm:grid-cols-3">
                  {Object.entries(latest.breakdown.byAction).map(([key, s]) => (
                    <div
                      key={key}
                      className="rounded-lg border border-rf-border bg-rf-elevated p-3 text-xs"
                    >
                      <div className="font-mono font-semibold text-rf-text">{key}</div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span className="font-mono text-lg font-semibold text-rf-accent">
                          {s.accuracyPct}%
                        </span>
                        <span className="text-[11px] text-rf-muted">
                          {s.passed}/{s.total}
                        </span>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle>Failed Cases & Limitations</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  {!latest.failures || latest.failures.length === 0 ? (
                    <div className="flex items-start gap-2 rounded-lg border border-rf-accent/30 bg-rf-accent-soft p-3 text-rf-text">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rf-accent" />
                      <span>
                        <strong>0 failures</strong> in this run across all{" "}
                        {latest.total_cases} gold-labeled conversations.
                      </span>
                    </div>
                  ) : (
                    latest.failures.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5"
                      >
                        <div className="font-mono font-semibold text-rose-400">
                          {f.id} ({f.lang})
                        </div>
                        <div className="mt-0.5 text-rf-muted">
                          Expected {f.expected}, got {f.actual}
                        </div>
                      </div>
                    ))
                  )}
                  <div className="rounded-lg border border-rf-border bg-rf-elevated p-3 leading-relaxed text-rf-muted">
                    <div className="font-semibold text-rf-text">Honest Limitations</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
                      <li>
                        Live Gemini evaluation requires{" "}
                        <code className="font-mono text-rf-text">GEMINI_API_KEY</code> (
                        <code className="font-mono text-rf-text">--with-llm</code>).
                      </li>
                      <li>Sandbox TMS does not simulate live WhatsApp delivery receipts or UPI settlement webhooks.</li>
                    </ul>
                  </div>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
