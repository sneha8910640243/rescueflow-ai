# RescueFlow AI — System Architecture

One repository, one deployable Next.js (App Router + TypeScript) application backed by Supabase PostgreSQL and Gemini 2.5 Flash structured output. No microservices, no LangChain, no unnecessary abstraction layers.

---

## 1. High-Level Architecture

```mermaid
flowchart TB
    subgraph Clients["External Callers"]
        Eval["Evaluation Harness<br/>POST /api/eval/*"]
        Ops["Ops Desk Browser<br/>Next.js UI"]
        Cron["Supabase pg_cron + pg_net<br/>(Free Tier + Vault Secrets)"]
        Hook["TMS Webhooks<br/>POST /api/webhooks/tms"]
    end

    subgraph App["RescueFlow AI (Single Next.js App on Vercel Hobby)"]
        EvalAPI["Eval API Routes<br/>Tenant-Isolated"]
        OpsAPI["Ops API Routes<br/>HMAC Session Auth"]
        CronAPI["Cron Endpoints<br/>/api/cron/reminders & /sync"]
        Engine["Hybrid Conversation Engine<br/>STOP -> PII Mask -> Extract -> State Machine"]
        TmsMod["Bulletproof TMS Client<br/>Rate Limiter + Retry + Reconciliation"]
    end

    subgraph External["External Services (₹0 Free Tiers)"]
        DB[("Supabase Free PostgreSQL<br/>(Pooler + Constraints + pg_cron)")]
        Gemini["Gemini 2.5 Flash Free Tier<br/>(PII-Masked JSON + 429 Fallback)"]
        TMS["Dellivery TMS API<br/>(30 req/min/key)"]
    end

    Eval --> EvalAPI --> Engine
    Ops --> OpsAPI --> Engine
    Cron -->|"Bearer CRON_SECRET"| CronAPI --> TmsMod
    CronAPI --> DB
    Hook --> DB
    Engine -->|"Masked text only"| Gemini
    Engine --> TmsMod
    TmsMod -->|"Idempotency-Key + Bearer"| TMS
    TmsMod --> DB
    Engine --> DB
    OpsAPI --> DB
```

---

## 2. Data Model (Supabase PostgreSQL)

```mermaid
erDiagram
    tenants ||--o{ users : has
    tenants ||--o{ ndr_cases : owns
    tenants ||--o{ conversations : isolates
    tenants ||--o{ tms_actions : scopes
    tenants ||--o{ shipment_events : audits
    tenants ||--o| tms_sync_state : tracks
    ndr_cases ||--o{ conversations : spawns
    conversations ||--o{ messages : contains
    conversations ||--o{ tms_actions : executes

    tenants {
        text id PK
        text api_key_hash UK
        text encrypted_api_key
        boolean is_eval
    }
    ndr_cases {
        text id PK
        text tenant_id FK
        text awb
        text reason_code
        text tms_status
        jsonb next_attempt
        boolean opted_out
    }
    conversations {
        text id PK
        text tenant_id FK
        text ndr_case_id FK
        text state
        text outcome
        text language
        boolean human_takeover
        boolean opted_out
        timestamptz reminder_due_at
        timestamptz reminder_sent_at
        text in_flight_action_id
    }
    tms_actions {
        text id PK
        text idempotency_key UK
        text tenant_id FK
        text awb
        text action_type
        text status
        jsonb payload
        boolean reconciled
    }
    tms_rate_limits {
        text api_key_hash PK
        timestamptz window_start PK
        integer request_count
    }
    brand_configs {
        text brand_key PK
        text tone
        jsonb allowed_actions
        jsonb supported_languages
        integer reminder_delay_minutes
    }
```

Key database invariants enforced in `supabase/migrations/0001_init.sql`:
- `tenants.api_key_hash UNIQUE` — strict evaluation & ops tenant isolation.
- `ndr_cases UNIQUE (tenant_id, awb)` — idempotent polling/webhook ingestion.
- `tms_actions.idempotency_key UNIQUE` — never duplicates an action key.
- `idx_tms_actions_active_unique` partial unique index on `(tenant_id, awb, action_type) WHERE status IN ('PENDING','IN_FLIGHT','AMBIGUOUS','SUCCEEDED')` — prevents concurrent or duplicate logical writes across Vercel instances.
- `tms_rate_limits PK (api_key_hash, window_start)` — shared durable 30 req/min/key limiter.

---

## 3. Conversation State Machine

```mermaid
stateDiagram-v2
    [*] --> INITIATED
    INITIATED --> AWAITING_RESPONSE: Outreach sent
    AWAITING_RESPONSE --> COLLECTING_DETAILS: Missing/invalid date, slot, landmark, or pincode
    COLLECTING_DETAILS --> COLLECTING_DETAILS: Still invalid/incomplete
    COLLECTING_DETAILS --> AWAITING_CONFIRMATION: Valid & serviceable details
    AWAITING_RESPONSE --> AWAITING_CONFIRMATION: Valid intent + all required details
    AWAITING_CONFIRMATION --> EXECUTING_ACTION: Customer confirms (Yes/Haan/हाँ/ஆம்)
    AWAITING_CONFIRMATION --> AWAITING_RESPONSE: Customer cancels (No/Nahi)
    EXECUTING_ACTION --> RESOLVED: TMS 2xx or timeline reconciled
    EXECUTING_ACTION --> ACTION_FAILED: Ambiguous or permanent error
    AWAITING_RESPONSE --> OPTED_OUT: STOP (immediate TMS opt-out)
    COLLECTING_DETAILS --> OPTED_OUT: STOP
    AWAITING_CONFIRMATION --> OPTED_OUT: STOP
    AWAITING_RESPONSE --> CLOSED: Abusive (polite close, NO RTO)
    AWAITING_RESPONSE --> HUMAN_TAKEOVER: Operator takeover OR 1 reminder + no reply
    HUMAN_TAKEOVER --> AWAITING_RESPONSE: Operator resumes AI
    RESOLVED --> [*]
    OPTED_OUT --> [*]
    CLOSED --> [*]
```

---

## 4. End-to-End Customer Message -> TMS Write Sequence

```mermaid
sequenceDiagram
    participant C as Customer / Eval API
    participant E as Engine (orchestrator.ts)
    participant P as PII Masker (pii.ts)
    participant G as Gemini 2.5 Flash
    participant A as Action Executor (actions.ts)
    participant D as PostgreSQL
    participant T as Dellivery TMS

    C->>E: POST message {"text"}
    E->>P: maskPii(text, customerCtx)
    P-->>E: maskedText + local placeholders
    E->>D: Persist message + masked_text
    E->>E: Check OPTED_OUT / HUMAN_TAKEOVER / STOP / Abuse / No-Promise
    alt Needs LLM interpretation
        E->>G: structured JSON extract (maskedText ONLY)
        G-->>E: Zod-validated extraction
        E->>P: restorePii(fields, placeholders)
    end
    E->>T: GET /v1/pincodes/{pin} (if address update)
    T-->>E: {valid, serviceable}
    E->>E: Validate IST date/slot & brand allowed_actions
    alt Awaiting consent
        E-->>C: Confirmation prompt (EN/HI/Hinglish/TA)
    else Confirmed
        E->>A: executeIdempotentTmsAction()
        A->>D: INSERT IN_FLIGHT + stable Idempotency-Key
        A->>T: POST /v1/shipments/{awb}/... (Idempotency-Key)
        T-->>A: 200 Verified state
        A->>D: Mark SUCCEEDED + update ndr_cases + timeline
        A-->>E: Verified result
        E-->>C: Verified customer reply (write already complete!)
    end
```

---

## 5. Critical Lost-Response & Idempotency Sequence

```mermaid
sequenceDiagram
    participant E as Engine
    participant A as actions.ts
    participant D as PostgreSQL (tms_actions)
    participant T as Dellivery TMS

    E->>A: executeIdempotentTmsAction(tenant, awb, reattempt, payload)
    A->>D: TX: Check active/succeeded row -> INSERT IN_FLIGHT with stable key rf_reattempt_...
    D-->>A: Claimed action row (persisted key + payload)
    A->>T: POST /reattempt (Idempotency-Key: rf_reattempt_...)
    Note over T: TMS applies REATTEMPT_SCHEDULED!
    T--xA: HTTP response DROPPED / 5xx / timeout
    A->>D: UPDATE status = 'AMBIGUOUS' + timeline event
    A->>T: GET /v1/shipments/{awb} (reconcile BEFORE retrying write)
    T-->>A: status=REATTEMPT_SCHEDULED, next_attempt={date,slot}
    A->>D: UPDATE status='SUCCEEDED', reconciled=TRUE + ndr_cases + timeline
    A-->>E: ok=true, reconciled=true (ZERO duplicate writes!)
```

If reconciliation shows the write did **not** land yet, any subsequent retry reads the **persisted** `idempotency_key` and `payload` from `tms_actions` — never generates a fresh key.

---

## 6. Security & PII Design

- **Reversible PII Masking (`src/lib/security/pii.ts`):** Names, phone numbers, emails, AWBs, street addresses, and pincodes are replaced with `[NAME_1]`, `[PHONE_1]`, `[ADDRESS_1]`, `[PIN_1]` before calling Gemini. Original values are restored strictly inside trusted backend logic after Zod validation.
- **Zero Secret / Body Logging (`safeLog`):** Structured logger automatically redacts any key matching `key`, `token`, `secret`, `password`, `authorization`, `phone`, `address`, `text`, or `body`.
- **Encryption at Rest (`src/lib/security/crypto.ts`):** Per-tenant TMS API keys (including eval tenants) are encrypted using AES-256-GCM; lookups use SHA-256 `api_key_hash`.
- **Ops Auth:** Passwords hashed with Node `scrypt` + `timingSafeEqual`; sessions use HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookies.
- **Tenant Isolation:** Every ops route filters by `session.tenantId`. Eval routes require `EVAL_API_ENABLED=true`, isolate each supplied `tms_api_key` into its own `tenant_eval_<hash>` tenant, and never fall back to the app's default TMS key.
- **Security Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.

---

## 7. Zero-Cost Deployment Architecture (₹0)

- **Host:** Vercel Hobby (₹0, Next.js App Router, Node.js runtime, `maxDuration = 30` on eval/cron routes, zero `fs` reads in production routes).
- **Database:** Supabase Free PostgreSQL via **IPv4 Transaction Pooler** (`aws-0-<region>.pooler.supabase.com:6543`, `DATABASE_SSL=true`, `DATABASE_POOL_MAX=3` per lambda).
- **Scheduler (Bypasses Vercel Hobby Daily-Cron Limit):** **Supabase `pg_cron` + `pg_net` + Supabase Vault** (`supabase/migrations/0002_supabase_cron.sql`):
  - `rescueflow-reminders` (`*/10 * * * *`) → `POST /api/cron/reminders` (`FOR UPDATE SKIP LOCKED` guarantees exactly 1 reminder).
  - `rescueflow-tms-sync` (`*/15 * * * *`) → `POST /api/cron/sync` (1 page / 50 NDRs = 4 TMS req/hr; also prevents Supabase Free 7-day auto-pause).
  - `rescueflow-rate-limit-cleanup` (`15 2 * * *`) → prunes `tms_rate_limits` rows older than 2 days (keeps DB well under 500 MB).
- **AI:** Gemini API Free Tier (`gemini-2.5-flash`) with 30s cooldown on `429` + automatic deterministic fallback on `429`/`503`/`404`/timeout.
- **Health Check:** `GET /api/health` verifies live PostgreSQL connectivity, TMS config, Gemini config, and eval API flag.

### Zero-Cost Trade-offs vs. Alternatives
- **Vercel Hobby vs. Render Free:** Render Free sleeps after 15 min idle (30–50s cold starts), risking automated evaluation timeouts. Vercel Hobby stays snappy.
- **Vercel Hobby vs. Cloudflare Workers:** Cloudflare requires extra Node-compatibility adapters for `pg` and `crypto.scryptSync`. Moving crons to Supabase eliminated the only Vercel Hobby blocker with zero app migration.

---

## 8. Key Engineering Trade-offs

1. **Hybrid deterministic + Gemini instead of pure LLM agent:** Guarantees zero hallucinations on STOP, abuse, discount promises, IST Sunday rules, and pincodes while lowering cost per rescued shipment well below INR 10 and cutting p50 latency dramatically.
2. **Raw SQL (`pg`) instead of Prisma/Drizzle ORM:** Full control over partial unique indexes, `FOR UPDATE SKIP LOCKED`, atomic `ON CONFLICT DO UPDATE` rate limits, and zero cold-start/bundling bloat — plus easy to explain in an interview.
3. **Polling-primary + webhook-secondary ingestion:** Directly honors Karan's kickoff warning that webhooks drop events.
4. **Embedded PGlite strictly for local dev/Vitest:** Every test runs genuine PostgreSQL SQL, constraints, and transactions without requiring Docker, while production strictly requires `DATABASE_URL` (Supabase PostgreSQL).
