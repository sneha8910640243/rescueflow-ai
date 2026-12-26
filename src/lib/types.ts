import { z } from "zod";

// =====================================================================
// Actual Dellivery TMS Contracts (verified against sandbox API)
// =====================================================================

export const ReasonCodeSchema = z.enum([
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
]);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const DeliverySlotSchema = z.enum(["morning", "afternoon", "evening"]);
export type DeliverySlot = z.infer<typeof DeliverySlotSchema>;

export const LanguageSchema = z.enum(["en", "hi", "hinglish", "ta"]);
export type Language = z.infer<typeof LanguageSchema>;

export const ConversationStateSchema = z.enum([
  "INITIATED",
  "AWAITING_RESPONSE",
  "COLLECTING_DETAILS",
  "AWAITING_CONFIRMATION",
  "EXECUTING_ACTION",
  "RESOLVED",
  "HUMAN_TAKEOVER",
  "OPTED_OUT",
  "CLOSED",
  "ACTION_FAILED",
]);
export type ConversationState = z.infer<typeof ConversationStateSchema>;

export const ActionTypeSchema = z.enum([
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
  "opt_out",
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const OutcomeTypeSchema = z.enum([
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
  "opt_out",
  "close_politely",
  "no_reply",
  "human_takeover",
]);
export type OutcomeType = z.infer<typeof OutcomeTypeSchema>;

export const TmsNdrEventSchema = z.object({
  ndr_id: z.string(),
  awb: z.string(),
  brand: z.string().default("Unknown"),
  reason_code: z.string(),
  courier_remark: z.string().nullable().optional(),
  attempt_no: z.number().int().default(1),
  attempted_at: z.string().optional(),
  payment_mode: z.string().default("COD"),
  cod_amount: z.number().default(0),
  customer: z.object({
    name: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    preferred_language: z.string().nullable().optional(),
  }),
  address: z.object({
    line1: z.string().nullable().optional(),
    landmark: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    pincode: z.string().nullable().optional(),
  }),
  items: z
    .array(
      z.object({
        sku: z.string(),
        name: z.string(),
        qty: z.number(),
      })
    )
    .default([]),
});
export type TmsNdrEvent = z.infer<typeof TmsNdrEventSchema>;

export const TmsNdrPageSchema = z.object({
  data: z.array(TmsNdrEventSchema),
  page: z.number(),
  per_page: z.number(),
  total: z.number(),
  next_page: z.number().nullable(),
});
export type TmsNdrPage = z.infer<typeof TmsNdrPageSchema>;

export const TmsTimelineEntrySchema = z.object({
  at: z.string(),
  event: z.string(),
  detail: z.string().nullable().optional(),
});
export type TmsTimelineEntry = z.infer<typeof TmsTimelineEntrySchema>;

export const TmsShipmentSchema = z.object({
  awb: z.string(),
  brand: z.string().optional(),
  status: z.string(),
  payment_mode: z.string().optional(),
  cod_amount: z.number().optional(),
  address: z
    .object({
      line1: z.string().nullable().optional(),
      landmark: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      pincode: z.string().nullable().optional(),
    })
    .optional(),
  next_attempt: z
    .object({
      date: z.string(),
      slot: z.string(),
    })
    .nullable()
    .optional(),
  payment_link: z.string().nullable().optional(),
  opted_out: z.boolean().optional().default(false),
  timeline: z.array(TmsTimelineEntrySchema).optional().default([]),
});
export type TmsShipment = z.infer<typeof TmsShipmentSchema>;

export const TmsWriteResponseSchema = z.object({
  awb: z.string(),
  status: z.string(),
  next_attempt: z
    .object({
      date: z.string(),
      slot: z.string(),
    })
    .nullable()
    .optional(),
  address: z
    .object({
      line1: z.string().nullable().optional(),
      landmark: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      pincode: z.string().nullable().optional(),
    })
    .optional(),
  payment_mode: z.string().optional(),
  payment_link: z.string().nullable().optional(),
  opted_out: z.boolean().optional().default(false),
});
export type TmsWriteResponse = z.infer<typeof TmsWriteResponseSchema>;

export const TmsPincodeResponseSchema = z.object({
  pincode: z.string(),
  valid: z.boolean(),
  serviceable: z.boolean(),
});
export type TmsPincodeResponse = z.infer<typeof TmsPincodeResponseSchema>;

// =====================================================================
// Conversation Engine Contracts
// =====================================================================

export const ExtractedIntentSchema = z.enum([
  "REATTEMPT",
  "ADDRESS_UPDATE",
  "PREPAID",
  "RTO",
  "CONFIRM_YES",
  "CONFIRM_NO",
  "OPT_OUT",
  "ABUSIVE",
  "OFF_TOPIC",
  "DISCOUNT_OR_REFUND_REQUEST",
  "PROVIDE_DETAILS",
  "UNCLEAR",
]);
export type ExtractedIntent = z.infer<typeof ExtractedIntentSchema>;

export const StructuredExtractionSchema = z.object({
  language: LanguageSchema,
  intent: ExtractedIntentSchema,
  confidence: z.number().min(0).max(1),
  date_iso: z.string().nullable().optional(),
  day_offset: z.number().int().min(-30).max(30).nullable().optional(),
  requested_weekday: z.string().nullable().optional(),
  slot: z.string().nullable().optional(),
  address_line1: z.string().nullable().optional(),
  landmark: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
  rto_reason: z.string().nullable().optional(),
  prompt_injection_detected: z.boolean().default(false),
  reasoning_summary: z.string().optional(),
});
export type StructuredExtraction = z.infer<typeof StructuredExtractionSchema>;

export interface PendingAction {
  type: ActionType;
  payload: Record<string, unknown>;
  summary: string;
}

export interface CollectedDetails {
  date?: string;
  day_offset?: number;
  slot?: DeliverySlot;
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  rto_reason?: string;
  invalid_pincode_rejected?: string;
  awaiting_field?: "date" | "slot" | "line1" | "landmark" | "pincode" | null;
}

export interface NdrCaseRecord {
  id: string;
  tenant_id: string;
  ndr_id: string | null;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark: string | null;
  attempt_no: number;
  attempted_at: string | null;
  payment_mode: string;
  cod_amount: number;
  customer_name: string | null;
  customer_phone: string | null;
  preferred_lang: string | null;
  address_line1: string | null;
  address_landmark: string | null;
  address_city: string | null;
  address_pincode: string | null;
  items: Array<{ sku: string; name: string; qty: number }>;
  tms_status: string;
  next_attempt: { date: string; slot: string } | null;
  payment_link: string | null;
  opted_out: boolean;
  tms_timeline: TmsTimelineEntry[];
  created_at: string;
  updated_at: string;
}

export interface ConversationRecord {
  id: string;
  tenant_id: string;
  ndr_case_id: string;
  awb: string;
  state: ConversationState;
  outcome: string | null;
  language: Language;
  pending_action: PendingAction | null;
  collected_details: CollectedDetails;
  human_takeover: boolean;
  takeover_by: string | null;
  takeover_at: string | null;
  opted_out: boolean;
  reminder_due_at: string | null;
  reminder_sent_at: string | null;
  reminder_claimed_at: string | null;
  reminder_attempts: number;
  in_flight_action_id: string | null;
  llm_calls: number;
  llm_tokens_in: number;
  llm_tokens_out: number;
  llm_cost_inr: number;
  total_latency_ms: number;
  safety_flags: string[];
  is_eval: boolean;
  version: number;
  started_at: string;
  last_message_at: string;
  resolved_at: string | null;
  updated_at: string;
}
