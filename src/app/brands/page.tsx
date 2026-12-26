"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Save, Check, Lock } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { BrandConfig } from "@/lib/brands/config";

const ALL_ACTIONS = ["reattempt", "address_update", "prepaid", "rto", "opt_out"] as const;
const ALL_LANGS = ["en", "hi", "hinglish", "ta"] as const;

export default function BrandsPage() {
  const [brands, setBrands] = useState<BrandConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/brands")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => setBrands(data.items || []))
      .finally(() => setLoading(false));
  }, []);

  const updateLocal = (brandKey: string, patch: Partial<BrandConfig>) => {
    setBrands((prev) =>
      prev.map((b) => (b.brand_key === brandKey ? { ...b, ...patch } : b))
    );
  };

  const saveBrand = async (brand: BrandConfig) => {
    setSavingKey(brand.brand_key);
    try {
      const res = await fetch("/api/brands", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brand),
      });
      if (res.ok) {
        setSavedKey(brand.brand_key);
        toast.success(`Saved policy for ${brand.brand_name}`);
        setTimeout(() => setSavedKey(null), 1800);
      } else {
        toast.error("Failed to save brand policy");
      }
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rf-accent">
            G2 Configuration
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-rf-text sm:text-[28px]">
            Brand Recovery Policies
          </h1>
          <p className="mt-1 text-sm text-rf-muted">
            Configure tone, allowed recovery actions, supported scripts, and single-reminder timing per brand.{" "}
            <span className="inline-flex items-center gap-1 font-mono text-xs text-rf-text">
              <Lock className="h-3 w-3 text-rf-accent" />
              opt_out
            </span>{" "}
            remains locked for legal compliance.
          </p>
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rf-skeleton h-56 rounded-xl border border-rf-border" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {brands.map((b) => (
              <Card key={b.brand_key} className="hover:border-[var(--rf-border-strong)]">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle>{b.brand_name}</CardTitle>
                    <div className="mt-0.5 font-mono text-[10px] text-rf-muted">
                      {b.brand_key}
                    </div>
                  </div>
                  <Badge variant="default">{b.tone}</Badge>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block font-medium text-rf-muted">
                        Tone
                      </label>
                      <select
                        value={b.tone}
                        onChange={(e) =>
                          updateLocal(b.brand_key, {
                            tone: e.target.value as BrandConfig["tone"],
                          })
                        }
                        className="h-9 w-full rounded-lg border border-rf-border bg-rf-elevated px-2.5 text-xs text-rf-text focus:border-rf-accent focus:outline-none"
                      >
                        <option value="warm_concise">Warm & Concise</option>
                        <option value="formal_polite">Formal Polite</option>
                        <option value="friendly_casual">Friendly Casual</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-rf-muted">
                        Reminder Delay (min)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        value={b.reminder_delay_minutes}
                        onChange={(e) =>
                          updateLocal(b.brand_key, {
                            reminder_delay_minutes: Number(e.target.value),
                          })
                        }
                        className="h-9 w-full rounded-lg border border-rf-border bg-rf-elevated px-2.5 font-mono text-xs text-rf-text focus:border-rf-accent focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-medium text-rf-muted">
                      Allowed Recovery Actions
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_ACTIONS.map((act) => {
                        const checked = b.allowed_actions.includes(act);
                        const locked = act === "opt_out";
                        return (
                          <button
                            key={act}
                            type="button"
                            disabled={locked}
                            onClick={() => {
                              const next = checked
                                ? b.allowed_actions.filter((x) => x !== act)
                                : [...b.allowed_actions, act];
                              updateLocal(b.brand_key, { allowed_actions: next });
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              checked
                                ? "border-rf-accent/40 bg-rf-accent-soft text-rf-accent"
                                : "border-rf-border bg-rf-elevated text-rf-muted"
                            } ${locked ? "cursor-not-allowed opacity-80" : ""}`}
                          >
                            {act}
                            {locked ? " (locked)" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-medium text-rf-muted">
                      Supported Languages
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_LANGS.map((lang) => {
                        const checked = b.supported_languages.includes(lang);
                        return (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => {
                              if (checked && b.supported_languages.length <= 1) return;
                              const next = checked
                                ? b.supported_languages.filter((x) => x !== lang)
                                : [...b.supported_languages, lang];
                              updateLocal(b.brand_key, { supported_languages: next });
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              checked
                                ? "border-sky-600/35 bg-sky-500/15 text-sky-700 dark:border-sky-500/40 dark:text-sky-300"
                                : "border-rf-border bg-rf-elevated text-rf-muted"
                            }`}
                          >
                            {lang.toUpperCase()}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-rf-border pt-3">
                    <label className="flex items-center gap-2 text-xs text-rf-muted">
                      <input
                        type="checkbox"
                        checked={b.reminder_enabled}
                        onChange={(e) =>
                          updateLocal(b.brand_key, {
                            reminder_enabled: e.target.checked,
                          })
                        }
                        className="accent-[var(--rf-accent)]"
                      />
                      Single reminder enabled (max 1)
                    </label>
                    <Button
                      size="sm"
                      disabled={savingKey === b.brand_key}
                      onClick={() => saveBrand(b)}
                    >
                      {savedKey === b.brand_key ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Saved
                        </>
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" />
                          Save
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
