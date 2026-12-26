import React from "react";
import { cn } from "@/lib/utils";

/**
 * Original RescueFlow AI geometric logomark:
 * A curved recovery arc returning a parcel node onto its delivery vector.
 */
export function BrandLogo({
  className,
  showSub = false,
  collapsed = false,
}: {
  className?: string;
  showSub?: boolean;
  collapsed?: boolean;
}) {
  return (
    <div className={cn("inline-flex items-center gap-2.5", className)}>
      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rf-accent text-rf-accent-fg shadow-sm">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 17C6.2 9.5 11.2 6.5 18.5 7.5"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M15.5 4L19.5 7.6L15.8 11.3"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="4"
            y="14"
            width="6"
            height="6"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.92"
          />
          <circle cx="19" cy="17" r="2.2" fill="currentColor" />
        </svg>
      </div>
      {!collapsed && (
        <div className="flex flex-col leading-none">
          <span className="text-[14px] font-semibold tracking-tight text-rf-text">
            RescueFlow<span className="text-rf-accent">.ai</span>
          </span>
          {showSub && (
            <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.08em] text-rf-muted">
              NDR Command
            </span>
          )}
        </div>
      )}
    </div>
  );
}
