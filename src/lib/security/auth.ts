import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { DbExecutor } from "@/lib/db";
import {
  encryptSecret,
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  randomId,
} from "@/lib/security/crypto";

export const SESSION_COOKIE_NAME = "rf_session";
export const DEFAULT_TENANT_ID = "tenant_default";

export interface SessionUser {
  userId: string;
  tenantId: string;
  email: string;
  name: string;
  role: "admin" | "operator" | "viewer";
  exp: number;
}

export function isEvalApiEnabled(): boolean {
  return process.env.EVAL_API_ENABLED === "true";
}

export function getDemoCredentials() {
  return {
    email: process.env.DEMO_OPS_EMAIL || "ops@rescueflow.ai",
    password: process.env.DEMO_OPS_PASSWORD || "RescueFlowDemo!2026",
    role: (process.env.DEMO_OPS_ROLE || "admin") as "admin" | "operator" | "viewer",
  };
}

export async function ensureDefaultTenantAndDemoUser(db: DbExecutor): Promise<{
  tenantId: string;
  apiKeyConfigured: boolean;
}> {
  const rawKey = process.env.TMS_API_KEY?.trim() || "unconfigured-demo-key";
  const keyHash = sha256Hex(rawKey);
  const encryptedKey = encryptSecret(rawKey);

  await db.query(
    `INSERT INTO tenants (id, name, api_key_hash, encrypted_api_key, is_eval)
     VALUES ($1, $2, $3, $4, FALSE)
     ON CONFLICT (id) DO UPDATE SET
       api_key_hash = CASE WHEN $5 THEN EXCLUDED.api_key_hash ELSE tenants.api_key_hash END,
       encrypted_api_key = CASE WHEN $5 THEN EXCLUDED.encrypted_api_key ELSE tenants.encrypted_api_key END,
       updated_at = NOW()`,
    [
      DEFAULT_TENANT_ID,
      "Dellivery Pilot Ops",
      keyHash,
      encryptedKey,
      Boolean(process.env.TMS_API_KEY?.trim()),
    ]
  );

  const demo = getDemoCredentials();
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1 LIMIT 1`,
    [demo.email.toLowerCase()]
  );

  if (existing.rows.length === 0) {
    await db.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO NOTHING`,
      [
        randomId("usr"),
        DEFAULT_TENANT_ID,
        demo.email.toLowerCase(),
        hashPassword(demo.password),
        "Ritu Malhotra (Demo Ops)",
        demo.role,
      ]
    );
  }

  return {
    tenantId: DEFAULT_TENANT_ID,
    apiKeyConfigured: Boolean(process.env.TMS_API_KEY?.trim()),
  };
}

export async function authenticateUser(
  db: DbExecutor,
  email: string,
  password: string
): Promise<SessionUser | null> {
  await ensureDefaultTenantAndDemoUser(db);
  const res = await db.query<{
    id: string;
    tenant_id: string;
    email: string;
    password_hash: string;
    name: string;
    role: "admin" | "operator" | "viewer";
  }>(
    `SELECT id, tenant_id, email, password_hash, name, role
     FROM users WHERE email = $1 LIMIT 1`,
    [email.trim().toLowerCase()]
  );
  if (res.rows.length === 0) return null;
  const user = res.rows[0];
  if (!verifyPassword(password, user.password_hash)) return null;

  return {
    userId: user.id,
    tenantId: user.tenant_id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
}

export function createSessionCookieValue(user: SessionUser): string {
  return signSessionToken(user as unknown as Record<string, unknown>);
}

export async function getSessionFromCookies(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken<SessionUser>(token);
}

export function getSessionFromRequest(req: NextRequest): SessionUser | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken<SessionUser>(token);
}

export function requireCronAuth(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return process.env.NODE_ENV !== "production";
  }
  const authHeader = req.headers.get("authorization") || "";
  return authHeader === `Bearer ${cronSecret}`;
}

export async function getOrCreateEvalTenant(
  db: DbExecutor,
  tmsApiKey: string
): Promise<string> {
  const keyHash = sha256Hex(tmsApiKey.trim());
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM tenants WHERE api_key_hash = $1 LIMIT 1`,
    [keyHash]
  );
  if (existing.rows.length > 0) {
    return existing.rows[0].id;
  }
  const tenantId = `tenant_eval_${keyHash.slice(0, 12)}`;
  const encrypted = encryptSecret(tmsApiKey.trim());
  await db.query(
    `INSERT INTO tenants (id, name, api_key_hash, encrypted_api_key, is_eval)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (api_key_hash) DO NOTHING`,
    [tenantId, `Eval Tenant ${keyHash.slice(0, 6)}`, keyHash, encrypted]
  );
  const reread = await db.query<{ id: string }>(
    `SELECT id FROM tenants WHERE api_key_hash = $1 LIMIT 1`,
    [keyHash]
  );
  return reread.rows[0].id;
}
