# RescueFlow AI

### Turning failed deliveries into verified second chances.

A multilingual AI-powered delivery exception management platform that helps logistics teams recover failed cash-on-delivery (**COD**) shipments through natural conversations, policy-controlled decisions, and verified updates to a competition sandbox **TMS**.

**India AI Open 2026 · AccioJob · Forward Deployed Engineer Round 2 · Solo project by Sneha Baidya**

[**Explore the live demo**](https://rescueflow-ai-opal.vercel.app) · [System architecture](ARCHITECTURE.md) · [Evaluation report](docs/EVALUATION.md) · [Technical walkthrough](docs/WALKTHROUGH.md) · [Zero-cost deploy guide](docs/ZERO_COST_DEPLOY.md)

![Next.js](https://img.shields.io/badge/Next.js-15-111111) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1) ![Gemini](https://img.shields.io/badge/Gemini-3.5_Flash_Lite-4285F4) ![Deployment](https://img.shields.io/badge/Deployment-Vercel_Hobby-111111) ![Cost](https://img.shields.io/badge/Actual_Infra_Cost-%E2%82%B90-397949)

<p align="center">
  <img src="docs/screenshots/landing-dark.png" alt="RescueFlow AI dark-mode landing page featuring the animated recovery corridor" width="100%" />
</p>

---

## 1. Plain-Language Glossary

If you are reviewing this project from a non-logistics background, these four terms cover the entire domain:

| Term | Meaning |
|---|---|
| **COD** *(Cash on Delivery)* | Orders where the customer pays cash when the courier arrives at their door. Failed first attempts are common on COD orders. |
| **NDR** *(Non-Delivery Report)* | A record created by the courier when a delivery attempt fails (e.g. phone unreachable, incomplete address, customer asked to come later, no cash ready, or refusal). |
| **RTO** *(Return to Origin)* | Sending an undelivered parcel all the way back to the seller's warehouse, creating two-way freight costs and poor customer experience. |
| **TMS** *(Transportation Management System)* | The logistics backend that tracks shipments, timelines, pincode serviceability, and courier instructions. *(This prototype integrates with the competition-provided Dellivery TMS **sandbox**, not a live commercial fleet.)* |

---

## 2. The Problem & Who Uses RescueFlow AI

When a COD delivery fails on the first attempt, an NDR is logged. Without timely follow-up before the courier closes the return window, the parcel becomes an RTO. Manual NDR desks call customers from spreadsheets — work that is repetitive, time-sensitive, and error-prone when customers reply in English, Hinglish, Hindi, or Tamil.

RescueFlow AI sits as an **operational recovery layer** between the customer and the TMS (it is **not** an e-commerce storefront or courier fleet):

| Stakeholder | How They Use RescueFlow AI | Potential Operational Value *(not guaranteed commercial savings)* |
|---|---|---|
| **Operations Heads** | Monitor `/dashboard` for contacted cases, scheduled rescues vs. confirmed deliveries, RTO confirmations, intervention rate, and documented metric formulas. | Clear visibility into exception bottlenecks and cost controls without spreadsheet delays. |
| **NDR Desk Agents** | Use `/queue` and the 3-panel `/conversations/[id]` command centre to review multilingual threads, inspect timelines, and take over edge cases. | Automates routine scheduling/address collection so humans focus on escalations. |
| **Partner Brands** | Configure tone, allowed actions, supported languages, and single-reminder timing in `/brands` (`11` policies: default + 10 D2C brands). | Protects brand policy (e.g. blocking unauthorized discounts/refunds while locking legal `opt_out` on). |
| **End Customers** | Reply naturally in English, Hinglish, Hindi (Devanagari), or Tamil to pick a slot, fix an address, request prepaid payment, or opt out via `STOP`. | Faster, lower-friction resolution in their preferred language without repeated spam. |

---

## 3. Why It Is More Than an Ordinary Chatbot

A generic chatbot generates free-form text and risks hallucinating discounts, booking invalid Sunday slots, double-booking couriers, or leaking customer phone numbers to third-party AI logs.

In RescueFlow AI, **the LLM interprets language while deterministic backend code controls every business action**:

1. **Deterministic safety first:** `STOP` opt-out, abuse polite closure (no unauthorized RTO), discount/refund refusal, and prompt-injection checks run **before** any LLM call.
2. **Reversible PII masking:** Names, phone numbers, emails, AWBs, street addresses, and pincodes are replaced with `[TYPE_n]` placeholders before calling Gemini and restored strictly inside trusted backend code.
3. **Structured validation:** Gemini outputs JSON validated by Zod against explicit business rules (IST `today`–`+3 days`, no Sundays, supported `morning`/`afternoon`/`evening` slots, 6-digit format, live TMS pincode check).
4. **Explicit consent before writes:** Routine mutations require unambiguous customer confirmation before calling the TMS.
5. **Verified, idempotent writes:** A success message is sent **only after** the TMS confirms HTTP 2xx or shipment timeline reconciliation verifies the write landed.

---

## 4. Workflows & Illustrative Customer Journey

### Four core resolution workflows (+ safety & escalation paths)

| Customer Situation | RescueFlow AI Workflow | TMS Action (Competition Sandbox) |
|---|---|---|
| **Unavailable / Future Slot** | Collects valid IST date (`today`–`+3`, no Sunday) and slot (`morning`/`afternoon`/`evening`), obtains consent, schedules reattempt. | `POST /v1/shipments/{awb}/reattempt` |
| **Address Issue / Wrong Pincode** | Requires house/flat line, landmark, and 6-digit pincode; rejects invalid/unserviceable pins live via `GET /v1/pincodes/{pin}` before confirming. | `POST /v1/shipments/{awb}/address` |
| **COD Not Ready** | Offers online payment conversion, obtains consent, updates payment mode, and returns the sandbox payment link. | `POST /v1/shipments/{awb}/payment-mode` |
| **Refusal / Never Ordered** | Does not argue; obtains explicit confirmation before logging Return to Origin. | `POST /v1/shipments/{awb}/rto` |
| **No Reply** | Sends **exactly one** atomically claimed reminder (`FOR UPDATE SKIP LOCKED`), then escalates to ops (`HUMAN_TAKEOVER`). | None |
| **`STOP` Request** | Immediately halts automation, cancels reminders, suppresses all future messages, and calls TMS opt-out. | `POST /v1/shipments/{awb}/opt-out` |
| **Abusive Message** | Replies politely, closes chat (`CLOSED`), cancels reminders, and triggers **no** unauthorized RTO. | None |
| **Human Takeover Needed** | Operator toggles takeover in `/conversations/[id]`; AI replies and new automated writes mute immediately while any in-flight action is surfaced. | Blocked for new AI writes |

### Illustrative customer conversation *(synthetic example, not a real customer record)*

Assuming tomorrow is a valid non-Sunday delivery date in IST:

> **RescueFlow AI:** We could not complete your delivery today. Which day (today to 3 days ahead, excluding Sunday) and slot works best?  
> **Customer:** Aaj ghar pe nahi hu, kal evening bhej dena.  
> **RescueFlow AI:** Please confirm karein: tomorrow (shaam / evening) ko re-attempt delivery. Kya yeh sahi hai? (Haan / Nahi)  
> **Customer:** Haan, kar do.  
> **RescueFlow AI:** Thank you! Aapka re-attempt tomorrow (evening) ke liye schedule ho gaya hai. *Note: abhi delivery schedule hui hai, delivered nahi hui hai.*

**Complete recovery journey:** `NDR event synced` → `PII masked` → `Language & intent extracted (hybrid)` → `IST date / pincode validated` → `Customer confirms` → `Stable Idempotency-Key persisted` → `TMS write executed & verified` → `Timeline & dashboard updated` → `Verified confirmation sent`.

> **Important distinction:** A **scheduled reattempt** is **not** a confirmed physical delivery. The dashboard tracks *Scheduled Rescues* separately from TMS-confirmed `DELIVERED` status.

---

## 5. System Architecture

```mermaid
flowchart TB
    subgraph Callers["Callers & Triggers"]
        Eval["Automated Evaluator<br/>POST /api/eval/*"]
        Ops["Ops Console Browser<br/>Next.js UI"]
        Cron["Supabase pg_cron + pg_net<br/>(Vault-secured Bearer token)"]
        Hook["TMS Webhooks<br/>POST /api/webhooks/tms"]
    end

    subgraph App["RescueFlow AI (Single Next.js App on Vercel Hobby)"]
        API["API Routes<br/>Eval · Ops · Cron · Health"]
        Engine["Hybrid Conversation Engine<br/>STOP → PII Mask → Extract → State Machine"]
        TmsExec["TMS Client & Idempotent Executor<br/>Rate Limiter · Retries · Reconciliation"]
    end

    subgraph Infra["External Services (₹0 Free Tiers)"]
        DB[("Supabase PostgreSQL 17<br/>Transaction Pooler :6543")]
        Gemini["Gemini 3.5 Flash Lite<br/>(PII-masked JSON)"]
        TMS["Dellivery TMS Sandbox<br/>(30 req/min/key)"]
    end

    Eval --> API
    Ops --> API
    Cron --> API
    Hook --> DB
    API --> Engine
    Engine -. "Masked input only" .-> Gemini
    Engine --> TmsExec
    TmsExec -->|"Bearer + Idempotency-Key"| TMS
    TmsExec <--> DB
    Engine <--> DB
    API <--> DB
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the ER data model, 10-state conversation machine, message-to-TMS sequence diagram, lost-response recovery diagram, and security design.

### Reliability, Rate Limiting, Privacy & Takeover

- **Idempotency & Lost-Response Reconciliation:** Before every TMS write, `src/lib/tms/actions.ts` inserts a `tms_actions` row with a deterministic `Idempotency-Key` and exact payload. A partial unique index (`idx_tms_actions_active_unique`) blocks concurrent or duplicate logical writes across serverless instances. If an HTTP response is dropped or times out, the action is marked `AMBIGUOUS`, reconciled against `GET /v1/shipments/{awb}` timeline/state, and retried only with the **exact same persisted key and payload**.
- **Durable Rate Limiting:** `src/lib/tms/rate-limiter.ts` tracks requests per `(api_key_hash, minute_window)` in PostgreSQL (29 req/min headroom for the TMS 30 req/min limit), paired with `429 Retry-After` parsing and bounded exponential backoff with jitter.
- **PII Protection & Security:** `src/lib/security/pii.ts` masks sensitive tokens before Gemini calls; `safeLog` redacts credentials and message bodies; tenant TMS API keys are encrypted at rest with AES-256-GCM; ops sessions use `scrypt` + HMAC-SHA256 `Secure; HttpOnly` cookies.
- **Human Takeover:** Operators can mute automation on any conversation and resume it intentionally; `in_flight_action_id` is surfaced if an action is already reconciling.

---

## 6. Explore the Live Application

- **Live URL:** https://rescueflow-ai-opal.vercel.app
- **Operator Login:** https://rescueflow-ai-opal.vercel.app/login *(use the designated demo credentials provided through the competition submission channel; never enter real customer data or private credentials).*
- **Health Check:** https://rescueflow-ai-opal.vercel.app/api/health

| Route | Purpose |
|---|---|
| `/` | Public product overview, interactive route corridor, and 4-language demo with PII-mask preview |
| `/login` | Split-screen operator authentication |
| `/dashboard` | Live persisted KPI overview, Recharts distributions, and transparent metric formulas |
| `/queue` | Searchable, filterable, sortable, paginated NDR management queue |
| `/conversations/[id]` | 3-panel command centre: inbox, WhatsApp-style simulator, intelligence, timeline, and takeover |
| `/eval` | G1 evaluation breakdown *(displays the bundled measured baseline — see Section 8)* |
| `/brands` | G2 brand configuration manager (`11` persisted policies, `opt_out` locked) |

> **Channel note:** The customer chat interface is a **WhatsApp-style simulator**, not a connected WhatsApp Business API integration.

<p align="center">
  <img src="docs/screenshots/dashboard-dark.png" alt="RescueFlow AI live Vercel operations dashboard showing 300 synced NDRs and real PostgreSQL/TMS status" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/eval-dark.png" alt="RescueFlow AI evaluation dashboard showing the bundled 300/300 deterministic offline baseline" width="100%" />
</p>

---

## 7. Technology Stack

| Layer | Technology |
|---|---|
| Frontend & API | Next.js 15 (App Router), React 19, TypeScript |
| UI & Visualization | Tailwind CSS, Lucide React, Recharts, Framer Motion, `next-themes` (Dark/Light/System), `sonner` |
| Database | Supabase Free PostgreSQL 17 (`pg`, IPv4 Transaction Pooler `:6543`, SQL migrations; PGlite for local tests only) |
| AI & Validation | `@google/genai` (configured default `gemini-3.5-flash-lite`), Zod, deterministic multilingual extractor |
| Scheduling | Supabase `pg_cron`, `pg_net`, and Vault (avoids Vercel Hobby daily-only cron limit) |
| Testing | Vitest, offline 300-case evaluation harness, isolated TMS sandbox E2E scripts |
| Hosting | Vercel Hobby + Supabase Free (**₹0 reported actual infrastructure expenditure**) |

---

## 8. Evaluation & Final Verification Evidence (Audited December 27, 2026)

All figures below reflect actual executed checks. **They are not independent certifications or guaranteed competition scores.** See [docs/EVALUATION.md](docs/EVALUATION.md) for historical details.

| Verification Check | Measured Result | Scope & Honest Context |
|---|---|---|
| **Vitest regression suite** *(Dec 27, 2026)* | **25 / 25 passed** (6 files) | Unit, integration, IST dates, PII masking, rate limiting, eval contracts, and engine guards |
| **G1 300-conversation benchmark** *(prior measured run)* | **300 / 300 (100.0%)** | **Deterministic offline engine + mock TMS** (`eval_bfbc12bbc4d4913b`; `en` 94/94, `hinglish` 88/88, `hi` 69/69, `ta` 49/49; `20.4 ms/turn`; write-back `100%`; safety `100%`). **Zero live Gemini calls.** *(Earlier run scored 292/300 before fixing a Hinglish comma-based address heuristic.)* |
| **Targeted live Gemini multilingual checks** *(prior run)* | **4 / 4 languages passed** | Small `gemini-3.5-flash-lite` Free Tier subset (`en`, `hinglish`, `hi`, `ta`) + 1 live Vercel DB-verified turn (`llm_calls: 1`, `used_llm: true`). **Not** a 300-case live Gemini benchmark. |
| **Sandbox NDR sync in PostgreSQL** *(Dec 27, 2026)* | **2,000 NDR records stored** | Competition sandbox NDRs synced automatically into `ndr_cases` (`last_page: 22`, `last_error: null`). **Stored for triage — NOT delivered or rescued.** |
| **Scheduled jobs (`pg_cron` + `pg_net`)** *(Dec 27, 2026)* | **12 / 12 recent checks `HTTP 200`** | Latest 12 `cron.job_run_details` succeeded; latest 12 `net._http_response` returned `200` with `timed_out: false`. Unauth calls rejected with `HTTP 401`. |
| **Isolated live TMS reattempt & duplicate confirm** *(Dec 27, 2026)* | **Passed** | Fresh isolated tenant (`t1e41e240`): `REATTEMPT_SCHEDULED`, `reattemptTimelineCount: 1`, duplicate confirmation blocked. |
| **Tenant isolation & `STOP` compliance** *(Dec 27, 2026)* | **Passed** | Eval AWBs invisible in ops queue (`leaked: 0`); `STOP` returned 1 reply, `0` replies thereafter, and TMS `opted_out: true`. |
| **Lost-response reconciliation** *(Dec 27, 2026)* | **Passed (mocked)** | Verified via mocked socket-drop failure simulation in `tests/idempotency.test.ts`; not live fault injection on the sandbox. |
| **Brand configurations** *(Dec 27, 2026)* | **11 configs persisted** | Default policy + 10 D2C brands in `brand_configs` (`opt_out` legally locked). |
| **Actual infrastructure expenditure** | **₹0 reported** | Hosted on Vercel Hobby, Supabase Free, and Gemini Free Tier. |

> **Evaluation dashboard transparency:** The Supabase `eval_runs` table currently contains **`0` rows**, so `/eval` renders the **bundled static measured baseline** ([src/data/eval-report-baseline.json](src/data/eval-report-baseline.json)) from the deterministic 300/300 offline run. No real-world RTO reduction or commercial savings have been measured.

---

## 9. Exact Evaluation API Contracts

Enabled via `EVAL_API_ENABLED=true`. Both endpoints use the **supplied** `tms_api_key` (isolated tenant, AES-256-GCM encrypted at rest, never logged) and complete required TMS write-backs before returning a success response.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"<sandbox_awb>","tms_api_key":"<tenant_key>"}
```
Response (`201`):
```json
{"conversation_id":"conv_...","messages":[{"text":"..."}]}
```

```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{"text":"Deliver tomorrow evening please"}
```
Response (`200`):
```json
{"messages":[{"text":"..."}]}
```

---

## 10. Local Setup & Verification Commands

Prerequisites: Node.js compatible with Next.js 15, npm, and your own PostgreSQL / sandbox / Gemini credentials.

```bash
git clone https://github.com/sneha8910640243/rescueflow-ai.git
cd rescueflow-ai
npm ci
cp .env.example .env.local
```

*(On Windows PowerShell, use `Copy-Item .env.example .env.local`.)* Configure `.env.local` privately using [.env.example](.env.example). Never commit `.env.local` or point local dev migrations at production unintentionally.

```bash
npm run db:migrate                  # Apply schema + seed default tenant, demo user & 11 brand configs
npx tsx scripts/seed.ts --from-tms  # Pull live NDRs from your TMS sandbox key
npm run dev                         # Start local dev server at http://localhost:3000
```

| Command | Purpose |
|---|---|
| `npm run typecheck` | TypeScript strict type check (`tsc --noEmit`) |
| `npm test` | Run Vitest regression and failure-simulation suite |
| `npm run build` | Production Next.js build |
| `npm run eval:300` | Run 300-case deterministic offline harness *(requires authorized local `sample_conversations.jsonl`)* |
| `npm run eval:300 -- --with-llm` | Optional hybrid live Gemini harness *(consumes API quota)* |
| `npm run test:sandbox` | Isolated live TMS sandbox E2E test suite |

---

## 11. Repository Structure

| Path | Responsibility |
|---|---|
| `src/app/` | Next.js pages, ops console, landing page, and API routes |
| `src/app/api/eval/` | Exact evaluator endpoints (`conversations` and `messages`) |
| `src/app/api/cron/` | Secured scheduler endpoints (`/reminders`, `/sync`) |
| `src/lib/engine/` | Hybrid extraction (`llm.ts`, `extractor.ts`), state machine, IST dates, safety guards, templates, reminders |
| `src/lib/tms/` | Resilient TMS client, durable rate limiter, idempotent executor, and incremental sync |
| `src/lib/security/` | Reversible PII masking, AES-256-GCM crypto, `scrypt` / HMAC session auth, `safeLog` |
| `src/lib/brands/` | Validated G2 brand configuration CRUD |
| `src/data/` | Bundled static measured G1 baseline (`eval-report-baseline.json`) |
| `supabase/migrations/` | `0001_init.sql` (schema & constraints) and `0002_supabase_cron.sql` (`pg_cron`/`pg_net`/Vault template) |
| `scripts/` | Migration, seeding, local DB check, eval harness, and sandbox E2E tooling |
| `tests/` | Vitest suites covering dates, PII/security, TMS resilience, idempotency, eval APIs, and engine |
| `docs/` | Discovery, design system, zero-cost deployment, evaluation, walkthrough, AI usage, and safe screenshots |

---

## 12. Competition Requirement Traceability

Full file- and test-level mapping lives in [REQUIREMENTS.md](REQUIREMENTS.md).

| Area | Status |
|---|---|
| **M1** — Discovery & scoping | Implemented (`docs/discovery.md`) |
| **M2** — TMS client & lost-response recovery | Implemented & tested (mocked failure simulation + sandbox writes) |
| **M3** — Exact eval endpoints & tenant isolation | Implemented & verified live |
| **M4** — Multilingual engine, PII masking & safety | Implemented & tested |
| **M5** — Dashboard, queue, 3-panel workspace & takeover | Implemented & live |
| **M6** — Deployment, scheduling & documentation | Deployed (Vercel Hobby + Supabase Free) |
| **Bonus A** — Live pincode serviceability | Implemented & verified |
| **Bonus B** — Native Hindi & Tamil script responses | Implemented & verified |
| **G1** — 300-conversation evaluation harness | Implemented (offline 300/300 baseline bundled) |
| **G2** — Brand configurations (`11` policies) | Implemented & persisted |
| **Optional** — Outbound voice calls | Deferred (no free live voice provider provisioned) |

---

## 13. Known Limitations

- **Sandbox prototype:** Integrates with the competition Dellivery TMS **sandbox**, not a live commercial courier network.
- **Simulated chat channel:** Uses a WhatsApp-style web simulator; actual WhatsApp Business API delivery receipts, UPI settlement webhooks, and outbound voice calls are not implemented.
- **Benchmark scope:** The 300/300 benchmark is deterministic offline against a mock TMS. The 4/4 targeted live Gemini checks confirm integration, not broad real-world LLM accuracy.
- **Evaluation DB persistence:** `eval_runs` currently has `0` rows; `/eval` displays the bundled static baseline JSON.
- **Deployed cron timeout drift:** The active Supabase `rescueflow-tms-sync` job currently uses `timeout_milliseconds := 15000`, whereas the tracked template [supabase/migrations/0002_supabase_cron.sql](supabase/migrations/0002_supabase_cron.sql) specifies `25000` (all 12 recent runs succeeded with `HTTP 200`).
- **Free-tier operational risks:** Free hosting/database quotas and Supabase's 7-day inactivity auto-pause policy must be monitored; continuous SLA availability is not guaranteed.
- **No commercial impact claims:** No real-world RTO reduction, financial savings, or production-scale throughput has been measured.
- **Physical delivery disclaimer:** Scheduling a reattempt or updating an address does not guarantee physical delivery.

---

## 14. Documentation & AI-Assisted Development Disclosure

- [docs/discovery.md](docs/discovery.md) · [REQUIREMENTS.md](REQUIREMENTS.md) · [ARCHITECTURE.md](ARCHITECTURE.md)
- [docs/EVALUATION.md](docs/EVALUATION.md) · [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) · [docs/ZERO_COST_DEPLOY.md](docs/ZERO_COST_DEPLOY.md)
- [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) · [docs/AI_USAGE.md](docs/AI_USAGE.md)

Developed as a solo competition build using AI-assisted coding (**Google Antigravity**). Similar NDR recovery tools already exist; this project focuses on delivering an integrated, reliable, auditable implementation of the assigned Dellivery NDR Rescue problem rather than claiming a market-first invention. Raw pilot-pack datasets (`*.jsonl`, `client_brief.md`, `kickoff_transcript.md`) and secrets are intentionally excluded from this public repository.

---

**RescueFlow AI — Understand the customer. Validate the action. Recover the shipment.**
