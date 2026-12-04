import mysql from "mysql2/promise";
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

function quoteBacktick(id: string): string {
  return `\`${id.replace(/`/g, "``")}\``;
}

export class MySQLConnector implements DatabaseConnector {
  private conn: mysql.Connection | null = null;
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
    this.schema = schema || database;
  }

  private getConnConfig(): mysql.ConnectionOptions {
    return {
      host: this.host,
      port: this.port,
      database: this.database,
      user: this.user,
      password: this.password,
      charset: "utf8mb4",
      connectTimeout: 10000,
      ...(this.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
    };
  }

  async connect(): Promise<mysql.Connection> {
    this.conn = await mysql.createConnection(this.getConnConfig());
    return this.conn;
  }

  async close(): Promise<void> {
    if (this.conn) {
      await this.conn.end().catch(() => {});
      this.conn = null;
    }
  }

  async testConnection(): Promise<DatabaseTestResult> {
    const start = Date.now();
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection(this.getConnConfig());
      const [rows] = await conn.query<mysql.RowDataPacket[]>("SELECT version() AS ver");
      const rawVer = String(rows[0]?.ver || "");
      return {
        success: true,
        message: "Connection successful",
        latency_ms: Date.now() - start,
        server_version: rawVer.split(",")[0].trim() || null,
      };
    } catch (err) {
      return {
        success: false,
        message: friendlyError(err instanceof Error ? err.message : String(err)),
        latency_ms: null,
        server_version: null,
      };
    } finally {
      if (conn) await conn.end().catch(() => {});
    }
  }

  private async getForeignKeys(conn: mysql.Connection): Promise<ForeignKeyInfo[]> {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
              REFERENCED_TABLE_NAME AS referenced_table, REFERENCED_COLUMN_NAME AS referenced_column
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [this.schema]
    );
    return rows.map((r) => ({
      table_name: String(r.table_name),
      column_name: String(r.column_name),
      referenced_table: String(r.referenced_table),
      referenced_column: String(r.referenced_column),
    }));
  }

  private async getColumnsForTable(
    conn: mysql.Connection,
    tableName: string,
    fkSet: Set<string>
  ): Promise<ColumnInfo[]> {
    const [pkRows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT k.COLUMN_NAME AS column_name
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.TABLE_CONSTRAINTS tc
         ON k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND k.TABLE_SCHEMA = tc.TABLE_SCHEMA AND k.TABLE_NAME = tc.TABLE_NAME
       WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY' AND tc.TABLE_SCHEMA = ? AND tc.TABLE_NAME = ?`,
      [this.schema, tableName]
    );
    const pks = new Set(pkRows.map((r) => String(r.column_name)));

    const [colRows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, CHARACTER_MAXIMUM_LENGTH
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
       ORDER BY ORDINAL_POSITION`,
      [this.schema, tableName]
    );

    const columns: ColumnInfo[] = [];
    for (const c of colRows) {
      const colName = String(c.COLUMN_NAME);
      const dataType = String(c.DATA_TYPE);
      const maxLength =
        c.CHARACTER_MAXIMUM_LENGTH !== null && c.CHARACTER_MAXIMUM_LENGTH !== undefined
          ? Number(c.CHARACTER_MAXIMUM_LENGTH)
          : null;

      let sampleValues: string[] | undefined;
      if (
        ["varchar", "char", "text", "enum"].includes(dataType.toLowerCase()) &&
        (!maxLength || maxLength <= 255)
      ) {
        try {
          const [sRows] = await conn.query<mysql.RowDataPacket[]>(
            `SELECT DISTINCT ${quoteBacktick(colName)} AS val FROM ${quoteBacktick(this.schema)}.${quoteBacktick(tableName)} WHERE ${quoteBacktick(colName)} IS NOT NULL LIMIT 8`
          );
          sampleValues = sRows
            .map((r) => (r.val !== null && r.val !== undefined ? String(r.val) : ""))
            .filter(Boolean);
        } catch {
          // ignore
        }
      }

      columns.push({
        name: colName,
        data_type: dataType,
        nullable: String(c.IS_NULLABLE) === "YES",
        is_primary_key: pks.has(colName),
        is_foreign_key: fkSet.has(`${tableName}.${colName}`),
        default_value: c.COLUMN_DEFAULT !== null && c.COLUMN_DEFAULT !== undefined ? String(c.COLUMN_DEFAULT) : null,
        max_length: maxLength,
        ...(sampleValues && sampleValues.length > 0 ? { sample_values: sampleValues } : {}),
      });
    }
    return columns;
  }

  async getSchema(): Promise<SchemaResponse> {
    const conn = await this.connect();
    try {
      const fks = await this.getForeignKeys(conn);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));

      const [tblRows] = await conn.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_NAME, TABLE_TYPE
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
         ORDER BY TABLE_NAME`,
        [this.schema]
      );

      const tables: TableSchema[] = [];
      const views: TableSchema[] = [];

      for (const r of tblRows) {
        const name = String(r.TABLE_NAME);
        const isView = String(r.TABLE_TYPE) === "VIEW";
        const columns = await this.getColumnsForTable(conn, name, fkSet);
        const entry: TableSchema = {
          name,
          schema_name: this.schema,
          type: isView ? "view" : "table",
          row_count: null,
          columns,
          foreign_keys: fks.filter((f) => f.table_name === name),
        };
        if (isView) views.push(entry);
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
    const conn = await this.connect();
    try {
      const [rows] = await conn.query<mysql.RowDataPacket[]>(
        `SELECT t.TABLE_NAME, t.TABLE_TYPE,
                (SELECT COUNT(*) FROM information_schema.COLUMNS c
                 WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME) AS col_count
         FROM information_schema.TABLES t
         WHERE t.TABLE_SCHEMA = ? AND t.TABLE_TYPE IN ('BASE TABLE', 'VIEW')
         ORDER BY t.TABLE_NAME`,
        [this.schema]
      );
      return rows.map((r) => ({
        name: String(r.TABLE_NAME),
        type: String(r.TABLE_TYPE) === "VIEW" ? "view" : "table",
        column_count: Number(r.col_count) || 0,
      }));
    } finally {
      await this.close();
    }
  }

  async getTableDetails(tableName: string): Promise<TableSchema> {
    const conn = await this.connect();
    try {
      const fks = await this.getForeignKeys(conn);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));
      const columns = await this.getColumnsForTable(conn, tableName, fkSet);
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
    const conn = await this.connect();
    try {
      const [result, fields] = await conn.query({ sql, rowsAsArray: true });
      if (Array.isArray(result) && Array.isArray(fields) && fields.length > 0) {
        return {
          columns: fields.map((f) => f.name),
          rows: result as unknown[][],
        };
      }
      const header = result as mysql.ResultSetHeader;
      return { affected_rows: header?.affectedRows ?? 0 };
    } catch (err) {
      throw new Error(friendlyError(err instanceof Error ? err.message : String(err)));
    } finally {
      await this.close();
    }
  }
}
