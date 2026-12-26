"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ListFilter,
  FlaskConical,
  Settings2,
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  MessageSquare,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/queue", label: "Shipments", icon: ListFilter },
  { href: "/eval", label: "AI Evaluation", icon: FlaskConical },
  { href: "/brands", label: "Brand Rules", icon: Settings2 },
];

export interface AuthUser {
  email: string;
  name: string;
  role: string;
  tenantId: string;
}

interface HealthStatus {
  dbOk: boolean;
  tmsConfigured: boolean;
  geminiConfigured: boolean;
  engine: string;
}

export function AppShell({
  children,
  fullBleed = false,
}: {
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [health, setHealth] = useState<HealthStatus | null>(null);

  useEffect(() => {
    let active = true;
    try {
      const saved = localStorage.getItem("rf_sidebar_collapsed");
      if (saved === "1") setCollapsed(true);
    } catch {
      // ignore storage errors
    }

    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = await res.json();
        if (active) {
          setUser(data.user);
          setChecking(false);
        }
      })
      .catch(() => {
        if (active) router.replace("/login");
      });

    fetch("/api/health")
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (active && data?.checks) {
          setHealth({
            dbOk: Boolean(data.checks.database?.ok),
            engine: String(data.checks.database?.engine || "db"),
            tmsConfigured: Boolean(data.checks.tms_configured),
            geminiConfigured: Boolean(data.checks.gemini_configured),
          });
        }
      })
      .catch(() => {
        // non-blocking
      });

    return () => {
      active = false;
    };
  }, [router]);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("rf_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      router.push("/queue");
      return;
    }
    router.push(`/queue?awb=${encodeURIComponent(q)}`);
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-rf-bg">
        <div className="flex items-center gap-3 text-sm text-rf-muted">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-rf-accent border-t-transparent" />
          Initializing command centre…
        </div>
      </div>
    );
  }

  const pageLabel =
    pathname.startsWith("/conversations/")
      ? "Conversation Command Centre"
      : pathname.startsWith("/queue")
      ? "NDR Shipments"
      : pathname.startsWith("/eval")
      ? "AI Evaluation"
      : pathname.startsWith("/brands")
      ? "Brand Rules"
      : "Operations Overview";

  const sidebarInner = (isMobile: boolean) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col border-r border-rf-border bg-rf-surface">
        {/* Brand header */}
        <div
          className={cn(
            "flex h-14 items-center border-b border-rf-border",
            isNarrow ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link href="/" className="focus-visible:outline-none">
            <BrandLogo collapsed={isNarrow} showSub={!isNarrow} />
          </Link>
          {!isMobile && !isNarrow && (
            <button
              type="button"
              onClick={toggleCollapse}
              className="rounded-md p-1.5 text-rf-muted transition-colors hover:bg-rf-elevated hover:text-rf-text"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-2.5" aria-label="Primary navigation">
          {!isNarrow && (
            <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
              Workspace
            </div>
          )}
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={isNarrow ? item.label : undefined}
                className={cn(
                  "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all duration-150",
                  isNarrow && "justify-center px-0",
                  active
                    ? "bg-rf-accent-soft text-rf-accent"
                    : "text-rf-muted hover:bg-rf-elevated hover:text-rf-text"
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-rf-accent" />
                )}
                <Icon className="h-4 w-4 shrink-0" />
                {!isNarrow && <span>{item.label}</span>}
              </Link>
            );
          })}

          {pathname.startsWith("/conversations/") && (
            <div
              className={cn(
                "mt-3 flex items-center gap-2.5 rounded-lg border border-rf-border bg-rf-elevated px-2.5 py-2 text-[13px] font-medium text-rf-text",
                isNarrow && "justify-center px-0"
              )}
              title="Active Conversation"
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-rf-accent" />
              {!isNarrow && <span className="truncate">Active Chat</span>}
            </div>
          )}
        </nav>

        {/* Bottom area */}
        <div className="space-y-3 border-t border-rf-border p-3">
          {!isMobile && isNarrow && (
            <button
              type="button"
              onClick={toggleCollapse}
              className="flex w-full items-center justify-center rounded-lg p-2 text-rf-muted transition-colors hover:bg-rf-elevated hover:text-rf-text"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}

          {!isNarrow && <ThemeSwitcher />}

          {!isNarrow && (
            <div className="rounded-lg border border-rf-border bg-rf-elevated px-2.5 py-2">
              <div className="truncate text-xs font-medium text-rf-text">
                {user?.name}
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-rf-muted">
                {user?.email}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title={isNarrow ? "Sign out" : undefined}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-lg border border-rf-border bg-transparent px-2.5 py-1.5 text-xs font-medium text-rf-muted transition-colors hover:bg-rf-elevated hover:text-rf-text",
              isNarrow && "px-0"
            )}
          >
            <LogOut className="h-3.5 w-3.5" />
            {!isNarrow && <span>Sign out</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-rf-bg text-rf-text">
      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 transition-[width] duration-200 ease-out lg:sticky lg:top-0 lg:block lg:h-screen",
          collapsed ? "w-[72px]" : "w-[248px]"
        )}
      >
        {sidebarInner(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[82vw]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 z-20 rounded-md p-1 text-rf-muted hover:text-rf-text"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarInner(true)}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-rf-border bg-rf-surface/85 px-4 backdrop-blur-md lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-rf-muted hover:bg-rf-elevated hover:text-rf-text lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-2 text-xs text-rf-muted sm:flex">
              <span>RescueFlow</span>
              <span>/</span>
              <span className="font-medium text-rf-text">{pageLabel}</span>
            </div>
            <span className="truncate text-sm font-semibold text-rf-text sm:hidden">
              {pageLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Global AWB Search */}
            <form
              onSubmit={handleGlobalSearch}
              className="relative hidden md:block"
            >
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-rf-muted" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search AWB…"
                aria-label="Global AWB search"
                className="h-8 w-44 rounded-lg border border-rf-border bg-rf-elevated pl-8 pr-2.5 font-mono text-xs text-rf-text placeholder:font-sans placeholder:text-rf-muted focus:w-56 focus:border-rf-accent focus:outline-none transition-all duration-150"
              />
            </form>

            {/* Live Connection Status */}
            <div
              className="hidden items-center gap-2 rounded-full border border-rf-border bg-rf-elevated px-2.5 py-1 text-[11px] font-medium xl:flex"
              title={
                health
                  ? `DB: ${health.engine} (${health.dbOk ? "ok" : "error"}) · TMS key: ${health.tmsConfigured ? "set" : "demo/missing"} · Gemini: ${health.geminiConfigured ? "live" : "deterministic"}`
                  : "Checking system health"
              }
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  health?.dbOk
                    ? "bg-rf-success animate-pulse-soft"
                    : "bg-rf-warning"
                )}
              />
              <span className="text-rf-muted">
                {health?.dbOk ? health.engine.toUpperCase() : "SYNC"}
              </span>
              <span className="text-rf-border">·</span>
              <span className={health?.tmsConfigured ? "text-rf-success" : "text-rf-warning"}>
                {health?.tmsConfigured ? "TMS Live" : "TMS Standby"}
              </span>
            </div>

            <div className="hidden sm:block">
              <ThemeSwitcher compact />
            </div>
          </div>
        </header>

        <main
          className={cn(
            "min-w-0 flex-1",
            fullBleed ? "p-0" : "mx-auto w-full max-w-[1440px] p-4 sm:p-6 lg:p-8"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
