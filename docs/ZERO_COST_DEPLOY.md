# RescueFlow AI — Zero-Cost Production Deployment Guide (₹0)

This guide deploys **RescueFlow AI** publicly with **₹0 total expenditure**, using:
- **Hosting:** Vercel Hobby (₹0)
- **Database & Scheduler:** Supabase Free PostgreSQL + `pg_cron` + `pg_net` + Vault (₹0)
- **AI:** Google AI Studio — Gemini API Free Tier (`gemini-2.5-flash`) with deterministic fallback (₹0)
- **Repository:** Public GitHub (₹0)
- **TMS:** Dellivery competition sandbox (`https://d2fx6o52qv8n2b.cloudfront.net`) (₹0)

> **Critical Compatibility Fix Applied:**  
> Vercel Hobby **rejects** cron jobs more frequent than once per day (`*/10 * * * *` fails deploy!). We removed Vercel Crons from `vercel.json` and replaced them with **Supabase Free `pg_cron` + `pg_net` + Vault** (`supabase/migrations/0002_supabase_cron.sql`). No migration to Render Free or Cloudflare Workers is needed — Vercel Hobby runs the entire Next.js app cleanly.

---

## Step 1: Create a Free Supabase PostgreSQL Project (₹0)

1. Go to https://supabase.com and sign in with GitHub (do **not** add a card).
2. Click **New project** → select the **Free** plan.
3. Choose:
   - **Name:** `rescueflow-ai`
   - **Region:** `ap-south-1` (Mumbai — closest to India/IST evaluators & fastest latency).
   - **Database Password:** generate a strong password and save it temporarily.
4. Wait ~1–2 minutes until the project shows **Healthy**.

---

## Step 2: Run Database Migrations (`0001_init.sql`)

1. In Supabase Dashboard, open **SQL Editor** → **New query**.
2. Open [supabase/migrations/0001_init.sql](../supabase/migrations/0001_init.sql) in your editor, copy **all** of it, paste into the SQL Editor, and click **Run**.
3. Confirm it succeeds with zero errors (`Success. No rows returned`).
4. Click **Table Editor** — confirm you see: `tenants`, `users`, `brand_configs`, `tms_rate_limits`, `tms_sync_state`, `ndr_cases`, `conversations`, `messages`, `tms_actions`, `shipment_events`, `webhook_events`, `eval_runs`.

---

## Step 3: Get the IPv4-Compatible `DATABASE_URL`

> **Important Vercel Hobby Gotcha:**  
> Supabase's direct connection host (`db.<ref>.supabase.co`) is IPv6-only on Free Tier and **fails on Vercel serverless**. Always copy the **Transaction pooler** (or **Session pooler**) URL!

1. In Supabase Dashboard, click **Connect** (top bar) → select **URI** / **ORMs / Node.js**.
2. Choose **Transaction pooler** (`aws-0-ap-south-1.pooler.supabase.com:6543`).
3. Replace `[YOUR-PASSWORD]` with the database password from Step 1.
4. Save this string as your `DATABASE_URL`:
   ```
   postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres
   ```

---

## Step 4: Get Free Gemini API Key (₹0, No Card Required)

1. Go to https://aistudio.google.com/apikey and sign in with Google.
2. Click **Create API key** (keep on **Free tier**; do **not** link billing).
3. Save the key as `GEMINI_API_KEY`.
4. Leave `GEMINI_MODEL=gemini-2.5-flash`.  
   *(If the free tier hits 429 rate limits, 503 outages, or timeouts, RescueFlow automatically enters a 30s cooldown and falls back seamlessly to its deterministic multilingual extractor — zero errors, zero cost!)*

---

## Step 5: Obtain a Competition TMS Sandbox Key (₹0)

Run this one-line PowerShell command to create your dedicated sandbox tenant (save the returned `api_key` securely — never commit it to GitHub!):

```powershell
Invoke-RestMethod -Method Post -Uri "https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants" -ContentType "application/json" -Body '{"name":"rescueflow-prod"}'
```

Save the returned `api_key` as `TMS_API_KEY`.

---

## Step 6: Generate Strong Random Secrets (Locally)

Run this in Node (never reuse placeholder strings):

```powershell
node -e "const c=require('crypto'); console.log('SESSION_SECRET='+c.randomBytes(32).toString('hex')); console.log('ENCRYPTION_KEY='+c.randomBytes(32).toString('hex')); console.log('CRON_SECRET='+c.randomBytes(24).toString('hex'));"
```

---

## Step 7: Push to a Public GitHub Repository (₹0)

1. Verify zero secrets are tracked:
   ```powershell
   git status
   ```
   Confirm `.env`, `.env.local`, and `.pglite/` are **NOT** listed.
2. Create a new **Public** repository named `rescueflow-ai` at https://github.com/new (do **not** initialize with README).
3. Push your commits:
   ```powershell
   git remote add origin https://github.com/<YOUR_USERNAME>/rescueflow-ai.git
   git push -u origin main
   ```

---

## Step 8: Deploy on Vercel Hobby (₹0)

1. Go to https://vercel.com → sign in with GitHub → stay on the **Hobby** plan (do **not** add a card).
2. Click **Add New → Project** → import your `rescueflow-ai` repo.
3. Framework preset auto-detects **Next.js**. Keep build settings at default.
4. Expand **Environment Variables** and add:

| Key | Value |
|---|---|
| `DATABASE_URL` | Your Supabase **Transaction pooler** URI from Step 3 |
| `DATABASE_SSL` | `true` |
| `DATABASE_POOL_MAX` | `3` |
| `AUTO_MIGRATE` | `false` |
| `TMS_BASE_URL` | `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | Your sandbox key from Step 5 |
| `GEMINI_API_KEY` | Your free AI Studio key from Step 4 |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `EVAL_API_ENABLED` | `true` |
| `SESSION_SECRET` | Random hex from Step 6 |
| `ENCRYPTION_KEY` | Random hex from Step 6 |
| `CRON_SECRET` | Random hex from Step 6 |
| `DEMO_OPS_EMAIL` | `ops@rescueflow.ai` |
| `DEMO_OPS_PASSWORD` | `RescueFlowDemo!2026` *(or your custom demo password)* |
| `DEMO_OPS_ROLE` | `admin` |
| `REMINDER_DELAY_MINUTES` | `120` |
| `RTO_COST_INR` | `175` |
| `WHATSAPP_SESSION_COST_INR` | `0` |
| `INFRA_AMORTIZED_COST_INR` | `0` *(or `0.80` for paid-tier pilot projection)* |

5. Click **Deploy**.
6. Once deployed, copy your live URL (e.g. `https://rescueflow-ai.vercel.app`), add `NEXT_PUBLIC_APP_URL=https://rescueflow-ai.vercel.app` in **Settings → Environment Variables**, and click **Redeploy** once.

---

## Step 9: Seed Live Data into Supabase PostgreSQL (One-Time)

From your laptop, point temporarily to your Supabase `DATABASE_URL` and `TMS_API_KEY` and seed brands + pilot NDRs:

```powershell
$env:DATABASE_URL="postgresql://postgres.<REF>:<PASS>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
$env:DATABASE_SSL="true"
$env:TMS_API_KEY="<YOUR_TMS_KEY>"
npx tsx scripts/seed.ts --from-tms
```

*(Optionally run `npx tsx scripts/run-eval.ts` with `DATABASE_URL` set to record the G1 evaluation row in `eval_runs` too!)*

---

## Step 10: Enable Free Scheduled Jobs via Supabase `pg_cron` + `pg_net` + Vault (₹0)

1. In Supabase Dashboard → **SQL Editor** → **New query**.
2. Paste [supabase/migrations/0002_supabase_cron.sql](../supabase/migrations/0002_supabase_cron.sql).
3. Replace **both** placeholders before clicking **Run**:
   - `https://YOUR-PROJECT.vercel.app` → your real Vercel URL (no trailing slash).
   - `REPLACE_WITH_YOUR_CRON_SECRET` → the exact `CRON_SECRET` set in Vercel.
4. Click **Run**.
5. Verify jobs are active:
   ```sql
   SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobname;
   ```
   You should see:
   - `rescueflow-reminders` (`*/10 * * * *`)
   - `rescueflow-tms-sync` (`*/15 * * * *`)
   - `rescueflow-rate-limit-cleanup` (`15 2 * * *`)

---

## Step 11: Verify Public Deployment

1. Open an **Incognito browser window**.
2. Visit `https://YOUR-PROJECT.vercel.app/api/health` → confirm:
   ```json
   {
     "status": "ok",
     "checks": {
       "database": { "ok": true, "engine": "postgres" },
       "tms_configured": true,
       "gemini_configured": true,
       "eval_api_enabled": true
     }
   }
   ```
3. Visit `https://YOUR-PROJECT.vercel.app/` (check dark + light toggle).
4. Log in at `/login` (`ops@rescueflow.ai` / `RescueFlowDemo!2026`), inspect `/dashboard`, `/queue`, `/conversations/[id]`, `/eval`, `/brands`.
5. Test exact evaluation endpoint:
   ```powershell
   $evalKey = (Invoke-RestMethod -Method Post -Uri "https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants" -ContentType "application/json" -Body '{"name":"eval-smoke"}').api_key
   $awb = (Invoke-RestMethod -Method Post -Uri "https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/ndr" -Headers @{Authorization="Bearer $evalKey"} -ContentType "application/json" -Body '{"reason_code":"CUSTOMER_NOT_REACHABLE","language":"en","customer_name":"Evaluator"}').awb
   Invoke-RestMethod -Method Post -Uri "https://YOUR-PROJECT.vercel.app/api/eval/conversations" -ContentType "application/json" -Body (@{awb=$awb; tms_api_key=$evalKey} | ConvertTo-Json)
   ```

---

## Honest Availability & Free-Tier Risks Through January 31, 2027

| Platform | Free Quota | Risk & Mitigation |
|---|---|---|
| **Vercel Hobby** | 100 GB bandwidth/mo, serverless functions, non-commercial use | No daily-cron blocker since scheduling moved to Supabase. Keep `maxDuration = 30` and avoid heavy media assets. |
| **Supabase Free** | 500 MB DB, 5 GB egress, **auto-pauses after 7 days of zero DB activity** | `rescueflow-tms-sync` (`*/15`) and `rescueflow-rate-limit-cleanup` (daily) execute DB queries continuously, mitigating inactivity pause. Check Supabase Dashboard weekly before Jan 31, 2027. |
| **Gemini API Free Tier** | Modest RPM/RPD per model; free tier may train on prompts (we mask ALL PII!) | 30s cooldown on `429` + automatic fallback to deterministic multilingual extractor ensures zero downtime or failed eval turns. |
| **Dellivery TMS Sandbox** | 30 req/min/key, flaky 500s | `rescueflow-tms-sync` fetches just 1 page / 15 min (4 req/hr) + durable PostgreSQL rate limiter leaves >99% budget for evaluation traffic. |

### Fallback Evaluation (Only If Needed)
- **Render Free Web Service:** Sleeps after 15 min idle (30–50s cold start), poor fit for timed automated evaluation routes.
- **Cloudflare Workers (OpenNext):** Adds Node compatibility work for `pg` & `crypto.scryptSync`.
- **Verdict:** **Vercel Hobby + Supabase Free** has **zero genuine blockers** once crons live in Supabase and pooler URI is used. No migration required.
