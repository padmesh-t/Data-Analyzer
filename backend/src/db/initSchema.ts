import { Kysely, sql } from "kysely";
import type { Database } from "./schema.js";

export type AppDialect = "postgres" | "sqlite";

export async function initDatabaseSchema(db: Kysely<Database>, dialect: AppDialect): Promise<void> {
  if (dialect === "sqlite") {
    await initSqliteSchema(db);
    return;
  }
  await initPostgresSchema(db);
}

async function initPostgresSchema(db: Kysely<Database>): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      description VARCHAR(500),
      owner_id INTEGER,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_companies_owner_id ON companies (owner_id)`,

    `CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(255) NOT NULL,
      phone VARCHAR(50),
      company_id INTEGER,
      avatar_url TEXT,
      bio TEXT,
      auth_provider VARCHAR(50) DEFAULT 'local',
      auth_provider_id VARCHAR(255),
      is_active BOOLEAN DEFAULT TRUE,
      mfa_enabled BOOLEAN DEFAULT FALSE,
      reset_token VARCHAR(255),
      reset_token_expires TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_users_email ON users (email)`,
    `CREATE INDEX IF NOT EXISTS ix_users_company_id ON users (company_id)`,
    `CREATE INDEX IF NOT EXISTS ix_users_reset_token ON users (reset_token)`,

    `CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL UNIQUE,
      description VARCHAR(500),
      is_system BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    `CREATE TABLE IF NOT EXISTS permissions (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL UNIQUE,
      resource VARCHAR(100) NOT NULL,
      action VARCHAR(100) NOT NULL,
      description VARCHAR(500),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    `CREATE TABLE IF NOT EXISTS user_roles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      assigned_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      assigned_by INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS ix_user_roles_user_id ON user_roles (user_id)`,
    `CREATE INDEX IF NOT EXISTS ix_user_roles_role_id ON user_roles (role_id)`,

    `CREATE TABLE IF NOT EXISTS role_permissions (
      id SERIAL PRIMARY KEY,
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_role_permissions_role_id ON role_permissions (role_id)`,
    `CREATE INDEX IF NOT EXISTS ix_role_permissions_permission_id ON role_permissions (permission_id)`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      company_id INTEGER,
      action VARCHAR(100) NOT NULL,
      resource_type VARCHAR(100) NOT NULL,
      resource_id VARCHAR(100),
      details JSONB,
      status VARCHAR(20) NOT NULL DEFAULT 'success',
      ip_address VARCHAR(50),
      user_agent TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_audit_logs_user_id ON audit_logs (user_id)`,
    `CREATE INDEX IF NOT EXISTS ix_audit_logs_company_id ON audit_logs (company_id)`,
    `CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action)`,
    `CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at)`,

    `CREATE TABLE IF NOT EXISTS database_connections (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      description VARCHAR(500),
      type VARCHAR(50) NOT NULL,
      host VARCHAR(255) NOT NULL,
      port INTEGER NOT NULL,
      database_name VARCHAR(255) NOT NULL,
      schema_name VARCHAR(255) DEFAULT 'public',
      username VARCHAR(255) NOT NULL,
      password VARCHAR(500) NOT NULL,
      ssl BOOLEAN DEFAULT FALSE,
      pool_size INTEGER DEFAULT 10,
      timeout_seconds INTEGER DEFAULT 30,
      is_active BOOLEAN DEFAULT TRUE,
      health_status BOOLEAN,
      health_latency_ms INTEGER,
      health_checked_at TIMESTAMP WITH TIME ZONE,
      schema_cache JSONB,
      schema_cache_updated_at TIMESTAMP WITH TIME ZONE,
      last_sync_at TIMESTAMP WITH TIME ZONE,
      created_by INTEGER NOT NULL,
      company_id INTEGER,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_database_connections_company_id ON database_connections (company_id)`,

    `CREATE TABLE IF NOT EXISTS conversations (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      title VARCHAR(255),
      database_id INTEGER REFERENCES database_connections(id),
      context JSONB DEFAULT '{}'::jsonb,
      message_count INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_conversations_company_id ON conversations (company_id)`,

    `CREATE TABLE IF NOT EXISTS conversation_messages (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL,
      content TEXT NOT NULL,
      tool_calls JSONB,
      tool_results JSONB,
      tokens_used INTEGER,
      model_used VARCHAR(100),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    `CREATE TABLE IF NOT EXISTS queries (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      database_id INTEGER NOT NULL REFERENCES database_connections(id),
      natural_language TEXT NOT NULL,
      generated_sql TEXT,
      explanation TEXT,
      status VARCHAR(50) DEFAULT 'pending',
      result_columns JSONB,
      result_rows JSONB,
      row_count INTEGER DEFAULT 0,
      execution_time_ms INTEGER,
      tokens_used INTEGER,
      conversation_id INTEGER REFERENCES conversations(id),
      parent_query_id INTEGER REFERENCES queries(id),
      error_message TEXT,
      is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_queries_company_id ON queries (company_id)`,

    `CREATE TABLE IF NOT EXISTS query_templates (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      database_id INTEGER REFERENCES database_connections(id),
      title VARCHAR(255) NOT NULL,
      description TEXT,
      natural_language TEXT NOT NULL,
      generated_sql TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_query_templates_company_id ON query_templates (company_id)`,

    `CREATE TABLE IF NOT EXISTS dashboards (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      layout_config JSONB DEFAULT '{"columns": 12}'::jsonb,
      is_template BOOLEAN DEFAULT FALSE,
      is_public BOOLEAN DEFAULT FALSE,
      auto_generated BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_dashboards_company_id ON dashboards (company_id)`,

    `CREATE TABLE IF NOT EXISTS dashboard_widgets (
      id SERIAL PRIMARY KEY,
      dashboard_id INTEGER NOT NULL REFERENCES dashboards(id),
      query_id INTEGER REFERENCES queries(id),
      widget_type VARCHAR(50) NOT NULL,
      title VARCHAR(255) NOT NULL,
      position_x INTEGER DEFAULT 0,
      position_y INTEGER DEFAULT 0,
      width INTEGER DEFAULT 6,
      height INTEGER DEFAULT 4,
      config JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    `CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      company_id INTEGER,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      type VARCHAR(50) DEFAULT 'security_alert',
      severity VARCHAR(20) DEFAULT 'high',
      is_read BOOLEAN DEFAULT FALSE,
      data JSONB,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ix_notifications_user_id ON notifications (user_id)`,
    `CREATE INDEX IF NOT EXISTS ix_notifications_company_id ON notifications (company_id)`,
    `CREATE INDEX IF NOT EXISTS ix_notifications_type ON notifications (type)`,
    `CREATE INDEX IF NOT EXISTS ix_notifications_is_read ON notifications (is_read)`,
    `CREATE INDEX IF NOT EXISTS ix_notifications_created_at ON notifications (created_at)`,

    // Idempotent column reconciliations (matching legacy schema evolution)
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token VARCHAR(255)`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMP WITH TIME ZONE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE database_connections ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE dashboards ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE queries ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE query_templates ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE conversations ADD COLUMN IF NOT EXISTS company_id INTEGER`,
    `ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS company_id INTEGER`,
  ];

  for (const stmt of statements) {
    await sql.raw(stmt).execute(db);
  }
}

async function initSqliteSchema(db: Kysely<Database>): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      owner_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      company_id INTEGER,
      avatar_url TEXT,
      bio TEXT,
      auth_provider TEXT DEFAULT 'local',
      auth_provider_id TEXT,
      is_active INTEGER DEFAULT 1,
      mfa_enabled INTEGER DEFAULT 0,
      reset_token TEXT,
      reset_token_expires TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      is_system INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      resource TEXT NOT NULL,
      action TEXT NOT NULL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS user_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      assigned_at TEXT DEFAULT (datetime('now')),
      assigned_by INTEGER
    )`,
    `CREATE TABLE IF NOT EXISTS role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      company_id INTEGER,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details TEXT,
      status TEXT NOT NULL DEFAULT 'success',
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS database_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      type TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      database_name TEXT NOT NULL,
      schema_name TEXT DEFAULT 'public',
      username TEXT NOT NULL,
      password TEXT NOT NULL,
      ssl INTEGER DEFAULT 0,
      pool_size INTEGER DEFAULT 10,
      timeout_seconds INTEGER DEFAULT 30,
      is_active INTEGER DEFAULT 1,
      health_status INTEGER,
      health_latency_ms INTEGER,
      health_checked_at TEXT,
      schema_cache TEXT,
      schema_cache_updated_at TEXT,
      last_sync_at TEXT,
      created_by INTEGER NOT NULL,
      company_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      title TEXT,
      database_id INTEGER REFERENCES database_connections(id),
      context TEXT DEFAULT '{}',
      message_count INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS conversation_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_calls TEXT,
      tool_results TEXT,
      tokens_used INTEGER,
      model_used TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      database_id INTEGER NOT NULL REFERENCES database_connections(id),
      natural_language TEXT NOT NULL,
      generated_sql TEXT,
      explanation TEXT,
      status TEXT DEFAULT 'pending',
      result_columns TEXT,
      result_rows TEXT,
      row_count INTEGER DEFAULT 0,
      execution_time_ms INTEGER,
      tokens_used INTEGER,
      conversation_id INTEGER REFERENCES conversations(id),
      parent_query_id INTEGER REFERENCES queries(id),
      error_message TEXT,
      is_bookmarked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS query_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      database_id INTEGER REFERENCES database_connections(id),
      title TEXT NOT NULL,
      description TEXT,
      natural_language TEXT NOT NULL,
      generated_sql TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS dashboards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      company_id INTEGER,
      title TEXT NOT NULL,
      description TEXT,
      layout_config TEXT DEFAULT '{"columns": 12}',
      is_template INTEGER DEFAULT 0,
      is_public INTEGER DEFAULT 0,
      auto_generated INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS dashboard_widgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dashboard_id INTEGER NOT NULL REFERENCES dashboards(id),
      query_id INTEGER REFERENCES queries(id),
      widget_type TEXT NOT NULL,
      title TEXT NOT NULL,
      position_x INTEGER DEFAULT 0,
      position_y INTEGER DEFAULT 0,
      width INTEGER DEFAULT 6,
      height INTEGER DEFAULT 4,
      config TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      company_id INTEGER,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'security_alert',
      severity TEXT DEFAULT 'high',
      is_read INTEGER DEFAULT 0,
      data TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
  ];

  for (const stmt of statements) {
    await sql.raw(stmt).execute(db);
  }
}
