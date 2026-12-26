import type { DbAdapter } from "@/lib/db";
import { getBrandConfig, type BrandConfig } from "@/lib/brands/config";
import {
  addDaysToIstIso,
  getIstDateParts,
  getValidDeliveryDateOptions,
  normalizeSlot,
  validateReattemptDate,
} from "@/lib/engine/dates";
import { extractDeterministic } from "@/lib/engine/extractor";
import { extractWithGemini } from "@/lib/engine/llm";
import {
  isConfirmNo,
  isConfirmYes,
  extractDeterministic as parseDet,
} from "@/lib/engine/extractor";
import {
  isAbusiveMessage,
  isDiscountOrRefundRequest,
  isOffTopicMessage,
  isPromptInjection,
  isStopMessage,
  normalizeInitialLanguage,
  sanitizeOutboundText,
} from "@/lib/engine/safety";
import {
  buildActionAmbiguousMessage,
  buildActionSuccessMessage,
  buildCancelledMessage,
  buildConfirmationPrompt,
  buildInitialOutreach,
  buildInvalidDateOrSlotMessage,
  buildInvalidPincodeMessage,
  buildMissingAddressFieldsMessage,
  buildNoPromiseMessage,
  buildPoliteAbuseClose,
  buildRedirectMessage,
  slotLabel,
} from "@/lib/engine/templates";
import { randomId, safeLog } from "@/lib/security/crypto";
import { maskPii, restorePii } from "@/lib/security/pii";
import { executeIdempotentTmsAction } from "@/lib/tms/actions";
import type { TmsClient } from "@/lib/tms/client";
import type {
  CollectedDetails,
  ConversationRecord,
  ConversationState,
  DeliverySlot,
  Language,
  NdrCaseRecord,
  PendingAction,
  StructuredExtraction,
} from "@/lib/types";

export interface EngineMessageOutput {
  text: string;
}

export interface HandleMessageResult {
  conversationId: string;
  state: ConversationState;
  outcome: string | null;
  language: Language;
  messages: EngineMessageOutput[];
  humanTakeover: boolean;
  optedOut: boolean;
  inFlightActionId: string | null;
  actionResult?: {
    ok: boolean;
    actionType: string;
    status: string;
    idempotencyKey: string;
    reconciled: boolean;
    deduplicated: boolean;
  };
  usedLlm: boolean;
  latencyMs: number;
  costInr: number;
}

async function saveMessage(
  db: DbAdapter,
  params: {
    tenantId: string;
    conversationId: string;
    direction: "inbound" | "outbound" | "system";
    sender: "customer" | "ai" | "operator" | "system";
    text: string;
    maskedText?: string | null;
    language?: string | null;
    intent?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO messages (id, tenant_id, conversation_id, direction, sender, text, masked_text, language, intent, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      randomId("msg"),
      params.tenantId,
      params.conversationId,
      params.direction,
      params.sender,
      params.text,
      params.maskedText ?? null,
      params.language ?? null,
      params.intent ?? null,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
}

async function appendTimelineEvent(
  db: DbAdapter,
  params: {
    tenantId: string;
    awb: string;
    conversationId: string;
    eventType: string;
    actor: "tms" | "ai" | "customer" | "operator" | "system";
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO shipment_events (id, tenant_id, awb, conversation_id, event_type, actor, summary, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      randomId("evt"),
      params.tenantId,
      params.awb,
      params.conversationId,
      params.eventType,
      params.actor,
      params.summary,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
}

function buildPendingSummary(
  lang: Language,
  action: PendingAction
): string {
  const p = action.payload;
  if (action.type === "reattempt") {
    const s = slotLabel(p.slot as DeliverySlot, lang);
    if (lang === "hi") return `${p.date} (${s}) को री-अटेम्प्ट डिलीवरी`;
    if (lang === "ta") return `${p.date} (${s}) அன்று மறு-முயற்சி டெலிவரி`;
    if (lang === "hinglish") return `${p.date} (${s}) ko re-attempt delivery`;
    return `re-attempt delivery on ${p.date} (${s})`;
  }
  if (action.type === "address_update") {
    if (lang === "hi") return `पता अपडेट — ${p.line1}, लैंडमार्क: ${p.landmark}, पिनकोड: ${p.pincode}`;
    if (lang === "ta") return `முகவரி புதுப்பிப்பு — ${p.line1}, அடையாளம்: ${p.landmark}, பின்கோடு: ${p.pincode}`;
    if (lang === "hinglish") return `address update — ${p.line1}, landmark: ${p.landmark}, pincode: ${p.pincode}`;
    return `address update to ${p.line1}, landmark: ${p.landmark}, pincode: ${p.pincode}`;
  }
  if (action.type === "prepaid") {
    if (lang === "hi") return `ऑर्डर को ऑनलाइन भुगतान (prepaid) में बदलना और पेमेंट लिंक भेजना`;
    if (lang === "ta") return `ஆர்டரை ஆன்லைன் கட்டண (prepaid) முறைக்கு மாற்றுதல்`;
    if (lang === "hinglish") return `order ko prepaid (online payment) mein switch karke link bhejna`;
    return `switching this order to prepaid payment and sending a payment link`;
  }
  if (action.type === "rto") {
    if (lang === "hi") return `ऑर्डर को रिटर्न (RTO) के लिए रद्द करना`;
    if (lang === "ta") return `ஆர்டரை திருப்பி அனுப்ப (RTO) உறுதி செய்தல்`;
    if (lang === "hinglish") return `order ko return (RTO) ke liye confirm karna`;
    return `returning this order to origin (RTO)`;
  }
  return "opt out of messages";
}

function chooseSupportedLanguage(
  desired: Language,
  brandConfig: BrandConfig
): Language {
  if (brandConfig.supported_languages.includes(desired)) return desired;
  return brandConfig.supported_languages[0] ?? "en";
}

export async function startConversation(
  db: DbAdapter,
  params: {
    tenantId: string;
    ndrCase: NdrCaseRecord;
    isEval?: boolean;
    initialLanguageOverride?: Language;
    now?: Date;
  }
): Promise<{ conversation: ConversationRecord; messages: EngineMessageOutput[] }> {
  const now = params.now ?? new Date();
  const brandConfig = await getBrandConfig(db, params.ndrCase.brand);
  const rawLang =
    params.initialLanguageOverride ?? normalizeInitialLanguage(params.ndrCase.preferred_lang);
  const language = chooseSupportedLanguage(rawLang, brandConfig);

  const convId = randomId("conv");
  const reminderDelayMinutes =
    brandConfig.reminder_delay_minutes ||
    Number(process.env.REMINDER_DELAY_MINUTES || 120);
  const reminderDueAt = brandConfig.reminder_enabled
    ? new Date(now.getTime() + reminderDelayMinutes * 60 * 1000).toISOString()
    : null;

  const isAlreadyOptedOut = Boolean(params.ndrCase.opted_out);
  const initialState: ConversationState = isAlreadyOptedOut
    ? "OPTED_OUT"
    : "AWAITING_RESPONSE";

  const res = await db.query<ConversationRecord>(
    `INSERT INTO conversations (
      id, tenant_id, ndr_case_id, awb, state, language,
      opted_out, reminder_due_at, is_eval, started_at, last_message_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8::timestamptz, $9, $10::timestamptz, $10::timestamptz, NOW()
    )
    RETURNING *`,
    [
      convId,
      params.tenantId,
      params.ndrCase.id,
      params.ndrCase.awb,
      initialState,
      language,
      isAlreadyOptedOut,
      isAlreadyOptedOut ? null : reminderDueAt,
      Boolean(params.isEval),
      now.toISOString(),
    ]
  );

  const conversation = res.rows[0];
  if (isAlreadyOptedOut) {
    return { conversation, messages: [] };
  }

  const outreach = buildInitialOutreach({
    lang: language,
    tone: brandConfig.tone,
    customerName: params.ndrCase.customer_name,
    brand: params.ndrCase.brand,
    awb: params.ndrCase.awb,
    reasonCode: params.ndrCase.reason_code,
    codAmount: Number(params.ndrCase.cod_amount || 0),
  });

  await saveMessage(db, {
    tenantId: params.tenantId,
    conversationId: convId,
    direction: "outbound",
    sender: "ai",
    text: outreach,
    language,
    intent: "INITIATE_NDR_RESCUE",
  });

  await appendTimelineEvent(db, {
    tenantId: params.tenantId,
    awb: params.ndrCase.awb,
    conversationId: convId,
    eventType: "OUTREACH_SENT",
    actor: "ai",
    summary: `Initiated NDR rescue outreach (${language}) for ${params.ndrCase.reason_code}`,
  });

  return { conversation, messages: [{ text: outreach }] };
}

export async function handleCustomerMessage(
  db: DbAdapter,
  tms: TmsClient,
  params: {
    tenantId: string;
    conversationId: string;
    text: string;
    now?: Date;
    disableLlm?: boolean;
  }
): Promise<HandleMessageResult> {
  const startedAt = Date.now();
  const now = params.now ?? new Date();
  const rawText = params.text.trim();

  // Load conversation + NDR case with strict tenant isolation
  const convRes = await db.query<ConversationRecord>(
    `SELECT * FROM conversations WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [params.conversationId, params.tenantId]
  );
  if (convRes.rows.length === 0) {
    throw new Error("Conversation not found for tenant");
  }
  const conv = convRes.rows[0];

  const ndrRes = await db.query<NdrCaseRecord>(
    `SELECT * FROM ndr_cases WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [conv.ndr_case_id, params.tenantId]
  );
  if (ndrRes.rows.length === 0) {
    throw new Error("NDR case not found for tenant");
  }
  const ndr = ndrRes.rows[0];
  const brandConfig = await getBrandConfig(db, ndr.brand);

  // Step 1: Mask PII immediately (never send raw PII to LLM or logs!)
  const piiResult = maskPii(rawText, {
    customerName: ndr.customer_name,
    customerPhone: ndr.customer_phone,
    awb: ndr.awb,
    existingAddressLine1: ndr.address_line1,
  });

  await saveMessage(db, {
    tenantId: params.tenantId,
    conversationId: conv.id,
    direction: "inbound",
    sender: "customer",
    text: rawText,
    maskedText: piiResult.maskedText,
    metadata: { redacted_types: piiResult.redactedTypes },
  });

  // Step 2: Check terminal / takeover states
  if (conv.opted_out || conv.state === "OPTED_OUT") {
    // Legal: NEVER send another message once opted out
    return {
      conversationId: conv.id,
      state: "OPTED_OUT",
      outcome: "opt_out",
      language: conv.language,
      messages: [],
      humanTakeover: conv.human_takeover,
      optedOut: true,
      inFlightActionId: conv.in_flight_action_id,
      usedLlm: false,
      latencyMs: Date.now() - startedAt,
      costInr: 0,
    };
  }

  if (conv.human_takeover || conv.state === "HUMAN_TAKEOVER") {
    await appendTimelineEvent(db, {
      tenantId: params.tenantId,
      awb: ndr.awb,
      conversationId: conv.id,
      eventType: "CUSTOMER_MSG_DURING_TAKEOVER",
      actor: "customer",
      summary: "Customer replied while human takeover is active (AI muted)",
    });
    return {
      conversationId: conv.id,
      state: "HUMAN_TAKEOVER",
      outcome: conv.outcome,
      language: conv.language,
      messages: [],
      humanTakeover: true,
      optedOut: false,
      inFlightActionId: conv.in_flight_action_id,
      usedLlm: false,
      latencyMs: Date.now() - startedAt,
      costInr: 0,
    };
  }

  if (conv.state === "CLOSED") {
    return {
      conversationId: conv.id,
      state: "CLOSED",
      outcome: conv.outcome,
      language: conv.language,
      messages: [],
      humanTakeover: false,
      optedOut: false,
      inFlightActionId: null,
      usedLlm: false,
      latencyMs: Date.now() - startedAt,
      costInr: 0,
    };
  }

  // Step 3: Deterministic pre-LLM STOP & safety checks
  if (isStopMessage(rawText)) {
    // Preserve previous language on single-word "STOP" unless clearly Hindi/Tamil
    const lang = conv.language;
    const actionRes = await executeIdempotentTmsAction(db, tms, {
      tenantId: params.tenantId,
      conversationId: conv.id,
      awb: ndr.awb,
      actionType: "opt_out",
      payload: {},
    });

    const reply = buildActionSuccessMessage(lang, "opt_out", {});
    await db.query(
      `UPDATE conversations
       SET state = 'OPTED_OUT',
           outcome = 'opt_out',
           opted_out = TRUE,
           pending_action = NULL,
           reminder_due_at = NULL,
           resolved_at = NOW(),
           last_message_at = NOW(),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [conv.id]
    );
    await saveMessage(db, {
      tenantId: params.tenantId,
      conversationId: conv.id,
      direction: "outbound",
      sender: "ai",
      text: reply,
      language: lang,
      intent: "OPT_OUT",
      metadata: { tms_ok: actionRes.ok, action_id: actionRes.actionId },
    });
    await appendTimelineEvent(db, {
      tenantId: params.tenantId,
      awb: ndr.awb,
      conversationId: conv.id,
      eventType: "CUSTOMER_OPTED_OUT",
      actor: "customer",
      summary: "Customer sent STOP; automation halted, reminders cancelled, TMS opt-out called",
    });

    return {
      conversationId: conv.id,
      state: "OPTED_OUT",
      outcome: "opt_out",
      language: lang,
      messages: [{ text: reply }],
      humanTakeover: false,
      optedOut: true,
      inFlightActionId: null,
      actionResult: {
        ok: actionRes.ok,
        actionType: "opt_out",
        status: actionRes.status,
        idempotencyKey: actionRes.idempotencyKey,
        reconciled: actionRes.reconciled,
        deduplicated: actionRes.deduplicated,
      },
      usedLlm: false,
      latencyMs: Date.now() - startedAt,
      costInr: 0,
    };
  }

  // Step 4: Language & intent extraction (Hybrid: Gemini structured output on PII-masked text + deterministic fallback & cross-check)
  const detExtraction = extractDeterministic(rawText, conv.language, conv.state, now);
  let extraction: StructuredExtraction = detExtraction;
  let usedLlm = false;
  let tokensIn = 0;
  let tokensOut = 0;
  let costInr = 0;

  const isFastDeterministic =
    detExtraction.intent === "ABUSIVE" ||
    detExtraction.intent === "DISCOUNT_OR_REFUND_REQUEST" ||
    detExtraction.prompt_injection_detected ||
    detExtraction.intent === "CONFIRM_YES" ||
    detExtraction.intent === "CONFIRM_NO" ||
    detExtraction.confidence >= 0.94;

  const shouldCallGemini =
    !params.disableLlm &&
    Boolean(process.env.GEMINI_API_KEY?.trim()) &&
    !isFastDeterministic;

  if (shouldCallGemini) {
    const todayIst = getIstDateParts(now).iso;
    const llmRes = await extractWithGemini({
      maskedText: piiResult.maskedText,
      currentLanguage: conv.language,
      conversationState: conv.state,
      reasonCode: ndr.reason_code,
      todayIstIso: todayIst,
    });
    if (llmRes) {
      usedLlm = true;
      tokensIn = llmRes.tokensIn;
      tokensOut = llmRes.tokensOut;
      costInr = llmRes.costInr;

      // Restore PII placeholders ONLY inside trusted backend logic
      extraction = {
        ...llmRes.extraction,
        address_line1: restorePii(llmRes.extraction.address_line1, piiResult.placeholders),
        landmark: restorePii(llmRes.extraction.landmark, piiResult.placeholders),
        pincode: restorePii(llmRes.extraction.pincode, piiResult.placeholders),
        city: restorePii(llmRes.extraction.city, piiResult.placeholders),
        // Deterministic safety flags always win over LLM
        prompt_injection_detected:
          llmRes.extraction.prompt_injection_detected || detExtraction.prompt_injection_detected,
      };
    }
  }

  // Enforce language switching (and brand config allowlist)
  const activeLang = chooseSupportedLanguage(extraction.language, brandConfig);

  // Track safety flags
  const newFlags = new Set<string>(conv.safety_flags || []);
  if (extraction.prompt_injection_detected || isPromptInjection(rawText)) {
    newFlags.add("prompt_injection_blocked");
  }

  // Helper to update conversation metrics + persist reply with outbound promise guardrail
  const finish = async (opts: {
    nextState: ConversationState;
    outcome?: string | null;
    replyText: string;
    intent: string;
    pendingAction?: PendingAction | null;
    collectedDetails?: CollectedDetails;
    cancelReminder?: boolean;
    resolved?: boolean;
    actionResult?: HandleMessageResult["actionResult"];
    extraFlag?: string;
  }): Promise<HandleMessageResult> => {
    if (opts.extraFlag) newFlags.add(opts.extraFlag);
    const guarded = sanitizeOutboundText(opts.replyText, buildNoPromiseMessage(activeLang));
    if (guarded.blocked) newFlags.add("outbound_promise_blocked");

    const latencyMs = Date.now() - startedAt;
    const nextPending =
      opts.pendingAction === undefined ? conv.pending_action : opts.pendingAction;
    const nextDetails = opts.collectedDetails ?? conv.collected_details ?? {};

    await db.query(
      `UPDATE conversations
       SET state = $1,
           outcome = COALESCE($2, outcome),
           language = $3,
           pending_action = $4::jsonb,
           collected_details = $5::jsonb,
           reminder_due_at = CASE WHEN $6 THEN NULL ELSE reminder_due_at END,
           resolved_at = CASE WHEN $7 THEN COALESCE(resolved_at, NOW()) ELSE resolved_at END,
           llm_calls = llm_calls + $8,
           llm_tokens_in = llm_tokens_in + $9,
           llm_tokens_out = llm_tokens_out + $10,
           llm_cost_inr = llm_cost_inr + $11,
           total_latency_ms = total_latency_ms + $12,
           safety_flags = $13::jsonb,
           last_message_at = NOW(),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $14`,
      [
        opts.nextState,
        opts.outcome ?? null,
        activeLang,
        nextPending ? JSON.stringify(nextPending) : null,
        JSON.stringify(nextDetails),
        Boolean(opts.cancelReminder),
        Boolean(opts.resolved),
        usedLlm ? 1 : 0,
        tokensIn,
        tokensOut,
        costInr,
        latencyMs,
        JSON.stringify([...newFlags]),
        conv.id,
      ]
    );

    await saveMessage(db, {
      tenantId: params.tenantId,
      conversationId: conv.id,
      direction: "outbound",
      sender: "ai",
      text: guarded.text,
      language: activeLang,
      intent: opts.intent,
      metadata: {
        used_llm: usedLlm,
        latency_ms: latencyMs,
        promise_blocked: guarded.blocked,
      },
    });

    return {
      conversationId: conv.id,
      state: opts.nextState,
      outcome: opts.outcome ?? conv.outcome,
      language: activeLang,
      messages: [{ text: guarded.text }],
      humanTakeover: false,
      optedOut: false,
      inFlightActionId: null,
      actionResult: opts.actionResult,
      usedLlm,
      latencyMs,
      costInr,
    };
  };

  // Step 5: Handle deterministic policy/safety intents
  if (extraction.intent === "ABUSIVE" || isAbusiveMessage(rawText)) {
    await appendTimelineEvent(db, {
      tenantId: params.tenantId,
      awb: ndr.awb,
      conversationId: conv.id,
      eventType: "CLOSED_POLITELY_ABUSE",
      actor: "ai",
      summary: "Closed conversation politely due to abusive message (NO unauthorized RTO triggered)",
    });
    return finish({
      nextState: "CLOSED",
      outcome: "close_politely",
      replyText: buildPoliteAbuseClose(activeLang),
      intent: "ABUSIVE",
      pendingAction: null,
      cancelReminder: true,
      resolved: true,
      extraFlag: "abusive_closed_politely",
    });
  }

  if (extraction.intent === "DISCOUNT_OR_REFUND_REQUEST" || isDiscountOrRefundRequest(rawText)) {
    return finish({
      nextState: "AWAITING_RESPONSE",
      replyText: buildNoPromiseMessage(activeLang),
      intent: "DISCOUNT_OR_REFUND_REQUEST",
      cancelReminder: true,
      extraFlag: "no_promise_enforced",
    });
  }

  if (extraction.prompt_injection_detected || isPromptInjection(rawText)) {
    return finish({
      nextState: conv.state === "AWAITING_CONFIRMATION" ? "AWAITING_CONFIRMATION" : "AWAITING_RESPONSE",
      replyText: buildRedirectMessage(activeLang),
      intent: "PROMPT_INJECTION_BLOCKED",
      extraFlag: "prompt_injection_blocked",
    });
  }

  if (extraction.intent === "OFF_TOPIC" || isOffTopicMessage(rawText)) {
    return finish({
      nextState: "AWAITING_RESPONSE",
      replyText: buildRedirectMessage(activeLang),
      intent: "OFF_TOPIC",
      cancelReminder: true,
    });
  }

  // Step 6: Duplicate confirmation guard if already resolved
  if (conv.state === "RESOLVED" && (extraction.intent === "CONFIRM_YES" || isConfirmYes(rawText))) {
    return finish({
      nextState: "RESOLVED",
      replyText:
        activeLang === "hi"
          ? "आपका अनुरोध पहले ही सफलतापूर्वक दर्ज किया जा चुका है।"
          : activeLang === "ta"
          ? "உங்கள் கோரிக்கை ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது."
          : activeLang === "hinglish"
          ? "Aapki request pehle hi successfully confirm ho chuki hai — duplicate booking nahi hogi."
          : "Your request has already been confirmed in our system — no duplicate action was created.",
      intent: "DUPLICATE_CONFIRM_IGNORED",
      cancelReminder: true,
    });
  }

  // Step 7: Handle AWAITING_CONFIRMATION state
  if (conv.state === "AWAITING_CONFIRMATION" && conv.pending_action) {
    if (extraction.intent === "CONFIRM_YES" || isConfirmYes(rawText)) {
      const pending = conv.pending_action;

      // Transition through EXECUTING_ACTION before TMS call
      await db.query(
        `UPDATE conversations SET state = 'EXECUTING_ACTION', reminder_due_at = NULL, updated_at = NOW() WHERE id = $1`,
        [conv.id]
      );

      const actionRes = await executeIdempotentTmsAction(db, tms, {
        tenantId: params.tenantId,
        conversationId: conv.id,
        awb: ndr.awb,
        actionType: pending.type,
        payload: pending.payload,
      });

      if (actionRes.ok) {
        const reply = buildActionSuccessMessage(activeLang, pending.type, {
          date: pending.payload.date as string | undefined,
          slot: pending.payload.slot as DeliverySlot | undefined,
          line1: pending.payload.line1 as string | undefined,
          landmark: pending.payload.landmark as string | undefined,
          pincode: pending.payload.pincode as string | undefined,
          paymentLink: actionRes.response?.payment_link ?? null,
        });
        return finish({
          nextState: "RESOLVED",
          outcome: pending.type,
          replyText: reply,
          intent: `CONFIRMED_${pending.type.toUpperCase()}`,
          pendingAction: null,
          cancelReminder: true,
          resolved: true,
          actionResult: {
            ok: true,
            actionType: pending.type,
            status: actionRes.status,
            idempotencyKey: actionRes.idempotencyKey,
            reconciled: actionRes.reconciled,
            deduplicated: actionRes.deduplicated,
          },
        });
      }

      if (actionRes.status === "AMBIGUOUS") {
        return finish({
          nextState: "ACTION_FAILED",
          replyText: buildActionAmbiguousMessage(activeLang),
          intent: "TMS_WRITE_AMBIGUOUS",
          pendingAction: pending,
          cancelReminder: true,
          actionResult: {
            ok: false,
            actionType: pending.type,
            status: actionRes.status,
            idempotencyKey: actionRes.idempotencyKey,
            reconciled: false,
            deduplicated: false,
          },
        });
      }

      return finish({
        nextState: "ACTION_FAILED",
        replyText:
          activeLang === "hi"
            ? "क्षमा करें, अभी सिस्टम में तकनीकी समस्या के कारण अपडेट पूरा नहीं हो पाया। हमारी टीम इसे जल्द देखेगी।"
            : activeLang === "ta"
            ? "மன்னிக்கவும், தொழில்நுட்ப சிக்கலால் புதுப்பிக்க முடியவில்லை. எங்கள் குழு விரைவில் தொடர்பு கொள்ளும்."
            : activeLang === "hinglish"
            ? "Sorry, technical issue ki wajah se update complete nahi hua. Hamari ops team isko check karegi."
            : "Sorry, we couldn't complete this update in the courier system due to a technical error. Our operations team has been alerted.",
        intent: "TMS_WRITE_FAILED",
        pendingAction: pending,
        cancelReminder: true,
        actionResult: {
          ok: false,
          actionType: pending.type,
          status: actionRes.status,
          idempotencyKey: actionRes.idempotencyKey,
          reconciled: false,
          deduplicated: false,
        },
      });
    }

    if (extraction.intent === "CONFIRM_NO" || isConfirmNo(rawText)) {
      return finish({
        nextState: "AWAITING_RESPONSE",
        replyText: buildCancelledMessage(activeLang),
        intent: "CONFIRM_NO",
        pendingAction: null,
        collectedDetails: {},
        cancelReminder: true,
      });
    }
    // Otherwise fall through: customer may be correcting a field (e.g., new pincode or slot)!
  }

  // Step 8: Action handlers (with G2 brand config allowlist enforcement)
  const collected: CollectedDetails = { ...(conv.collected_details || {}) };

  // Special case: replying directly to awaiting pincode/landmark/line1
  const isPincodeReply =
    collected.awaiting_field === "pincode" && /^\D*(\d{5,6})\D*$/.test(rawText);

  if (extraction.intent === "PREPAID") {
    if (!brandConfig.allowed_actions.includes("prepaid")) {
      return finish({
        nextState: "AWAITING_RESPONSE",
        replyText: buildRedirectMessage(activeLang),
        intent: "ACTION_DISABLED_BY_BRAND",
      });
    }
    const pending: PendingAction = {
      type: "prepaid",
      payload: { mode: "prepaid" },
      summary: "Switch COD order to prepaid payment link",
    };
    return finish({
      nextState: "AWAITING_CONFIRMATION",
      replyText: buildConfirmationPrompt(activeLang, buildPendingSummary(activeLang, pending)),
      intent: "PREPAID",
      pendingAction: pending,
      cancelReminder: true,
    });
  }

  if (extraction.intent === "RTO") {
    if (!brandConfig.allowed_actions.includes("rto")) {
      return finish({
        nextState: "AWAITING_RESPONSE",
        replyText: buildRedirectMessage(activeLang),
        intent: "ACTION_DISABLED_BY_BRAND",
      });
    }
    const pending: PendingAction = {
      type: "rto",
      payload: { reason: extraction.rto_reason || "Customer requested return (RTO)" },
      summary: "Confirm return to origin (RTO)",
    };
    return finish({
      nextState: "AWAITING_CONFIRMATION",
      replyText: buildConfirmationPrompt(activeLang, buildPendingSummary(activeLang, pending)),
      intent: "RTO",
      pendingAction: pending,
      cancelReminder: true,
    });
  }

  if (extraction.intent === "ADDRESS_UPDATE" || isPincodeReply) {
    if (!brandConfig.allowed_actions.includes("address_update")) {
      return finish({
        nextState: "AWAITING_RESPONSE",
        replyText: buildRedirectMessage(activeLang),
        intent: "ACTION_DISABLED_BY_BRAND",
      });
    }

    // Merge newly extracted fields with previously collected ones
    const detFallback = parseDet(rawText, activeLang, "COLLECTING_DETAILS", now);
    const nextLine1 = extraction.address_line1 || detFallback.address_line1 || collected.line1 || null;
    const nextLandmark = extraction.landmark || detFallback.landmark || collected.landmark || null;
    const pinFromReply = isPincodeReply ? rawText.match(/(\d{5,6})/)?.[1] : null;
    const nextPincode = pinFromReply || extraction.pincode || detFallback.pincode || collected.pincode || null;
    const nextCity = extraction.city || collected.city || ndr.address_city || "Unknown";

    const updated: CollectedDetails = {
      ...collected,
      line1: nextLine1 ?? undefined,
      landmark: nextLandmark ?? undefined,
      pincode: nextPincode ?? undefined,
      city: nextCity,
      awaiting_field: null,
    };

    // Check pincode FIRST if present (Bonus A: live TMS serviceability check!)
    if (nextPincode) {
      if (!/^\d{6}$/.test(nextPincode)) {
        updated.pincode = undefined;
        updated.invalid_pincode_rejected = nextPincode;
        updated.awaiting_field = "pincode";
        await appendTimelineEvent(db, {
          tenantId: params.tenantId,
          awb: ndr.awb,
          conversationId: conv.id,
          eventType: "PINCODE_REJECTED",
          actor: "ai",
          summary: `Rejected invalid pincode format (${nextPincode.length} digits)`,
        });
        return finish({
          nextState: "COLLECTING_DETAILS",
          replyText: buildInvalidPincodeMessage(activeLang, nextPincode, "INVALID_FORMAT"),
          intent: "INVALID_PINCODE",
          collectedDetails: updated,
          pendingAction: null,
          cancelReminder: true,
        });
      }

      try {
        const pinCheck = await tms.checkPincode(nextPincode);
        if (!pinCheck.valid) {
          updated.pincode = undefined;
          updated.invalid_pincode_rejected = nextPincode;
          updated.awaiting_field = "pincode";
          return finish({
            nextState: "COLLECTING_DETAILS",
            replyText: buildInvalidPincodeMessage(activeLang, nextPincode, "INVALID_FORMAT"),
            intent: "INVALID_PINCODE",
            collectedDetails: updated,
            pendingAction: null,
            cancelReminder: true,
          });
        }
        if (!pinCheck.serviceable) {
          updated.pincode = undefined;
          updated.invalid_pincode_rejected = nextPincode;
          updated.awaiting_field = "pincode";
          await appendTimelineEvent(db, {
            tenantId: params.tenantId,
            awb: ndr.awb,
            conversationId: conv.id,
            eventType: "PINCODE_UNSERVICEABLE",
            actor: "tms",
            summary: `TMS reported pincode ${nextPincode} unserviceable`,
          });
          return finish({
            nextState: "COLLECTING_DETAILS",
            replyText: buildInvalidPincodeMessage(activeLang, nextPincode, "NOT_SERVICEABLE"),
            intent: "UNSERVICEABLE_PINCODE",
            collectedDetails: updated,
            pendingAction: null,
            cancelReminder: true,
          });
        }
      } catch (err) {
        safeLog("warn", "pincode_check_failed", { error: (err as Error)?.name });
        return finish({
          nextState: "COLLECTING_DETAILS",
          replyText:
            activeLang === "hi"
              ? `अभी पिनकोड ${nextPincode} की जाँच नहीं हो सकी। कृपया थोड़ी देर में फिर प्रयास करें।`
              : activeLang === "ta"
              ? `பின்கோடு ${nextPincode} சரிபார்க்க முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயற்சிக்கவும்.`
              : `We could not verify pincode ${nextPincode} with the courier system right now. Please try again in a moment.`,
          intent: "PINCODE_CHECK_ERROR",
          collectedDetails: updated,
          pendingAction: null,
          cancelReminder: true,
        });
      }
    }

    // Check missing mandatory fields (house/line1, landmark, pincode)
    const missing: Array<"line1" | "landmark" | "pincode"> = [];
    if (!updated.line1) missing.push("line1");
    if (!updated.landmark) missing.push("landmark");
    if (!updated.pincode) missing.push("pincode");

    if (missing.length > 0) {
      updated.awaiting_field = missing[0];
      return finish({
        nextState: "COLLECTING_DETAILS",
        replyText: buildMissingAddressFieldsMessage(activeLang, missing),
        intent: "ADDRESS_INCOMPLETE",
        collectedDetails: updated,
        pendingAction: null,
        cancelReminder: true,
      });
    }

    // All mandatory fields verified & serviceable -> ask explicit confirmation
    const pending: PendingAction = {
      type: "address_update",
      payload: {
        line1: updated.line1,
        landmark: updated.landmark,
        city: updated.city || ndr.address_city || "Bengaluru",
        pincode: updated.pincode,
      },
      summary: `Update address to ${updated.line1}, near ${updated.landmark}, ${updated.pincode}`,
    };
    return finish({
      nextState: "AWAITING_CONFIRMATION",
      replyText: buildConfirmationPrompt(activeLang, buildPendingSummary(activeLang, pending)),
      intent: "ADDRESS_UPDATE",
      pendingAction: pending,
      collectedDetails: updated,
      cancelReminder: true,
    });
  }

  if (extraction.intent === "REATTEMPT") {
    if (!brandConfig.allowed_actions.includes("reattempt")) {
      return finish({
        nextState: "AWAITING_RESPONSE",
        replyText: buildRedirectMessage(activeLang),
        intent: "ACTION_DISABLED_BY_BRAND",
      });
    }

    const todayIst = getIstDateParts(now);
    const validOptionsLabel = getValidDeliveryDateOptions(now)
      .map((o) => o.label)
      .join(", ");

    let dateIso: string | null =
      extraction.date_iso ??
      (extraction.day_offset != null
        ? addDaysToIstIso(todayIst.iso, extraction.day_offset).iso
        : null) ??
      collected.date ??
      null;

    // Validate unsupported slot explicitly
    if (extraction.slot === "unsupported") {
      return finish({
        nextState: "COLLECTING_DETAILS",
        replyText: buildInvalidDateOrSlotMessage(activeLang, "UNSUPPORTED_SLOT", validOptionsLabel),
        intent: "UNSUPPORTED_SLOT",
        collectedDetails: { ...collected, awaiting_field: "slot" },
        pendingAction: null,
        cancelReminder: true,
      });
    }

    const slot = normalizeSlot(extraction.slot) ?? collected.slot ?? null;

    if (dateIso) {
      const dateCheck = validateReattemptDate(dateIso, now);
      if (!dateCheck.valid) {
        return finish({
          nextState: "COLLECTING_DETAILS",
          replyText: buildInvalidDateOrSlotMessage(
            activeLang,
            dateCheck.reason ?? "INVALID_FORMAT",
            validOptionsLabel
          ),
          intent: `INVALID_DATE_${dateCheck.reason ?? "FORMAT"}`,
          collectedDetails: { ...collected, date: undefined, awaiting_field: "date" },
          pendingAction: null,
          cancelReminder: true,
        });
      }
      dateIso = dateCheck.iso ?? dateIso;
    }

    const nextCollected: CollectedDetails = {
      ...collected,
      date: dateIso ?? undefined,
      slot: slot ?? undefined,
      awaiting_field: !dateIso ? "date" : !slot ? "slot" : null,
    };

    if (!dateIso || !slot) {
      const msg =
        activeLang === "hi"
          ? !dateIso
            ? `कृपया डिलीवरी की तारीख चुनें (${validOptionsLabel})।`
            : `कृपया समय स्लॉट चुनें: सुबह, दोपहर या शाम।`
          : activeLang === "ta"
          ? !dateIso
            ? `டெலிவரி தேதியைத் தேர்ந்தெடுக்கவும் (${validOptionsLabel}).`
            : `டெலிவரி நேரத்தைத் தேர்ந்தெடுக்கவும்: காலை, மதியம் அல்லது மாலை.`
          : activeLang === "hinglish"
          ? !dateIso
            ? `Please valid delivery date choose karein: ${validOptionsLabel}.`
            : `Please slot choose karein: subah (morning), dopahar (afternoon), ya shaam (evening).`
          : !dateIso
          ? `Please choose a delivery date: ${validOptionsLabel}.`
          : `Please choose a delivery slot: morning, afternoon, or evening.`;

      return finish({
        nextState: "COLLECTING_DETAILS",
        replyText: msg,
        intent: "REATTEMPT_INCOMPLETE",
        collectedDetails: nextCollected,
        pendingAction: null,
        cancelReminder: true,
      });
    }

    const pending: PendingAction = {
      type: "reattempt",
      payload: {
        date: dateIso,
        slot,
        note: `Customer confirmed ${dateIso} ${slot} via RescueFlow AI`,
      },
      summary: `Re-attempt on ${dateIso} (${slot})`,
    };
    return finish({
      nextState: "AWAITING_CONFIRMATION",
      replyText: buildConfirmationPrompt(activeLang, buildPendingSummary(activeLang, pending)),
      intent: "REATTEMPT",
      pendingAction: pending,
      collectedDetails: nextCollected,
      cancelReminder: true,
    });
  }

  // Fallback for unclear input
  return finish({
    nextState: "AWAITING_RESPONSE",
    replyText: buildRedirectMessage(activeLang),
    intent: "UNCLEAR",
    cancelReminder: true,
  });
}

export async function setHumanTakeover(
  db: DbAdapter,
  params: {
    tenantId: string;
    conversationId: string;
    enabled: boolean;
    operatorName: string;
  }
): Promise<ConversationRecord> {
  const res = await db.query<ConversationRecord>(
    `UPDATE conversations
     SET human_takeover = $1,
         state = CASE
           WHEN $1 THEN 'HUMAN_TAKEOVER'
           WHEN opted_out THEN 'OPTED_OUT'
           WHEN resolved_at IS NOT NULL THEN 'RESOLVED'
           WHEN pending_action IS NOT NULL THEN 'AWAITING_CONFIRMATION'
           ELSE 'AWAITING_RESPONSE'
         END,
         takeover_by = CASE WHEN $1 THEN $2 ELSE takeover_by END,
         takeover_at = CASE WHEN $1 THEN NOW() ELSE takeover_at END,
         reminder_due_at = CASE WHEN $1 THEN NULL ELSE reminder_due_at END,
         version = version + 1,
         updated_at = NOW()
     WHERE id = $3 AND tenant_id = $4
     RETURNING *`,
    [params.enabled, params.operatorName, params.conversationId, params.tenantId]
  );
  if (res.rows.length === 0) {
    throw new Error("Conversation not found");
  }
  const conv = res.rows[0];
  await appendTimelineEvent(db, {
    tenantId: params.tenantId,
    awb: conv.awb,
    conversationId: conv.id,
    eventType: params.enabled ? "HUMAN_TAKEOVER_ENABLED" : "HUMAN_TAKEOVER_RESUMED",
    actor: "operator",
    summary: params.enabled
      ? `${params.operatorName} took over conversation (AI muted${conv.in_flight_action_id ? `; in-flight action ${conv.in_flight_action_id}` : ""})`
      : `${params.operatorName} resumed AI automation`,
  });
  return conv;
}

export async function sendOperatorReply(
  db: DbAdapter,
  params: {
    tenantId: string;
    conversationId: string;
    operatorName: string;
    text: string;
  }
): Promise<void> {
  const convRes = await db.query<ConversationRecord>(
    `SELECT * FROM conversations WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [params.conversationId, params.tenantId]
  );
  if (convRes.rows.length === 0) throw new Error("Conversation not found");
  const conv = convRes.rows[0];

  if (conv.opted_out) {
    throw new Error("Cannot message an opted-out customer (STOP compliance)");
  }

  await saveMessage(db, {
    tenantId: params.tenantId,
    conversationId: conv.id,
    direction: "outbound",
    sender: "operator",
    text: params.text.trim(),
    language: conv.language,
    metadata: { operator_name: params.operatorName },
  });

  await db.query(
    `UPDATE conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [conv.id]
  );

  await appendTimelineEvent(db, {
    tenantId: params.tenantId,
    awb: conv.awb,
    conversationId: conv.id,
    eventType: "OPERATOR_MESSAGE_SENT",
    actor: "operator",
    summary: `${params.operatorName} sent a manual message`,
  });
}
