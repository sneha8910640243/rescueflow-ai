-- =====================================================================
-- RescueFlow AI — PostgreSQL Schema (Supabase compatible)
-- Migration: 0001_init.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS tenants (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  api_key_hash      TEXT NOT NULL UNIQUE,
  encrypted_api_key TEXT NOT NULL,
  is_eval           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('admin', 'operator', 'viewer')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- G2: Validated per-brand configuration
CREATE TABLE IF NOT EXISTS brand_configs (
  brand_key               TEXT PRIMARY KEY,
  brand_name              TEXT NOT NULL,
  tone                    TEXT NOT NULL DEFAULT 'warm_concise' CHECK (tone IN ('warm_concise', 'formal_polite', 'friendly_casual')),
  allowed_actions         JSONB NOT NULL DEFAULT '["reattempt","address_update","prepaid","rto","opt_out"]'::jsonb,
  supported_languages     JSONB NOT NULL DEFAULT '["en","hi","hinglish","ta"]'::jsonb,
  reminder_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_delay_minutes  INTEGER NOT NULL DEFAULT 120 CHECK (reminder_delay_minutes >= 5 AND reminder_delay_minutes <= 1440),
  max_reminders           INTEGER NOT NULL DEFAULT 1 CHECK (max_reminders >= 0 AND max_reminders <= 1),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Durable per-API-key rate limit accounting (30 req/min/key)
CREATE TABLE IF NOT EXISTS tms_rate_limits (
  api_key_hash  TEXT NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (api_key_hash, window_start)
);

-- Durable incremental polling cursor per tenant
CREATE TABLE IF NOT EXISTS tms_sync_state (
  tenant_id       TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  last_page       INTEGER NOT NULL DEFAULT 1,
  last_total      INTEGER NOT NULL DEFAULT 0,
  last_synced_at  TIMESTAMPTZ,
  last_error      TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Imported NDR events & latest known TMS shipment state
CREATE TABLE IF NOT EXISTS ndr_cases (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ndr_id            TEXT,
  awb               TEXT NOT NULL,
  brand             TEXT NOT NULL DEFAULT 'Unknown',
  reason_code       TEXT NOT NULL,
  courier_remark    TEXT,
  attempt_no        INTEGER NOT NULL DEFAULT 1,
  attempted_at      TIMESTAMPTZ,
  payment_mode      TEXT NOT NULL DEFAULT 'COD',
  cod_amount        INTEGER NOT NULL DEFAULT 0,
  customer_name     TEXT,
  customer_phone    TEXT,
  preferred_lang    TEXT,
  address_line1     TEXT,
  address_landmark  TEXT,
  address_city      TEXT,
  address_pincode   TEXT,
  items             JSONB NOT NULL DEFAULT '[]'::jsonb,
  tms_status        TEXT NOT NULL DEFAULT 'NDR',
  next_attempt      JSONB,
  payment_link      TEXT,
  opted_out         BOOLEAN NOT NULL DEFAULT FALSE,
  tms_timeline      JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, awb)
);

CREATE INDEX IF NOT EXISTS idx_ndr_cases_tenant_reason ON ndr_cases (tenant_id, reason_code);
CREATE INDEX IF NOT EXISTS idx_ndr_cases_tenant_brand ON ndr_cases (tenant_id, brand);
CREATE INDEX IF NOT EXISTS idx_ndr_cases_tenant_status ON ndr_cases (tenant_id, tms_status);

-- Conversations & state machine
CREATE TABLE IF NOT EXISTS conversations (
  id                  TEXT PRIMARY KEY,
  tenant_id           TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ndr_case_id         TEXT NOT NULL REFERENCES ndr_cases(id) ON DELETE CASCADE,
  awb                 TEXT NOT NULL,
  state               TEXT NOT NULL CHECK (state IN (
                        'INITIATED',
                        'AWAITING_RESPONSE',
                        'COLLECTING_DETAILS',
                        'AWAITING_CONFIRMATION',
                        'EXECUTING_ACTION',
                        'RESOLVED',
                        'HUMAN_TAKEOVER',
                        'OPTED_OUT',
                        'CLOSED',
                        'ACTION_FAILED'
                      )),
  outcome             TEXT,
  language            TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi', 'hinglish', 'ta')),
  pending_action      JSONB,
  collected_details   JSONB NOT NULL DEFAULT '{}'::jsonb,
  human_takeover      BOOLEAN NOT NULL DEFAULT FALSE,
  takeover_by         TEXT,
  takeover_at         TIMESTAMPTZ,
  opted_out           BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_due_at     TIMESTAMPTZ,
  reminder_sent_at    TIMESTAMPTZ,
  reminder_claimed_at TIMESTAMPTZ,
  reminder_attempts   INTEGER NOT NULL DEFAULT 0,
  in_flight_action_id TEXT,
  llm_calls           INTEGER NOT NULL DEFAULT 0,
  llm_tokens_in       INTEGER NOT NULL DEFAULT 0,
  llm_tokens_out      INTEGER NOT NULL DEFAULT 0,
  llm_cost_inr        NUMERIC(10, 4) NOT NULL DEFAULT 0,
  total_latency_ms    INTEGER NOT NULL DEFAULT 0,
  safety_flags        JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_eval             BOOLEAN NOT NULL DEFAULT FALSE,
  version             INTEGER NOT NULL DEFAULT 1,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_message_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at         TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_state ON conversations (tenant_id, state);
CREATE INDEX IF NOT EXISTS idx_conversations_tenant_awb ON conversations (tenant_id, awb);
CREATE INDEX IF NOT EXISTS idx_conversations_reminders ON conversations (reminder_due_at)
  WHERE reminder_due_at IS NOT NULL
    AND reminder_sent_at IS NULL
    AND opted_out = FALSE
    AND human_takeover = FALSE;

-- Conversation messages (raw PII masked before external LLM calls)
CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction       TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound', 'system')),
  sender          TEXT NOT NULL CHECK (sender IN ('customer', 'ai', 'operator', 'system')),
  text            TEXT NOT NULL,
  masked_text     TEXT,
  language        TEXT,
  intent          TEXT,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (conversation_id, created_at);

-- Durable idempotent TMS write actions (CRITICAL lost-response safety)
CREATE TABLE IF NOT EXISTS tms_actions (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id   TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  awb               TEXT NOT NULL,
  action_type       TEXT NOT NULL CHECK (action_type IN ('reattempt', 'address_update', 'prepaid', 'rto', 'opt_out')),
  idempotency_key   TEXT NOT NULL UNIQUE,
  logical_key       TEXT NOT NULL,
  payload           JSONB NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('PENDING', 'IN_FLIGHT', 'AMBIGUOUS', 'SUCCEEDED', 'FAILED_RETRYABLE', 'FAILED_PERMANENT')),
  http_status       INTEGER,
  response_body     JSONB,
  error_code        TEXT,
  error_message     TEXT,
  attempt_count     INTEGER NOT NULL DEFAULT 0,
  reconciled        BOOLEAN NOT NULL DEFAULT FALSE,
  reconciled_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent concurrent or duplicate logical writes for the same tenant + AWB + action_type
CREATE UNIQUE INDEX IF NOT EXISTS idx_tms_actions_active_unique
  ON tms_actions (tenant_id, awb, action_type)
  WHERE status IN ('PENDING', 'IN_FLIGHT', 'AMBIGUOUS', 'SUCCEEDED');

CREATE INDEX IF NOT EXISTS idx_tms_actions_lookup ON tms_actions (tenant_id, awb, created_at);

-- Append-only shipment event timeline
CREATE TABLE IF NOT EXISTS shipment_events (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  awb             TEXT NOT NULL,
  conversation_id TEXT,
  event_type      TEXT NOT NULL,
  actor           TEXT NOT NULL CHECK (actor IN ('tms', 'ai', 'customer', 'operator', 'system')),
  summary         TEXT NOT NULL,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shipment_events_awb ON shipment_events (tenant_id, awb, occurred_at);

-- Webhook event dedupe log
CREATE TABLE IF NOT EXISTS webhook_events (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  event_hash  TEXT NOT NULL UNIQUE,
  event_type  TEXT NOT NULL,
  awb         TEXT,
  payload     JSONB NOT NULL,
  processed   BOOLEAN NOT NULL DEFAULT FALSE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- G1: 300-conversation evaluation runs
CREATE TABLE IF NOT EXISTS eval_runs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  mode        TEXT NOT NULL,
  total_cases INTEGER NOT NULL,
  summary     JSONB NOT NULL,
  breakdown   JSONB NOT NULL,
  cases       JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
