# RescueFlow AI — Dellivery NDR Rescue Platform

> Production-quality Forward Deployed Engineer submission for **India AI Open (Round 2 — Dellivery NDR Rescue)**.  
> Raw pilot-pack datasets (`*.jsonl`, `client_brief.md`, `kickoff_transcript.md`) are intentionally excluded from this public repository for privacy/confidentiality.

---

## Highlights

- **Bulletproof Dellivery TMS Integration:** Implements all 8 documented endpoints (`GET /v1/ndr`, `GET /v1/shipments/{awb}`, `POST .../reattempt|address|payment-mode|rto|opt-out`, `GET /v1/pincodes/{pincode}`), `next_page` incremental polling + webhook ingestion, durable PostgreSQL 30 req/min/key rate limiter, `429 Retry-After`, bounded exponential backoff + jitter, and **lost-response recovery** via `Idempotency-Key` + shipment timeline reconciliation.
- **Exact Evaluation Endpoints:** `POST /api/eval/conversations` and `POST /api/eval/conversations/{id}/messages` gated by `EVAL_API_ENABLED`, strictly isolated per supplied `tms_api_key` (AES-256-GCM encrypted at rest), completing TMS write-back before returning.
- **Hybrid Multilingual Conversation Engine:** Supports English, Hinglish, native Hindi (Devanagari), native Tamil, mixed-language messages, and mid-conversation language switching. Pre-LLM deterministic guardrails enforce `STOP`, polite abuse closure (zero unauthorized RTO), off-topic redirection, discount/refund refusal, and prompt-injection blocking.
- **Reversible PII Masking:** Masks names, phones, emails, AWBs, street addresses, and pincodes into local placeholders before calling Gemini 2.5 Flash; restores strictly inside trusted backend logic.
- **Cinematic Landing & Design System:** Dual-theme (`next-themes`: Dark `#0B1017`/`#B8F77C` primary + Light `#F5F7FA`/`#397949` + System) public landing page (`/`), split-screen login (`/login`), operations dashboard with Recharts (`/dashboard`), filterable/sortable/paginated NDR queue (`/queue`), 3-panel AI command centre (`/conversations/[id]`), G1 evaluation view (`/eval`), and G2 brand policies (`/brands`). See [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md).

---

## Tech Stack

- **App & API:** Next.js 15 (App Router, TypeScript)
- **UI:** Tailwind CSS + shadcn-style components + Lucide icons + Inter typography
- **Database:** Supabase PostgreSQL (`pg` + SQL migrations; PGlite fallback strictly for local dev/Vitest)
- **AI:** Gemini 2.5 Flash (`@google/genai`) structured JSON output + Zod validation + deterministic multilingual fallback
- **Testing:** Vitest + live Dellivery TMS sandbox E2E + 300-conversation G1 eval harness
- **Hosting (₹0):** Vercel Hobby + Supabase Free `pg_cron`/`pg_net`/Vault (`*/10` reminders, `*/15` TMS polling) — see [docs/ZERO_COST_DEPLOY.md](docs/ZERO_COST_DEPLOY.md)

---

## Live URL & Demo Credentials

- **Live URL:** Configure after deploying to Vercel (`NEXT_PUBLIC_APP_URL`). *(See Deployment section below — hosting free/pro tier should remain active through Jan 31, 2027.)*
- **Ops Console Login:** `/login`
  - **Email:** `ops@rescueflow.ai` *(override via `DEMO_OPS_EMAIL`)*
  - **Password:** `RescueFlowDemo!2026` *(override via `DEMO_OPS_PASSWORD`)*

---

## Exact Evaluation API Contracts

Enable via `EVAL_API_ENABLED=true`:

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb": "DLV...", "tms_api_key": "<tenant_key>"}
```
Response: `{"conversation_id": "conv_...", "messages": [{"text": "..."}]}`

```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{"text": "Deliver tomorrow evening please"}
```
Response: `{"messages": [{"text": "..."}]}`

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill DATABASE_URL (Supabase PostgreSQL), TMS_API_KEY, GEMINI_API_KEY, secrets

# 3. Run database migrations & seed brand configs + pilot sample NDRs
npm run db:migrate
npm run db:seed
# Or pull live NDRs from your TMS sandbox key:
# npx tsx scripts/seed.ts --from-tms

# 4. Start dev server
npm run dev
```

---

## Test & Verification Commands

```bash
npm run typecheck     # TypeScript strict check
npm test              # Vitest unit, failure-simulation, idempotency & eval API tests
npm run eval:300      # G1 300-conversation gold-labeled eval harness
npm run eval:300 -- --with-llm   # Hybrid Gemini live eval (requires GEMINI_API_KEY)
npm run test:sandbox  # Live Dellivery TMS sandbox E2E test suite
npm run build         # Production Next.js build
```

---

## Feature Completion Status

| Area | Status | Evidence |
|---|---|---|
| M1 Discovery & Scoping | **Done** | [docs/discovery.md](docs/discovery.md) |
| M2 Bulletproof TMS Client & Lost-Response Recovery | **Done** | `src/lib/tms/`, `tests/idempotency.test.ts`, `tests/tms-client.test.ts` |
| M3 Eval Endpoints & Tenant Isolation | **Done** | `src/app/api/eval/`, `tests/eval-api.test.ts` |
| M4 Multilingual Engine, PII Masking & Reminders | **Done** | `src/lib/engine/`, `src/lib/security/`, `tests/engine.test.ts` |
| M5 Ops Dashboard, Queue, Workspace & Simulator | **Done** | `src/app/` |
| Bonus A: Live Pincode Serviceability | **Done** | Verified live (`560038`, `40002`, `999999`) |
| Bonus B: Native Hindi & Tamil Scripts | **Done** | 69/69 Hindi & 49/49 Tamil in G1 harness + live sandbox E2E |
| G1: 300-Conversation Eval Harness | **Done** | **300/300 (100%)** deterministic offline mode ([docs/EVALUATION.md](docs/EVALUATION.md)) |
| G2: Brand Configuration Model | **Done** | `src/lib/brands/config.ts`, `/brands` UI |
| Optional Bonus: Outbound Voice Calls | **Deferred** | No live voice provider provisioned |
| Cloud Deployment (Vercel + Supabase) | **Ready** | `vercel.json`, `supabase/migrations/0001_init.sql`, `.env.example` |

---

## Environment Variables

See [.env.example](.env.example) for the full list: `DATABASE_URL`, `DATABASE_SSL`, `TMS_BASE_URL`, `TMS_API_KEY`, `TMS_REQUEST_TIMEOUT_MS`, `TMS_MAX_RETRIES`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `EVAL_API_ENABLED`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `DEMO_OPS_EMAIL`, `DEMO_OPS_PASSWORD`, `DEMO_OPS_ROLE`, `CRON_SECRET`, `REMINDER_DELAY_MINUTES`, `RTO_COST_INR`, `WHATSAPP_SESSION_COST_INR`, `INFRA_AMORTIZED_COST_INR`, `NEXT_PUBLIC_APP_URL`.

---

## Zero-Cost Deployment (₹0 — Vercel Hobby + Supabase Free)

Follow the complete step-by-step beginner guide in [docs/ZERO_COST_DEPLOY.md](docs/ZERO_COST_DEPLOY.md).

Summary:
1. Create a free **Supabase PostgreSQL** project (`ap-south-1`), run [supabase/migrations/0001_init.sql](supabase/migrations/0001_init.sql), and copy the **IPv4 Transaction Pooler** `DATABASE_URL` (`:6543`).
2. Push this repo to a **Public GitHub** repository and import into **Vercel Hobby** (₹0 — `vercel.json` has no `*/10` cron so Hobby deploy succeeds cleanly).
3. Configure environment variables from [.env.example](.env.example) (`DATABASE_URL`, `DATABASE_POOL_MAX=3`, `AUTO_MIGRATE=false`, `TMS_API_KEY`, free `GEMINI_API_KEY`, `EVAL_API_ENABLED=true`, random `SESSION_SECRET`/`ENCRYPTION_KEY`/`CRON_SECRET`).
4. Run [supabase/migrations/0002_supabase_cron.sql](supabase/migrations/0002_supabase_cron.sql) in Supabase SQL Editor with your Vercel URL and `CRON_SECRET` to enable free `pg_cron` + `pg_net` scheduling (reminders every 10 min, TMS poll every 15 min, daily cleanup) — this also prevents Supabase's 7-day inactivity pause.
5. Verify `GET /api/health` returns `200` with `"database": { "ok": true, "engine": "postgres" }` in an incognito browser.

---

## Documentation Index

- [REQUIREMENTS.md](REQUIREMENTS.md) — Competition requirement traceability matrix
- [ARCHITECTURE.md](ARCHITECTURE.md) — Mermaid diagrams, data model, state machine, idempotency & security
- [docs/ZERO_COST_DEPLOY.md](docs/ZERO_COST_DEPLOY.md) — Beginner-friendly ₹0 Vercel Hobby + Supabase Free deployment guide
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) — Figma-first tokens, typography, spacing, components & dark/light themes
- [docs/discovery.md](docs/discovery.md) — 2-page discovery & scoping document
- [docs/EVALUATION.md](docs/EVALUATION.md) — Real measured Vitest, G1 300-case harness & live sandbox E2E results
- [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) — Demo script, module guide, ops role-play & 25 interview Q&As
- [docs/AI_USAGE.md](docs/AI_USAGE.md) — Competition AI usage disclosure log

---

## Known Limitations

- Production deployment URL and live `GEMINI_API_KEY` / Supabase `DATABASE_URL` need to be populated by the participant before final submission.
- Sandbox TMS does not simulate live WhatsApp Business API delivery receipts or UPI webhook completion events.
- Outbound voice calls are intentionally deferred rather than mocked.
