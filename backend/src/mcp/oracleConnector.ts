import oracledb from "oracledb";
import dns from "node:dns/promises";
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

function isSystemObject(name: string): boolean {
  const up = name.toUpperCase();
  return (
    up.includes("$") ||
    up.startsWith("LOGMNR") ||
    up.startsWith("REDO_") ||
    up.startsWith("SCHEDULER_") ||
    up === "HELP" ||
    up === "SQLPLUS_PRODUCT_PROFILE"
  );
}

function serializeOracleCell(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "number" || typeof val === "boolean" || typeof val === "string") return val;
  if (Buffer.isBuffer(val)) return val.toString("hex");
  return String(val);
}

export class OracleConnector implements DatabaseConnector {
  private conn: oracledb.Connection | null = null;
  public readonly schema: string;

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly database: string,
    private readonly user: string,
    private readonly password: string,
    schema?: string | null,
    _ssl = false
  ) {
    this.schema = (schema || user).toUpperCase();
  }

  private async trySingleConnect(targetHost: string): Promise<oracledb.Connection> {
    const baseCfg = {
      user: this.user,
      password: this.password,
      connectTimeout: 10,
    };

    try {
      return await oracledb.getConnection({
        ...baseCfg,
        connectString: `${targetHost}:${this.port}/${this.database}`,
      });
    } catch {
      return await oracledb.getConnection({
        ...baseCfg,
        connectString: `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${targetHost})(PORT=${this.port}))(CONNECT_DATA=(SID=${this.database})))`,
      });
    }
  }

  async connect(): Promise<oracledb.Connection> {
    const hosts = [this.host];
    if (["localhost", "127.0.0.1"].includes(this.host.toLowerCase())) {
      try {
        await dns.lookup("host.docker.internal");
        hosts.push("host.docker.internal");
      } catch {
        // ignore outside docker
      }
    }

    let lastErr: unknown;
    for (const h of hosts) {
      try {
        this.conn = await this.trySingleConnect(h);
        return this.conn;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async close(): Promise<void> {
    if (this.conn) {
      await this.conn.close().catch(() => {});
      this.conn = null;
    }
  }

  async testConnection(): Promise<DatabaseTestResult> {
    const start = Date.now();
    try {
      const conn = await this.connect();
      let serverVersion = "Oracle Database";
      try {
        const res = await conn.execute<[string]>("SELECT banner FROM v$version WHERE ROWNUM = 1");
        if (res.rows?.[0]?.[0]) serverVersion = String(res.rows[0][0]);
      } catch {
        await conn.execute("SELECT 'Oracle Database' FROM DUAL");
      }
      return {
        success: true,
        message: "Connection successful",
        latency_ms: Date.now() - start,
        server_version: serverVersion,
      };
    } catch (err) {
      return {
        success: false,
        message: friendlyError(err instanceof Error ? err.message : String(err)),
        latency_ms: null,
        server_version: null,
      };
    } finally {
      await this.close();
    }
  }

  private async getForeignKeys(conn: oracledb.Connection): Promise<ForeignKeyInfo[]> {
    const res = await conn.execute<[string, string, string, string]>(
      `SELECT ac.table_name, acc.column_name, rc.table_name, rcc.column_name
       FROM all_constraints ac
       JOIN all_cons_columns acc ON ac.constraint_name = acc.constraint_name AND ac.owner = acc.owner
       JOIN all_constraints rc ON ac.r_constraint_name = rc.constraint_name AND ac.r_owner = rc.owner
       JOIN all_cons_columns rcc ON rc.constraint_name = rcc.constraint_name AND rc.owner = rcc.owner AND acc.position = rcc.position
       WHERE ac.constraint_type = 'R' AND ac.owner = :owner`,
      { owner: this.schema }
    );
    return (res.rows || []).map((r) => ({
      table_name: String(r[0]),
      column_name: String(r[1]),
      referenced_table: String(r[2]),
      referenced_column: String(r[3]),
    }));
  }

  private async getColumnsForTable(
    conn: oracledb.Connection,
    tableName: string,
    fkSet: Set<string>
  ): Promise<ColumnInfo[]> {
    const pkRes = await conn.execute<[string]>(
      `SELECT cols.column_name
       FROM all_constraints cons
       JOIN all_cons_columns cols ON cons.constraint_name = cols.constraint_name AND cons.owner = cols.owner
       WHERE cons.constraint_type = 'P' AND cons.owner = :owner AND cons.table_name = :tbl`,
      { owner: this.schema, tbl: tableName.toUpperCase() }
    );
    const pks = new Set((pkRes.rows || []).map((r) => String(r[0])));

    const colRes = await conn.execute<[string, string, string, unknown, number | null]>(
      `SELECT column_name, data_type, nullable, data_default, char_length
       FROM all_tab_columns
       WHERE owner = :owner AND table_name = :tbl
       ORDER BY column_id`,
      { owner: this.schema, tbl: tableName.toUpperCase() }
    );

    const columns: ColumnInfo[] = [];
    for (const c of colRes.rows || []) {
      const colName = String(c[0]);
      const dataType = String(c[1]);
      const isPk = pks.has(colName);
      const isFk = fkSet.has(`${tableName}.${colName}`);
      const maxLen = c[4] !== null && c[4] !== undefined ? Number(c[4]) : null;

      let sampleValues: string[] | undefined;
      if (
        (dataType.toUpperCase().includes("VARCHAR") || dataType.toUpperCase().includes("CHAR")) &&
        (!maxLen || maxLen <= 255) &&
        !isPk &&
        !isFk
      ) {
        try {
          const sRes = await conn.execute<[unknown]>(
            `SELECT DISTINCT "${colName}" FROM "${this.schema}"."${tableName}" WHERE "${colName}" IS NOT NULL FETCH FIRST 10 ROWS ONLY`
          );
          sampleValues = (sRes.rows || [])
            .map((r) => (r[0] !== null && r[0] !== undefined ? String(r[0]) : ""))
            .filter(Boolean);
        } catch {
          // ignore
        }
      }

      columns.push({
        name: colName,
        data_type: dataType,
        nullable: String(c[2]) === "Y",
        is_primary_key: isPk,
        is_foreign_key: isFk,
        default_value: c[3] !== null && c[3] !== undefined ? String(c[3]).trim() : null,
        max_length: maxLen,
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

      let tblRows = (
        await conn.execute<[string]>(
          `SELECT table_name FROM all_tables WHERE owner = :owner ORDER BY table_name`,
          { owner: this.schema }
        )
      ).rows || [];

      if (tblRows.length === 0 && this.schema === this.user.toUpperCase()) {
        tblRows = (await conn.execute<[string]>(`SELECT table_name FROM user_tables ORDER BY table_name`)).rows || [];
      }

      const viewRows =
        (
          await conn.execute<[string]>(
            `SELECT view_name FROM all_views WHERE owner = :owner ORDER BY view_name`,
            { owner: this.schema }
          )
        ).rows || [];

      const tables: TableSchema[] = [];
      for (const r of tblRows) {
        const name = String(r[0]);
        if (isSystemObject(name)) continue;
        let rowCount: number | null = null;
        try {
          const cntRes = await conn.execute<[number]>(`SELECT COUNT(*) FROM "${this.schema}"."${name}"`);
          rowCount = cntRes.rows?.[0]?.[0] !== undefined ? Number(cntRes.rows[0][0]) : null;
        } catch {
          // ignore count errors
        }
        const columns = await this.getColumnsForTable(conn, name, fkSet);
        tables.push({
          name,
          schema_name: this.schema,
          type: "table",
          row_count: rowCount,
          columns,
          foreign_keys: fks.filter((f) => f.table_name === name),
        });
      }

      const views: TableSchema[] = [];
      for (const r of viewRows) {
        const name = String(r[0]);
        if (isSystemObject(name)) continue;
        const columns = await this.getColumnsForTable(conn, name, fkSet);
        views.push({
          name,
          schema_name: this.schema,
          type: "view",
          row_count: null,
          columns,
          foreign_keys: [],
        });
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
      const res = await conn.execute<[string, string, number]>(
        `SELECT table_name, 'table' AS ttype,
                (SELECT COUNT(*) FROM all_tab_columns c WHERE c.owner = t.owner AND c.table_name = t.table_name)
         FROM all_tables t WHERE t.owner = :owner
         UNION ALL
         SELECT view_name, 'view' AS ttype,
                (SELECT COUNT(*) FROM all_tab_columns c WHERE c.owner = v.owner AND c.table_name = v.view_name)
         FROM all_views v WHERE v.owner = :owner
         ORDER BY 1`,
        { owner: this.schema }
      );
      return (res.rows || [])
        .filter((r) => !isSystemObject(String(r[0])))
        .map((r) => ({
          name: String(r[0]),
          type: String(r[1]),
          column_count: Number(r[2]) || 0,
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
      const cleanSql = sql.trim().replace(/;+$/, "");
      const res = await conn.execute<unknown[]>(cleanSql, [], {
        outFormat: oracledb.OUT_FORMAT_ARRAY,
      });
      if (res.metaData && res.metaData.length > 0) {
        return {
          columns: res.metaData.map((m) => m.name),
          rows: (res.rows || []).map((row) => row.map(serializeOracleCell)),
        };
      }
      await conn.commit();
      return { affected_rows: res.rowsAffected ?? 0 };
    } catch (err) {
      throw new Error(friendlyError(err instanceof Error ? err.message : String(err)));
    } finally {
      await this.close();
    }
  }
}
