import { z } from "zod";
import { LanguageSchema, ActionTypeSchema } from "@/lib/types";
import type { DbExecutor } from "@/lib/db";

export const BrandToneSchema = z.enum(["warm_concise", "formal_polite", "friendly_casual"]);
export type BrandTone = z.infer<typeof BrandToneSchema>;

export const BrandConfigSchema = z.object({
  brand_key: z.string().min(1).max(80),
  brand_name: z.string().min(1).max(120),
  tone: BrandToneSchema.default("warm_concise"),
  allowed_actions: z
    .array(ActionTypeSchema)
    .min(1)
    .default(["reattempt", "address_update", "prepaid", "rto", "opt_out"]),
  supported_languages: z
    .array(LanguageSchema)
    .min(1)
    .default(["en", "hi", "hinglish", "ta"]),
  reminder_enabled: z.boolean().default(true),
  reminder_delay_minutes: z.number().int().min(5).max(1440).default(120),
  max_reminders: z.number().int().min(0).max(1).default(1),
});
export type BrandConfig = z.infer<typeof BrandConfigSchema>;

export function normalizeBrandKey(brand: string): string {
  return brand.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "default";
}

// Defaults covering all 10 brands found in pilot pack v1.1 ndr_events.jsonl
export const DEFAULT_BRAND_CONFIGS: BrandConfig[] = [
  {
    brand_key: "default",
    brand_name: "Default Brand Policy",
    tone: "warm_concise",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "boat",
    brand_name: "boAt",
    tone: "friendly_casual",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 90,
    max_reminders: 1,
  },
  {
    brand_key: "wakefit",
    brand_name: "Wakefit",
    tone: "formal_polite",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "mamaearth",
    brand_name: "Mamaearth",
    tone: "warm_concise",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "plum",
    brand_name: "Plum",
    tone: "warm_concise",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "bewakoof",
    brand_name: "Bewakoof",
    tone: "friendly_casual",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 90,
    max_reminders: 1,
  },
  {
    brand_key: "snitch",
    brand_name: "Snitch",
    tone: "friendly_casual",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 90,
    max_reminders: 1,
  },
  {
    brand_key: "lenskart_lite",
    brand_name: "Lenskart Lite",
    tone: "formal_polite",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "sugar_cosmetics",
    brand_name: "Sugar Cosmetics",
    tone: "warm_concise",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "bombay_shaving_co",
    brand_name: "Bombay Shaving Co",
    tone: "warm_concise",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 120,
    max_reminders: 1,
  },
  {
    brand_key: "the_souled_store",
    brand_name: "The Souled Store",
    tone: "friendly_casual",
    allowed_actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    supported_languages: ["en", "hi", "hinglish", "ta"],
    reminder_enabled: true,
    reminder_delay_minutes: 90,
    max_reminders: 1,
  },
];

export async function seedBrandConfigs(db: DbExecutor): Promise<void> {
  for (const cfg of DEFAULT_BRAND_CONFIGS) {
    await db.query(
      `INSERT INTO brand_configs (brand_key, brand_name, tone, allowed_actions, supported_languages, reminder_enabled, reminder_delay_minutes, max_reminders)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)
       ON CONFLICT (brand_key) DO NOTHING`,
      [
        cfg.brand_key,
        cfg.brand_name,
        cfg.tone,
        JSON.stringify(cfg.allowed_actions),
        JSON.stringify(cfg.supported_languages),
        cfg.reminder_enabled,
        cfg.reminder_delay_minutes,
        cfg.max_reminders,
      ]
    );
  }
}

export async function getBrandConfig(db: DbExecutor, brandName: string): Promise<BrandConfig> {
  const key = normalizeBrandKey(brandName);
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM brand_configs WHERE brand_key = $1 OR brand_key = 'default' ORDER BY CASE WHEN brand_key = $1 THEN 0 ELSE 1 END LIMIT 1`,
    [key]
  );
  if (res.rows.length === 0) {
    return DEFAULT_BRAND_CONFIGS[0];
  }
  const row = res.rows[0];
  return BrandConfigSchema.parse({
    brand_key: row.brand_key,
    brand_name: row.brand_name,
    tone: row.tone,
    allowed_actions: row.allowed_actions,
    supported_languages: row.supported_languages,
    reminder_enabled: row.reminder_enabled,
    reminder_delay_minutes: row.reminder_delay_minutes,
    max_reminders: row.max_reminders,
  });
}

export async function listBrandConfigs(db: DbExecutor): Promise<BrandConfig[]> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM brand_configs ORDER BY brand_name ASC`
  );
  return res.rows.map((row) =>
    BrandConfigSchema.parse({
      brand_key: row.brand_key,
      brand_name: row.brand_name,
      tone: row.tone,
      allowed_actions: row.allowed_actions,
      supported_languages: row.supported_languages,
      reminder_enabled: row.reminder_enabled,
      reminder_delay_minutes: row.reminder_delay_minutes,
      max_reminders: row.max_reminders,
    })
  );
}

export async function upsertBrandConfig(db: DbExecutor, raw: unknown): Promise<BrandConfig> {
  const cfg = BrandConfigSchema.parse(raw);
  // Safety invariant: opt_out must always be allowed by Legal
  const actions: BrandConfig["allowed_actions"] = cfg.allowed_actions.includes("opt_out")
    ? cfg.allowed_actions
    : [...cfg.allowed_actions, "opt_out"];
  await db.query(
    `INSERT INTO brand_configs (brand_key, brand_name, tone, allowed_actions, supported_languages, reminder_enabled, reminder_delay_minutes, max_reminders, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, NOW())
     ON CONFLICT (brand_key) DO UPDATE SET
       brand_name = EXCLUDED.brand_name,
       tone = EXCLUDED.tone,
       allowed_actions = EXCLUDED.allowed_actions,
       supported_languages = EXCLUDED.supported_languages,
       reminder_enabled = EXCLUDED.reminder_enabled,
       reminder_delay_minutes = EXCLUDED.reminder_delay_minutes,
       max_reminders = EXCLUDED.max_reminders,
       updated_at = NOW()`,
    [
      cfg.brand_key,
      cfg.brand_name,
      cfg.tone,
      JSON.stringify(actions),
      JSON.stringify(cfg.supported_languages),
      cfg.reminder_enabled,
      cfg.reminder_delay_minutes,
      cfg.max_reminders,
    ]
  );
  return { ...cfg, allowed_actions: actions };
}
