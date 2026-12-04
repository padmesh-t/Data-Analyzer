import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { settings } from "./config.js";
import { getDb, getCurrentDialect } from "./db/index.js";
import {
  checkHealth,
  getConnector,
  getDatabaseRow,
  getDatabaseSchema,
  getDatabaseTableDetails,
  getDatabaseTables,
} from "./services/connectionService.js";
import { executeNaturalLanguageQuery } from "./services/queryService.js";
import {
  inspectPromptInjection,
  inspectSqlSafety,
  triggerSecurityIncident,
} from "./services/securityGuardService.js";
import { serializeRows } from "./utils/serialize.js";

export const mcpTools = {
  async listDatabases() {
    const db = getDb();
    const activeVal = getCurrentDialect() === "sqlite" ? 1 : true;
    const rows = await db
      .selectFrom("database_connections")
      .selectAll()
      .where("is_active", "=", activeVal)
      .orderBy("name", "asc")
      .execute();

    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      host: c.host,
      port: c.port,
      database: c.database_name,
      schema: c.schema_name || "",
    }));
  },

  async getSchema(dbId: number) {
    try {
      return await getDatabaseSchema(dbId, { includeAll: true });
    } catch {
      return { error: `Database with id ${dbId} not found` };
    }
  },

  async getTables(dbId: number) {
    try {
      return await getDatabaseTables(dbId, { includeAll: true });
    } catch {
      return [{ error: `Database with id ${dbId} not found` }];
    }
  },

  async getTableDetails(dbId: number, tableName: string) {
    try {
      return await getDatabaseTableDetails(dbId, tableName, { includeAll: true });
    } catch {
      return [{ error: `Database with id ${dbId} or table '${tableName}' not found` }];
    }
  },

  async executeSql(dbId: number, sql: string) {
    const sqlSafety = inspectSqlSafety(sql);
    if (!sqlSafety.safe) {
      const alert = await triggerSecurityIncident({
        userId: 0,
        companyId: null,
        naturalLanguage: null,
        attemptedSql: sql,
        violationType: sqlSafety.violationType!,
        reason: sqlSafety.reason!,
        source: "MCP Server (execute_sql)",
      });
      return {
        error: `SECURITY VIOLATION BLOCKED: ${sqlSafety.reason}`,
        is_security_violation: true,
        security_alert: alert,
      };
    }

    try {
      const dbConn = await getDatabaseRow(dbId, { userId: 0, includeAll: true });
      const connector = await getConnector(dbConn);
      const raw = await connector.executeQuery(sql);
      if (raw.error) return { error: raw.error };
      const rows = serializeRows(raw.rows || []);
      return {
        columns: raw.columns || [],
        rows,
        row_count: rows.length,
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  },

  async queryData(dbId: number, question: string): Promise<string> {
    const nlSafety = inspectPromptInjection(question);
    if (!nlSafety.safe) {
      await triggerSecurityIncident({
        userId: 0,
        companyId: null,
        naturalLanguage: question,
        attemptedSql: null,
        violationType: nlSafety.violationType!,
        reason: nlSafety.reason!,
        source: "MCP Server (query_data)",
      });
      return `SECURITY VIOLATION BLOCKED: ${nlSafety.reason}. A high-priority incident notification has been dispatched to the SuperAdmin.`;
    }

    try {
      const res = await executeNaturalLanguageQuery(
        { database_id: dbId, natural_language: question },
        0,
        { includeAll: true, useMcpTools: false }
      );
      if (res.is_security_violation) {
        return `SECURITY VIOLATION BLOCKED: ${res.error_message || "Policy violation"}`;
      }
      const cols = res.results?.columns || [];
      const rows = res.results?.rows || [];
      const preview = rows.slice(0, 20).map((r) => JSON.stringify(r)).join("\n");
      const truncNote = rows.length > 20 ? `\n... (${rows.length - 20} more rows omitted)` : "";
      return `SQL: ${res.generated_sql || ""}\nResults (${rows.length} rows):\nColumns: ${cols.join(", ")}\n${preview}${truncNote}`;
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : String(err)}`;
    }
  },

  async checkHealth(dbId: number) {
    try {
      return await checkHealth(dbId, { includeAll: true });
    } catch {
      return { error: `Database with id ${dbId} not found` };
    }
  },
};

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "Data-Taker",
    version: "1.0.0",
  });

  server.tool("list_databases", "List all active database connections available for querying.", {}, async () => ({
    content: [{ type: "text", text: JSON.stringify(await mcpTools.listDatabases()) }],
  }));

  server.tool(
    "get_schema",
    "Get the full schema for a database: tables, columns, data types, and relationships.",
    { db_id: z.number().int() },
    async ({ db_id }) => ({
      content: [{ type: "text", text: JSON.stringify(await mcpTools.getSchema(db_id)) }],
    })
  );

  server.tool(
    "get_tables",
    "List all tables in a database with column counts.",
    { db_id: z.number().int() },
    async ({ db_id }) => ({
      content: [{ type: "text", text: JSON.stringify(await mcpTools.getTables(db_id)) }],
    })
  );

  server.tool(
    "get_table_details",
    "Get detailed column metadata for a specific table.",
    { db_id: z.number().int(), table_name: z.string() },
    async ({ db_id, table_name }) => ({
      content: [{ type: "text", text: JSON.stringify(await mcpTools.getTableDetails(db_id, table_name)) }],
    })
  );

  server.tool(
    "execute_sql",
    "Execute a read-only SQL query against a database connection.",
    { db_id: z.number().int(), sql: z.string() },
    async ({ db_id, sql }) => ({
      content: [{ type: "text", text: JSON.stringify(await mcpTools.executeSql(db_id, sql)) }],
    })
  );

  server.tool(
    "query_data",
    "Ask a natural language question against a connected database.",
    { db_id: z.number().int(), question: z.string() },
    async ({ db_id, question }) => ({
      content: [{ type: "text", text: await mcpTools.queryData(db_id, question) }],
    })
  );

  server.tool(
    "check_health",
    "Check connectivity and latency for a database connection.",
    { db_id: z.number().int() },
    async ({ db_id }) => ({
      content: [{ type: "text", text: JSON.stringify(await mcpTools.checkHealth(db_id)) }],
    })
  );

  return server;
}

export function mcpApiKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const configuredKey = settings.MCP_API_KEY;
  if (!configuredKey) {
    next();
    return;
  }

  const headerKey = req.header("x-api-key");
  const queryKey = typeof req.query.api_key === "string" ? req.query.api_key : undefined;
  const providedKey = headerKey ?? queryKey ?? "";

  if (providedKey !== configuredKey) {
    res.status(401).type("text/plain").send("Unauthorized");
    return;
  }

  next();
}

export function createMcpRouter(): Router {
  const router = Router();
  const transports = new Map<string, SSEServerTransport>();

  router.use(mcpApiKeyMiddleware);

  router.get("/sse", async (_req: Request, res: Response) => {
    const server = createMcpServer();
    const transport = new SSEServerTransport("/mcp/messages", res);
    transports.set(transport.sessionId, transport);
    res.on("close", () => {
      transports.delete(transport.sessionId);
    });
    await server.connect(transport);
  });

  router.post("/messages", async (req: Request, res: Response) => {
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    const transport = transports.get(sessionId);
    if (!transport) {
      res.status(404).json({ detail: "MCP session not found" });
      return;
    }
    await transport.handlePostMessage(req, res, req.body);
  });

  return router;
}
