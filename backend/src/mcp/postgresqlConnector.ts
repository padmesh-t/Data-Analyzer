import pg from "pg";
import { friendlyError } from "../utils/errorMessages.js";
import type {
  ColumnInfo,
  DatabaseConnector,
  DatabaseTestResult,
  ExecuteQueryResult,
  ForeignKeyInfo,
  SchemaResponse,
  SyncResult,
  TableSchema,
} from "./types.js";

const { Client } = pg;

function quoteIdent(id: string): string {
  return `"${id.replace(/"/g, '""')}"`;
}

export class PostgreSQLConnector implements DatabaseConnector {
  private client: pg.Client | null = null;
  public readonly schema: string;

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly database: string,
    private readonly user: string,
    private readonly password: string,
    schema?: string | null,
    private readonly ssl = false
  ) {
    this.schema = schema || "public";
  }

  private createClient(): pg.Client {
    return new Client({
      host: this.host,
      port: this.port,
      database: this.database,
      user: this.user,
      password: this.password,
      connectionTimeoutMillis: 10000,
      ssl: this.ssl ? { rejectUnauthorized: false } : false,
    });
  }

  async connect(): Promise<pg.Client> {
    const client = this.createClient();
    await client.connect();
    this.client = client;
    return client;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.end().catch(() => {});
      this.client = null;
    }
  }

  async testConnection(): Promise<DatabaseTestResult> {
    const start = Date.now();
    const client = this.createClient();
    try {
      await client.connect();
      const res = await client.query("SELECT version()");
      const rawVer = String(res.rows[0]?.version || "");
      const serverVersion = rawVer.split(",")[0].trim();
      return {
        success: true,
        message: "Connection successful",
        latency_ms: Date.now() - start,
        server_version: serverVersion || null,
      };
    } catch (err) {
      return {
        success: false,
        message: friendlyError(err instanceof Error ? err.message : String(err)),
        latency_ms: null,
        server_version: null,
      };
    } finally {
      await client.end().catch(() => {});
    }
  }

  private async getPrimaryKeys(client: pg.Client, tableName: string): Promise<Set<string>> {
    const res = await client.query<{ column_name: string }>(
      `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.table_schema = $1 AND tc.table_name = $2 AND tc.constraint_type = 'PRIMARY KEY'`,
      [this.schema, tableName]
    );
    return new Set(res.rows.map((r) => r.column_name));
  }

  private async getForeignKeys(client: pg.Client): Promise<ForeignKeyInfo[]> {
    const res = await client.query<{
      table_name: string;
      column_name: string;
      referenced_table: string;
      referenced_column: string;
    }>(
      `SELECT
         tc.table_name,
         kcu.column_name,
         ccu.table_name AS referenced_table,
         ccu.column_name AS referenced_column
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1`,
      [this.schema]
    );
    return res.rows;
  }

  private async getColumnsForTable(
    client: pg.Client,
    tableName: string,
    fkCols: Set<string>
  ): Promise<ColumnInfo[]> {
    const pks = await this.getPrimaryKeys(client, tableName);
    const colRes = await client.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
      character_maximum_length: number | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default, character_maximum_length
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2
       ORDER BY ordinal_position`,
      [this.schema, tableName]
    );

    const columns: ColumnInfo[] = [];
    for (const c of colRes.rows) {
      let sampleValues: string[] | undefined;
      const dtLower = c.data_type.toLowerCase();
      if (
        ["character varying", "varchar", "text", "character", "char"].includes(dtLower) &&
        (!c.character_maximum_length || c.character_maximum_length <= 255)
      ) {
        try {
          const sRes = await client.query({
            text: `SELECT DISTINCT ${quoteIdent(c.column_name)} AS val FROM ${quoteIdent(this.schema)}.${quoteIdent(tableName)} WHERE ${quoteIdent(c.column_name)} IS NOT NULL LIMIT 8`,
            rowMode: "array",
          });
          sampleValues = sRes.rows
            .map((r) => (r[0] !== null && r[0] !== undefined ? String(r[0]) : ""))
            .filter(Boolean);
        } catch {
          // ignore sampling errors on views/permissions
        }
      }

      columns.push({
        name: c.column_name,
        data_type: c.data_type,
        nullable: c.is_nullable === "YES",
        is_primary_key: pks.has(c.column_name),
        is_foreign_key: fkCols.has(`${tableName}.${c.column_name}`),
        default_value: c.column_default,
        max_length: c.character_maximum_length,
        ...(sampleValues && sampleValues.length > 0 ? { sample_values: sampleValues } : {}),
      });
    }
    return columns;
  }

  async getSchema(): Promise<SchemaResponse> {
    const client = await this.connect();
    try {
      const fks = await this.getForeignKeys(client);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));

      const tblRes = await client.query<{ table_name: string; table_type: string }>(
        `SELECT table_name, table_type
         FROM information_schema.tables
         WHERE table_schema = $1 AND table_type IN ('BASE TABLE', 'VIEW')
         ORDER BY table_name`,
        [this.schema]
      );

      const tables: TableSchema[] = [];
      const views: TableSchema[] = [];

      for (const row of tblRes.rows) {
        const columns = await this.getColumnsForTable(client, row.table_name, fkSet);
        const tableFks = fks.filter((f) => f.table_name === row.table_name);
        const entry: TableSchema = {
          name: row.table_name,
          schema_name: this.schema,
          type: row.table_type === "VIEW" ? "view" : "table",
          row_count: null,
          columns,
          foreign_keys: tableFks,
        };
        if (row.table_type === "VIEW") views.push(entry);
        else tables.push(entry);
      }

      return {
        database_id: 0,
        schema_name: this.schema,
        tables,
        views,
        foreign_keys: fks,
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
      const all = [...schema.tables, ...schema.views];
      tablesSynced = all.length;
      columnsSynced = all.reduce((acc, t) => acc + t.columns.length, 0);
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
    const client = await this.connect();
    try {
      const res = await client.query<{ table_name: string; table_type: string; col_count: string }>(
        `SELECT t.table_name, t.table_type,
                (SELECT COUNT(*) FROM information_schema.columns c
                 WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name) AS col_count
         FROM information_schema.tables t
         WHERE t.table_schema = $1 AND t.table_type IN ('BASE TABLE', 'VIEW')
         ORDER BY t.table_name`,
        [this.schema]
      );
      return res.rows.map((r) => ({
        name: r.table_name,
        type: r.table_type === "VIEW" ? "view" : "table",
        column_count: Number.parseInt(r.col_count, 10) || 0,
      }));
    } finally {
      await this.close();
    }
  }

  async getTableDetails(tableName: string): Promise<TableSchema> {
    const client = await this.connect();
    try {
      const fks = await this.getForeignKeys(client);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));
      const columns = await this.getColumnsForTable(client, tableName, fkSet);
      return {
        name: tableName,
        schema_name: this.schema,
        type: "table",
        row_count: null,
        columns,
        foreign_keys: fks.filter((f) => f.table_name === tableName),
      };
    } finally {
      await this.close();
    }
  }

  async executeQuery(sql: string): Promise<ExecuteQueryResult> {
    const client = await this.connect();
    try {
      const res = await client.query({ text: sql, rowMode: "array" });
      if (res.fields && res.fields.length > 0) {
        return {
          columns: res.fields.map((f) => f.name),
          rows: res.rows,
        };
      }
      return { affected_rows: res.rowCount ?? 0 };
    } catch (err) {
      throw new Error(friendlyError(err instanceof Error ? err.message : String(err)));
    } finally {
      await this.close();
    }
  }
}
