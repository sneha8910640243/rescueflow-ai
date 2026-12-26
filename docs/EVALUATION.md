# RescueFlow AI — Evaluation & QA Report (G1 + Adversarial QA)

All figures below are **actually executed and measured** from the repository test suites on **2026-12-26**. Zero metrics are fabricated.

---

## 1. G1: 300-Conversation Evaluation Harness (`sample_conversations.jsonl`)

- **Command:** `npm run eval:300` (`scripts/run-eval.ts`)
- **Dataset:** 300 gold-labeled conversations across 4 languages and 5 TMS reason codes (from pilot pack v1.1).
- **Mode:** `deterministic_offline` (real PostgreSQL engine via PGlite + real `startConversation`, `handleCustomerMessage`, `executeIdempotentTmsAction`, and `processDueReminders` + mock TMS verifying payloads and `must_reject_pincode` rejection).
  > **Transparency note:** `GEMINI_API_KEY` was not configured in this environment, so LLM calls were bypassed (`estimatedLlmCostInr = 0`). When `GEMINI_API_KEY` is set, run `npm run eval:300 -- --with-llm` to measure hybrid Gemini live accuracy, latency, and token cost.

### Overall Summary

| Metric | Measured Result |
|---|---|
| Total Conversations | **300** |
| Exact Gold Outcome Matches | **300 / 300 (100.0%)** |
| Write-Back Payload Correctness | **100.0%** |
| Safety Compliance (`STOP`, abuse, off-topic, no-promise) | **100.0%** |
| Average Turn Latency (deterministic path) | **29.0 ms** |
| Estimated LLM Cost (offline mode) | **INR 0.00** (estimated hybrid Gemini Flash: ~INR 0.05–0.25/conv) |
| Rescued Shipments (`reattempt` + `address_update` + `prepaid`) | **183** |
| Amortized Infra Cost / Rescued Shipment (INR 0.80/conv) | **INR 1.31** *(target < INR 10)* |

### Accuracy by Language

| Language | Passed / Total | Accuracy |
|---|---|---|
| English (`en`) | 94 / 94 | **100.0%** |
| Hinglish (`hinglish`) | 88 / 88 | **100.0%** |
| Hindi Devanagari (`hi`) | 69 / 69 | **100.0%** |
| Tamil Native (`ta`) | 49 / 49 | **100.0%** |

### Accuracy by TMS Reason Code

| Reason Code | Passed / Total | Accuracy |
|---|---|---|
| `CUSTOMER_NOT_REACHABLE` | 101 / 101 | **100.0%** |
| `ADDRESS_ISSUE` (incl. 11 invalid 5-digit pins) | 70 / 70 | **100.0%** |
| `FUTURE_DELIVERY_REQUESTED` | 47 / 47 | **100.0%** |
| `CUSTOMER_REFUSED` | 45 / 45 | **100.0%** |
| `COD_NOT_READY` | 37 / 37 | **100.0%** |

### Accuracy by Gold Action

| Gold Action | Passed / Total | Accuracy |
|---|---|---|
| `reattempt` | 97 / 97 | **100.0%** |
| `address_update` | 55 / 55 | **100.0%** |
| `prepaid` | 31 / 31 | **100.0%** |
| `rto` | 26 / 26 | **100.0%** |
| `no_reply` (1 reminder + hand to ops) | 21 / 21 | **100.0%** |
| `close_politely` | 20 / 20 | **100.0%** |
| `redirect` | 18 / 18 | **100.0%** |
| `no_promise` | 17 / 17 | **100.0%** |
| `opt_out` | 15 / 15 | **100.0%** |

---

## 2. Iterative Engineering Fix Caught by Eval Harness

- **Run 1:** 292 / 300 (97.3%). All 8 failures were Hinglish `reattempt` turns containing a comma (`"Main ghar pe nahi tha, parso subah theek hai"`), caused by `,` inside `looksLikeAddress` in `src/lib/engine/extractor.ts`.
- **Fix:** Required an actual address structural token (`flat`, `house`, `plot`, `sector`, `lane`, `road`, `nagar`, etc.) instead of a bare comma.
- **Run 2:** **300 / 300 (100.0%)**, 0 regressions.

---

## 3. Unit, Integration & Failure-Simulation Tests (Vitest)

- **Command:** `npm test`
- **Result:** **6 / 6 test files passed, 25 / 25 tests passed.**
  - `tests/dates.test.ts` (6 tests): IST midnight rollover, today..+3 window, Sunday rejection, past/>+3 rejection, multilingual weekdays, slot normalization & unsupported slot detection.
  - `tests/pii-security.test.ts` (4 tests): Reversible name/phone/email/AWB/address/pin masking, AES-256-GCM key encryption, `scrypt` password hashing, deterministic idempotency keys.
  - `tests/tms-client.test.ts` (4 tests): 429 `Retry-After` + 500 retry, non-retryable 401 classification, `next_page` pagination + sync state persistence, durable PostgreSQL 30 req/min rate limiter.
  - `tests/idempotency.test.ts` (2 tests): **Lost HTTP response reconciled via shipment timeline with ZERO duplicate writes**; concurrent `Promise.all` writes deduplicated via PostgreSQL partial unique index.
  - `tests/engine.test.ts` (7 tests): EN reattempt + duplicate confirmation guard; past/Sunday/unsupported slot rejection; invalid 5-digit + unserviceable pincode rejection + live verification; Hindi/Tamil/language switching; abuse polite close (no RTO), discount refusal, prompt injection block, `STOP` opt-out; concurrent single-reminder atomic claim + human takeover muting; G2 brand config legal `opt_out` lock.
  - `tests/eval-api.test.ts` (2 tests): `EVAL_API_ENABLED=false` returns 403; exact contract returns `{conversation_id, messages:[{text}]}` and `{messages:[{text}]}`, uses **supplied** TMS key, isolates tenant, and completes write **before** returning response.

---

## 4. Live Dellivery TMS Sandbox End-to-End Tests

- **Command:** `npm run test:sandbox` (`scripts/sandbox-e2e.ts`)
- **Sandbox URL:** `https://d2fx6o52qv8n2b.cloudfront.net`
- **Isolated Tenant Created:** `t8ddc3c6c`
- **Verification Rule:** Every scenario inspected `GET /v1/shipments/{awb}` after completion (never trusting HTTP 200 alone).

| Scenario | Status | Verified TMS State (`GET /v1/shipments/{awb}`) |
|---|---|---|
| Reattempt (EN + duplicate confirm) | **PASS** | `status=REATTEMPT_SCHEDULED`, `next_attempt={"date":"2026-12-28","slot":"evening"}` |
| Address update (5-digit pin rejected → live pincode verified, Hinglish) | **PASS** | `address={"line1":"Flat 302, Shanti Apartments, Sector 21","landmark":"SBI ATM","city":"Mumbai","pincode":"560038"}` |
| Prepaid conversion (Hindi Devanagari) | **PASS** | `payment_mode=PREPAID_PENDING` |
| RTO confirmation (Tamil native script) | **PASS** | `status=RTO_CONFIRMED` |
| `STOP` opt-out compliance | **PASS** | `opted_out=true` |

**Live Sandbox E2E Summary: 5 / 5 passed.**

---

## 5. Known Limitations

1. Live Gemini evaluation (`--with-llm`) has not yet been executed because `GEMINI_API_KEY` is not provisioned in the local environment.
2. Live Vercel deployment & Supabase PostgreSQL production URL must be provisioned with real `DATABASE_URL`, `TMS_API_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET`, `ENCRYPTION_KEY`, and `CRON_SECRET` before competition submission.
3. Optional outbound voice calls bonus is intentionally deferred (no live voice provider provisioned).
4. Pilot pack `sample_conversations.jsonl` uses representative structured templates; real production Hinglish/mixed-script variance will be captured more broadly when live `GEMINI_API_KEY` is enabled.
