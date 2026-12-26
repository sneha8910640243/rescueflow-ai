"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Truck,
} from "lucide-react";

const NODES = [
  { id: "del", label: "DEL Hub", x: 112, y: 84, city: "Delhi NCR" },
  { id: "mum", label: "BOM Hub", x: 96, y: 188, city: "Mumbai" },
  { id: "blr", label: "BLR Hub", x: 196, y: 248, city: "Bengaluru" },
  { id: "maa", label: "MAA Hub", x: 300, y: 236, city: "Chennai" },
  { id: "rescue", label: "RescueFlow", x: 256, y: 116, city: "AI Engine" },
];

const JOURNEY_STEPS = [
  {
    key: "failed",
    label: "Failed attempt",
    awb: "DLV489201",
    detail: "ADDRESS_ISSUE · Pin 40002 rejected",
    icon: AlertTriangle,
    tone: "text-amber-600 dark:text-amber-400",
  },
  {
    key: "chat",
    label: "Multilingual AI",
    awb: "DLV489201",
    detail: "Hinglish reply · PII masked [PIN_1]",
    icon: Bot,
    tone: "text-sky-600 dark:text-sky-400",
  },
  {
    key: "pincode",
    label: "Live validation",
    awb: "DLV489201",
    detail: "GET /v1/pincodes/400021 · serviceable",
    icon: MapPin,
    tone: "text-emerald-700 dark:text-emerald-400",
  },
  {
    key: "tms",
    label: "Idempotent write",
    awb: "DLV489201",
    detail: "POST /address · Idempotency-Key verified",
    icon: ShieldCheck,
    tone: "text-rf-accent",
  },
  {
    key: "recovered",
    label: "Next run ready",
    awb: "DLV489201",
    detail: "Courier manifest updated · zero duplicate",
    icon: Truck,
    tone: "text-rf-accent",
  },
];

export function RouteHeroVisual() {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % JOURNEY_STEPS.length);
    }, 2800);
    return () => clearInterval(id);
  }, []);

  const current = JOURNEY_STEPS[activeStep];
  const CurrentIcon = current.icon;

  return (
    <div className="relative overflow-hidden rounded-[18px] border border-rf-border bg-rf-surface shadow-[0_24px_80px_-20px_rgba(0,0,0,0.45)]">
      {/* Subtle header bar */}
      <div className="flex items-center justify-between border-b border-rf-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-rf-accent animate-pulse-soft" />
          <span className="font-mono text-[11px] font-medium text-rf-text">
            LIVE RECOVERY CORRIDOR
          </span>
        </div>
        <span className="rounded-full border border-rf-border bg-rf-elevated px-2.5 py-0.5 font-mono text-[10px] text-rf-muted">
          IST · 30 RPM SAFE
        </span>
      </div>

      {/* Animated SVG network map */}
      <div className="relative rf-grid-surface px-4 py-5">
        <svg
          viewBox="0 0 420 290"
          className="h-auto w-full"
          role="img"
          aria-label="Animated logistics recovery corridor connecting Indian hubs to RescueFlow AI"
        >
          <defs>
            <linearGradient id="rfRouteGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--rf-accent)" stopOpacity="0.15" />
              <stop offset="50%" stopColor="var(--rf-accent)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--rf-info)" stopOpacity="0.85" />
            </linearGradient>
            <radialGradient id="rfCenterGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--rf-accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--rf-accent)" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx="256" cy="116" r="95" fill="url(#rfCenterGlow)" />

          {/* Base structural routes */}
          <g stroke="var(--rf-border)" strokeWidth="1.5" fill="none">
            <path d="M112 84 Q180 60 256 116" />
            <path d="M96 188 Q170 155 256 116" />
            <path d="M196 248 Q232 190 256 116" />
            <path d="M300 236 Q292 178 256 116" />
            <path d="M256 116 Q335 76 382 128" />
          </g>

          {/* Animated active recovery pulses */}
          <g fill="none" stroke="url(#rfRouteGrad)" strokeWidth="2.2" strokeLinecap="round">
            <path
              d="M112 84 Q180 60 256 116"
              strokeDasharray="6 6"
              className="animate-dash-flow"
            />
            <path
              d="M96 188 Q170 155 256 116"
              strokeDasharray="8 8"
              className="animate-dash-flow"
              style={{ animationDuration: "2.4s" }}
            />
            <path
              d="M196 248 Q232 190 256 116"
              strokeDasharray="6 7"
              className="animate-dash-flow"
              style={{ animationDuration: "2.1s" }}
            />
            <path
              d="M300 236 Q292 178 256 116"
              strokeDasharray="7 7"
              className="animate-dash-flow"
              style={{ animationDuration: "2.6s" }}
            />
            <path
              d="M256 116 Q335 76 382 128"
              strokeDasharray="5 5"
              className="animate-dash-flow"
              style={{ animationDuration: "1.4s" }}
            />
          </g>

          {/* Hub Nodes */}
          {NODES.map((n) => {
            const isCenter = n.id === "rescue";
            return (
              <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
                {isCenter && (
                  <circle
                    r="20"
                    fill="var(--rf-accent-soft)"
                    stroke="var(--rf-accent)"
                    strokeWidth="1"
                    strokeOpacity="0.45"
                  />
                )}
                <circle
                  r={isCenter ? "8" : "5"}
                  fill={isCenter ? "var(--rf-accent)" : "var(--rf-surface)"}
                  stroke={isCenter ? "var(--rf-accent)" : "var(--rf-text-muted)"}
                  strokeWidth="2"
                />
                <text
                  x={isCenter ? 0 : 0}
                  y={isCenter ? -28 : 20}
                  textAnchor="middle"
                  fill="var(--rf-text)"
                  fontSize={isCenter ? "11" : "10"}
                  fontWeight={isCenter ? "600" : "500"}
                  fontFamily="var(--font-jetbrains-mono), monospace"
                >
                  {n.label}
                </text>
              </g>
            );
          })}

          {/* Verified TMS destination node */}
          <g transform="translate(382, 128)">
            <circle r="13" fill="var(--rf-accent-soft)" />
            <circle r="5.5" fill="var(--rf-accent)" />
            <text
              x="0"
              y="26"
              textAnchor="middle"
              fill="var(--rf-accent)"
              fontSize="10"
              fontWeight="600"
              fontFamily="var(--font-jetbrains-mono), monospace"
            >
              TMS OK
            </text>
          </g>
        </svg>

        {/* Live stepping telemetry card */}
        <motion.div
          key={current.key}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-rf-border bg-rf-bg/85 px-3.5 py-3 backdrop-blur-sm"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rf-border bg-rf-surface">
              <CurrentIcon className={`h-4 w-4 ${current.tone}`} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-rf-text">
                  {current.label}
                </span>
                <span className="font-mono text-[10px] text-rf-muted">
                  {current.awb}
                </span>
              </div>
              <div className="truncate font-mono text-[11px] text-rf-muted">
                {current.detail}
              </div>
            </div>
          </div>
          <CheckCircle2 className="h-4 w-4 shrink-0 text-rf-accent" />
        </motion.div>

        {/* Step selector dots */}
        <div className="mt-3 flex items-center justify-between gap-1.5">
          {JOURNEY_STEPS.map((step, i) => (
            <button
              key={step.key}
              type="button"
              onClick={() => setActiveStep(i)}
              className="group flex-1 py-1 text-left focus-visible:outline-none"
              aria-label={`Inspect step ${step.label}`}
            >
              <div
                className={`h-1 rounded-full transition-all duration-300 ${
                  i === activeStep
                    ? "bg-rf-accent"
                    : i < activeStep
                    ? "bg-rf-accent/45"
                    : "bg-rf-border"
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
