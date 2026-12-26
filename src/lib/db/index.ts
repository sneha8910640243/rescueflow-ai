import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

export interface DbAdapter extends DbExecutor {
  exec(sql: string): Promise<void>;
  withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  kind: "postgres" | "pglite";
}

function loadMigrationSql(): string {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase",
    "migrations",
    "0001_init.sql"
  );
  return fs.readFileSync(migrationPath, "utf8");
}

function createPgAdapter(connectionString: string): DbAdapter {
  const useSsl =
    process.env.DATABASE_SSL === "true" ||
    connectionString.includes("supabase.co") ||
    connectionString.includes("sslmode=require");

  const pool = new Pool({
    connectionString,
    // Keep per-lambda pool small for Supabase Free pooler limits
    max: Math.max(1, Number(process.env.DATABASE_POOL_MAX || 3)),
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 10000,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  return {
    kind: "postgres",
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pool.query(sql, params);
      return {
        rows: res.rows as T[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: DbExecutor = {
          async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await client.query(sql, params);
            return {
              rows: res.rows as R[],
              rowCount: res.rowCount ?? res.rows.length,
            };
          },
        };
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createPgliteAdapter(dataDir?: string): Promise<DbAdapter> {
  // Dynamic import so PGlite is never bundled for production Postgres deployments
  const { PGlite } = await import("@electric-sql/pglite");
  const pgLite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pgLite.waitReady;

  const adapter: DbAdapter = {
    kind: "pglite",
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pgLite.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
      };
    },
    async exec(sql: string) {
      await pgLite.exec(sql);
    },
    async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>) {
      return pgLite.transaction(async (rawTx) => {
        const tx: DbExecutor = {
          async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await rawTx.query<R>(sql, params);
            return {
              rows: res.rows,
              rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
            };
          },
        };
        return fn(tx);
      });
    },
    async close() {
      await pgLite.close();
    },
  };

  return adapter;
}

const globalForDb = globalThis as unknown as {
  __rescueFlowDb?: DbAdapter;
  __rescueFlowDbInit?: Promise<DbAdapter>;
};

export async function getDb(): Promise<DbAdapter> {
  if (globalForDb.__rescueFlowDb) {
    return globalForDb.__rescueFlowDb;
  }
  if (!globalForDb.__rescueFlowDbInit) {
    globalForDb.__rescueFlowDbInit = (async () => {
      const databaseUrl = process.env.DATABASE_URL?.trim();
      let adapter: DbAdapter;

      if (databaseUrl) {
        adapter = createPgAdapter(databaseUrl);
      } else if (
        process.env.ALLOW_LOCAL_PGLITE === "true" ||
        process.env.NODE_ENV !== "production"
      ) {
        const dataDir =
          process.env.NODE_ENV === "test"
            ? undefined
            : path.resolve(process.cwd(), ".pglite", "rescueflow");
        if (dataDir) {
          fs.mkdirSync(dataDir, { recursive: true });
        }
        adapter = await createPgliteAdapter(dataDir);
      } else {
        throw new Error(
          "DATABASE_URL is required in production. Configure Supabase PostgreSQL connection string."
        );
      }

      // Avoid reading migration SQL from filesystem on Vercel serverless cold starts
      // unless explicitly requested. Production migrations run via Supabase SQL Editor
      // or `npm run db:migrate`.
      if (adapter.kind === "pglite" || process.env.AUTO_MIGRATE === "true") {
        const sql = loadMigrationSql();
        await adapter.exec(sql);
      }
      globalForDb.__rescueFlowDb = adapter;
      return adapter;
    })();
  }
  return globalForDb.__rescueFlowDbInit;
}

export async function createTestDb(): Promise<DbAdapter> {
  const adapter = await createPgliteAdapter();
  await adapter.exec(loadMigrationSql());
  return adapter;
}

export async function runMigrations(db?: DbAdapter): Promise<void> {
  const target = db ?? (await getDb());
  await target.exec(loadMigrationSql());
}
