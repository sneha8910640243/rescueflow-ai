"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  MessageSquarePlus,
  ArrowUpRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  RotateCcw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatInr, formatRelativeTime } from "@/lib/utils";

interface QueueItem {
  id: string;
  awb: string;
  brand: string;
  reason_code: string;
  attempt_no: number;
  cod_amount: number;
  customer_name: string | null;
  preferred_lang: string | null;
  address_city: string | null;
  address_pincode: string | null;
  tms_status: string;
  opted_out: boolean;
  conversation_id: string | null;
  conversation_state: string | null;
  conversation_outcome: string | null;
  conversation_language: string | null;
  human_takeover: boolean | null;
  in_flight_action_id: string | null;
  last_message_at: string | null;
  attempted_at: string | null;
}

type SortKey = "updated" | "cod_amount" | "awb" | "attempt_no";

function stateBadgeVariant(state: string | null, optedOut: boolean) {
  if (optedOut || state === "OPTED_OUT") return "rose" as const;
  if (state === "HUMAN_TAKEOVER") return "amber" as const;
  if (state === "RESOLVED") return "emerald" as const;
  if (state === "ACTION_FAILED") return "rose" as const;
  if (state === "AWAITING_CONFIRMATION") return "blue" as const;
  return "default" as const;
}

const PAGE_SIZE = 15;

function QueueInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [reasons, setReasons] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);

  const [awb, setAwb] = useState(searchParams.get("awb") || "");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");
  const [language, setLanguage] = useState("");
  const [brand, setBrand] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const paramAwb = searchParams.get("awb");
    if (paramAwb !== null && paramAwb !== awb) {
      setAwb(paramAwb);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: "250" });
    if (awb.trim()) qs.set("awb", awb.trim());
    if (reason) qs.set("reason", reason);
    if (status) qs.set("status", status);
    if (language) qs.set("language", language);
    if (brand) qs.set("brand", brand);
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);

    try {
      const res = await fetch(`/api/ndr?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
        setBrands(data.facets?.brands || []);
        setReasons(data.facets?.reasons || []);
        setPage(1);
      } else {
        toast.error("Failed to fetch NDR queue");
      }
    } catch {
      toast.error("Network error loading queue");
    } finally {
      setLoading(false);
    }
  }, [awb, reason, status, language, brand, fromDate, toDate]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  const sortedItems = useMemo(() => {
    const copy = [...items];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "cod_amount") cmp = a.cod_amount - b.cod_amount;
      else if (sortKey === "attempt_no") cmp = a.attempt_no - b.attempt_no;
      else if (sortKey === "awb") cmp = a.awb.localeCompare(b.awb);
      else {
        const ta = new Date(a.last_message_at || a.attempted_at || 0).getTime();
        const tb = new Date(b.last_message_at || b.attempted_at || 0).getTime();
        cmp = ta - tb;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [items, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / PAGE_SIZE));
  const pagedItems = sortedItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const resetFilters = () => {
    setAwb("");
    setReason("");
    setStatus("");
    setLanguage("");
    setBrand("");
    setFromDate("");
    setToDate("");
  };

  const openOrStart = async (item: QueueItem) => {
    if (item.conversation_id) {
      router.push(`/conversations/${item.conversation_id}`);
      return;
    }
    setStartingId(item.id);
    try {
      const res = await fetch("/api/conversations/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ndr_case_id: item.id }),
      });
      if (res.ok) {
        const data = await res.json();
        toast.success(`Opened outreach for ${item.awb}`);
        router.push(`/conversations/${data.conversation_id}`);
      } else {
        toast.error("Could not initiate conversation");
      }
    } finally {
      setStartingId(null);
    }
  };

  const hasFilters = Boolean(awb || reason || status || language || brand || fromDate || toDate);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-accent">
              Shipment Operations
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-rf-text sm:text-[28px]">
              NDR Management Queue
            </h1>
            <p className="mt-1 text-sm text-rf-muted">
              Search, filter, sort, and open any failed delivery into the 3-panel AI command centre.
            </p>
          </div>
          <Badge variant="default" className="self-start sm:self-auto">
            {items.length} shipment{items.length === 1 ? "" : "s"}
          </Badge>
        </div>

        {/* Filter bar */}
        <Card>
          <CardContent className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-rf-muted">
                <Filter className="h-3.5 w-3.5" />
                Filters
              </div>
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-rf-accent hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-rf-muted" />
                <input
                  value={awb}
                  onChange={(e) => setAwb(e.target.value)}
                  placeholder="Search AWB…"
                  aria-label="Filter by AWB"
                  className="h-9 w-full rounded-lg border border-rf-border bg-rf-elevated pl-9 pr-3 font-mono text-xs text-rf-text placeholder:font-sans placeholder:text-rf-muted focus:border-rf-accent focus:outline-none"
                />
              </div>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-label="Filter by failure reason"
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
              >
                <option value="">All reasons</option>
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                aria-label="Filter by status"
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
              >
                <option value="">All states</option>
                <option value="UNCONTACTED">Uncontacted</option>
                <option value="AWAITING_RESPONSE">Awaiting Reply</option>
                <option value="COLLECTING_DETAILS">Collecting Details</option>
                <option value="AWAITING_CONFIRMATION">Awaiting Confirm</option>
                <option value="RESOLVED">Resolved</option>
                <option value="HUMAN_TAKEOVER">Human Takeover</option>
                <option value="OPTED_OUT">Opted Out</option>
                <option value="CLOSED">Closed</option>
                <option value="ACTION_FAILED">Action Failed</option>
              </select>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Filter by language"
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
              >
                <option value="">All languages</option>
                <option value="en">English</option>
                <option value="hi">Hindi (Devanagari)</option>
                <option value="hinglish">Hinglish</option>
                <option value="ta">Tamil (Native)</option>
              </select>
              <select
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                aria-label="Filter by brand"
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
              >
                <option value="">All brands</option>
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
                title="From date"
                aria-label="From date"
              />
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 w-full min-w-0 rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
                title="To date"
                aria-label="To date"
              />
            </div>
          </CardContent>
        </Card>

        {/* Data Table */}
        <Card className="overflow-hidden">
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-rf-border bg-rf-elevated/95 text-[10px] font-semibold uppercase tracking-[0.06em] text-rf-muted backdrop-blur">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort("awb")}
                      className="inline-flex items-center gap-1 hover:text-rf-text"
                    >
                      AWB & Brand
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Reason Code</th>
                  <th className="px-4 py-3">City / Pin</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort("cod_amount")}
                      className="inline-flex items-center gap-1 hover:text-rf-text"
                    >
                      COD
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Lang</th>
                  <th className="px-4 py-3">State & TMS</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort("updated")}
                      className="inline-flex items-center gap-1 hover:text-rf-text"
                    >
                      Updated
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rf-border">
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={8} className="px-4 py-3">
                        <div className="rf-skeleton h-8 rounded-md" />
                      </td>
                    </tr>
                  ))
                ) : pagedItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-14 text-center text-xs text-rf-muted"
                    >
                      No NDR shipments match your active filters.
                    </td>
                  </tr>
                ) : (
                  pagedItems.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => openOrStart(item)}
                      className="cursor-pointer transition-colors hover:bg-rf-elevated/80"
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-rf-text">
                          {item.awb}
                        </div>
                        <div className="whitespace-nowrap text-[11px] text-rf-muted">
                          {item.brand} · Att #{item.attempt_no}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-rf-muted">
                        {item.reason_code}
                      </td>
                      <td className="px-4 py-3 text-xs text-rf-text">
                        <div>{item.address_city || "—"}</div>
                        <div className="font-mono text-[11px] text-rf-muted">
                          {item.address_pincode || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-rf-text tabular-nums">
                        {formatInr(item.cod_amount)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="default">
                          {(
                            item.conversation_language ||
                            item.preferred_lang ||
                            "en"
                          ).toUpperCase()}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            dot
                            variant={stateBadgeVariant(
                              item.conversation_state,
                              item.opted_out
                            )}
                          >
                            {item.conversation_state || "UNCONTACTED"}
                          </Badge>
                          {item.tms_status !== "NDR" && (
                            <Badge variant="accent">{item.tms_status}</Badge>
                          )}
                          {item.in_flight_action_id && (
                            <Badge variant="amber">IN-FLIGHT</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-rf-muted">
                        {formatRelativeTime(
                          item.last_message_at || item.attempted_at
                        )}
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant={item.conversation_id ? "outline" : "default"}
                          disabled={startingId === item.id}
                          onClick={() => openOrStart(item)}
                        >
                          {item.conversation_id ? (
                            <>
                              Open
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            <>
                              <MessageSquarePlus className="h-3.5 w-3.5" />
                              {startingId === item.id ? "Starting…" : "Rescue"}
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {!loading && sortedItems.length > 0 && (
            <div className="flex items-center justify-between border-t border-rf-border bg-rf-elevated/60 px-4 py-2.5 text-xs text-rf-muted">
              <div>
                Showing{" "}
                <span className="font-mono text-rf-text">
                  {(page - 1) * PAGE_SIZE + 1}–
                  {Math.min(page * PAGE_SIZE, sortedItems.length)}
                </span>{" "}
                of{" "}
                <span className="font-mono text-rf-text">
                  {sortedItems.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <span className="px-2 font-mono text-[11px] text-rf-text">
                  {page} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}

export default function QueuePage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="rf-skeleton h-96 rounded-xl border border-rf-border" />
        </AppShell>
      }
    >
      <QueueInner />
    </Suspense>
  );
}
