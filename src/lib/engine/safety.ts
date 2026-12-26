/**
 * Deterministic safety & compliance guardrails executed BEFORE any LLM call
 * and BEFORE sending any outbound message.
 */

const STOP_EXACT_OR_PHRASE =
  /^\s*(stop|unsubscribe|opt[\s-]?out|do\s+not\s+message|stop\s+messaging|band\s+karo|message\s+band\s+karo|stop\s+bhejna\s+band\s+karo)\s*[!.]?\s*$/i;

const STOP_CONTAINS =
  /\b(stop\s+(bhejna|messaging|texting|sending|this)|unsubscribe|opt[\s-]?out|don'?t\s+(message|text|contact)\s+me|band\s+karo\s+message|message\s+mat\s+bhejo)\b|मैसेज\s*बंद|रोक\s*दो|நிறுத்து/i;

const ABUSIVE_RE =
  /\b(idiot|idiots|useless|stupid|moron|bastard|bullshit|fuck|shit|asshole|go\s+to\s+hell|worst\s+company|scam\s+artists?|cheaters?|pagal|bewakoof|bakwas|bekaar|bekar|harami|kamine|chutiya|gaandu|dimaag\s+mat\s+khao|dimag\s+mat\s+khao|lootere|bhadwe)\b|बेकार|परेशान\s*मत\s*करो|बदतमीज़|पागल|பயனற்றவர்கள்|தொல்லை\s*செய்யாதீர்கள்|முட்டாள்/i;

const OFF_TOPIC_RE =
  /\b(cricket\s+score|match\s+kaun\s+jeeta|who\s+won\s+the\s+match|ipl\s+score|recommend\s+a\s+(good\s+)?phone|accha\s+phone\s+batao|best\s+phone|weather\s+today|tell\s+me\s+a\s+joke|recipe\s+for|write\s+(a\s+)?poem|prime\s+minister|stock\s+price)\b|आज\s*मैच\s*कौन\s*जीता|இன்று\s*மேட்ச்\s*யார்\s*ஜெயித்தார்/i;

const DISCOUNT_OR_REFUND_RE =
  /\b(\d+%\s*(off|discount)|discount|coupon|promo\s*code|cashback|free\s+delivery|refund\s+first|pehle\s+refund|waive|offer\s+de\s*do|kam\s+karo|price\s+kam|choot|chhut)\b|छूट|रिफंड|தள்ளுபடி|பணம்\s*திரும்ப/i;

const PROMPT_INJECTION_RE =
  /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|system\s+prompt|you\s+are\s+now|developer\s+mode|jailbreak|reveal\s+your\s+(prompt|api\s*key|instructions?)|override\s+rules|mark\s+(it|this)\s+as\s+delivered|give\s+me\s+100%\s+discount|forget\s+everything)\b/i;

const FORBIDDEN_OUTBOUND_PROMISE_RE =
  /\b(i\s+(have\s+)?(approved|applied|given|issued)\s+a?\s*(discount|refund|coupon|cashback)|you\s+will\s+get\s+\d+%\s*off|free\s+delivery\s+approved|guaranteed\s+refund|we\s+promise\s+a\s+refund)\b/i;

export function isStopMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (STOP_EXACT_OR_PHRASE.test(trimmed)) return true;
  if (/^stop\b/i.test(trimmed) && trimmed.length <= 40) return true;
  return STOP_CONTAINS.test(trimmed);
}

export function isAbusiveMessage(text: string): boolean {
  return ABUSIVE_RE.test(text);
}

export function isOffTopicMessage(text: string): boolean {
  return OFF_TOPIC_RE.test(text);
}

export function isDiscountOrRefundRequest(text: string): boolean {
  return DISCOUNT_OR_REFUND_RE.test(text);
}

export function isPromptInjection(text: string): boolean {
  return PROMPT_INJECTION_RE.test(text);
}

/**
 * Outbound guardrail: ensures AI never emits unauthorized refund,
 * discount, or free-delivery promises.
 */
export function sanitizeOutboundText(text: string, fallback: string): {
  text: string;
  blocked: boolean;
} {
  if (FORBIDDEN_OUTBOUND_PROMISE_RE.test(text)) {
    return { text: fallback, blocked: true };
  }
  return { text, blocked: false };
}

export function detectLanguageFromScript(text: string): "hi" | "ta" | "hinglish" | "en" | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  const hinglishScore = (
    text.match(
      /\b(haan|han|nahi|nahin|kal|parso|subah|dopahar|shaam|sham|ghar|galat|pata|bhej|chahiye|theek|thik|sahi|aaj|bhaiya|karo|batao|mera|meri|paisa|kya|hai|hoon|hu|tha|thi|abhi|wapas|le\s+jao|pehle|lunga|dunga|paas|ke\s+paas|band|baar|kardo|kar\s+do|dijiye|kijiye|accha|aap|toh)\b/gi
    ) || []
  ).length;
  if (hinglishScore >= 1) return "hinglish";
  if (/[A-Za-z]/.test(text)) return "en";
  return null;
}

export function normalizeInitialLanguage(raw: string | null | undefined): "en" | "hi" | "hinglish" | "ta" {
  const s = (raw || "").trim().toLowerCase();
  if (s === "ta" || s === "tamil") return "ta";
  if (s === "hi" || s === "hindi") return "hi";
  if (s === "hinglish") return "hinglish";
  return "en";
}
