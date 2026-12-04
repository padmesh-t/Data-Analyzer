import dns from "node:dns/promises";
import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import {
  MongoDBConnector,
  MySQLConnector,
  OracleConnector,
  PostgreSQLConnector,
  SQLServerConnector,
  type DatabaseConnector,
  type SchemaResponse,
} from "../mcp/index.js";
import { friendlyError } from "../utils/errorMessages.js";
import { decryptSecret, encryptSecret } from "../utils/security.js";
import {
  parseJsonValue,
  serializeJsonParam,
  toBool,
  toIsoString,
  toNullableBool,
  toNullableIsoString,
} from "../utils/serialize.js";

export interface DatabaseConnectionRow {
  id: number;
  name: string;
  description: string | null;
  type: string;
  host: string;
  port: number;
  database_name: string;
  schema_name: string;
  username: string;
  password: string;
  ssl: unknown;
  pool_size: number;
  timeout_seconds: number;
  is_active: unknown;
  health_status: unknown;
  health_latency_ms: number | null;
  health_checked_at: unknown;
  schema_cache: unknown;
  schema_cache_updated_at: unknown;
  last_sync_at: unknown;
  created_by: number;
  company_id: number | null;
  created_at: unknown;
  updated_at: unknown;
}

export async function resolveHost(host: string): Promise<string> {
  if (!host) return host;
  let h = host.trim();
  if (h.includes(":") && !h.startsWith("[")) {
    const parts = h.split(":");
    if (parts.length === 2 && /^\d+$/.test(parts[1])) {
      h = parts[0];
    }
  }
  if (["localhost", "127.0.0.1", "0.0.0.0"].includes(h.toLowerCase())) {
    try {
      await dns.lookup("host.docker.internal");
      return "host.docker.internal";
    } catch {
      return h;
    }
  }
  return h;
}

export async function getConnector(dbConn: DatabaseConnectionRow): Promise<DatabaseConnector> {
  const password = decryptSecret(dbConn.password);
  const host = await resolveHost(dbConn.host);
  const ssl = toBool(dbConn.ssl, false);

  if (dbConn.type === "mysql" || dbConn.type === "mariadb") {
    return new MySQLConnector(
      host,
      dbConn.port,
      dbConn.database_name,
      dbConn.username,
      password,
      dbConn.database_name,
      ssl
    );
  }
  if (dbConn.type === "sqlserver") {
    return new SQLServerConnector(
      host,
      dbConn.port,
      dbConn.database_name,
      dbConn.username,
      password,
      dbConn.schema_name,
      ssl
    );
  }
  if (dbConn.type === "mongodb") {
    return new MongoDBConnector(
      host,
      dbConn.port,
      dbConn.database_name,
      dbConn.username,
      password,
      null,
      ssl
    );
  }
  if (dbConn.type === "oracle") {
    return new OracleConnector(
      host,
      dbConn.port,
      dbConn.database_name,
      dbConn.username,
      password,
      dbConn.schema_name || dbConn.username,
      ssl
    );
  }
  return new PostgreSQLConnector(
    host,
    dbConn.port,
    dbConn.database_name,
    dbConn.username,
    password,
    dbConn.schema_name,
    ssl
  );
}

export function formatDatabaseResponse(row: DatabaseConnectionRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    connection_type: row.type,
    host: row.host,
    port: row.port,
    database_name: row.database_name,
    schema_name: row.schema_name || "public",
    username: row.username,
    ssl: toBool(row.ssl, false),
    is_active: toBool(row.is_active, true),
    pool_size: row.pool_size ?? 10,
    timeout_seconds: row.timeout_seconds ?? 30,
    health_status: toNullableBool(row.health_status),
    health_latency_ms: row.health_latency_ms,
    health_checked_at: toNullableIsoString(row.health_checked_at),
    last_sync_at: toNullableIsoString(row.last_sync_at),
    created_by: row.created_by,
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

export async function getDatabaseRow(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean } = {}
): Promise<DatabaseConnectionRow> {
  const db = getDb();
  let q = db.selectFrom("database_connections").selectAll().where("id", "=", dbId);

  if (opts.companyId !== undefined && opts.companyId !== null) {
    q = q.where((eb) =>
      eb.or([
        eb("company_id", "=", opts.companyId!),
        eb.and([eb("company_id", "is", null), eb("created_by", "=", opts.userId ?? 0)]),
      ])
    );
  } else if (opts.userId !== undefined && !opts.includeAll) {
    q = q.where("created_by", "=", opts.userId);
  }

  const row = await q.executeTakeFirst();
  if (!row) {
    throw new HttpError(404, "Database connection not found");
  }
  return row as DatabaseConnectionRow;
}

export async function listDatabases(opts: {
  page?: number;
  perPage?: number;
  search?: string;
  typeFilter?: string;
  isActive?: boolean;
  userId?: number;
  companyId?: number | null;
  includeAll?: boolean;
}) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 20));

  let q = db.selectFrom("database_connections").selectAll();
  if (opts.companyId !== undefined && opts.companyId !== null) {
    q = q.where((eb) =>
      eb.or([
        eb("company_id", "=", opts.companyId!),
        eb.and([eb("company_id", "is", null), eb("created_by", "=", opts.userId ?? 0)]),
      ])
    );
  } else if (opts.userId !== undefined && !opts.includeAll) {
    q = q.where("created_by", "=", opts.userId);
  }

  if (opts.typeFilter) q = q.where("type", "=", opts.typeFilter);
  if (opts.isActive !== undefined) {
    q = q.where("is_active", "=", dialect === "sqlite" ? (opts.isActive ? 1 : 0) : opts.isActive);
  }

  const all = await q.orderBy("created_at", "desc").execute();
  let filtered = all;
  if (opts.search) {
    const term = opts.search.toLowerCase();
    filtered = all.filter(
      (r) =>
        r.name.toLowerCase().includes(term) ||
        r.host.toLowerCase().includes(term) ||
        r.database_name.toLowerCase().includes(term)
    );
  }

  const total = filtered.length;
  const offset = (page - 1) * perPage;
  return {
    connections: filtered.slice(offset, offset + perPage).map((r) => formatDatabaseResponse(r as DatabaseConnectionRow)),
    total,
  };
}

export async function createDatabase(
  data: {
    name: string;
    description?: string | null;
    connection_type: string;
    host: string;
    port: number;
    database_name: string;
    schema_name?: string;
    username: string;
    password: string;
    ssl?: boolean;
    pool_size?: number;
    timeout_seconds?: number;
  },
  userId: number,
  companyId?: number | null
) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const ssl = Boolean(data.ssl ?? false);

  const row = await db
    .insertInto("database_connections")
    .values({
      name: data.name,
      description: data.description ?? null,
      type: data.connection_type,
      host: data.host,
      port: data.port,
      database_name: data.database_name,
      schema_name: data.schema_name || "public",
      username: data.username,
      password: encryptSecret(data.password),
      ssl: dialect === "sqlite" ? (ssl ? 1 : 0) : ssl,
      pool_size: data.pool_size ?? 10,
      timeout_seconds: data.timeout_seconds ?? 30,
      is_active: dialect === "sqlite" ? 1 : true,
      created_by: userId,
      company_id: companyId ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatDatabaseResponse(row as DatabaseConnectionRow);
}

export async function updateDatabase(
  dbId: number,
  data: Record<string, unknown>,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  await getDatabaseRow(dbId, opts);
  const db = getDb();
  const dialect = getCurrentDialect();

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (data.name !== undefined) updates.name = data.name;
  if (data.description !== undefined) updates.description = data.description;
  if (data.connection_type !== undefined) updates.type = data.connection_type;
  if (data.host !== undefined) updates.host = data.host;
  if (data.port !== undefined) updates.port = data.port;
  if (data.database_name !== undefined) updates.database_name = data.database_name;
  if (data.schema_name !== undefined) updates.schema_name = data.schema_name;
  if (data.username !== undefined) updates.username = data.username;
  if (data.password !== undefined) updates.password = encryptSecret(String(data.password));
  if (data.ssl !== undefined) updates.ssl = dialect === "sqlite" ? (data.ssl ? 1 : 0) : Boolean(data.ssl);
  if (data.pool_size !== undefined) updates.pool_size = data.pool_size;
  if (data.timeout_seconds !== undefined) updates.timeout_seconds = data.timeout_seconds;
  if (data.is_active !== undefined) {
    updates.is_active = dialect === "sqlite" ? (data.is_active ? 1 : 0) : Boolean(data.is_active);
  }

  const updated = await db
    .updateTable("database_connections")
    .set(updates)
    .where("id", "=", dbId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatDatabaseResponse(updated as DatabaseConnectionRow);
}

export async function deleteDatabase(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
): Promise<DatabaseConnectionRow> {
  const row = await getDatabaseRow(dbId, opts);
  const db = getDb();
  await db.deleteFrom("database_connections").where("id", "=", dbId).execute();
  return row;
}

export async function testAdhocConnection(data: {
  connection_type: string;
  host: string;
  port: number;
  database_name: string;
  schema_name?: string;
  username: string;
  password: string;
  ssl?: boolean;
}) {
  const tempRow: DatabaseConnectionRow = {
    id: 0,
    name: "adhoc",
    description: null,
    type: data.connection_type,
    host: data.host,
    port: data.port,
    database_name: data.database_name,
    schema_name: data.schema_name || "public",
    username: data.username,
    password: encryptSecret(data.password),
    ssl: Boolean(data.ssl ?? false),
    pool_size: 5,
    timeout_seconds: 10,
    is_active: true,
    health_status: null,
    health_latency_ms: null,
    health_checked_at: null,
    schema_cache: null,
    schema_cache_updated_at: null,
    last_sync_at: null,
    created_by: 0,
    company_id: null,
    created_at: new Date(),
    updated_at: new Date(),
  };

  try {
    const connector = await getConnector(tempRow);
    return await connector.testConnection();
  } catch (err) {
    return {
      success: false,
      message: friendlyError(err instanceof Error ? err.message : String(err)),
      latency_ms: null,
      server_version: null,
    };
  }
}

export async function testSavedConnection(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  const row = await getDatabaseRow(dbId, opts);
  const connector = await getConnector(row);
  const result = await connector.testConnection();

  const db = getDb();
  const dialect = getCurrentDialect();
  await db
    .updateTable("database_connections")
    .set({
      health_status: dialect === "sqlite" ? (result.success ? 1 : 0) : result.success,
      health_latency_ms: result.latency_ms,
      health_checked_at: new Date().toISOString(),
    })
    .where("id", "=", dbId)
    .execute();

  return result;
}

export async function checkHealth(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  const row = await getDatabaseRow(dbId, opts);
  if (row.health_checked_at) {
    const ageMs = Date.now() - new Date(String(row.health_checked_at)).getTime();
    if (!Number.isNaN(ageMs) && ageMs < 5000 && row.health_status !== null) {
      return {
        healthy: toBool(row.health_status, false),
        latency_ms: row.health_latency_ms,
        checked_at: toIsoString(row.health_checked_at),
      };
    }
  }

  const res = await testSavedConnection(dbId, opts);
  return {
    healthy: res.success,
    latency_ms: res.latency_ms,
    checked_at: new Date().toISOString(),
  };
}

export async function checkAllHealth(opts: {
  userId?: number;
  companyId?: number | null;
  includeAll?: boolean;
}) {
  const { connections } = await listDatabases({
    page: 1,
    perPage: 100,
    isActive: true,
    ...opts,
  });

  const db = getDb();
  const results = await Promise.all(
    connections.map(async (c) => {
      try {
        const row = (await db
          .selectFrom("database_connections")
          .selectAll()
          .where("id", "=", c.id)
          .executeTakeFirst()) as DatabaseConnectionRow | undefined;
        if (!row) {
          return { id: c.id, name: c.name, healthy: false, latency_ms: null, checked_at: new Date().toISOString() };
        }
        const connector = await getConnector(row);
        const testRes = await Promise.race([
          connector.testConnection(),
          new Promise<{ success: false; latency_ms: null }>((resolve) =>
            setTimeout(() => resolve({ success: false, latency_ms: null }), 15000)
          ),
        ]);
        return {
          id: c.id,
          name: c.name,
          healthy: testRes.success,
          latency_ms: testRes.latency_ms,
          checked_at: new Date().toISOString(),
        };
      } catch {
        return { id: c.id, name: c.name, healthy: false, latency_ms: null, checked_at: new Date().toISOString() };
      }
    })
  );

  return { connections: results };
}

export async function syncDatabaseSchema(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  const row = await getDatabaseRow(dbId, opts);
  const connector = await getConnector(row);
  const start = Date.now();
  const errors: string[] = [];
  let tablesSynced = 0;
  let columnsSynced = 0;
  let status = "completed";

  try {
    const schema = await connector.getSchema();
    const all = [...schema.tables, ...schema.views];
    tablesSynced = all.length;
    columnsSynced = all.reduce((acc, t) => acc + t.columns.length, 0);

    const now = new Date().toISOString();
    const cachedSchema: SchemaResponse = {
      ...schema,
      database_id: dbId,
      last_synced_at: now,
    };

    const db = getDb();
    const dialect = getCurrentDialect();
    await db
      .updateTable("database_connections")
      .set({
        schema_cache: serializeJsonParam(cachedSchema, dialect),
        schema_cache_updated_at: now,
        last_sync_at: now,
      })
      .where("id", "=", dbId)
      .execute();
  } catch (err) {
    status = "failed";
    errors.push(friendlyError(err instanceof Error ? err.message : String(err)));
  }

  return {
    database_id: dbId,
    status,
    tables_synced: tablesSynced,
    columns_synced: columnsSynced,
    duration_ms: Date.now() - start,
    errors,
    synced_at: new Date().toISOString(),
  };
}

export async function getDatabaseSchema(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
): Promise<SchemaResponse> {
  const row = await getDatabaseRow(dbId, opts);
  const cached = parseJsonValue<SchemaResponse | null>(row.schema_cache, null);
  if (cached && Array.isArray(cached.tables)) {
    return {
      ...cached,
      database_id: dbId,
      last_synced_at: toNullableIsoString(row.last_sync_at),
    };
  }

  const connector = await getConnector(row);
  const schema = await connector.getSchema();
  const now = new Date().toISOString();
  const response: SchemaResponse = {
    ...schema,
    database_id: dbId,
    last_synced_at: now,
  };

  const db = getDb();
  const dialect = getCurrentDialect();
  await db
    .updateTable("database_connections")
    .set({
      schema_cache: serializeJsonParam(response, dialect),
      schema_cache_updated_at: now,
      last_sync_at: now,
    })
    .where("id", "=", dbId)
    .execute();

  return response;
}

export async function getDatabaseTables(
  dbId: number,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  const row = await getDatabaseRow(dbId, opts);
  const connector = await getConnector(row);
  return connector.getTablesList();
}

export async function getDatabaseTableDetails(
  dbId: number,
  tableName: string,
  opts: { userId?: number; companyId?: number | null; includeAll?: boolean }
) {
  const row = await getDatabaseRow(dbId, opts);
  const connector = await getConnector(row);
  return connector.getTableDetails(tableName);
}
