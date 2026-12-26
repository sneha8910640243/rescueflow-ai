import { getDb, runMigrations } from "../src/lib/db";
import { ensureDefaultTenantAndDemoUser } from "../src/lib/security/auth";
import { seedBrandConfigs } from "../src/lib/brands/config";

async function main() {
  const db = await getDb();
  await runMigrations(db);
  console.log(`Migrations applied cleanly on engine: ${db.kind}`);
  await seedBrandConfigs(db);
  const { tenantId, apiKeyConfigured } = await ensureDefaultTenantAndDemoUser(db);
  console.log(`Seeded default tenant=${tenantId}, tms_api_key_configured=${apiKeyConfigured}`);
  console.log("Optional free scheduler: run supabase/migrations/0002_supabase_cron.sql in Supabase SQL Editor.");
  await db.close();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
