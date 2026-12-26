# RescueFlow AI — Participant Walkthrough & Interview Prep

Based strictly on the actual RescueFlow AI codebase.

---

## 1. 60-Second Product Introduction

> "Dellivery loses INR 150–200 on every COD Return-to-Origin, and its 40-person Gurugram desk only reaches about 35% of NDR customers using spreadsheets. **RescueFlow AI** reaches every failed COD shipment automatically in English, Hindi Devanagari, Hinglish, or Tamil — validates dates in IST and checks live pincode serviceability before touching the TMS — masks all PII before calling Gemini — and guarantees zero double-booked reattempts even when the TMS drops an HTTP response mid-write. Ops leaders get real-time rescue vs. confirmed-delivery metrics, cost per rescued shipment well under INR 10, one-click human takeover, and isolated evaluation endpoints."

---

## 2. Three-Minute Live Product Demo Flow

1. **Login (`/login`):** Click "Fill demo credentials" → Sign in (`ops@rescueflow.ai`). Point out scrypt hashing + HMAC HttpOnly cookie.
2. **Operations Dashboard (`/`):** Show KPIs (contacted, scheduled rescues **explicitly distinct** from TMS-confirmed deliveries, rescue %, RTO cost avoided at INR 175 midpoint, human intervention rate, median resolution time, cost/rescued shipment vs. INR 10 target). Click **"Metric Formulas"** to prove zero black-box math.
3. **NDR Queue (`/queue`):** Filter by `ADDRESS_ISSUE` or `CUSTOMER_NOT_REACHABLE`, show real reason codes and brands from the pilot pack.
4. **Conversation Workspace (`/conversations/[id]`):**
   - Click `"हाँ चाहिए, परसों शाम में आ जाइए।"` → AI switches to native Hindi Devanagari and asks for confirmation (no write yet!).
   - Toggle **"Show PII Mask"** → show exact masked string (`[PIN_1]`, `[ADDRESS_1]`, `[PHONE_1]`) sent to LLM.
   - Click `"Haan sahi hai"` → **Idempotent TMS Actions** panel shows `SUCCEEDED` with stable `Idempotency-Key`, and Timeline records the verified write.
   - Try `"Discount do toh le lunga"` → polite refusal, zero promises.
   - Toggle **Human Takeover** → send a customer message → AI stays silent and logs `"AI muted"`. Show in-flight action warning banner.
5. **Evaluation (`/eval`):** Show real G1 300-conversation harness accuracy across languages, reason codes, and safety checks.
6. **Brand Rules (`/brands`):** Show G2 per-brand tone, allowed actions (`opt_out` locked on for Legal!), supported languages, and single-reminder timing.

---

## 3. Module-by-Module Explanation (Simple Language)

| Module | File | What It Does |
|---|---|---|
| Schema & DB | `supabase/migrations/0001_init.sql`, `src/lib/db/index.ts` | Raw PostgreSQL via `pg` (Supabase in prod) and embedded PGlite in tests. Holds unique constraints, partial unique indexes, and atomic transactions. |
| Crypto & Security | `src/lib/security/crypto.ts`, `src/lib/security/auth.ts` | AES-256-GCM encrypts tenant TMS keys at rest; SHA-256 hashes keys for tenant isolation; `scrypt` hashes passwords; `safeLog` redacts secrets/PII. |
| PII Masker | `src/lib/security/pii.ts` | Replaces names, phones, emails, AWBs, addresses, and pincodes with `[TYPE_n]` tokens before Gemini sees anything, and restores them locally after Zod validation. |
| TMS Rate Limiter | `src/lib/tms/rate-limiter.ts` | Durable per-key minute bucket in `tms_rate_limits` enforcing ≤29/min (headroom for 30 req/min limit) across all Vercel serverless instances. |
| TMS HTTP Client | `src/lib/tms/client.ts` | Wraps all 8 real TMS endpoints with Bearer auth, timeout (`AbortController`), `429 Retry-After`, `5xx` exponential backoff + jitter, Zod validation, and safe error classification. |
| Idempotent Actions | `src/lib/tms/actions.ts` | Core reliability engine: persists intent + stable `Idempotency-Key` **before** calling TMS, prevents duplicate active/succeeded writes via partial unique index, reconciles lost responses via `GET /v1/shipments/{awb}`. |
| NDR Sync | `src/lib/tms/sync.ts` | Incremental polling (`GET /v1/ndr`, 50/page, `next_page`) with durable cursor in `tms_sync_state`. Complements webhooks (which drop events). |
| IST Date Validator | `src/lib/engine/dates.ts` | Dynamic Asia/Kolkata window: today through +3 days, no Sundays; normalizes `morning`/`afternoon`/`evening` across EN/HI/Hinglish/TA. |
| Safety Guardrails | `src/lib/engine/safety.ts` | Deterministic pre-LLM checks for `STOP`, abuse, off-topic, discounts/refunds, prompt injection + outbound promise blocker. |
| Hybrid Extractor | `src/lib/engine/extractor.ts`, `src/lib/engine/llm.ts` | Deterministic parser + Gemini 2.5 Flash structured JSON on PII-masked text. Deterministic rules handle fast/safety paths; Gemini handles nuanced phrasing. |
| State Machine | `src/lib/engine/orchestrator.ts` | 10-state machine coordinating STOP, PII masking, extraction, brand rules, live pincode checks, explicit confirmation, idempotent TMS write, and timeline audit. |
| Reminder Scheduler | `src/lib/engine/reminders.ts` | Atomic claiming (`FOR UPDATE SKIP LOCKED` + `reminder_attempts = 0` guard) ensures **exactly one** reminder per unanswered conversation, then escalates to ops. |
| Brand Config (G2) | `src/lib/brands/config.ts` | Zod-validated tone, action allowlist (`opt_out` locked), languages, and reminder delay per brand. |
| Eval APIs | `src/app/api/eval/**` | Exact evaluator contract (`POST /api/eval/conversations`, `POST /api/eval/conversations/{id}/messages`), gated by `EVAL_API_ENABLED`, isolated per supplied TMS key. |
| Metrics | `src/lib/metrics.ts` | SQL aggregations for KPIs + transparent formulas; keeps scheduled recoveries separate from confirmed deliveries. |

---

## 4. Critical Deep Dives

### Exact Flow: Customer Message → TMS Write
1. `POST /api/eval/conversations/{id}/messages` (or ops simulator) loads the conversation strictly scoped to its `tenant_id` and decrypts that tenant's TMS API key.
2. `maskPii()` replaces sensitive tokens with placeholders; raw text is never sent to Gemini or logged.
3. Terminal/muted checks run (`OPTED_OUT`, `HUMAN_TAKEOVER`, `CLOSED`).
4. Deterministic `STOP` runs immediately → persists opt-out, cancels reminders, calls TMS `/opt-out`, replies once.
5. Safety rules run (`ABUSIVE`, `DISCOUNT_OR_REFUND_REQUEST`, `PROMPT_INJECTION`, `OFF_TOPIC`).
6. Extraction runs (deterministic + optional Gemini JSON on masked text); PII placeholders are restored locally.
7. Business rules validate IST dates/slots, live TMS pincode serviceability (`GET /v1/pincodes/{pin}`), and brand `allowed_actions`.
8. Backend asks explicit confirmation (`AWAITING_CONFIRMATION`).
9. On `CONFIRM_YES`, `executeIdempotentTmsAction()` writes to PostgreSQL first (`IN_FLIGHT`), executes TMS POST with `Idempotency-Key`, verifies 2xx or reconciles via timeline, updates `ndr_cases` + `shipment_events`, sets `RESOLVED`, and **only then** returns the HTTP response.

### Lost HTTP Response Explanation
Suppose `POST /v1/shipments/DLV123/reattempt` succeeds on Dellivery's TMS, but the network drops before we receive HTTP 200. A naive retry with a new UUID double-books the courier (causing penalties). In RescueFlow AI:
- Before sending, we insert a row in `tms_actions` with a deterministic key `rf_reattempt_<sha256>` and the exact payload.
- A partial unique index blocks any concurrent/duplicate active or succeeded action for `(tenant_id, awb, action_type)`.
- When the socket drops, we mark the row `AMBIGUOUS` and immediately call `GET /v1/shipments/DLV123`.
- If TMS shows `REATTEMPT_SCHEDULED` with matching date & slot, we mark the action `SUCCEEDED` (`reconciled = true`) with **zero duplicate writes**.
- If TMS does not show it yet, any retry reuses the **exact same persisted key and payload**.

### Multilingual Processing
- Detects script deterministically (Devanagari `\u0900-\u097F` → `hi`, Tamil `\u0B80-\u0BFF` → `ta`, Roman Hindi tokens → `hinglish`, else `en`).
- Handles language switching mid-conversation while preserving previous language for neutral replies like single-word `"STOP"`.
- Responds in natural native Devanagari Hindi and Tamil scripts (Bonus B), with brand-appropriate tone (G2).

### PII Protection
- Legal rule: no phone numbers or addresses in third-party AI logs.
- `maskPii()` masks names, phones (`+91` / 10-digit), emails, `DLV...` AWBs, street/flat lines, and 5/6-digit pincodes before Gemini calls.
- Masked text is visibly auditable inside the workspace via **"Show PII Mask"**.

---

## 5. Role-Play: Incorrect Reschedule With Ops Head (Ritu)

**Ritu:** *"Your AI told a customer we're coming Sunday evening, and the courier got penalized!"*  
**Your response:**
1. **Own & isolate immediately:** *"Let's pull the AWB in the workspace and check the Idempotent TMS Actions and Shipment Event Timeline — we can see the exact UTC/IST timestamp, actor, and payload."*
2. **Verify root cause:** *"Our backend enforces IST date validation (`today` to `+3`, Sunday blocked) deterministically inside `dates.ts`, independent of the LLM. If a Sunday got through, it's either a manual operator override, a timezone bug, or a stale TMS response — let's check the `event_type` and `actor` in `shipment_events`."*
3. **Remediate safely:** *"First I'll enable Human Takeover on that AWB so automation stops, contact the customer politely to move to Monday morning/afternoon/evening, and cancel the bad slot via TMS."*
4. **Prevent recurrence:** *"Add that exact message phrasing as a regression test in `tests/dates.test.ts` and `tests/engine.test.ts`, re-run `npm run eval:300`, and monitor the `INVALID_DATE_SUNDAY_NOT_ALLOWED` metric on Friday's readout."*

---

## 6. Week-One Pilot Metrics & Architecture Trade-offs

- **Week-one metrics:** Reach rate (target >75% vs. 35% manual), rescue rate (scheduled), confirmed reattempt delivery rate (target >70%), median resolution time (<2h), RTO rate trend (31% → <24% over 4 weeks), takeover %, cost/rescued shipment (<INR 10), safety compliance (100% zero leaks/post-STOP/promises).
- **Known limitations:** Sandbox TMS does not simulate real WhatsApp delivery receipts or actual UPI webhook completion; outbound voice calls are intentionally deferred; LLM cost is estimated using Gemini 2.5 Flash published pricing + INR 85/USD assumption.

---

## 7. 25 Likely Technical Interview Questions & Crisp Answers

1. **Why hybrid deterministic + LLM instead of pure LLM?** Safety, cost (<INR 10), latency, and 100% deterministic enforcement of STOP, IST Sunday rules, pincodes, and no-promise compliance.
2. **Why not LangChain?** Unnecessary abstraction; a 50-line typed state machine + `@google/genai` + Zod is faster, simpler to debug, and fully explainable.
3. **How do you prevent double-booked reattempts?** Persisted `tms_actions` row with deterministic `Idempotency-Key`, PostgreSQL partial unique index, `AMBIGUOUS` reconciliation via `GET /v1/shipments/{awb}`, and identical key/payload retries.
4. **What if two serverless functions receive "Yes" simultaneously?** The unique index `idx_tms_actions_active_unique` raises Postgres error `23505` for the second request, which reloads the winner's row and deduplicates cleanly.
5. **What if the TMS drops the response after succeeding?** We mark `AMBIGUOUS`, fetch `GET /v1/shipments/{awb}`, verify state matches intended outcome, mark `reconciled = true`, and never send a second POST.
6. **How does the 30 req/min rate limit work on Vercel?** In-memory counters break across serverless instances. We use an atomic `INSERT ... ON CONFLICT DO UPDATE` row in PostgreSQL `tms_rate_limits` keyed by `(api_key_hash, minute_window)`.
7. **Why reserve 29 instead of 30 req/min?** 1 request headroom prevents edge-case clock skew across instances from tripping TMS 429s.
8. **How do you handle HTTP 429?** Parse `Retry-After` (seconds or HTTP date), wait boundedly, retry with backoff; classify as `RATE_LIMIT` without marking writes ambiguous.
9. **How do you handle flaky 500s?** Bounded retries (`TMS_MAX_RETRIES`) with exponential backoff + random jitter to avoid thundering herds.
10. **Why poll `GET /v1/ndr` if webhooks exist?** Kickoff transcript explicitly noted webhooks drop events. Webhooks are best-effort fast path; durable incremental polling (`tms_sync_state`) guarantees zero missed NDRs.
11. **How is IST handled on a UTC server?** `getIstDateParts()` explicitly adds `+05:30` offset in UTC math rather than relying on host OS timezone.
12. **Why check `parso` / `நாளை மறுநாள்` before `kal` / `நாளை`?** Substring overlap! Tamil `"நாளை மறுநாள்"` (day after tomorrow) contains `"நாளை"` (tomorrow).
13. **How do you handle pincodes like `40002` vs `999999`?** First check `/^\d{6}$/` locally; then call live `GET /v1/pincodes/{pin}` to reject unserviceable 6-digit pincodes (`serviceable: false`).
14. **How do you enforce PII protection?** Regex + known-entity masking to reversible `[TYPE_n]` placeholders before Gemini calls; original values restored only inside trusted backend code.
15. **Where are eval tenant TMS API keys stored?** Encrypted at rest with AES-256-GCM in `tenants.encrypted_api_key`; looked up by SHA-256 `api_key_hash`; never logged or returned.
16. **How do you guarantee eval tenants can't see each other's data?** Every eval API key maps to its own `tenant_eval_<hash>` ID, and every SQL query filters by `tenant_id`.
17. **What happens if a customer sends `STOP` mid-confirmation?** Pre-LLM `STOP` check runs before confirmation logic, cancels pending action & reminders, calls TMS `/opt-out`, sets `OPTED_OUT`, and replies once. Subsequent messages return `[]`.
18. **Why doesn't abuse trigger RTO?** Client policy says abusive customers must be closed politely without argument — triggering an unauthorized RTO harms both customer and brand.
19. **How do you guarantee one reminder only?** Atomic transaction with `FOR UPDATE SKIP LOCKED` + `WHERE reminder_sent_at IS NULL AND reminder_attempts = 0`, setting both fields atomically.
20. **What happens if a reminder cron runs twice concurrently?** Postgres row locking (`SKIP LOCKED`) ensures only one worker claims each row; the second sees zero eligible rows.
21. **How does human takeover handle an in-flight TMS write?** Takeover immediately sets `human_takeover = true` (muting AI replies & new writes) while surfacing `in_flight_action_id` as an amber warning banner so operators see reconciliation status.
22. **Why separate "Rescued (Scheduled)" from "Confirmed Delivered"?** Scheduling a reattempt or prepaid link is NOT a completed delivery. Reporting it as delivered would misrepresent reality to ops & finance.
23. **How is cost per rescued shipment computed?** `(total_llm_cost_inr + contacted * (wa_cost + infra_cost)) / rescued_shipments`. Clearly documented on the dashboard.
24. **How does brand config (G2) interact with legal compliance?** Brands can restrict `reattempt`/`address_update`/`prepaid`/`rto` and tune tone/languages/reminder delay, but `upsertBrandConfig()` always forces `opt_out` into `allowed_actions`.
25. **What would you build next for full production?** Real WhatsApp Business API BSP webhooks with HMAC verification, live UPI payment-completion webhook handling, automated shadow-mode evaluation sampling with human QA labels, and consent-based outbound voice fallback for non-responders.
