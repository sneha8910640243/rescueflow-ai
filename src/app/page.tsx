"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  RefreshCcw,
  Lock,
  Languages,
  Hand,
  MapPin,
  Gauge,
  Bell,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RouteHeroVisual } from "@/components/landing/route-hero-visual";
import { MultilingualDemo } from "@/components/landing/multilingual-demo";

const WORKFLOW_RAIL = [
  {
    step: "01",
    title: "Failed delivery",
    desc: "Polls paginated TMS NDR feed (50/page) with durable cursor + webhook fallback.",
  },
  {
    step: "02",
    title: "AI conversation",
    desc: "Masks PII first, replies in EN, Hinglish, Devanagari Hindi, or native Tamil.",
  },
  {
    step: "03",
    title: "Customer confirmation",
    desc: "Validates IST dates, slots, and live pincode serviceability before consent.",
  },
  {
    step: "04",
    title: "TMS update",
    desc: "Executes idempotent write with stable key and lost-response timeline reconciliation.",
  },
  {
    step: "05",
    title: "Recovery",
    desc: "Manifest updated for next run, with scheduled vs. confirmed delivery strictly separated.",
  },
];

const CAPABILITIES = [
  {
    icon: RefreshCcw,
    title: "Lost-Response Reconciliation",
    desc: "Persists every logical action and Idempotency-Key before calling TMS. If an HTTP response drops, timeline checks confirm whether it landed — zero double-bookings.",
  },
  {
    icon: Lock,
    title: "Reversible PII Masking",
    desc: "Names, phones, emails, AWBs, addresses, and pincodes are replaced with local placeholders before Gemini sees text, satisfying Legal's zero-PII AI log mandate.",
  },
  {
    icon: Gauge,
    title: "Durable 30 RPM Rate Limiter",
    desc: "Shared PostgreSQL minute buckets enforce safe headroom across Vercel serverless instances, paired with Retry-After and bounded exponential backoff.",
  },
  {
    icon: MapPin,
    title: "Live Pincode Serviceability",
    desc: "Rejects 5-digit typos locally and calls GET /v1/pincodes/{pin} before proposing an address update, preventing failed courier re-dispatches.",
  },
  {
    icon: Languages,
    title: "4-Language Native Fluency",
    desc: "Seamless script detection and mid-conversation language switching across English, Hinglish, Hindi Devanagari, and native Tamil.",
  },
  {
    icon: Hand,
    title: "Human Takeover & 1-Reminder SLA",
    desc: "Ops desk can jump in anytime to mute AI and surface in-flight actions. Unanswered cases get exactly one atomic reminder before escalating.",
  },
];

export default function LandingPage() {
  const [activeStage, setActiveStage] = useState(0);

  return (
    <div className="min-h-screen bg-rf-bg text-rf-text">
      {/* Top navigation */}
      <header className="sticky top-0 z-40 border-b border-rf-border bg-rf-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/">
            <BrandLogo />
          </Link>

          <nav className="hidden items-center gap-7 text-[13px] font-medium text-rf-muted md:flex">
            <a href="#workflow" className="transition-colors hover:text-rf-text">
              Workflow
            </a>
            <a href="#multilingual" className="transition-colors hover:text-rf-text">
              Multilingual AI
            </a>
            <a href="#capabilities" className="transition-colors hover:text-rf-text">
              Reliability
            </a>
            <a href="#benchmarks" className="transition-colors hover:text-rf-text">
              Verification
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="hidden sm:block">
              <ThemeSwitcher compact />
            </div>
            <Link href="/dashboard">
              <Button size="sm">
                Launch Console
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-rf-border">
        {/* Restrained ambient lighting */}
        <div
          className="pointer-events-none absolute left-1/2 top-[-120px] h-[520px] w-[820px] -translate-x-1/2 rounded-full opacity-25 blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, var(--rf-accent) 0%, transparent 70%)",
          }}
        />
        <div className="rf-grid-surface pointer-events-none absolute inset-0 opacity-60" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-12 lg:gap-10 lg:px-8">
          <div className="lg:col-span-6">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
            >
              <Badge variant="accent" dot className="mb-6">
                Dellivery NDR Rescue · India AI Open
              </Badge>

              <h1 className="text-[38px] font-semibold leading-[1.06] tracking-[-0.035em] text-rf-text sm:text-[52px] lg:text-[58px]">
                Every delivery deserves a second chance.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-rf-muted sm:text-[17px]">
                Recover failed deliveries through intelligent conversations, multilingual AI and real-time logistics automation.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href="/dashboard">
                  <Button size="lg">
                    Launch Console
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/login">
                  <Button size="lg" variant="secondary">
                    Evaluator Demo Login
                  </Button>
                </Link>
              </div>

              {/* Crisp verified facts */}
              <div className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-rf-border pt-6">
                <div>
                  <div className="font-mono text-xl font-semibold text-rf-text tabular-nums">
                    300/300
                  </div>
                  <div className="mt-0.5 text-[11px] text-rf-muted">
                    G1 offline eval pass
                  </div>
                </div>
                <div>
                  <div className="font-mono text-xl font-semibold text-rf-text tabular-nums">
                    5/5
                  </div>
                  <div className="mt-0.5 text-[11px] text-rf-muted">
                    Live TMS sandbox E2E
                  </div>
                </div>
                <div>
                  <div className="font-mono text-xl font-semibold text-rf-accent tabular-nums">
                    &lt; ₹10
                  </div>
                  <div className="mt-0.5 text-[11px] text-rf-muted">
                    Target cost / rescue
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <RouteHeroVisual />
          </motion.div>
        </div>
      </section>

      {/* Interactive Recovery Workflow */}
      <section id="workflow" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-rf-accent">
            End-to-end architecture
          </div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-rf-text sm:text-3xl">
            From failed attempt to verified TMS update — zero guesswork.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-rf-muted">
            The LLM interprets language. Your backend enforces every business rule, pincode check, IST Sunday block, and idempotent TMS write.
          </p>
        </div>

        <div className="mt-10 grid gap-3 md:grid-cols-5">
          {WORKFLOW_RAIL.map((item, idx) => {
            const active = activeStage === idx;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => setActiveStage(idx)}
                className={`group rounded-xl border p-4 text-left transition-all duration-200 ${
                  active
                    ? "border-rf-accent/60 bg-rf-accent-soft"
                    : "border-rf-border bg-rf-surface hover:border-[var(--rf-border-strong)]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono text-xs font-semibold ${
                      active ? "text-rf-accent" : "text-rf-muted"
                    }`}
                  >
                    {item.step}
                  </span>
                  <CheckCircle2
                    className={`h-3.5 w-3.5 transition-opacity ${
                      active ? "text-rf-accent opacity-100" : "opacity-0 group-hover:opacity-40"
                    }`}
                  />
                </div>
                <div className="mt-3 text-sm font-semibold text-rf-text">
                  {item.title}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-rf-muted">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Multilingual Conversation Demo */}
      <section
        id="multilingual"
        className="border-y border-rf-border bg-rf-surface/40 py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-rf-accent">
                Native multilingual recovery
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-rf-text sm:text-3xl">
                Speaks how customers actually reply.
              </h2>
              <p className="mt-2 text-sm text-rf-muted">
                Switch between English, Roman Hinglish, Devanagari Hindi, and native Tamil — and inspect the exact PII-masked payload before LLM processing.
              </p>
            </div>
            <Badge variant="default">4 Languages · Live Script Switching</Badge>
          </div>

          <MultilingualDemo />
        </div>
      </section>

      {/* Security & Reliability Capabilities */}
      <section id="capabilities" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-rf-accent">
            Built for unreliable logistics APIs
          </div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-rf-text sm:text-3xl">
            Engineered to never double-book, leak PII, or spam customers.
          </h2>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="group rounded-xl border border-rf-border bg-rf-surface p-6 transition-all duration-150 hover:border-[var(--rf-border-strong)]"
            >
              <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rf-border bg-rf-elevated text-rf-accent">
                <Icon className="h-4.5 w-4.5" />
              </div>
              <h3 className="text-[15px] font-semibold tracking-tight text-rf-text">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-rf-muted">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Verification / CTA Band */}
      <section id="benchmarks" className="border-t border-rf-border py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-8 rounded-[18px] border border-rf-border bg-rf-surface p-8 sm:p-10 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald">25/25 Vitest Passing</Badge>
                <Badge variant="blue">100% Safety Compliance</Badge>
                <Badge variant="default">
                  <Bell className="h-3 w-3" />
                  1 Reminder Max
                </Badge>
              </div>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight text-rf-text sm:text-3xl">
                Ready to inspect the live operations console?
              </h2>
              <p className="mt-2 text-sm text-rf-muted">
                Explore the operations dashboard, filterable NDR queue, 3-panel AI command centre, G1 evaluation report, and G2 brand policies.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/dashboard">
                <Button size="lg">
                  Launch Console
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/eval">
                <Button size="lg" variant="outline">
                  <ShieldCheck className="h-4 w-4" />
                  View Eval Report
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-rf-border py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-col gap-1.5">
            <BrandLogo />
            <p className="text-xs text-rf-muted">
              Dellivery NDR Rescue · Built for India AI Open (Round 2, FDE Build).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-rf-muted">
            <Link href="/dashboard" className="hover:text-rf-text">
              Dashboard
            </Link>
            <Link href="/queue" className="hover:text-rf-text">
              Shipments
            </Link>
            <Link href="/eval" className="hover:text-rf-text">
              Evaluation
            </Link>
            <Link href="/brands" className="hover:text-rf-text">
              Brand Rules
            </Link>
            <Link href="/login" className="hover:text-rf-text">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
