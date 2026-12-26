# RescueFlow AI — Competition Requirements Traceability Matrix

Last updated: 2026-12-26

| ID | Category | Requirement | Implementation Path | Tests | Status |
|---|---|---|---|---|---|
| M1.1 | Discovery | Concise `docs/discovery.md` (<=2 pages) with stakeholders, workflow, risks, baselines, rollout, facts vs assumptions | `docs/discovery.md` | Manual review | DONE |
| M1.2 | Discovery | Inspect actual pilot pack & TMS docs; zero invented contracts | Verified live against sandbox + dataset scripts | Live probe + E2E | DONE |
| M2.1 | TMS Client | Implement `GET /v1/ndr`, `GET /v1/shipments/{awb}`, `POST .../reattempt|address|payment-mode|rto|opt-out`, `GET /v1/pincodes/{pincode}` | `src/lib/tms/client.ts` | `tests/tms-client.test.ts`, `scripts/sandbox-e2e.ts` | DONE |
| M2.2 | TMS Client | Webhook ingestion (`POST /api/webhooks/tms`) + durable incremental polling (`POST /api/sync`) | `src/app/api/webhooks/tms/route.ts`, `src/lib/tms/sync.ts` | `tests/tms-client.test.ts` | DONE |
| M2.3 | TMS Client | Bearer auth, `next_page` pagination, durable 30 req/min/key limiter, 429 `Retry-After`, 5xx backoff+jitter, timeout, bounded retries | `src/lib/tms/client.ts`, `src/lib/tms/rate-limiter.ts` | `tests/tms-client.test.ts` (4/4 pass) | DONE |
| M2.4 | TMS Client | Lost-response recovery: persist intent + stable `Idempotency-Key` before write, retry same key/payload, reconcile via shipment timeline, atomic DB constraints | `src/lib/tms/actions.ts`, `supabase/migrations/0001_init.sql` | `tests/idempotency.test.ts` (2/2 pass) | DONE |
| M3.1 | Eval API | `POST /api/eval/conversations` `{awb, tms_api_key}` -> `{conversation_id, messages:[{text}]}` with `EVAL_API_ENABLED` flag & tenant isolation | `src/app/api/eval/conversations/route.ts` | `tests/eval-api.test.ts` (2/2 pass) | DONE |
| M3.2 | Eval API | `POST /api/eval/conversations/{id}/messages` `{text}` -> `{messages:[{text}]}`; completes TMS write before responding | `src/app/api/eval/conversations/[id]/messages/route.ts` | `tests/eval-api.test.ts` (2/2 pass) | DONE |
| M4.1 | Engine | Hybrid pipeline: STOP/safety -> PII mask -> language/intent (Gemini + Zod + deterministic fallback) -> state machine -> rules -> confirm -> idempotent action -> verified reply -> timeline | `src/lib/engine/` | `tests/engine.test.ts` (7/7 pass) | DONE |
| M4.2 | Engine | Support EN, HI (Devanagari), Hinglish, TA (native), mixed, language switching | `src/lib/engine/templates.ts`, `src/lib/engine/llm.ts`, `src/lib/engine/extractor.ts` | G1 300/300 (100%) + `tests/engine.test.ts` | DONE |
| M4.3 | Engine | Outcomes: reattempt, address update, landmark, pincode validation, prepaid, refusal/RTO, opt-out, abuse polite close, off-topic redirect, no-promise | `src/lib/engine/orchestrator.ts` | G1 300/300 + Sandbox E2E 5/5 | DONE |
| M4.4 | Engine | IST date validation (today..+3 days, no Sunday), slots (`morning`, `afternoon`, `evening`) | `src/lib/engine/dates.ts` | `tests/dates.test.ts` (6/6 pass) | DONE |
| M4.5 | Engine | Persistent single reminder with atomic claiming (`FOR UPDATE SKIP LOCKED`) & cron endpoint | `src/lib/engine/reminders.ts`, `src/app/api/cron/reminders/route.ts` | `tests/engine.test.ts` + G1 21/21 `no_reply` | DONE |
| M4.6 | Security | Reversible PII masking before LLM; zero raw bodies/keys logged; ops auth + demo creds; tenant isolation | `src/lib/security/pii.ts`, `src/lib/security/auth.ts`, `src/lib/security/crypto.ts` | `tests/pii-security.test.ts` (4/4 pass) | DONE |
| M5.1 | UI | Ops dashboard (real persisted metrics + formulas), NDR queue with filters, split-panel workspace, timeline, WhatsApp simulator, human takeover/resume, perf & eval view | `src/app/**`, `src/components/**` | Typecheck + production build | DONE |
| M6.1 | Deploy | PostgreSQL migrations, `.env.example`, health check, Vercel config, cron config | `supabase/migrations/`, `vercel.json`, `src/app/api/health/route.ts` | Ready for Vercel + Supabase credentials | READY |
| G1 | Eval | 300-conversation evaluation harness (accuracy, per-lang, per-reason, safety, latency, cost, cost/rescue) | `scripts/run-eval.ts`, `src/app/api/eval-report/route.ts`, `/eval` | **300/300 (100.0%)** offline mode | DONE |
| G2 | Brands | Validated brand configuration model (tone, allowed actions, supported languages, reminder settings) | `src/lib/brands/config.ts`, `/brands` | `tests/engine.test.ts` | DONE |
| BA | Bonus A | Live pincode serviceability validation via TMS `/v1/pincodes/{pincode}` | `src/lib/engine/orchestrator.ts` | `tests/engine.test.ts` + Sandbox E2E | DONE |
| BB | Bonus B | Native Hindi Devanagari & Tamil script responses | `src/lib/engine/templates.ts` | G1 69/69 HI, 49/49 TA + Sandbox E2E | DONE |
| BV | Optional | Outbound voice calls for nonresponders | Intentionally deferred (no live voice provider provisioned) | N/A | DEFERRED |
| QA | QA | 30-scenario adversarial QA suite (mock failure + live sandbox E2E) | `tests/**`, `scripts/sandbox-e2e.ts` | 25/25 Vitest + 5/5 live sandbox | DONE |
| DOC | Docs | `README.md`, `ARCHITECTURE.md`, `docs/discovery.md`, `docs/AI_USAGE.md`, `docs/EVALUATION.md`, `docs/WALKTHROUGH.md`, `.env.example` | Root + `docs/` | Reviewed | DONE |
