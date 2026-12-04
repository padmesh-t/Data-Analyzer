import sql from "mssql";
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

function quoteBracket(id: string): string {
  return `[${id.replace(/\]/g, "]]")}]`;
}

export class SQLServerConnector implements DatabaseConnector {
  private pool: sql.ConnectionPool | null = null;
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
    this.schema = schema || "dbo";
  }

  private getConfig(): sql.config {
    return {
      server: this.host,
      port: this.port,
      database: this.database,
      user: this.user,
      password: this.password,
      connectionTimeout: 10000,
      requestTimeout: 30000,
      options: {
        encrypt: this.ssl,
        trustServerCertificate: true,
      },
    };
  }

  async connect(): Promise<sql.ConnectionPool> {
    const pool = new sql.ConnectionPool(this.getConfig());
    await pool.connect();
    this.pool = pool;
    return pool;
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.close().catch(() => {});
      this.pool = null;
    }
  }

  async testConnection(): Promise<DatabaseTestResult> {
    const start = Date.now();
    let pool: sql.ConnectionPool | null = null;
    try {
      pool = new sql.ConnectionPool(this.getConfig());
      await pool.connect();
      const res = await pool.request().query("SELECT @@VERSION AS ver");
      const rawVer = String(res.recordset?.[0]?.ver || "");
      return {
        success: true,
        message: "Connection successful",
        latency_ms: Date.now() - start,
        server_version: rawVer.split("\n")[0].trim() || null,
      };
    } catch (err) {
      return {
        success: false,
        message: friendlyError(err instanceof Error ? err.message : String(err)),
        latency_ms: null,
        server_version: null,
      };
    } finally {
      if (pool) await pool.close().catch(() => {});
    }
  }

  private async getForeignKeys(pool: sql.ConnectionPool): Promise<ForeignKeyInfo[]> {
    const res = await pool
      .request()
      .input("schema", sql.VarChar, this.schema)
      .query(
        `SELECT
           OBJECT_NAME(fk.parent_object_id) AS table_name,
           COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS column_name,
           OBJECT_NAME(fk.referenced_object_id) AS referenced_table,
           COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS referenced_column
         FROM sys.foreign_keys fk
         JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
         WHERE SCHEMA_NAME(fk.schema_id) = @schema`
      );
    return res.recordset.map((r) => ({
      table_name: String(r.table_name),
      column_name: String(r.column_name),
      referenced_table: String(r.referenced_table),
      referenced_column: String(r.referenced_column),
    }));
  }

  private async getColumnsForTable(
    pool: sql.ConnectionPool,
    tableName: string,
    fkSet: Set<string>
  ): Promise<ColumnInfo[]> {
    const pkRes = await pool
      .request()
      .input("schema", sql.VarChar, this.schema)
      .input("table", sql.VarChar, tableName)
      .query(
        `SELECT kcu.COLUMN_NAME
         FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
         JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
           ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
         WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY' AND tc.TABLE_SCHEMA = @schema AND tc.TABLE_NAME = @table`
      );
    const pks = new Set(pkRes.recordset.map((r) => String(r.COLUMN_NAME)));

    const colRes = await pool
      .request()
      .input("schema", sql.VarChar, this.schema)
      .input("table", sql.VarChar, tableName)
      .query(
        `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table
         ORDER BY ORDINAL_POSITION`
      );

    const columns: ColumnInfo[] = [];
    for (const c of colRes.recordset) {
      const colName = String(c.COLUMN_NAME);
      const dataType = String(c.DATA_TYPE);
      const maxLength =
        c.CHARACTER_MAXIMUM_LENGTH !== null && c.CHARACTER_MAXIMUM_LENGTH !== undefined
          ? Number(c.CHARACTER_MAXIMUM_LENGTH)
          : null;

      let sampleValues: string[] | undefined;
      if (
        ["varchar", "nvarchar", "char", "nchar", "text", "ntext"].includes(dataType.toLowerCase()) &&
        (!maxLength || maxLength <= 255)
      ) {
        try {
          const sRes = await pool
            .request()
            .query(
              `SELECT DISTINCT TOP 8 ${quoteBracket(colName)} AS val FROM ${quoteBracket(this.schema)}.${quoteBracket(tableName)} WHERE ${quoteBracket(colName)} IS NOT NULL`
            );
          sampleValues = sRes.recordset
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
    const pool = await this.connect();
    try {
      const fks = await this.getForeignKeys(pool);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));

      const tblRes = await pool
        .request()
        .input("schema", sql.VarChar, this.schema)
        .query(
          `SELECT TABLE_NAME, TABLE_TYPE
           FROM INFORMATION_SCHEMA.TABLES
           WHERE TABLE_SCHEMA = @schema AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
           ORDER BY TABLE_NAME`
        );

      const tables: TableSchema[] = [];
      const views: TableSchema[] = [];

      for (const r of tblRes.recordset) {
        const name = String(r.TABLE_NAME);
        const isView = String(r.TABLE_TYPE) === "VIEW";
        const columns = await this.getColumnsForTable(pool, name, fkSet);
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
    const pool = await this.connect();
    try {
      const res = await pool
        .request()
        .input("schema", sql.VarChar, this.schema)
        .query(
          `SELECT t.TABLE_NAME, t.TABLE_TYPE,
                  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS c
                   WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME) AS col_count
           FROM INFORMATION_SCHEMA.TABLES t
           WHERE t.TABLE_SCHEMA = @schema AND t.TABLE_TYPE IN ('BASE TABLE', 'VIEW')
           ORDER BY t.TABLE_NAME`
        );
      return res.recordset.map((r) => ({
        name: String(r.TABLE_NAME),
        type: String(r.TABLE_TYPE) === "VIEW" ? "view" : "table",
        column_count: Number(r.col_count) || 0,
      }));
    } finally {
      await this.close();
    }
  }

  async getTableDetails(tableName: string): Promise<TableSchema> {
    const pool = await this.connect();
    try {
      const fks = await this.getForeignKeys(pool);
      const fkSet = new Set(fks.map((f) => `${f.table_name}.${f.column_name}`));
      const columns = await this.getColumnsForTable(pool, tableName, fkSet);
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

  async executeQuery(sqlText: string): Promise<ExecuteQueryResult> {
    const pool = await this.connect();
    try {
      const req = pool.request();
      (req as unknown as { arrayRowMode: boolean }).arrayRowMode = true;
      const res = await req.query(sqlText);
      const colsMeta = (res.recordset as unknown as { columns?: Record<string, { name: string }> })?.columns;
      if (colsMeta) {
        const columns = Object.values(colsMeta).map((c) => c.name);
        return {
          columns,
          rows: (res.recordset as unknown as unknown[][]) || [],
        };
      }
      if (res.recordset && res.recordset.length > 0) {
        const columns = Object.keys(res.recordset[0]);
        return {
          columns,
          rows: res.recordset.map((row) => columns.map((c) => row[c])),
        };
      }
      return {
        affected_rows: Array.isArray(res.rowsAffected) ? res.rowsAffected[0] ?? 0 : 0,
      };
    } catch (err) {
      throw new Error(friendlyError(err instanceof Error ? err.message : String(err)));
    } finally {
      await this.close();
    }
  }
}
