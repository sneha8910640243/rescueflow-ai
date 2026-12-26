"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
] as const;

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        className={cn(
          "h-8 rounded-lg border border-rf-border bg-rf-elevated",
          compact ? "w-24" : "w-full"
        )}
        aria-hidden="true"
      />
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme preference"
      className={cn(
        "inline-flex items-center rounded-lg border border-rf-border bg-rf-elevated p-0.5",
        !compact && "w-full"
      )}
    >
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const active = theme === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setTheme(id)}
            aria-label={`${label} theme`}
            aria-pressed={active}
            title={`${label} theme`}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-all duration-150",
              !compact && "flex-1",
              active
                ? "bg-rf-surface text-rf-text shadow-sm ring-1 ring-inset ring-rf-border"
                : "text-rf-muted hover:text-rf-text"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
