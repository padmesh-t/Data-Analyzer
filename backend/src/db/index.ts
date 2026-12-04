import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";
import { settings } from "../config.js";
import type { Database } from "./schema.js";
import { NodeSqliteDialect } from "./sqliteDialect.js";
import { initDatabaseSchema, type AppDialect } from "./initSchema.js";

const { Pool } = pg;

let _db: Kysely<Database> | null = null;
let _pool: pg.Pool | null = null;
let _dialect: AppDialect = "postgres";

export function detectDialect(databaseUrl: string): AppDialect {
  if (databaseUrl.startsWith("sqlite:")) {
    return "sqlite";
  }
  return "postgres";
}

export function createDbFromUrl(databaseUrl: string): {
  db: Kysely<Database>;
  dialect: AppDialect;
  pool: pg.Pool | null;
} {
  const dialect = detectDialect(databaseUrl);
  if (dialect === "sqlite") {
    let sqlitePath = ":memory:";
    if (databaseUrl.startsWith("sqlite:///")) {
      sqlitePath = databaseUrl.slice("sqlite:///".length) || ":memory:";
    } else if (databaseUrl.startsWith("sqlite://")) {
      sqlitePath = databaseUrl.slice("sqlite://".length) || ":memory:";
    }
    const db = new Kysely<Database>({
      dialect: new NodeSqliteDialect(sqlitePath),
    });
    return { db, dialect, pool: null };
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  const db = new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
  return { db, dialect, pool };
}

export function getDb(): Kysely<Database> {
  if (!_db) {
    const created = createDbFromUrl(settings.DATABASE_URL);
    _db = created.db;
    _dialect = created.dialect;
    _pool = created.pool;
  }
  return _db;
}

export function getCurrentDialect(): AppDialect {
  return _dialect;
}

export function setDbInstance(db: Kysely<Database>, dialect: AppDialect = "sqlite"): void {
  _db = db;
  _dialect = dialect;
  _pool = null;
}

export async function waitForDbAndInit(maxRetries = 20, delayMs = 1000): Promise<void> {
  const db = getDb();
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await sql`SELECT 1`.execute(db);
      break;
    } catch (err) {
      if (attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  await initDatabaseSchema(db, _dialect);
}

export async function closeDb(): Promise<void> {
  if (_db) {
    await _db.destroy();
    _db = null;
  }
  if (_pool) {
    _pool = null;
  }
}
