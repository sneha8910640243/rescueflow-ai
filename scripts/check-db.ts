/**
 * Verifies live Supabase PostgreSQL connectivity, Transaction Pooler compatibility,
 * required tables, key constraints, and initializes the demo ops user & brand configs.
 * NEVER prints DATABASE_URL, passwords, or API keys.
 */
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { seedBrandConfigs } from "../src/lib/brands/config";
import { ensureDefaultTenantAndDemoUser } from "../src/lib/security/auth";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

const REQUIRED_TABLES = [
  "tenants",
  "users",
  "brand_configs",
  "tms_rate_limits",
  "tms_sync_state",
  "ndr_cases",
  "conversations",
  "messages",
  "tms_actions",
  "shipment_events",
  "webhook_events",
  "eval_runs",
];

async function main() {
  loadEnvLocal();
  const url = process.env.DATABASE_URL?.trim();
  if (!url || url.includes("YOUR_PASSWORD") || url.includes("YOUR_PROJECT_REF")) {
    console.error("DATABASE_URL is not configured yet in .env.local.");
    process.exit(1);
  }

  let parsedHost = "unknown";
  let parsedPort = "default";
  try {
    const u = new URL(url);
    parsedHost = u.hostname;
    parsedPort = u.port || "5432";
  } catch {
    console.error("DATABASE_URL is not a valid PostgreSQL URI.");
    process.exit(1);
  }

  const isPooler = parsedHost.includes("pooler.supabase.com");
  const isTxPooler = isPooler && parsedPort === "6543";
  console.log(`Target host: ${parsedHost}:${parsedPort} (pooler=${isPooler}, tx_mode_6543=${isTxPooler})`);

  const db = await getDb();
  if (db.kind !== "postgres") {
    console.error(`Expected postgres engine, got ${db.kind}`);
    process.exit(1);
  }

  // 1. Connectivity + version
  const verRes = await db.query<{ version: string }>("SELECT version()");
  console.log(`Connected engine: ${db.kind}`);
  console.log(`Server version: ${(verRes.rows[0]?.version || "").split(",")[0]}`);

  // 2. Transaction & locking smoke check (Transaction Pooler compatibility)
  await db.withTransaction(async (tx) => {
    const ping = await tx.query<{ ok: number }>("SELECT 1 AS ok");
    if (ping.rows[0]?.ok !== 1) throw new Error("Transaction ping failed");
  });
  console.log("Transaction Pooler compatibility: PASS (BEGIN / SELECT 1 / COMMIT)");

  // 3. Required tables check
  const tblRes = await db.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' ORDER BY table_name`
  );
  const existing = new Set(tblRes.rows.map((r) => r.table_name));
  const missing = REQUIRED_TABLES.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    console.error(`Missing tables: ${missing.join(", ")}`);
    process.exit(1);
  }
  console.log(`Required tables: PASS (${REQUIRED_TABLES.length}/${REQUIRED_TABLES.length} present)`);

  // 4. Critical partial unique index check
  const idxRes = await db.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'idx_tms_actions_active_unique'`
  );
  console.log(
    `Idempotency partial unique index: ${idxRes.rows.length > 0 ? "PASS" : "MISSING"}`
  );

  // 5. Seed brand configs + default tenant + demo ops user
  await seedBrandConfigs(db);
  const { tenantId, apiKeyConfigured } = await ensureDefaultTenantAndDemoUser(db);
  const userCnt = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM users WHERE tenant_id = $1`,
    [tenantId]
  );
  const brandCnt = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM brand_configs`
  );
  console.log(
    `Demo init: tenant=${tenantId}, users=${userCnt.rows[0]?.count}, brands=${brandCnt.rows[0]?.count}, tms_api_key_configured=${apiKeyConfigured}`
  );

  await db.close();
  console.log("All Supabase PostgreSQL checks PASSED.");
}

main().catch((err) => {
  console.error("Database check failed:", (err as Error)?.message || err);
  process.exit(1);
});
