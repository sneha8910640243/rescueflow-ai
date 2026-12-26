"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Send,
  Hand,
  Bot,
  ShieldCheck,
  Clock,
  AlertTriangle,
  Lock,
  CheckCheck,
  CheckCircle2,
  MapPin,
  Search,
  Inbox,
  MessageSquare,
  Info,
  Loader2,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, formatInr, formatRelativeTime } from "@/lib/utils";

interface WorkspacePayload {
  conversation: {
    id: string;
    awb: string;
    state: string;
    outcome: string | null;
    language: string;
    human_takeover: boolean;
    takeover_by: string | null;
    opted_out: boolean;
    in_flight_action_id: string | null;
    reminder_sent_at: string | null;
    llm_cost_inr: number;
    safety_flags: string[];
    collected_details?: Record<string, unknown>;
    pending_action?: { type: string; summary: string; payload: Record<string, unknown> } | null;
  };
  ndrCase: {
    awb: string;
    brand: string;
    reason_code: string;
    courier_remark: string | null;
    attempt_no: number;
    cod_amount: number;
    payment_mode: string;
    payment_link: string | null;
    customer_name: string | null;
    address_line1: string | null;
    address_landmark: string | null;
    address_city: string | null;
    address_pincode: string | null;
    tms_status: string;
    next_attempt: { date: string; slot: string } | null;
    opted_out: boolean;
  };
  messages: Array<{
    id: string;
    direction: string;
    sender: string;
    text: string;
    masked_text: string | null;
    language: string | null;
    intent: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
  timeline: Array<{
    id: string;
    event_type: string;
    actor: string;
    summary: string;
    occurred_at: string;
  }>;
  actions: Array<{
    id: string;
    action_type: string;
    idempotency_key: string;
    status: string;
    http_status: number | null;
    attempt_count: number;
    reconciled: boolean;
    error_message: string | null;
    created_at: string;
  }>;
}

interface InboxItem {
  id: string;
  awb: string;
  brand: string;
  reason_code: string;
  cod_amount: number;
  conversation_id: string | null;
  conversation_state: string | null;
  conversation_language: string | null;
  opted_out: boolean;
  human_takeover: boolean | null;
  last_message_at: string | null;
  attempted_at: string | null;
}

const QUICK_SIM_MESSAGES = [
  "Kal subah delivery kar do",
  "Deliver tomorrow in the evening please",
  "हाँ चाहिए, परसों शाम में आ जाइए।",
  "ஆம் வேண்டும். நாளை மாலை வாருங்கள்.",
  "Yes, correct",
  "Haan sahi hai",
  "Discount do toh le lunga",
  "STOP",
];

function humanStateMeta(
  conv: WorkspacePayload["conversation"],
  sending: boolean
): { label: string; variant: "accent" | "emerald" | "amber" | "rose" | "blue" | "default"; spinning?: boolean } {
  if (sending) return { label: "Processing / updating TMS…", variant: "blue", spinning: true };
  if (conv.opted_out || conv.state === "OPTED_OUT") return { label: "Opted out (STOP)", variant: "rose" };
  if (conv.human_takeover || conv.state === "HUMAN_TAKEOVER") return { label: "Human takeover active", variant: "amber" };
  if (conv.state === "EXECUTING_ACTION" || conv.in_flight_action_id) return { label: "Updating TMS", variant: "amber", spinning: true };
  if (conv.state === "RESOLVED") return { label: "Recovery scheduled (verified)", variant: "accent" };
  if (conv.state === "AWAITING_CONFIRMATION") return { label: "Awaiting confirmation", variant: "blue" };
  if (conv.state === "COLLECTING_DETAILS") return { label: "Collecting details / validating pincode", variant: "blue" };
  if (conv.state === "ACTION_FAILED") return { label: "Action failed — needs review", variant: "rose" };
  if (conv.state === "CLOSED") return { label: "Closed politely (no RTO)", variant: "default" };
  return { label: "Awaiting customer response", variant: "default" };
}

export default function ConversationWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [data, setData] = useState<WorkspacePayload | null>(null);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [inboxSearch, setInboxSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingTakeover, setTogglingTakeover] = useState(false);
  const [showMasked, setShowMasked] = useState(false);
  const [mode, setMode] = useState<"customer" | "operator">("customer");
  const [mobileTab, setMobileTab] = useState<"inbox" | "chat" | "details">("chat");

  const loadInbox = useCallback(async () => {
    try {
      const res = await fetch("/api/ndr?limit=40");
      if (res.ok) {
        const json = await res.json();
        setInbox(json.items || []);
      }
    } catch {
      // non-blocking
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!id) return;
    try {
      const res = await fetch(`/api/conversations/${id}`);
      if (!res.ok) throw new Error("Conversation not found");
      const json: WorkspacePayload = await res.json();
      setData(json);
      if (json.conversation.human_takeover) setMode("operator");
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadWorkspace();
    loadInbox();
  }, [loadWorkspace, loadInbox]);

  const filteredInbox = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    if (!q) return inbox;
    return inbox.filter(
      (x) =>
        x.awb.toLowerCase().includes(q) ||
        x.brand.toLowerCase().includes(q) ||
        x.reason_code.toLowerCase().includes(q)
    );
  }, [inbox, inboxSearch]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || !id) return;
    setSending(true);
    try {
      const endpoint =
        mode === "operator"
          ? `/api/conversations/${id}/operator-reply`
          : `/api/conversations/${id}/messages`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Failed to send message");
      } else {
        setInput("");
        const payload = await res.json().catch(() => null);
        if (payload?.actionResult?.ok) {
          toast.success(
            `TMS ${payload.actionResult.actionType} verified (${payload.actionResult.idempotencyKey.slice(0, 14)}…)`
          );
        } else if (payload?.optedOut) {
          toast.warning("STOP enforced — customer opted out");
        }
        await Promise.all([loadWorkspace(), loadInbox()]);
      }
    } finally {
      setSending(false);
    }
  };

  const toggleTakeover = async (enable: boolean) => {
    if (!id) return;
    setTogglingTakeover(true);
    try {
      const res = await fetch(`/api/conversations/${id}/takeover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: enable }),
      });
      if (res.ok) {
        setMode(enable ? "operator" : "customer");
        toast.success(
          enable ? "Human takeover enabled — AI muted" : "AI automation resumed"
        );
        await Promise.all([loadWorkspace(), loadInbox()]);
      } else {
        toast.error("Could not update takeover state");
      }
    } finally {
      setTogglingTakeover(false);
    }
  };

  const openInboxItem = async (item: InboxItem) => {
    if (item.conversation_id) {
      setMobileTab("chat");
      router.push(`/conversations/${item.conversation_id}`);
      return;
    }
    const res = await fetch("/api/conversations/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ndr_case_id: item.id }),
    });
    if (res.ok) {
      const json = await res.json();
      setMobileTab("chat");
      router.push(`/conversations/${json.conversation_id}`);
    }
  };

  const stateMeta = data ? humanStateMeta(data.conversation, sending) : null;

  return (
    <AppShell fullBleed>
      <div className="flex h-[calc(100vh-56px)] flex-col overflow-hidden bg-rf-bg">
        {/* Mobile/Tablet Panel Tabs */}
        <div className="flex border-b border-rf-border bg-rf-surface px-2 py-1.5 lg:hidden">
          {[
            { id: "inbox" as const, label: "Inbox", icon: Inbox },
            { id: "chat" as const, label: "Chat", icon: MessageSquare },
            { id: "details" as const, label: "Intelligence", icon: Info },
          ].map(({ id: tabId, label, icon: Icon }) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setMobileTab(tabId)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition",
                mobileTab === tabId
                  ? "bg-rf-accent-soft text-rf-accent"
                  : "text-rf-muted"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* 3-Panel Desktop Grid */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)_356px]">
          {/* ==========================================================
              LEFT PANEL: Shipment & Conversation Inbox
              ========================================================== */}
          <aside
            className={cn(
              "flex min-h-0 flex-col border-r border-rf-border bg-rf-surface",
              mobileTab !== "inbox" && "hidden lg:flex"
            )}
          >
            <div className="border-b border-rf-border p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                  Inbox ({filteredInbox.length})
                </span>
                <Link
                  href="/queue"
                  className="text-[11px] font-medium text-rf-accent hover:underline"
                >
                  Full queue
                </Link>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-rf-muted" />
                <input
                  value={inboxSearch}
                  onChange={(e) => setInboxSearch(e.target.value)}
                  placeholder="Filter AWB or brand…"
                  className="h-8 w-full rounded-lg border border-rf-border bg-rf-elevated pl-8 pr-2.5 text-xs text-rf-text placeholder:text-rf-muted focus:border-rf-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 divide-y divide-rf-border overflow-y-auto">
              {filteredInbox.length === 0 ? (
                <div className="p-6 text-center text-xs text-rf-muted">
                  No matching conversations.
                </div>
              ) : (
                filteredInbox.map((item) => {
                  const isActive = item.conversation_id === id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openInboxItem(item)}
                      className={cn(
                        "w-full px-3.5 py-3 text-left transition-colors hover:bg-rf-elevated/80",
                        isActive && "bg-rf-accent-soft border-l-2 border-l-rf-accent"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-rf-text">
                          {item.awb}
                        </span>
                        <span className="shrink-0 text-[10px] text-rf-muted">
                          {formatRelativeTime(item.last_message_at || item.attempted_at)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] text-rf-muted">
                          {item.brand} · {formatInr(item.cod_amount)}
                        </span>
                        <span
                          className={cn(
                            "h-2 w-2 shrink-0 rounded-full",
                            item.opted_out || item.conversation_state === "OPTED_OUT"
                              ? "bg-rf-danger"
                              : item.conversation_state === "RESOLVED"
                              ? "bg-rf-accent"
                              : item.human_takeover || item.conversation_state === "HUMAN_TAKEOVER"
                              ? "bg-rf-warning"
                              : "bg-rf-info"
                          )}
                          title={item.conversation_state || "UNCONTACTED"}
                        />
                      </div>
                      <div className="mt-1 truncate font-mono text-[10px] text-rf-muted">
                        {item.conversation_state || "UNCONTACTED"} · {(item.conversation_language || "en").toUpperCase()}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* ==========================================================
              CENTRE PANEL: Multilingual Conversation Command Area
              ========================================================== */}
          <section
            className={cn(
              "flex min-h-0 flex-col bg-[var(--rf-chat-bg)]",
              mobileTab !== "chat" && "hidden lg:flex"
            )}
          >
            {loading && !data ? (
              <div className="flex flex-1 items-center justify-center text-xs text-rf-muted">
                Loading conversation…
              </div>
            ) : error && !data ? (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-rose-400">
                {error}
              </div>
            ) : data ? (
              <>
                {/* Conversation Top Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rf-border bg-rf-surface px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rf-accent-soft font-mono text-xs font-semibold text-rf-accent">
                      {(data.ndrCase.customer_name || "CU").slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-rf-text">
                          {data.ndrCase.customer_name || "Customer"}
                        </span>
                        <span className="hidden font-mono text-[11px] text-rf-muted sm:inline">
                          {data.ndrCase.awb}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {stateMeta && (
                          <Badge variant={stateMeta.variant} dot={!stateMeta.spinning}>
                            {stateMeta.spinning && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            {stateMeta.label}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowMasked((v) => !v)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition",
                        showMasked
                          ? "border-rf-accent/40 bg-rf-accent-soft text-rf-accent"
                          : "border-rf-border bg-rf-elevated text-rf-muted hover:text-rf-text"
                      )}
                      title="Toggle PII-masked text sent to Gemini"
                    >
                      <Lock className="h-3 w-3" />
                      <span className="hidden sm:inline">PII Mask</span>
                    </button>

                    <div className="flex rounded-lg border border-rf-border bg-rf-elevated p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setMode("customer")}
                        className={cn(
                          "rounded-md px-2 py-1 font-medium transition",
                          mode === "customer"
                            ? "bg-rf-accent text-rf-accent-fg"
                            : "text-rf-muted hover:text-rf-text"
                        )}
                      >
                        Customer Sim
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode("operator")}
                        className={cn(
                          "rounded-md px-2 py-1 font-medium transition",
                          mode === "operator"
                            ? "bg-amber-500 text-slate-950"
                            : "text-rf-muted hover:text-rf-text"
                        )}
                      >
                        Ops Reply
                      </button>
                    </div>
                  </div>
                </div>

                {/* In-flight action alert banner */}
                {data.conversation.in_flight_action_id && (
                  <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      In-flight TMS action{" "}
                      <code className="font-mono">{data.conversation.in_flight_action_id}</code>{" "}
                      — reconciling safely with original idempotency key.
                    </span>
                  </div>
                )}

                {/* Messages stream */}
                <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6">
                  {data.messages.map((m) => {
                    const isInbound = m.direction === "inbound";
                    const isOperator = m.sender === "operator";
                    return (
                      <motion.div
                        key={m.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18 }}
                        className={`flex ${isInbound ? "justify-start" : "justify-end"}`}
                      >
                        <div
                          className={cn(
                            "max-w-[82%] rounded-2xl px-4 py-2.5 text-[13.5px] shadow-sm",
                            isInbound
                              ? "border border-rf-border bg-[var(--rf-bubble-in)] text-rf-text"
                              : isOperator
                              ? "border border-amber-500/40 bg-amber-500/15 text-rf-text"
                              : "bg-[var(--rf-bubble-ai)] text-[var(--rf-bubble-ai-text)]"
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-70">
                            <span className="font-semibold uppercase tracking-wide">
                              {isInbound
                                ? "Customer"
                                : isOperator
                                ? "Human Ops"
                                : "RescueFlow AI"}
                            </span>
                            {m.intent && (
                              <span className="rounded bg-black/15 px-1.5 py-0.5 font-mono">
                                {m.intent}
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">
                            {m.text}
                          </p>
                          {showMasked && isInbound && m.masked_text && (
                            <div className="mt-2 rounded-lg border border-rf-border bg-rf-bg/70 px-2.5 py-1.5 font-mono text-[10px] text-rf-accent">
                              LLM payload: {m.masked_text}
                            </div>
                          )}
                          <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] opacity-60">
                            <span>
                              {new Date(m.created_at).toLocaleTimeString("en-IN", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            {!isInbound && <CheckCheck className="h-3 w-3" />}
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Quick simulation chips */}
                {mode === "customer" && !data.conversation.opted_out && (
                  <div className="flex gap-1.5 overflow-x-auto border-t border-rf-border bg-rf-surface px-3 py-2">
                    {QUICK_SIM_MESSAGES.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={sending}
                        onClick={() => sendMessage(chip)}
                        className="shrink-0 rounded-full border border-rf-border bg-rf-elevated px-2.5 py-1 text-[11px] text-rf-muted transition-colors hover:border-rf-accent/50 hover:text-rf-accent"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}

                {/* Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendMessage();
                  }}
                  className="flex items-center gap-2 border-t border-rf-border bg-rf-surface p-3"
                >
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={
                      sending ||
                      (mode === "operator" && data.conversation.opted_out)
                    }
                    placeholder={
                      data.conversation.opted_out && mode === "operator"
                        ? "Customer opted out (STOP) — messaging blocked"
                        : mode === "operator"
                        ? "Send manual operator reply…"
                        : "Simulate customer reply (EN / HI / Hinglish / TA)…"
                    }
                    className="h-10 flex-1 rounded-lg border border-rf-border bg-rf-elevated px-3 text-sm text-rf-text placeholder:text-rf-muted focus:border-rf-accent focus:outline-none"
                  />
                  <Button type="submit" disabled={sending || !input.trim()}>
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Send</span>
                  </Button>
                </form>
              </>
            ) : null}
          </section>

          {/* ==========================================================
              RIGHT PANEL: Shipment Intelligence, Timeline & Controls
              ========================================================== */}
          <aside
            className={cn(
              "flex min-h-0 flex-col divide-y divide-rf-border overflow-y-auto border-l border-rf-border bg-rf-surface",
              mobileTab !== "details" && "hidden lg:flex"
            )}
          >
            {data && (
              <>
                {/* Human Takeover Control Card */}
                <div className="p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                      Automation Control
                    </span>
                    <Badge
                      variant={data.conversation.human_takeover ? "amber" : "accent"}
                      dot
                    >
                      {data.conversation.human_takeover ? "Manual" : "AI Active"}
                    </Badge>
                  </div>
                  {data.conversation.human_takeover ? (
                    <Button
                      size="sm"
                      className="w-full"
                      onClick={() => toggleTakeover(false)}
                      disabled={togglingTakeover}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      Resume AI Automation
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => toggleTakeover(true)}
                      disabled={togglingTakeover}
                    >
                      <Hand className="h-3.5 w-3.5" />
                      Take Over Conversation
                    </Button>
                  )}
                  <p className="mt-2 text-[11px] leading-relaxed text-rf-muted">
                    When takeover is enabled, RescueFlow mutes automatic replies and blocks new TMS writes immediately.
                  </p>
                </div>

                {/* Shipment Intelligence */}
                <div className="space-y-2.5 p-4 text-xs">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                    <MapPin className="h-3 w-3 text-rf-accent" />
                    Shipment Intelligence
                  </div>
                  <DetailRow label="AWB" value={data.ndrCase.awb} mono />
                  <DetailRow label="Brand" value={`${data.ndrCase.brand} · Att #${data.ndrCase.attempt_no}`} />
                  <DetailRow label="Reason" value={data.ndrCase.reason_code} mono />
                  <DetailRow label="COD" value={`${formatInr(data.ndrCase.cod_amount)} (${data.ndrCase.payment_mode})`} mono />
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-rf-muted">TMS Status</span>
                    <Badge variant={data.ndrCase.tms_status === "NDR" ? "default" : "accent"}>
                      {data.ndrCase.tms_status}
                    </Badge>
                  </div>
                  <div className="flex items-start justify-between gap-3 pt-0.5">
                    <span className="shrink-0 text-rf-muted">Address</span>
                    <span className="text-right text-rf-text">
                      {data.ndrCase.address_line1 || "—"}
                      {data.ndrCase.address_landmark ? `, near ${data.ndrCase.address_landmark}` : ""}
                      {data.ndrCase.address_city ? `, ${data.ndrCase.address_city}` : ""}
                      {data.ndrCase.address_pincode ? ` - ${data.ndrCase.address_pincode}` : ""}
                    </span>
                  </div>
                  {data.ndrCase.next_attempt && (
                    <DetailRow
                      label="Next Attempt"
                      value={`${data.ndrCase.next_attempt.date} (${data.ndrCase.next_attempt.slot})`}
                      mono
                      accent
                    />
                  )}
                  <DetailRow
                    label="LLM Cost"
                    value={`₹${Number(data.conversation.llm_cost_inr || 0).toFixed(4)}`}
                    mono
                  />
                  {data.conversation.safety_flags?.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {data.conversation.safety_flags.map((f) => (
                        <Badge key={f} variant="amber">
                          {f}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {/* Idempotent TMS Actions */}
                <div className="space-y-2.5 p-4">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                    <ShieldCheck className="h-3 w-3 text-rf-accent" />
                    Idempotent TMS Actions ({data.actions.length})
                  </div>
                  {data.actions.length === 0 ? (
                    <p className="text-xs text-rf-muted">
                      No writes executed yet. Confirmation required before mutating TMS.
                    </p>
                  ) : (
                    data.actions.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg border border-rf-border bg-rf-elevated p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-rf-text">
                            {a.action_type}
                          </span>
                          <Badge
                            variant={
                              a.status === "SUCCEEDED"
                                ? "accent"
                                : a.status === "AMBIGUOUS"
                                ? "amber"
                                : "rose"
                            }
                          >
                            {a.status}
                            {a.reconciled ? " · reconciled" : ""}
                          </Badge>
                        </div>
                        <div className="mt-1 truncate font-mono text-[10px] text-rf-muted">
                          key: {a.idempotency_key}
                        </div>
                        <div className="mt-0.5 text-[10px] text-rf-muted">
                          Attempts: {a.attempt_count} · HTTP: {a.http_status ?? "—"}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Timeline */}
                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                    <Clock className="h-3 w-3" />
                    Event Timeline
                  </div>
                  {data.timeline.length === 0 ? (
                    <p className="text-xs text-rf-muted">No events recorded yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.timeline.map((evt) => (
                        <div key={evt.id} className="flex gap-2.5 text-xs">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rf-accent" />
                          <div className="min-w-0">
                            <div className="leading-snug text-rf-text">
                              {evt.summary}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-rf-muted">
                              {evt.actor.toUpperCase()} · {evt.event_type}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </AppShell>
  );
}

function DetailRow({
  label,
  value,
  mono,
  accent,
}: {
  label: string;
  value: string;
  mono?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-rf-muted">{label}</span>
      <span
        className={cn(
          "truncate text-right",
          mono && "font-mono text-[11px]",
          accent ? "font-semibold text-rf-accent" : "text-rf-text"
        )}
      >
        {value}
      </span>
    </div>
  );
}
