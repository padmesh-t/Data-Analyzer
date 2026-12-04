import { DatabaseSync } from "node:sqlite";
import {
  CompiledQuery,
  DatabaseConnection,
  DatabaseIntrospector,
  Dialect,
  DialectAdapter,
  Driver,
  Kysely,
  QueryCompiler,
  QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  TransactionSettings,
} from "kysely";

class NodeSqliteConnection implements DatabaseConnection {
  constructor(private readonly db: DatabaseSync) {}

  async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
    const { sql, parameters } = compiledQuery;
    const stmt = this.db.prepare(sql);
    const bound = parameters.map((p) => {
      if (typeof p === "boolean") return p ? 1 : 0;
      if (p instanceof Date) return p.toISOString();
      if (p === undefined) return null;
      return p;
    }) as (string | number | bigint | Uint8Array | null)[];

    const trimmed = sql.trimStart().toUpperCase();
    const isSelect = trimmed.startsWith("SELECT") || trimmed.startsWith("WITH") || trimmed.startsWith("PRAGMA");
    const hasReturning = /\bRETURNING\b/i.test(sql);

    if (isSelect || hasReturning) {
      const rows = stmt.all(...bound) as R[];
      return { rows };
    }

    const res = stmt.run(...bound);
    return {
      numAffectedRows: BigInt(res.changes ?? 0),
      insertId: res.lastInsertRowid !== undefined ? BigInt(res.lastInsertRowid) : undefined,
      rows: [],
    };
  }

  async *streamQuery<R>(_compiledQuery: CompiledQuery): AsyncIterableIterator<QueryResult<R>> {
    throw new Error("Streaming is not implemented for NodeSqliteConnection");
  }
}

class NodeSqliteDriver implements Driver {
  private db: DatabaseSync | null = null;
  private connection: NodeSqliteConnection | null = null;

  constructor(private readonly dbPath: string) {}

  async init(): Promise<void> {
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.connection = new NodeSqliteConnection(this.db);
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    if (!this.connection) {
      await this.init();
    }
    return this.connection!;
  }

  async beginTransaction(connection: DatabaseConnection, _settings: TransactionSettings): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("BEGIN"));
  }

  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("COMMIT"));
  }

  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("ROLLBACK"));
  }

  async releaseConnection(): Promise<void> {}

  async destroy(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.connection = null;
    }
  }
}

export class NodeSqliteDialect implements Dialect {
  constructor(private readonly dbPath: string = ":memory:") {}

  createDriver(): Driver {
    return new NodeSqliteDriver(this.dbPath);
  }

  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  }

  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  }

  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  }
}
