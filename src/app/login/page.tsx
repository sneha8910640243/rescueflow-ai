"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, Lock, ShieldCheck, CheckCircle2 } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { RouteHeroVisual } from "@/components/landing/route-hero-visual";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("ops@rescueflow.ai");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Invalid credentials");
        setLoading(false);
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-rf-bg text-rf-text lg:grid-cols-12">
      {/* Left: Clean Authentication Form */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-5 lg:p-12">
        <div className="flex items-center justify-between">
          <Link href="/">
            <BrandLogo showSub />
          </Link>
          <ThemeSwitcher compact />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="mx-auto my-12 w-full max-w-sm"
        >
          <div className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-accent">
            <Lock className="h-3.5 w-3.5" />
            Protected Console
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-rf-text">
            Sign in to RescueFlow
          </h1>
          <p className="mt-1.5 text-sm text-rf-muted">
            Access the Dellivery NDR desk, live command centre, and evaluation suite.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-xs font-medium text-rf-text"
              >
                Work email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ops@rescueflow.ai"
                className="h-10 w-full rounded-lg border border-rf-border bg-rf-surface px-3 text-sm text-rf-text placeholder:text-rf-muted focus:border-rf-accent focus:outline-none focus:ring-2 focus:ring-rf-accent/20"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium text-rf-text"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="h-10 w-full rounded-lg border border-rf-border bg-rf-surface px-3 text-sm text-rf-text placeholder:text-rf-muted focus:border-rf-accent focus:outline-none focus:ring-2 focus:ring-rf-accent/20"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
                {error}
              </div>
            )}

            <Button type="submit" disabled={loading} size="lg" className="w-full">
              {loading ? "Signing in…" : "Enter Command Centre"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          {/* Evaluator Demo Credentials Card */}
          <div className="mt-6 rounded-xl border border-rf-border bg-rf-surface p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rf-text">
                Evaluator Demo Access
              </span>
              <button
                type="button"
                onClick={() => {
                  setEmail("ops@rescueflow.ai");
                  setPassword("RescueFlowDemo!2026");
                }}
                className="text-xs font-medium text-rf-accent hover:underline"
              >
                Autofill
              </button>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-rf-muted">
              <div>email: ops@rescueflow.ai</div>
              <div>pass : RescueFlowDemo!2026</div>
            </div>
          </div>
        </motion.div>

        <div className="flex items-center gap-2 text-[11px] text-rf-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-rf-accent" />
          scrypt password hash · HMAC-SHA256 HttpOnly session · tenant-isolated
        </div>
      </div>

      {/* Right: Original Logistics Intelligence Showcase */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-l border-rf-border bg-rf-surface/50 p-12 lg:col-span-7 lg:flex">
        <div
          className="pointer-events-none absolute right-[-120px] top-[-120px] h-[480px] w-[480px] rounded-full opacity-20 blur-[100px]"
          style={{
            background: "radial-gradient(circle, var(--rf-accent), transparent 70%)",
          }}
        />
        <div className="rf-grid-surface pointer-events-none absolute inset-0 opacity-60" />

        <div className="relative">
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-rf-accent">
            Last-Mile Recovery OS
          </span>
          <h2 className="mt-3 max-w-lg text-3xl font-semibold tracking-tight text-rf-text">
            Turn every INR 175 RTO risk into a verified recovery.
          </h2>
        </div>

        <div className="relative my-8 max-w-xl">
          <RouteHeroVisual />
        </div>

        <div className="relative grid max-w-xl grid-cols-3 gap-4 border-t border-rf-border pt-6 text-xs">
          {[
            "Lost-response safe",
            "PII masked before LLM",
            "Zero STOP violations",
          ].map((item) => (
            <div key={item} className="flex items-center gap-2 text-rf-muted">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-rf-accent" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
