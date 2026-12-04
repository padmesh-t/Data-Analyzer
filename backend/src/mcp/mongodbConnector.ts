import { MongoClient, type Db, type SortDirection } from "mongodb";
import { friendlyError } from "../utils/errorMessages.js";
import type {
  ColumnInfo,
  DatabaseConnector,
  DatabaseTestResult,
  ExecuteQueryResult,
  SchemaResponse,
  SyncResult,
  TableSchema,
} from "./types.js";

function toNumber(valStr: string): number | string {
  const cleaned = valStr.replace(/^['"]|['"]$/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) && cleaned !== "" ? n : cleaned;
}

export class MongoDBConnector implements DatabaseConnector {
  private client: MongoClient | null = null;
  private db: Db | null = null;
  public readonly schema: string;

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly database: string,
    private readonly user: string,
    private readonly password: string,
    _schema?: string | null,
    private readonly ssl = false
  ) {
    this.schema = database;
  }

  private getConnectionString(): string {
    if (this.user && this.password) {
      return `mongodb://${encodeURIComponent(this.user)}:${encodeURIComponent(this.password)}@${this.host}:${this.port}/${this.database}?authSource=admin`;
    }
    return `mongodb://${this.host}:${this.port}/${this.database}`;
  }

  async connect(): Promise<MongoClient> {
    const client = new MongoClient(this.getConnectionString(), {
      serverSelectionTimeoutMS: 10000,
      tls: this.ssl,
    });
    await client.connect();
    await client.db(this.database).admin().serverStatus().catch(() => client.db(this.database).command({ ping: 1 }));
    this.client = client;
    this.db = client.db(this.database);
    return client;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close().catch(() => {});
      this.client = null;
      this.db = null;
    }
  }

  async testConnection(): Promise<DatabaseTestResult> {
    const start = Date.now();
    const client = new MongoClient(this.getConnectionString(), {
      serverSelectionTimeoutMS: 10000,
      tls: this.ssl,
    });
    try {
      await client.connect();
      const info = await client.db(this.database).command({ buildInfo: 1 });
      return {
        success: true,
        message: "Connection successful",
        latency_ms: Date.now() - start,
        server_version: info?.version ? String(info.version) : null,
      };
    } catch (err) {
      return {
        success: false,
        message: friendlyError(err instanceof Error ? err.message : String(err)),
        latency_ms: null,
        server_version: null,
      };
    } finally {
      await client.close().catch(() => {});
    }
  }

  private async inferColumns(collName: string): Promise<ColumnInfo[]> {
    if (!this.db) return [];
    const sample = await this.db.collection(collName).findOne();
    if (!sample) return [];

    const columns: ColumnInfo[] = [];
    for (const [key, val] of Object.entries(sample)) {
      if (key === "_id") {
        columns.push({
          name: "_id",
          data_type: "ObjectId",
          nullable: false,
          is_primary_key: true,
          is_foreign_key: false,
          default_value: null,
          max_length: null,
        });
      } else {
        const dataType = val === null ? "null" : Array.isArray(val) ? "array" : typeof val;
        columns.push({
          name: key,
          data_type: dataType,
          nullable: true,
          is_primary_key: false,
          is_foreign_key: false,
          default_value: null,
          max_length: typeof val === "string" ? val.length : null,
        });
      }
    }
    return columns;
  }

  async getSchema(): Promise<SchemaResponse> {
    await this.connect();
    try {
      const collections = await this.db!.listCollections().toArray();
      const names = collections.map((c) => c.name).sort();
      const tables: TableSchema[] = [];

      for (const name of names) {
        const columns = await this.inferColumns(name);
        const count = await this.db!.collection(name).estimatedDocumentCount().catch(() => null);
        tables.push({
          name,
          schema_name: this.database,
          type: "table",
          row_count: count,
          columns,
          foreign_keys: [],
        });
      }

      return {
        database_id: 0,
        schema_name: this.database,
        tables,
        views: [],
        foreign_keys: [],
        last_synced_at: null,
      };
    } finally {
      await this.close();
    }
  }

  async syncSchema(databaseId: number): Promise<SyncResult> {
    const start = Date.now();
    const errors: string[] = [];
    let tablesSynced = 0;
    let columnsSynced = 0;
    let status = "completed";
    try {
      const schema = await this.getSchema();
      tablesSynced = schema.tables.length;
      columnsSynced = schema.tables.reduce((acc, t) => acc + t.columns.length, 0);
    } catch (err) {
      status = "failed";
      errors.push(friendlyError(err instanceof Error ? err.message : String(err)));
    }
    return {
      database_id: databaseId,
      status,
      tables_synced: tablesSynced,
      columns_synced: columnsSynced,
      duration_ms: Date.now() - start,
      errors,
      synced_at: new Date().toISOString(),
    };
  }

  async getTablesList(): Promise<Array<{ name: string; type: string; column_count: number }>> {
    await this.connect();
    try {
      const collections = await this.db!.listCollections().toArray();
      const names = collections.map((c) => c.name).sort();
      const out: Array<{ name: string; type: string; column_count: number }> = [];
      for (const name of names) {
        const cols = await this.inferColumns(name);
        out.push({ name, type: "table", column_count: cols.length });
      }
      return out;
    } finally {
      await this.close();
    }
  }

  async getTableDetails(collectionName: string): Promise<TableSchema> {
    await this.connect();
    try {
      const columns = await this.inferColumns(collectionName);
      return {
        name: collectionName,
        schema_name: this.database,
        type: "table",
        row_count: null,
        columns,
        foreign_keys: [],
      };
    } finally {
      await this.close();
    }
  }

  async executeQuery(sql: string): Promise<ExecuteQueryResult> {
    await this.connect();
    try {
      const clean = sql.trim().replace(/;+$/, "");
      const countMatch = clean.match(/^SELECT\s+COUNT\s*\(\s*(\*|1)\s*\)\s+FROM\s+([a-zA-Z0-9_]+)/i);
      if (countMatch) {
        const coll = countMatch[2];
        const cnt = await this.db!.collection(coll).countDocuments({});
        return { columns: ["count"], rows: [[cnt]] };
      }

      const selectMatch = clean.match(
        /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i
      );
      if (!selectMatch) {
        return { columns: [], rows: [], error: `Unsupported MongoDB query: ${sql}` };
      }

      const [, selectCols, collName, whereClause, orderClause, limitClause] = selectMatch;
      const filter: Record<string, unknown> = {};
      if (whereClause) {
        const parts = whereClause.split(/\s+AND\s+/i);
        for (const p of parts) {
          const m = p.trim().match(/^([a-zA-Z0-9_]+)\s*(>=|<=|!=|=|>|<)\s*(.+)$/);
          if (m) {
            const [, field, op, rawVal] = m;
            const parsed = toNumber(rawVal.trim());
            if (op === "=") filter[field] = parsed;
            else if (op === ">=") filter[field] = { $gte: parsed };
            else if (op === "<=") filter[field] = { $lte: parsed };
            else if (op === "!=") filter[field] = { $ne: parsed };
            else if (op === ">") filter[field] = { $gt: parsed };
            else if (op === "<") filter[field] = { $lt: parsed };
          }
        }
      }

      let cursor = this.db!.collection(collName).find(filter);
      if (orderClause) {
        const sortSpec: Record<string, SortDirection> = {};
        for (const seg of orderClause.split(",")) {
          const tokens = seg.trim().split(/\s+/);
          if (tokens[0]) {
            sortSpec[tokens[0]] = tokens[1]?.toLowerCase() === "desc" ? -1 : 1;
          }
        }
        cursor = cursor.sort(sortSpec);
      }

      const limitNum = limitClause ? Number.parseInt(limitClause, 10) : 100;
      const docs = await cursor.limit(limitNum).toArray();
      if (docs.length === 0) {
        return { columns: [], rows: [] };
      }

      const cols =
        selectCols.trim() === "*"
          ? Array.from(new Set(docs.flatMap((d) => Object.keys(d))))
          : selectCols.split(",").map((c) => c.trim().replace(/^["'`]|["'`]$/g, ""));

      const rows = docs.map((doc) =>
        cols.map((col) => {
          const val = (doc as Record<string, unknown>)[col];
          if (val === undefined || val === null) return null;
          if (typeof val === "object" && "toHexString" in val) return String(val);
          return val;
        })
      );
      return { columns: cols, rows };
    } finally {
      await this.close();
    }
  }
}
