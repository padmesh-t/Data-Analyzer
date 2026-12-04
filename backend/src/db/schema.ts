import type { Generated } from "kysely";

export type DbTimestamp = Generated<string | Date>;
export type DbBool = boolean | number;

export interface CompaniesTable {
  id: Generated<number>;
  name: string;
  description: string | null;
  owner_id: number | null;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface UsersTable {
  id: Generated<number>;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  company_id: number | null;
  avatar_url: string | null;
  bio: string | null;
  auth_provider: string;
  auth_provider_id: string | null;
  is_active: DbBool;
  mfa_enabled: DbBool;
  reset_token: string | null;
  reset_token_expires: string | Date | null;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface UserRolesTable {
  id: Generated<number>;
  user_id: number;
  role_id: number;
  assigned_at: DbTimestamp;
  assigned_by: number | null;
}

export interface RolesTable {
  id: Generated<number>;
  name: string;
  description: string | null;
  is_system: DbBool;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface RolePermissionsTable {
  id: Generated<number>;
  role_id: number;
  permission_id: number;
  created_at: DbTimestamp;
}

export interface PermissionsTable {
  id: Generated<number>;
  name: string;
  resource: string;
  action: string;
  description: string | null;
  created_at: DbTimestamp;
}

export interface AuditLogsTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  details: unknown | null;
  status: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: DbTimestamp;
}

export interface DatabaseConnectionsTable {
  id: Generated<number>;
  name: string;
  description: string | null;
  type: string;
  host: string;
  port: number;
  database_name: string;
  schema_name: string;
  username: string;
  password: string;
  ssl: DbBool;
  pool_size: number;
  timeout_seconds: number;
  is_active: DbBool;
  health_status: DbBool | null;
  health_latency_ms: number | null;
  health_checked_at: string | Date | null;
  schema_cache: unknown | null;
  schema_cache_updated_at: string | Date | null;
  last_sync_at: string | Date | null;
  created_by: number;
  company_id: number | null;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface QueriesTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  database_id: number;
  natural_language: string;
  generated_sql: Generated<string | null>;
  explanation: Generated<string | null>;
  status: Generated<string>;
  result_columns: Generated<unknown | null>;
  result_rows: Generated<unknown | null>;
  row_count: Generated<number>;
  execution_time_ms: Generated<number | null>;
  tokens_used: Generated<number | null>;
  conversation_id: Generated<number | null>;
  parent_query_id: Generated<number | null>;
  error_message: Generated<string | null>;
  is_bookmarked: Generated<DbBool>;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface ConversationsTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  title: string | null;
  database_id: number | null;
  context: unknown;
  message_count: number;
  total_tokens: number;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface ConversationMessagesTable {
  id: Generated<number>;
  conversation_id: number;
  role: string;
  content: string;
  tool_calls: unknown | null;
  tool_results: unknown | null;
  tokens_used: number | null;
  model_used: string | null;
  created_at: DbTimestamp;
}

export interface QueryTemplatesTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  database_id: number | null;
  title: string;
  description: string | null;
  natural_language: string;
  generated_sql: string | null;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface DashboardsTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  title: string;
  description: string | null;
  layout_config: unknown;
  is_template: DbBool;
  is_public: DbBool;
  auto_generated: DbBool;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface DashboardWidgetsTable {
  id: Generated<number>;
  dashboard_id: number;
  query_id: number | null;
  widget_type: string;
  title: string;
  position_x: number;
  position_y: number;
  width: number;
  height: number;
  config: unknown;
  created_at: DbTimestamp;
  updated_at: DbTimestamp;
}

export interface NotificationsTable {
  id: Generated<number>;
  user_id: number;
  company_id: number | null;
  title: string;
  message: string;
  type: string;
  severity: string;
  is_read: DbBool;
  data: unknown | null;
  created_at: DbTimestamp;
}

export interface Database {
  companies: CompaniesTable;
  users: UsersTable;
  user_roles: UserRolesTable;
  roles: RolesTable;
  role_permissions: RolePermissionsTable;
  permissions: PermissionsTable;
  audit_logs: AuditLogsTable;
  database_connections: DatabaseConnectionsTable;
  queries: QueriesTable;
  conversations: ConversationsTable;
  conversation_messages: ConversationMessagesTable;
  query_templates: QueryTemplatesTable;
  dashboards: DashboardsTable;
  dashboard_widgets: DashboardWidgetsTable;
  notifications: NotificationsTable;
}
