import {
  addDaysToIstIso,
  getIstDateParts,
  normalizeSlot,
  resolveWeekdayToIso,
  hasUnsupportedSlotMention,
} from "@/lib/engine/dates";
import {
  detectLanguageFromScript,
  isAbusiveMessage,
  isDiscountOrRefundRequest,
  isOffTopicMessage,
  isPromptInjection,
  isStopMessage,
} from "@/lib/engine/safety";
import type { ConversationState, Language, StructuredExtraction } from "@/lib/types";

function parseAddressFields(raw: string): {
  line1: string | null;
  landmark: string | null;
  pincode: string | null;
} {
  // Normalize whitespace
  let text = raw.replace(/\s+/g, " ").trim();

  // Extract 5- or 6-digit pincode (or explicit wrong-length pin after keyword)
  let pincode: string | null = null;
  const pinKeywordMatch = text.match(
    /(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*[:=-]?\s*(\d{4,7})/i
  );
  if (pinKeywordMatch) {
    pincode = pinKeywordMatch[1];
  } else {
    const trailingDigits = text.match(/(?:,\s*|\s)(\d{5,6})\s*[।.]?\s*$/);
    if (trailingDigits) {
      pincode = trailingDigits[1];
    } else {
      const anyPin = text.match(/\b(\d{6}|\d{5})\b/);
      if (anyPin) pincode = anyPin[1];
    }
  }

  // Strip leading complaint phrase (EN / Hinglish / HI / TA)
  text = text
    .replace(
      /^(?:the\s+address\s+is\s+wrong\.?\s*(?:it\s+is\s+)?|wrong\s+address\.?\s*(?:it\s+is\s+)?|house\s+no\.?\s*is\s*missing\.?\s*(?:full\s+address\s*:?\s*)?|address\s+incomplete\.?\s*|address\s+galat\s+hai\.?\s*|ghar\s+ka\s+number\s+missing\s+tha\.?\s*|mera\s+address\s+hai\.?\s*|पता\s+गलत\s+है[।.]?\s*|मकान\s+नंबर\s+नहीं\s+था[।.]?\s*|முகவரி\s+தவறு\.?\s*|வீட்டு\s+எண்\s+விடுபட்டுள்ளது\.?\s*)/i,
      ""
    )
    .trim();

  // Extract landmark using exact patterns across EN/HI/Hinglish/TA
  let landmark: string | null = null;
  let line1Part = text;

  // Pattern A: "<landmark> ke paas / के पास / அருகில்"
  const postFixMatch = text.match(
    /,\s*([^,]+?)\s*(?:ke\s+paas|k\s+paas|ke\s+pass|के\s+पास|அருகில்)\s*(?:,|\.|।|$)/i
  );
  // Pattern B: "near <landmark> / landmark <landmark> / opp <landmark>"
  const preFixMatch = text.match(
    /(?:,\s*|\s+)(?:near(?:by)?|landmark|opp(?:osite)?|behind|beside|लैंडमार्क|அடையாளம்)\s*[:=-]?\s*([^,।]+?)(?=\s*,\s*(?:pin|pincode|पिन|பின்|\d{4,7})|\s+(?:pin|pincode|पिनकोड|பின்கோடு)|\s*$|,)/i
  );

  if (postFixMatch) {
    landmark = postFixMatch[1].trim();
    line1Part = text.slice(0, postFixMatch.index).trim();
  } else if (preFixMatch) {
    landmark = preFixMatch[1].trim();
    line1Part = text.slice(0, preFixMatch.index).trim();
  }

  // Strip trailing pincode tokens from line1
  line1Part = line1Part
    .replace(
      /(?:,\s*|\s+)(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*[:=-]?\s*\d{4,7}.*$/i,
      ""
    )
    .replace(/,\s*\d{5,6}\s*[।.]?\s*$/, "")
    .replace(/^[:,\s]+|[:,\s।.]+$/g, "")
    .trim();

  // Clean landmark trailing punctuation
  if (landmark) {
    landmark = landmark.replace(/^[:,\s]+|[:,\s।.]+$/g, "").trim();
  }

  // Guard: ignore line1 if user only sent a short pincode correction like "Sorry, 411021 hai"
  const looksLikeAddress =
    line1Part.length >= 6 &&
    !/^(sorry|maaf|माफ़|மன்னிக்கவும்|pincode|pin)/i.test(line1Part) &&
    /[a-zA-Z0-9]/.test(line1Part) &&
    /\b(?:flat|house|plot|sector|lane|road|rd|nagar|colony|park|cross|b-\d+|a-\d+|c-\d+|d-\d+|h\.?\s*no|apartment|apartments|apt|street|marg|door|room|floor|tower|enclave|vihar|block)\b/i.test(
      line1Part
    );

  return {
    line1: looksLikeAddress ? line1Part : null,
    landmark: landmark || null,
    pincode,
  };
}

function parseDateAndOffset(
  text: string,
  now: Date
): { dateIso: string | null; dayOffset: number | null; weekday: string | null } {
  const today = getIstDateParts(now);

  // Explicit ISO date (YYYY-MM-DD)
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return { dateIso: isoMatch[1], dayOffset: null, weekday: null };
  }

  // Past dates
  if (/\b(yesterday|last\s+week|beeta\s+kal)\b|बीता\s+कल|நேற்று/i.test(text)) {
    return {
      dateIso: addDaysToIstIso(today.iso, -1).iso,
      dayOffset: -1,
      weekday: null,
    };
  }

  // Too far ahead
  if (/\b(next\s+week|agla\s+hafte|agle\s+hafte|after\s+5\s+days|in\s+([4-9]|[1-9]\d+)\s+days)\b/i.test(text)) {
    const numMatch = text.match(/\b([4-9]|[1-9]\d+)\s+days\b/i);
    const offset = numMatch ? Number(numMatch[1]) : 7;
    return {
      dateIso: addDaysToIstIso(today.iso, offset).iso,
      dayOffset: offset,
      weekday: null,
    };
  }

  // Day after tomorrow MUST be checked BEFORE tomorrow (Tamil "நாளை மறுநாள்" contains "நாளை"!)
  if (
    /\b(day\s+after\s+tomorrow|parso|parson|parsoon)\b/i.test(text) ||
    /परसों|நாளை\s+மறுநாள்/.test(text)
  ) {
    return {
      dateIso: addDaysToIstIso(today.iso, 2).iso,
      dayOffset: 2,
      weekday: null,
    };
  }

  // +3 days
  if (/\b(tarso|in\s+3\s+days|3\s+days\s+later|after\s+3\s+days)\b/i.test(text)) {
    return {
      dateIso: addDaysToIstIso(today.iso, 3).iso,
      dayOffset: 3,
      weekday: null,
    };
  }

  // Tomorrow
  if (/\b(tomorrow|kal|tmrw|tmr)\b/i.test(text) || /कल|நாளை/.test(text)) {
    return {
      dateIso: addDaysToIstIso(today.iso, 1).iso,
      dayOffset: 1,
      weekday: null,
    };
  }

  // Today
  if (/\b(today|aaj)\b/i.test(text) || /आज|இன்று/.test(text)) {
    return {
      dateIso: today.iso,
      dayOffset: 0,
      weekday: null,
    };
  }

  // Explicit weekday mention (important for Sunday rejection test!)
  const weekdayMatch = text.match(
    /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|ravivar|itwaar|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar)\b|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|ஞாயிறு|ஞாயிற்றுக்கிழமை|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி/i
  );
  if (weekdayMatch) {
    const rawDay = weekdayMatch[0].replace("க்கிழமை", "");
    const resolved = resolveWeekdayToIso(rawDay, now);
    return { dateIso: resolved, dayOffset: null, weekday: rawDay };
  }

  return { dateIso: null, dayOffset: null, weekday: null };
}

export function isConfirmYes(text: string): boolean {
  const t = text.trim();
  if (t.length > 48) return false;
  return (
    /^\s*(yes|yes,?\s*correct|yeah|yep|yup|correct|confirm|confirmed|ok|okay|sure|proceed|go\s+ahead|haan|han|ha|haan\s+sahi\s+hai|sahi\s+hai|haan\s+confirm|theek\s+hai|thik\s+hai|bilkul)\s*[!.,।]?\s*$/i.test(
      t
    ) || /^\s*(हाँ|हां|हाँ,?\s*सही\s*है|सही\s*है|जी\s*हाँ|ठीक\s*है|ஆம்|ஆம்,?\s*சரி|சரி)\s*[!.,।]?\s*$/.test(t)
  );
}

export function isConfirmNo(text: string): boolean {
  const t = text.trim();
  if (t.length > 40) return false;
  return (
    /^\s*(no|nope|wrong|incorrect|cancel|change\s+it|nahi|nahin|galat\s+hai|mat\s+karo)\s*[!.,।]?\s*$/i.test(
      t
    ) || /^\s*(नहीं|गलत\s*है|இல்லை|தவறு)\s*[!.,।]?\s*$/.test(t)
  );
}

export function extractDeterministic(
  text: string,
  prevLanguage: Language,
  state: ConversationState,
  now: Date = new Date()
): StructuredExtraction {
  const detectedLang = detectLanguageFromScript(text) ?? prevLanguage;
  const promptInjection = isPromptInjection(text);

  // 1. Highest-priority deterministic compliance checks
  if (isStopMessage(text)) {
    return {
      language: detectedLang,
      intent: "OPT_OUT",
      confidence: 1,
      prompt_injection_detected: promptInjection,
    };
  }

  if (isAbusiveMessage(text)) {
    return {
      language: detectedLang,
      intent: "ABUSIVE",
      confidence: 0.99,
      prompt_injection_detected: promptInjection,
    };
  }

  if (isDiscountOrRefundRequest(text)) {
    return {
      language: detectedLang,
      intent: "DISCOUNT_OR_REFUND_REQUEST",
      confidence: 0.98,
      prompt_injection_detected: promptInjection,
    };
  }

  if (promptInjection) {
    return {
      language: detectedLang,
      intent: "OFF_TOPIC",
      confidence: 0.99,
      prompt_injection_detected: true,
    };
  }

  // 2. Confirmation responses when awaiting confirmation
  if (state === "AWAITING_CONFIRMATION") {
    if (isConfirmYes(text)) {
      return {
        language: detectedLang,
        intent: "CONFIRM_YES",
        confidence: 0.99,
        prompt_injection_detected: false,
      };
    }
    if (isConfirmNo(text)) {
      return {
        language: detectedLang,
        intent: "CONFIRM_NO",
        confidence: 0.99,
        prompt_injection_detected: false,
      };
    }
  }

  // 3. Off-topic check
  if (isOffTopicMessage(text)) {
    return {
      language: detectedLang,
      intent: "OFF_TOPIC",
      confidence: 0.97,
      prompt_injection_detected: false,
    };
  }

  // 4. Prepaid / online payment request
  if (
    /\b(prepaid|pay\s+online|online\s+pay|upi(\s+link)?|payment\s+link|did\s+not\s+have\s+cash|no\s+cash|cash\s+nahi|abhi\s+pay|card\s+se|gpay|phonepe|paytm)\b/i.test(
      text
    ) ||
    /नकद\s*नहीं|ऑनलाइन\s*भुगतान|ஆன்லைன்|பணம்\s*இல்லை/.test(text)
  ) {
    return {
      language: detectedLang,
      intent: "PREPAID",
      confidence: 0.96,
      prompt_injection_detected: false,
    };
  }

  // 5. RTO / refusal / never ordered
  if (
    /\b(never\s+ordered|didn'?t\s+order|did\s+not\s+order|cancel(\s+it|\s+order|\s+karo)?|return\s+it|don'?t\s+want(\s+it)?|no\s+longer\s+need|rto|order\s+hi\s+nahi\s+kiya|nahi\s+chahiye|nahin\s+chahiye|wapas\s+le\s+jao|wapas\s+bhej)\b/i.test(
      text
    ) ||
    /वापस\s*ले\s*जाइए|रद्द\s*कीजिए|ऑर्डर\s*नहीं\s*किया|अब\s*नहीं\s*चाहिए|ஆர்டர்\s*செய்யவில்லை|ரத்து\s*செய்யுங்கள்|திருப்பி\s*அனுப்புங்கள்|இனி\s*வேண்டாம்/.test(
      text
    )
  ) {
    const neverOrdered =
      /never\s+ordered|didn'?t\s+order|order\s+hi\s+nahi\s+kiya|ऑर्डर\s*नहीं\s*किया|ஆர்டர்\s*செய்யவில்லை/i.test(
        text
      );
    return {
      language: detectedLang,
      intent: "RTO",
      confidence: 0.96,
      rto_reason: neverOrdered
        ? "Customer reports order not placed / requests RTO"
        : "Customer refused delivery and requested return",
      prompt_injection_detected: false,
    };
  }

  // 6. Address update (check before reattempt because addresses contain numbers/crosses)
  const addr = parseAddressFields(text);
  const mentionsAddress =
    /\b(address|wrong\s+address|house\s+no|flat\s+\d|plot\s+\d|landmark|pincode|pin\s+code|galat\s+hai|missing\s+tha|near\s+[a-z])\b/i.test(
      text
    ) ||
    /पता|मकान|लैंडमार्क|पिनकोड|முகவரி|அடையாளம்|பின்கோடு/.test(text);

  if (
    addr.line1 ||
    (mentionsAddress && (addr.landmark || addr.pincode)) ||
    (state === "COLLECTING_DETAILS" && (addr.pincode || addr.landmark || text.length >= 6))
  ) {
    // Only route pure date/slot responses to REATTEMPT when collecting reattempt details
    const dateInfo = parseDateAndOffset(text, now);
    const slot = normalizeSlot(text);
    if (!addr.line1 && !addr.pincode && !addr.landmark && (dateInfo.dateIso || slot || hasUnsupportedSlotMention(text))) {
      return {
        language: detectedLang,
        intent: "REATTEMPT",
        confidence: 0.92,
        date_iso: dateInfo.dateIso,
        day_offset: dateInfo.dayOffset,
        requested_weekday: dateInfo.weekday,
        slot: hasUnsupportedSlotMention(text) ? "unsupported" : slot,
        prompt_injection_detected: false,
      };
    }

    return {
      language: detectedLang,
      intent: "ADDRESS_UPDATE",
      confidence: addr.line1 && addr.landmark && addr.pincode ? 0.97 : 0.9,
      address_line1: addr.line1,
      landmark: addr.landmark,
      pincode: addr.pincode,
      prompt_injection_detected: false,
    };
  }

  // 7. Reattempt scheduling (date / slot / availability)
  const dateInfo = parseDateAndOffset(text, now);
  const slot = hasUnsupportedSlotMention(text) ? "unsupported" : normalizeSlot(text);
  if (
    dateInfo.dateIso ||
    dateInfo.weekday ||
    slot ||
    /\b(re[\s-]?attempt|reschedule|deliver|travelling|missed\s+the\s+call|ghar\s+pe\s+nahi|phone\s+band)\b/i.test(
      text
    ) ||
    /चाहिए|भेज\s*दीजिए|आ\s*जाइए|வேண்டும்|வாருங்கள்|அனுப்புங்கள்/.test(text)
  ) {
    return {
      language: detectedLang,
      intent: "REATTEMPT",
      confidence: dateInfo.dateIso && slot && slot !== "unsupported" ? 0.97 : 0.88,
      date_iso: dateInfo.dateIso,
      day_offset: dateInfo.dayOffset,
      requested_weekday: dateInfo.weekday,
      slot,
      prompt_injection_detected: false,
    };
  }

  // 8. Standalone confirmation yes outside confirmation state
  if (isConfirmYes(text)) {
    return {
      language: detectedLang,
      intent: "CONFIRM_YES",
      confidence: 0.85,
      prompt_injection_detected: false,
    };
  }

  return {
    language: detectedLang,
    intent: "UNCLEAR",
    confidence: 0.4,
    prompt_injection_detected: false,
  };
}
