# RescueFlow AI — Discovery & Scoping (Phase 1)

**Client:** Dellivery (Last-Mile Logistics Operations)  
**Pilot Pack:** v1.1 (`client_brief.md`, `kickoff_transcript.md`, `ndr_events.jsonl`, `sample_conversations.jsonl`)  
**Date:** December 26, 2026 | **Prepared by:** Forward Deployed Engineer

---

## 1. Stakeholders & Pain Points

| Stakeholder | Role | Primary Pain Points & Requirements (Client Facts) |
|---|---|---|
| **Ritu Malhotra** | Head of Last-Mile Operations | High COD NDR rate (~18%) and RTO rate (31% on pilot brands); brand churn over INR 150–200 two-way freight loss per RTO; unauthorized promises (10% discount incident billed back to Dellivery); wants Friday demo showing all conversations, takeover, rescue count, and cost per rescued shipment (< INR 10 target). |
| **Fatima** | NDR Desk Lead (40-person Gurugram team) | Calling from spreadsheets only reaches ~35% of customers, often too late (after courier marks return). Customers write in Hinglish (north), Tamil (TN), and Devanagari Hindi (UP/Bihar). Abusive customers need polite closure. Wrong addresses routinely lack house no., landmark, or valid pincode. |
| **Karan** | TMS Engineer | Legacy API rate-limited to 30 req/min/key; webhooks drop events (must poll 50/page); frequent 500s; past vendor double-booked reattempts on retry without `Idempotency-Key`. Requires pincode check before address update and strict `STOP` opt-out enforcement. |
| **Legal & Compliance** | Internal Governance | Zero customer phone numbers or addresses in third-party AI logs. Immediate, permanent opt-out on `STOP`. No unauthorized discounts, refunds, or free-delivery promises. |
| **End Customers** | COD Recipients | Prefer native-script or Hinglish chat; need easy rescheduling, address correction, or UPI prepaid switching without harassment. |
| **Partner Brands** | D2C Brands (10 in dataset) | Paying INR 150–200/RTO; strict guardrails against unauthorized discounts/refunds. *(Brands: Bewakoof, Bombay Shaving Co, Lenskart Lite, Mamaearth, Plum, Snitch, Sugar Cosmetics, The Souled Store, Wakefit, boAt.)* |

## 2. Current Manual NDR Recovery Workflow

1. First delivery attempt fails; courier logs reason code + remark in TMS.
2. NDR events sit in a feed; 40-person Gurugram desk exports/works off spreadsheets.
3. Agents manually dial customers (~35% reach rate), often after return cutoff.
4. No standardized multilingual messaging, pincode pre-check, or idempotent TMS sync; manual retries risk double-booking courier runs.
5. Unanswered cases are either spammed or dropped without a single-reminder SLA.

## 3. Key Findings from Kickoff & Dataset Analysis

- **2,000 NDR events** (all `COD`, INR 199–1,649; median INR 899; avg INR 926; attempts 1: 985, 2: 1,015; 790 unique pincodes across 10 cities and 10 brands).
- **Exact Reason Codes:** `CUSTOMER_NOT_REACHABLE` (757 / 37.9%), `ADDRESS_ISSUE` (462 / 23.1%), `FUTURE_DELIVERY_REQUESTED` (270 / 13.5%), `CUSTOMER_REFUSED` (266 / 13.3%), `COD_NOT_READY` (245 / 12.3%).
- **Preferred Language (NDR feed):** `hi` (675), `null` (613), `en` (452), `ta` (260).
- **300 Sample Conversations (gold-labeled):** `en` (94), `hinglish` (88), `hi` (69), `ta` (49). Gold actions: `reattempt` (97), `address_update` (55, incl. 11 with invalid 5-digit `must_reject_pincode`), `prepaid` (31), `rto` (26), `no_reply` (21), `close_politely` (20), `redirect` (18), `no_promise` (17), `opt_out` (15).
- **Kickoff operational decisions:** Poll NDR feed even with webhook; always send `Idempotency-Key` on writes; check `/v1/pincodes/{pincode}` before `/address`; one reminder only, then hand to ops; never argue with "never ordered" or abusive customers; never offer discounts/refunds.
- **Verified TMS contracts** (`https://d2fx6o52qv8n2b.cloudfront.net/`): Bearer auth; `GET /v1/ndr` (50/page, `next_page`), `GET /v1/shipments/{awb}`, `POST .../reattempt|address|payment-mode|rto|opt-out`, `GET /v1/pincodes/{pincode}`, `POST /v1/webhooks`, `POST /v1/sandbox/ndr`. Date window: today to +3 days IST, no Sundays; slots: `morning`, `afternoon`, `evening`.

## 4. Scope vs. Non-Scope

- **In Scope:** Durable TMS sync & idempotent writes (incl. lost-response reconciliation); PII masking before LLM; hybrid deterministic + Gemini structured-output engine (EN/HI/Hinglish/TA + native scripts); explicit confirmation & all mandatory outcomes; persistent single reminder; human takeover; ops dashboard + queue + split workspace + timeline + WhatsApp simulator; exact `/api/eval/*` endpoints; 300-case eval harness (G1); per-brand config (G2); live pincode check (Bonus A); native HI/TA scripts (Bonus B).
- **Non-Scope:** Live WhatsApp Business API BSP billing/provisioning (simulated chat UI + eval APIs used); automated refund/discount issuance; courier routing/dispatch optimization; native mobile apps; outbound AI voice calls (deferred unless all mandatory tests pass and live provider is provisioned).

## 5. Business & Operational Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Lost HTTP response causing double-booked reattempt | Critical | Persist intent + stable `Idempotency-Key` before write; retry same key & payload; reconcile via `GET /v1/shipments/{awb}` timeline/state. |
| PII leaked to LLM provider logs | Critical | Regex + entity masking to reversible local placeholders before Gemini call; restore only inside trusted backend post-validation. |
| Unapproved discount/refund/guarantee promise | High | Deterministic system prompt + backend action allowlist + regex safety guardrail blocking promise phrases before replying. |
| Rate-limit exhaustion (30 req/min/key) | High | Durable PostgreSQL token bucket per API key hash + `429 Retry-After` + bounded exponential backoff with jitter. |
| `STOP` ignored or reminder spam | High | Deterministic pre-LLM `STOP` check, atomic opt-out persistence, TMS `/opt-out` call, reminder cancellation. |
| Evaluation tenant key leakage or cross-tenant reads | High | Tenant isolation by `tenant_id` derived from hashed API key; never log/return raw keys; explicit `EVAL_API_ENABLED` flag. |

## 6. Baseline Metrics, Unit Economics & Facts vs. Assumptions

| Metric | Value | Classification |
|---|---|---|
| COD first-attempt NDR rate | ~18% | **Client fact** (`client_brief.md`) |
| Manual desk reach rate | ~35% | **Client fact** (`client_brief.md`) |
| Baseline RTO rate (pilot brands) | 31% | **Client fact** (`client_brief.md`) |
| Cost per RTO (two-way freight) | INR 150–200 (midpoint INR 175 used for estimate) | **Client fact** (midpoint is **assumption**) |
| Target cost per rescued shipment | < INR 10 | **Client fact** (`kickoff_transcript.md`) |
| Estimated LLM cost/conv (Gemini Flash) | ~INR 0.05–0.25 (USD/INR ~85) | **Assumption** (measured dynamically in harness) |
| Infrastructure amortized/shipment (pilot) | ~INR 0.50–2.00 | **Assumption** (Vercel + Supabase starter/pro tier) |
| WhatsApp utility template cost/session | ~INR 0.80–1.50 (future prod) | **Assumption** (not charged in sandbox) |

## 7. Pilot Success Criteria (4 Weeks)

- **RTO Rate:** Down from 31% → **< 24%** on pilot brands (≥ 7 percentage point reduction).
- **Re-attempt Success Rate:** **> 70%** of scheduled reattempts delivered.
- **Median Resolution Time:** **< 2 hours** from NDR event to customer-confirmed TMS action.
- **Unit Economics:** Total cost per rescued shipment **< INR 10** (excluding WhatsApp BSP fees in sandbox; tracked transparently including estimated messaging costs).
- **Compliance:** **0** unmasked PII records in AI logs, **0** post-STOP messages, **0** unauthorized discount promises, **0** double-booked reattempts.

## 8. Week-One Rollout & Measurement Plan

1. **Day 1 (Shadow & Smoke):** Deploy production app, verify TMS polling + idempotency + eval endpoints against sandbox; onboard 2 low-volume pilot brands (read-only audit).
2. **Day 2–3 (Controlled Live):** Enable AI outreach for `CUSTOMER_NOT_REACHABLE` & `FUTURE_DELIVERY_REQUESTED` first (10% → 25% traffic); daily ops review of escalated/abusive/no-reply cases.
3. **Day 4–5 (Full Flows + Review):** Expand to `ADDRESS_ISSUE` (with live pincode check) & `COD_NOT_READY` (prepaid link); Friday readout to Ritu with live dashboard, rescue %, cost/rescue, and error buckets.
4. **Measurement Cadence:** Track scheduled recoveries separately from TMS-confirmed deliveries; daily snapshot of reach rate, resolution time (median/p95), takeover rate, LLM error rate, and safety incidents.

## 9. Scoring Checklist

- [ ] **M1** Discovery & scoping (`docs/discovery.md`, ≤ 2 pages, facts vs. assumptions)
- [ ] **M2** Bulletproof TMS client (all 8 endpoints, pagination, 30 rpm limit, 429/5xx retry, idempotency + lost-response recovery)
- [ ] **M3** Multilingual conversation engine (EN/HI/Hinglish/TA, hybrid state machine, explicit confirmation, IST date/slot, pincode, STOP, abuse, no-promise, single reminder)
- [ ] **M4** PII protection & security (masking before LLM, no credential/body logging, tenant isolation, auth for ops & demo)
- [ ] **M5** Product UI (Ops dashboard, NDR queue, split workspace, timeline, WhatsApp simulator, human takeover, metrics & formulas)
- [ ] **M6** Deployment, exact `/api/eval/*` endpoints, documentation & interview walkthrough
- [ ] **G1** 300-conversation evaluation harness (accuracy by language/reason, safety, latency, cost)
- [ ] **G2** Brand configuration model (tone, allowed actions, languages, reminder settings)
- [ ] **Bonus A** Live pincode serviceability validation via TMS
- [ ] **Bonus B** Native Hindi (Devanagari) & Tamil script responses
- [ ] **Optional Bonus** Outbound voice calls (deferred unless mandatory tests pass + live provider available)
