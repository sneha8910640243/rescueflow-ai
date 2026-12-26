-- =====================================================================
-- RescueFlow AI — Zero-Cost Scheduling via Supabase Free Tier
-- Extensions: pg_cron + pg_net + Supabase Vault
-- Run in: Supabase Dashboard -> SQL Editor (AFTER 0001_init.sql)
-- Cost: ₹0 (included in Supabase Free tier; bypasses Vercel Hobby
--       daily-only cron restriction!)
-- =====================================================================

-- 1. Enable required free extensions
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Store secrets securely in Supabase Vault (replace placeholders ONCE!)
--    APP_URL must be your deployed Vercel URL without trailing slash.
--    CRON_SECRET must match the CRON_SECRET env var in Vercel.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'rescueflow_app_url') THEN
    PERFORM vault.create_secret('https://rescueflow-ai-opal.vercel.app', 'rescueflow_app_url', 'RescueFlow Vercel base URL');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'rescueflow_cron_secret') THEN
    PERFORM vault.create_secret('REPLACE_WITH_YOUR_CRON_SECRET', 'rescueflow_cron_secret', 'Bearer token for /api/cron/* endpoints');
  END IF;
END $$;

-- 3. Remove any prior jobs cleanly (idempotent re-run)
SELECT cron.unschedule('rescueflow-reminders') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'rescueflow-reminders'
);
SELECT cron.unschedule('rescueflow-tms-sync') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'rescueflow-tms-sync'
);
SELECT cron.unschedule('rescueflow-rate-limit-cleanup') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'rescueflow-rate-limit-cleanup'
);

-- 4. Single-reminder scheduler (every 10 min)
--    Calls /api/cron/reminders which uses FOR UPDATE SKIP LOCKED
--    to guarantee EXACTLY ONE reminder per unanswered conversation.
SELECT cron.schedule(
  'rescueflow-reminders',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'rescueflow_app_url') || '/api/cron/reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'rescueflow_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);

-- 5. Incremental TMS NDR polling (every 15 min — gentle on 30 req/min limit!)
--    Also keeps the Supabase Free database active to prevent 7-day auto-pause.
SELECT cron.schedule(
  'rescueflow-tms-sync',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'rescueflow_app_url') || '/api/cron/sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'rescueflow_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $$
);

-- 6. Daily cleanup of expired rate-limit buckets (keeps DB well under 500 MB free cap)
SELECT cron.schedule(
  'rescueflow-rate-limit-cleanup',
  '15 2 * * *',
  $$
  DELETE FROM public.tms_rate_limits
  WHERE window_start < NOW() - INTERVAL '2 days';
  $$
);

-- Verify scheduled jobs:
-- SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobname;
-- Check recent runs:
-- SELECT jobid, status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
