/**
 * Reversible PII masking before sending ANY text to third-party LLMs (Gemini).
 * Satisfies Dellivery Legal requirement: zero customer phone numbers, emails,
 * names, AWBs, or street addresses in external AI logs.
 */

export interface PiiContext {
  customerName?: string | null;
  customerPhone?: string | null;
  awb?: string | null;
  existingAddressLine1?: string | null;
}

export interface MaskResult {
  maskedText: string;
  placeholders: Record<string, string>;
  redactedTypes: string[];
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
// Indian mobile numbers (with optional +91 / 0 / spaces / hyphens)
const PHONE_RE = /(?:\+91[\s-]?|0)?\b[6-9]\d{4}[\s-]?\d{5}\b/g;
// Shipment AWB identifiers (e.g. DLVSAMPLE100000, DLVE3F8100000)
const AWB_RE = /\bDLV[A-Z0-9]{6,18}\b/gi;
// Explicit street/house address patterns (preserving structure for parsing via placeholder)
const HOUSE_ADDR_RE =
  /\b(?:Flat|House|Plot|Door|H\.?\s*No\.?|Room|Apt|Apartment|B-\d+|A-\d+|C-\d+|D-\d+)\s*[A-Za-z0-9#/\-., ]{4,65}?(?=(?:,\s*(?:near|landmark|opp|opposite|behind|beside|பின்|पिन|pin|pincode)|[\.\n]|$))/gi;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskPii(input: string, ctx: PiiContext = {}): MaskResult {
  let maskedText = input;
  const placeholders: Record<string, string> = {};
  const redactedSet = new Set<string>();
  const counters: Record<string, number> = {};

  const put = (type: string, value: string): string => {
    const trimmed = value.trim();
    // Reuse same placeholder if exact value was already masked
    for (const [k, v] of Object.entries(placeholders)) {
      if (v === trimmed) return k;
    }
    counters[type] = (counters[type] || 0) + 1;
    const token = `[${type}_${counters[type]}]`;
    placeholders[token] = trimmed;
    redactedSet.add(type);
    return token;
  };

  // 1. Known customer identity fields first (exact matches)
  if (ctx.customerName && ctx.customerName.trim().length >= 3) {
    const re = new RegExp(escapeRegExp(ctx.customerName.trim()), "gi");
    if (re.test(maskedText)) {
      maskedText = maskedText.replace(re, (m) => put("NAME", m));
    }
  }

  if (ctx.customerPhone && ctx.customerPhone.replace(/\D/g, "").length >= 10) {
    const digits = ctx.customerPhone.replace(/\D/g, "").slice(-10);
    const re = new RegExp(`(?:\\+91[\\s-]?|0)?${digits.slice(0, 5)}[\\s-]?${digits.slice(5)}`, "g");
    if (re.test(maskedText)) {
      maskedText = maskedText.replace(re, (m) => put("PHONE", m));
    }
  }

  if (ctx.awb && ctx.awb.trim().length >= 5) {
    const re = new RegExp(escapeRegExp(ctx.awb.trim()), "gi");
    if (re.test(maskedText)) {
      maskedText = maskedText.replace(re, (m) => put("AWB", m));
    }
  }

  if (ctx.existingAddressLine1 && ctx.existingAddressLine1.trim().length >= 6) {
    const re = new RegExp(escapeRegExp(ctx.existingAddressLine1.trim()), "gi");
    if (re.test(maskedText)) {
      maskedText = maskedText.replace(re, (m) => put("ADDRESS", m));
    }
  }

  // 2. Pattern-based detection (emails, phones, AWBs, house/flat addresses)
  maskedText = maskedText.replace(EMAIL_RE, (m) => put("EMAIL", m));
  maskedText = maskedText.replace(PHONE_RE, (m) => put("PHONE", m));
  maskedText = maskedText.replace(AWB_RE, (m) => put("AWB", m));
  maskedText = maskedText.replace(HOUSE_ADDR_RE, (m) => {
    // Avoid double-masking already-tokenized strings
    if (m.includes("[ADDRESS_") || m.includes("[PHONE_")) return m;
    return put("ADDRESS", m);
  });

  // Note: 5/6-digit pincodes are masked as [PIN_n] before LLM call and restored
  // deterministically after extraction so the backend validates exact digits safely.
  maskedText = maskedText.replace(/\b\d{5,6}\b/g, (m) => {
    if (m.length === 5 || m.length === 6) {
      return put("PIN", m);
    }
    return m;
  });

  return {
    maskedText,
    placeholders,
    redactedTypes: [...redactedSet],
  };
}

export function restorePii(
  text: string | null | undefined,
  placeholders: Record<string, string>
): string | null {
  if (text == null) return null;
  let restored = text;
  // Sort by token length descending to avoid partial prefix replacement
  const entries = Object.entries(placeholders).sort((a, b) => b[0].length - a[0].length);
  for (const [token, original] of entries) {
    restored = restored.split(token).join(original);
  }
  return restored;
}

export function containsRawPii(text: string): boolean {
  const emailMatch = new RegExp(EMAIL_RE.source).test(text);
  const phoneMatch = new RegExp(PHONE_RE.source).test(text);
  const awbMatch = new RegExp(AWB_RE.source, "i").test(text);
  return emailMatch || phoneMatch || awbMatch;
}
