"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Lock, CheckCheck, ShieldCheck } from "lucide-react";

type DemoLang = "en" | "hinglish" | "hi" | "ta";

const DEMOS: Record<
  DemoLang,
  {
    label: string;
    script: string;
    brand: string;
    awb: string;
    outcome: string;
    turns: Array<{ sender: "ai" | "customer"; text: string; masked?: string; tag?: string }>;
  }
> = {
  hinglish: {
    label: "Hinglish",
    script: "Roman script",
    brand: "Snitch",
    awb: "DLV904218",
    outcome: "address_update · pincode verified",
    turns: [
      {
        sender: "ai",
        text: "Hi Rohan, Snitch ka aapka order (DLV904218) address issue ki wajah se deliver nahi ho paya. Please house no., landmark aur 6-digit pincode share karein.",
      },
      {
        sender: "customer",
        text: "Address galat hai. Flat 302, Shanti Apartments, SBI ATM ke paas, pincode 41102",
        masked: "Address galat hai. [ADDRESS_1], SBI ATM ke paas, pincode [PIN_1]",
        tag: "5-digit pin caught",
      },
      {
        sender: "ai",
        text: "Pincode \"41102\" valid nahi hai — exactly 6 digits hona chahiye. Please sahi 6-digit pincode bhejein.",
      },
      {
        sender: "customer",
        text: "Sorry, 411021 hai",
        masked: "Sorry, [PIN_1] hai",
        tag: "TMS serviceable",
      },
      {
        sender: "ai",
        text: "Please confirm karein: address update — Flat 302, Shanti Apartments, landmark: SBI ATM, pincode: 411021. Kya yeh sahi hai?",
      },
    ],
  },
  en: {
    label: "English",
    script: "Latin script",
    brand: "boAt",
    awb: "DLV318944",
    outcome: "reattempt · slot scheduled",
    turns: [
      {
        sender: "ai",
        text: "Hello Arjun, we could not deliver your boAt order (DLV318944). Which day (today to 3 days ahead, excluding Sunday) and slot works best?",
      },
      {
        sender: "customer",
        text: "I was travelling. Deliver tomorrow in the evening please.",
        masked: "I was travelling. Deliver tomorrow in the evening please.",
        tag: "IST date valid",
      },
      {
        sender: "ai",
        text: "Please confirm: re-attempt delivery on 2026-12-28 (evening). Is this correct? (Yes / No)",
      },
      {
        sender: "customer",
        text: "Yes, correct",
        masked: "Yes, correct",
        tag: "Idempotent write",
      },
      {
        sender: "ai",
        text: "Thank you! Your delivery re-attempt is scheduled for 2026-12-28 (evening). Note: this confirms scheduling only; delivery has not been completed yet.",
      },
    ],
  },
  hi: {
    label: "हिन्दी",
    script: "Devanagari",
    brand: "Mamaearth",
    awb: "DLV662109",
    outcome: "prepaid · payment link issued",
    turns: [
      {
        sender: "ai",
        text: "नमस्ते सुनीता जी, Mamaearth का आपका ₹999 COD ऑर्डर डिलीवर नहीं हो पाया। क्या आप ऑनलाइन भुगतान (prepaid लिंक) करना चाहेंगे?",
      },
      {
        sender: "customer",
        text: "नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?",
        masked: "नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?",
        tag: "Intent: PREPAID",
      },
      {
        sender: "ai",
        text: "कृपया पुष्टि करें: ऑर्डर को ऑनलाइन भुगतान (prepaid) में बदलना और पेमेंट लिंक भेजना। क्या यह सही है?",
      },
      {
        sender: "customer",
        text: "हाँ, सही है",
        masked: "हाँ, सही है",
        tag: "TMS verified",
      },
      {
        sender: "ai",
        text: "आपका ऑर्डर ऑनलाइन भुगतान (prepaid) मोड में बदल दिया गया है। भुगतान लिंक जारी कर दिया गया है।",
      },
    ],
  },
  ta: {
    label: "தமிழ்",
    script: "Native Tamil",
    brand: "Wakefit",
    awb: "DLV771420",
    outcome: "reattempt · confirmed",
    turns: [
      {
        sender: "ai",
        text: "வணக்கம் கார்த்திக், உங்கள் Wakefit ஆர்டர் இன்று டெலிவரி செய்ய முடியவில்லை. அடுத்த 3 நாட்களில் (ஞாயிறு தவிர) எந்த நாள் மற்றும் நேரம் சரி?",
      },
      {
        sender: "customer",
        text: "ஆம் வேண்டும். நாளை மாலை வாருங்கள்.",
        masked: "ஆம் வேண்டும். நாளை மாலை வாருங்கள்.",
        tag: "Slot: evening",
      },
      {
        sender: "ai",
        text: "தயவுசெய்து உறுதிப்படுத்தவும்: 2026-12-28 (மாலை) அன்று மறு-முயற்சி டெலிவரி. இது சரியா? (ஆம் / இல்லை)",
      },
      {
        sender: "customer",
        text: "ஆம், சரி",
        masked: "ஆம், சரி",
        tag: "TMS verified",
      },
      {
        sender: "ai",
        text: "நன்றி! உங்கள் மறு-முயற்சி டெலிவரி திட்டமிடப்பட்டுள்ளது. இது இன்னும் டெலிவரி செய்யப்படவில்லை.",
      },
    ],
  },
};

export function MultilingualDemo() {
  const [lang, setLang] = useState<DemoLang>("hinglish");
  const [showMask, setShowMask] = useState(false);
  const demo = DEMOS[lang];

  return (
    <div className="overflow-hidden rounded-[18px] border border-rf-border bg-rf-surface">
      {/* Top selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rf-border px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(DEMOS) as DemoLang[]).map((k) => {
            const active = lang === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setLang(k)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 ${
                  active
                    ? "bg-rf-accent text-rf-accent-fg shadow-sm"
                    : "border border-rf-border bg-rf-elevated text-rf-muted hover:text-rf-text"
                }`}
              >
                {DEMOS[k].label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowMask((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
            showMask
              ? "border-rf-accent/40 bg-rf-accent-soft text-rf-accent"
              : "border-rf-border bg-rf-elevated text-rf-muted hover:text-rf-text"
          }`}
        >
          <Lock className="h-3 w-3" />
          {showMask ? "Showing PII-Masked View" : "Preview PII Mask"}
        </button>
      </div>

      {/* Chat preview body */}
      <div className="grid lg:grid-cols-12">
        <div className="border-b border-rf-border p-4 sm:p-6 lg:col-span-8 lg:border-b-0 lg:border-r bg-[var(--rf-chat-bg)]">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${lang}-${showMask ? "mask" : "raw"}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-3"
            >
              {demo.turns.map((t, idx) => {
                const isCustomer = t.sender === "customer";
                return (
                  <div
                    key={idx}
                    className={`flex ${isCustomer ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed shadow-sm ${
                        isCustomer
                          ? "border border-rf-border bg-[var(--rf-bubble-in)] text-rf-text"
                          : "bg-[var(--rf-bubble-ai)] text-[var(--rf-bubble-ai-text)]"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-70">
                        <span className="font-semibold uppercase tracking-wide">
                          {isCustomer ? "Customer" : "RescueFlow AI"}
                        </span>
                        {t.tag && (
                          <span className="rounded bg-black/15 px-1.5 py-0.5 font-mono">
                            {t.tag}
                          </span>
                        )}
                      </div>
                      <p className={showMask && isCustomer ? "font-mono text-[12px]" : ""}>
                        {showMask && t.masked ? t.masked : t.text}
                      </p>
                      {!isCustomer && (
                        <div className="mt-1 flex justify-end opacity-65">
                          <CheckCheck className="h-3.5 w-3.5" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Right telemetry sidebar */}
        <div className="flex flex-col justify-between gap-5 p-5 lg:col-span-4">
          <div className="space-y-4">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-rf-muted">
                Active Conversation Context
              </div>
              <div className="mt-2 font-mono text-sm font-semibold text-rf-text">
                {demo.awb} · {demo.brand}
              </div>
              <div className="mt-1 text-xs text-rf-muted">
                Script: {demo.script}
              </div>
            </div>

            <div className="rounded-xl border border-rf-border bg-rf-elevated p-3.5 text-xs">
              <div className="flex items-center gap-2 font-medium text-rf-text">
                <ShieldCheck className="h-4 w-4 text-rf-accent" />
                Verified Backend Outcome
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-rf-accent">
                {demo.outcome}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-rf-muted">
                Notice the AI distinguishes <strong>scheduled recovery</strong> from completed delivery, and never promises discounts or refunds.
              </p>
            </div>
          </div>

          <div className="text-[11px] text-rf-muted">
            Illustrative walkthrough modeled directly on Dellivery pilot pack v1.1 patterns (`sample_conversations.jsonl`).
          </div>
        </div>
      </div>
    </div>
  );
}
