import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { ensureDefaultTenantAndDemoUser } from "../src/lib/security/auth";
import { seedBrandConfigs } from "../src/lib/brands/config";
import { TmsNdrEventSchema } from "../src/lib/types";
import { upsertNdrCaseFromEvent } from "../src/lib/tms/sync";
import { TmsClient } from "../src/lib/tms/client";
import { syncNdrEventsFromTms } from "../src/lib/tms/sync";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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

async function main() {
  loadEnvLocal();
  const db = await getDb();
  await seedBrandConfigs(db);
  const { tenantId, apiKeyConfigured } = await ensureDefaultTenantAndDemoUser(db);

  const fromTms = process.argv.includes("--from-tms");
  if (fromTms && apiKeyConfigured) {
    const tms = new TmsClient({ apiKey: process.env.TMS_API_KEY!.trim(), db });
    const res = await syncNdrEventsFromTms(db, tms, tenantId, { maxPages: 2, perPage: 50 });
    console.log("Synced live NDRs from TMS:", res);
    await db.close();
    return;
  }

  // Import real pilot-pack ndr_events.jsonl (first N events, default 60)
  const limit = Number(process.env.SEED_LIMIT || 60);
  const filePath = path.resolve(process.cwd(), "ndr_events.jsonl");
  const lines = fs.readFileSync(filePath, "utf8").trim().split("\n").slice(0, limit);
  let imported = 0;
  for (const line of lines) {
    const evt = TmsNdrEventSchema.parse(JSON.parse(line));
    await upsertNdrCaseFromEvent(db, tenantId, evt);
    imported++;
  }
  console.log(`Seeded ${imported} pilot-pack NDR events into ${db.kind} for tenant=${tenantId}`);
  await db.close();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
