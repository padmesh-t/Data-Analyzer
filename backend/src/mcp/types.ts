export interface ColumnInfo {
  name: string;
  data_type: string;
  nullable: boolean;
  is_primary_key: boolean;
  is_foreign_key: boolean;
  default_value: string | null;
  max_length: number | null;
  sample_values?: string[];
}

export interface ForeignKeyInfo {
  table_name: string;
  column_name: string;
  referenced_table: string;
  referenced_column: string;
}

export interface TableSchema {
  name: string;
  schema_name: string;
  type: string;
  row_count: number | null;
  columns: ColumnInfo[];
  foreign_keys?: ForeignKeyInfo[];
}

export interface SchemaResponse {
  database_id: number;
  schema_name: string;
  tables: TableSchema[];
  views: TableSchema[];
  foreign_keys?: ForeignKeyInfo[];
  last_synced_at: string | null;
}

export interface DatabaseTestResult {
  success: boolean;
  message: string;
  latency_ms: number | null;
  server_version: string | null;
}

export interface SyncResult {
  database_id: number;
  status: string;
  tables_synced: number;
  columns_synced: number;
  duration_ms: number;
  errors: string[];
  synced_at: string;
}

export interface ExecuteQueryResult {
  columns?: string[];
  rows?: unknown[][];
  affected_rows?: number;
  error?: string;
}

export interface DatabaseConnector {
  connect(): Promise<unknown>;
  close(): Promise<void>;
  testConnection(): Promise<DatabaseTestResult>;
  getSchema(): Promise<SchemaResponse>;
  syncSchema(databaseId: number): Promise<SyncResult>;
  getTablesList(): Promise<Array<{ name: string; type: string; column_count: number }>>;
  getTableDetails(tableName: string): Promise<TableSchema>;
  executeQuery(sql: string): Promise<ExecuteQueryResult>;
}
