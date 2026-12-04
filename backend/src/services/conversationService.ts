import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import {
  parseJsonValue,
  serializeJsonParam,
  serializeRows,
  toIsoString,
} from "../utils/serialize.js";
import { getConnector, getDatabaseRow } from "./connectionService.js";
import { getDbDialect, llmService } from "./llmService.js";
import { getSchemaContext } from "./queryService.js";
import {
  inspectPromptInjection,
  inspectSqlSafety,
  triggerSecurityIncident,
} from "./securityGuardService.js";

function formatConversation(row: {
  id: number;
  title: string | null;
  database_id: number | null;
  context: unknown;
  message_count: number;
  total_tokens: number;
  created_at: unknown;
  updated_at: unknown;
}) {
  return {
    id: row.id,
    title: row.title,
    database_id: row.database_id,
    context: parseJsonValue<Record<string, unknown>>(row.context, {}),
    message_count: row.message_count ?? 0,
    total_tokens: row.total_tokens ?? 0,
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

function formatMessage(row: {
  id: number;
  conversation_id: number;
  role: string;
  content: string;
  tool_calls: unknown;
  tool_results: unknown;
  tokens_used: number | null;
  model_used: string | null;
  created_at: unknown;
}) {
  const toolCalls = parseJsonValue<Array<Record<string, unknown>> | null>(row.tool_calls, null);
  const toolResults = parseJsonValue<Record<string, unknown> | null>(row.tool_results, null);

  return {
    id: row.id,
    conversation_id: row.conversation_id,
    role: row.role,
    content: row.content,
    tool_calls: toolCalls ?? undefined,
    generated_sql: (toolResults?.generated_sql as string | undefined) ?? undefined,
    results: (toolResults?.results as Record<string, unknown> | undefined) ?? undefined,
    clarification_options:
      (toolResults?.clarification_options as Array<Record<string, unknown>> | undefined) ??
      undefined,
    quick_options: (toolResults?.quick_options as string[] | undefined) ?? undefined,
    error_message: (toolResults?.error_message as string | undefined) ?? undefined,
    tokens_used: row.tokens_used ?? undefined,
    model_used: row.model_used ?? undefined,
    is_security_violation: Boolean(toolResults?.is_security_violation),
    security_alert:
      (toolResults?.security_alert as Record<string, unknown> | undefined) ?? undefined,
    created_at: toIsoString(row.created_at),
  };
}

export async function listConversations(
  userId: number,
  opts: { page?: number; perPage?: number } = {}
) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 20));

  const all = await db
    .selectFrom("conversations")
    .selectAll()
    .where("user_id", "=", userId)
    .orderBy("updated_at", "desc")
    .execute();

  const total = all.length;
  const offset = (page - 1) * perPage;
  return {
    conversations: all.slice(offset, offset + perPage).map(formatConversation),
    total,
  };
}

export async function createConversation(
  data: { title?: string | null; database_id?: number | null },
  userId: number,
  companyId?: number | null
) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const row = await db
    .insertInto("conversations")
    .values({
      user_id: userId,
      company_id: companyId ?? null,
      title: data.title ?? null,
      database_id: data.database_id ?? null,
      context: serializeJsonParam({}, dialect),
      message_count: 0,
      total_tokens: 0,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatConversation(row);
}

export async function getConversation(conversationId: number, userId: number) {
  const db = getDb();
  const row = await db
    .selectFrom("conversations")
    .selectAll()
    .where("id", "=", conversationId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!row) {
    throw new HttpError(404, "Conversation not found");
  }
  return formatConversation(row);
}

export async function updateConversation(
  conversationId: number,
  data: { title?: string | null; database_id?: number | null },
  userId: number
) {
  await getConversation(conversationId, userId);
  const db = getDb();
  const updates: { title?: string | null; database_id?: number | null; updated_at: string } = {
    updated_at: new Date().toISOString(),
  };
  if (data.title !== undefined) updates.title = data.title;
  if (data.database_id !== undefined) updates.database_id = data.database_id;

  const updated = await db
    .updateTable("conversations")
    .set(updates)
    .where("id", "=", conversationId)
    .where("user_id", "=", userId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatConversation(updated);
}

export async function deleteConversation(conversationId: number, userId: number): Promise<void> {
  await getConversation(conversationId, userId);
  const db = getDb();
  await db.deleteFrom("conversation_messages").where("conversation_id", "=", conversationId).execute();
  await db
    .deleteFrom("conversations")
    .where("id", "=", conversationId)
    .where("user_id", "=", userId)
    .execute();
}

export async function getMessages(
  conversationId: number,
  userId: number,
  opts: { page?: number; perPage?: number } = {}
) {
  await getConversation(conversationId, userId);
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(200, opts.perPage ?? 50));

  const all = await db
    .selectFrom("conversation_messages")
    .selectAll()
    .where("conversation_id", "=", conversationId)
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .execute();

  const offset = (page - 1) * perPage;
  return {
    messages: all.slice(offset, offset + perPage).map(formatMessage),
    total: all.length,
  };
}

export async function sendMessage(
  conversationId: number,
  content: string,
  userId: number,
  companyId?: number | null
) {
  const conv = await getConversation(conversationId, userId);
  const db = getDb();
  const dialect = getCurrentDialect();

  // Save user message
  await db
    .insertInto("conversation_messages")
    .values({
      conversation_id: conversationId,
      role: "user",
      content,
    })
    .execute();

  // Check prompt injection
  const nlSafety = inspectPromptInjection(content);
  if (!nlSafety.safe) {
    const alert = await triggerSecurityIncident({
      userId,
      companyId,
      naturalLanguage: content,
      attemptedSql: null,
      violationType: nlSafety.violationType!,
      reason: nlSafety.reason!,
      source: "Chat Conversation (User Prompt)",
    });

    const assistantMsg = await db
      .insertInto("conversation_messages")
      .values({
        conversation_id: conversationId,
        role: "assistant",
        content: `SECURITY VIOLATION BLOCKED: ${nlSafety.reason}`,
        tool_results: serializeJsonParam(
          { is_security_violation: true, security_alert: alert },
          dialect
        ),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await db
      .updateTable("conversations")
      .set({ message_count: conv.message_count + 2, updated_at: new Date().toISOString() })
      .where("id", "=", conversationId)
      .execute();

    return formatMessage(assistantMsg);
  }

  let schemaContext = "No database attached to this conversation.";
  let dbConn = null;
  if (conv.database_id) {
    try {
      dbConn = await getDatabaseRow(conv.database_id, { userId, companyId, includeAll: false });
      const ctx = await getSchemaContext(dbConn);
      schemaContext = ctx.schemaContext;
    } catch {
      dbConn = null;
    }
  }

  const clarify = llmService.analyzeIntentAndClarify(content, schemaContext);
  if ((clarify.status === "clarify" || clarify.status === "unrelated") && clarify.options?.length) {
    const assistantMsg = await db
      .insertInto("conversation_messages")
      .values({
        conversation_id: conversationId,
        role: "assistant",
        content: clarify.message || "Please choose an option:",
        tool_results: serializeJsonParam({ clarification_options: clarify.options }, dialect),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await db
      .updateTable("conversations")
      .set({ message_count: conv.message_count + 2, updated_at: new Date().toISOString() })
      .where("id", "=", conversationId)
      .execute();

    return formatMessage(assistantMsg);
  }

  let generatedSql = "";
  let explanation = "";
  let tokensUsed = 0;
  let results: { columns: string[]; rows: unknown[][]; row_count: number; execution_time_ms?: number } | undefined;
  let errorMessage: string | undefined;
  let quickOptions: string[] = [];

  if (dbConn) {
    const gen = await llmService.generateSql(content, schemaContext, dbConn.type);
    generatedSql = gen.sql;
    explanation = gen.explanation;
    tokensUsed = gen.tokens;

    if (generatedSql && generatedSql !== "UNRELATED" && generatedSql !== "AMBIGUOUS") {
      const sqlSafety = inspectSqlSafety(generatedSql);
      if (!sqlSafety.safe) {
        const alert = await triggerSecurityIncident({
          userId,
          companyId,
          naturalLanguage: content,
          attemptedSql: generatedSql,
          violationType: sqlSafety.violationType!,
          reason: sqlSafety.reason!,
          source: "Chat Conversation (Generated SQL)",
        });

        const blockedMsg = await db
          .insertInto("conversation_messages")
          .values({
            conversation_id: conversationId,
            role: "assistant",
            content: `SECURITY VIOLATION BLOCKED: ${sqlSafety.reason}`,
            tool_results: serializeJsonParam(
              { generated_sql: generatedSql, is_security_violation: true, security_alert: alert },
              dialect
            ),
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        return formatMessage(blockedMsg);
      }

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const start = Date.now();
          const connector = await getConnector(dbConn);
          const execRes = await connector.executeQuery(generatedSql);
          if (execRes.error) throw new Error(execRes.error);
          const cols = execRes.columns || [];
          const rows = serializeRows((execRes.rows || []).slice(0, 1000));
          results = {
            columns: cols,
            rows,
            row_count: rows.length,
            execution_time_ms: Date.now() - start,
          };
          explanation = await llmService.synthesizeDataSummary(content, generatedSql, cols, rows);
          quickOptions = llmService.generateFollowUpSuggestions(content, generatedSql, cols, rows);
          errorMessage = undefined;
          break;
        } catch (err) {
          errorMessage = err instanceof Error ? err.message : String(err);
          if (attempt < 2) {
            const fix = await llmService.fixSql(
              content,
              generatedSql,
              errorMessage,
              schemaContext,
              getDbDialect(dbConn.type)
            );
            const fixCheck = inspectSqlSafety(fix.sql);
            if (!fixCheck.safe) {
              errorMessage = `SECURITY VIOLATION BLOCKED: ${fixCheck.reason}`;
              break;
            }
            generatedSql = fix.sql;
            tokensUsed += fix.tokens;
          }
        }
      }
    }
  } else {
    explanation = "Please link a database connection to this conversation to run queries against live data.";
  }

  const providerCfg = await llmService.resolveProvider();
  const assistantMsg = await db
    .insertInto("conversation_messages")
    .values({
      conversation_id: conversationId,
      role: "assistant",
      content: explanation || (errorMessage ? `Error: ${errorMessage}` : "Done."),
      tool_results: serializeJsonParam(
        {
          generated_sql: generatedSql || undefined,
          results,
          quick_options: quickOptions,
          error_message: errorMessage,
        },
        dialect
      ),
      tokens_used: tokensUsed,
      model_used: providerCfg.model,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const nextCount = conv.message_count + 2;
  const newTitle = !conv.title || nextCount <= 2 ? content.slice(0, 80) : conv.title;
  await db
    .updateTable("conversations")
    .set({
      title: newTitle,
      message_count: nextCount,
      total_tokens: (conv.total_tokens || 0) + tokensUsed,
      updated_at: new Date().toISOString(),
    })
    .where("id", "=", conversationId)
    .execute();

  return formatMessage(assistantMsg);
}
