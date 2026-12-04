import { Router } from "express";
import { getDb } from "../db/index.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { parseJsonValue, toBool, toIsoString } from "../utils/serialize.js";

const router = Router();

router.get(
  "/overview",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const rawDays = Number.parseInt(String(req.query.days || "30"), 10) || 30;
    const days = Math.max(1, Math.min(365, rawDays));
    const currentUser = req.user!;
    const companyId = currentUser.company_id;
    const db = getDb();

    let companyUsers = [];
    let companyDbs = [];
    if (companyId !== null && companyId !== undefined) {
      companyUsers = await db
        .selectFrom("users")
        .selectAll()
        .where("company_id", "=", companyId)
        .execute();
      companyDbs = await db
        .selectFrom("database_connections")
        .selectAll()
        .where("company_id", "=", companyId)
        .orderBy("created_at", "desc")
        .execute();
    } else {
      const selfRow = await db
        .selectFrom("users")
        .selectAll()
        .where("id", "=", currentUser.id)
        .executeTakeFirst();
      companyUsers = selfRow ? [selfRow] : [];
      companyDbs = await db
        .selectFrom("database_connections")
        .selectAll()
        .where("created_by", "=", currentUser.id)
        .orderBy("created_at", "desc")
        .execute();
    }

    const userMap = new Map(companyUsers.map((u) => [u.id, u]));
    const dbMap = new Map(companyDbs.map((d) => [d.id, d]));
    const companyUserIds = companyUsers.length > 0 ? companyUsers.map((u) => u.id) : [currentUser.id];

    let allCompanyQueries = [];
    let allCompanyMessages = [];
    if (companyId !== null && companyId !== undefined) {
      allCompanyQueries = await db
        .selectFrom("queries")
        .selectAll()
        .where((eb) =>
          eb.or([eb("company_id", "=", companyId), eb("user_id", "in", companyUserIds)])
        )
        .orderBy("created_at", "desc")
        .execute();

      allCompanyMessages = await db
        .selectFrom("conversation_messages")
        .innerJoin("conversations", "conversations.id", "conversation_messages.conversation_id")
        .select(["conversation_messages.tokens_used"])
        .where((eb) =>
          eb.or([
            eb("conversations.company_id", "=", companyId),
            eb("conversations.user_id", "in", companyUserIds),
          ])
        )
        .execute();
    } else {
      allCompanyQueries = await db
        .selectFrom("queries")
        .selectAll()
        .where("user_id", "=", currentUser.id)
        .orderBy("created_at", "desc")
        .execute();

      allCompanyMessages = await db
        .selectFrom("conversation_messages")
        .innerJoin("conversations", "conversations.id", "conversation_messages.conversation_id")
        .select(["conversation_messages.tokens_used"])
        .where("conversations.user_id", "=", currentUser.id)
        .execute();
    }

    const totalQueryTokens = allCompanyQueries.reduce((acc, q) => acc + (q.tokens_used ?? 0), 0);
    const totalMsgTokens = allCompanyMessages.reduce((acc, m) => acc + (m.tokens_used ?? 0), 0);
    const total_tokens = totalQueryTokens + totalMsgTokens;
    const total_queries = allCompanyQueries.length;
    const total_users = companyUsers.length;

    const rawQueries = allCompanyQueries.slice(0, 100);
    const recent_queries = rawQueries.map((q) => {
      const u = userMap.get(q.user_id);
      const d = dbMap.get(q.database_id);
      return {
        id: q.id,
        question: q.natural_language || "SQL Query",
        generated_sql: q.generated_sql,
        status: q.status || "completed",
        tokens_used: q.tokens_used ?? 0,
        execution_time_ms: q.execution_time_ms,
        row_count: q.row_count ?? 0,
        created_at: toIsoString(q.created_at),
        user_id: q.user_id,
        user_name: u ? u.full_name : `User #${q.user_id}`,
        user_email: u ? u.email : null,
        database_id: q.database_id,
        database_name: d ? d.name : q.database_id ? `Database #${q.database_id}` : "No Database",
        database_type: d ? d.type : null,
        database_host: d ? d.host : null,
        database_port: d ? d.port : null,
      };
    });

    const database_lifecycle: Array<Record<string, unknown>> = [];
    const seenDbIds = new Set<string>();

    for (const d of companyDbs) {
      seenDbIds.add(String(d.id));
      const u = userMap.get(d.created_by);
      const isActive = toBool(d.is_active, true);
      const createdAtIso = toIsoString(d.created_at);
      const updatedAtIso = toIsoString(d.updated_at);
      const dismissedAt =
        !isActive && new Date(updatedAtIso).getTime() > new Date(createdAtIso).getTime()
          ? updatedAtIso
          : null;

      database_lifecycle.push({
        id: d.id,
        name: d.name,
        type: d.type,
        host: d.host,
        port: d.port,
        database_name: d.database_name,
        username: d.username,
        is_active: isActive,
        health_status: d.health_status !== null ? toBool(d.health_status) : null,
        health_latency_ms: d.health_latency_ms,
        created_at: createdAtIso,
        updated_at: updatedAtIso,
        dismissed_at: dismissedAt,
        created_by_user_id: d.created_by,
        created_by_name: u ? u.full_name : `User #${d.created_by}`,
        created_by_email: u ? u.email : null,
      });
    }

    let auditDelQuery = db
      .selectFrom("audit_logs")
      .selectAll()
      .where("resource_type", "=", "database")
      .where("action", "=", "delete");
    if (companyId !== null && companyId !== undefined) {
      auditDelQuery = auditDelQuery.where("company_id", "=", companyId);
    } else {
      auditDelQuery = auditDelQuery.where("user_id", "=", currentUser.id);
    }
    const deletedLogs = await auditDelQuery.orderBy("created_at", "desc").execute();

    for (const al of deletedLogs) {
      if (al.resource_id && !seenDbIds.has(al.resource_id)) {
        seenDbIds.add(al.resource_id);
        const details = parseJsonValue<Record<string, unknown>>(al.details, {});
        const u = userMap.get(al.user_id);
        const dbIdInt = Number.parseInt(al.resource_id, 10) || 0;
        const createdIso = toIsoString(al.created_at);
        database_lifecycle.push({
          id: dbIdInt,
          name: (details.name as string) || `Dismissed DB #${al.resource_id}`,
          type: (details.type as string) || "postgresql",
          host: (details.host as string) || "disconnected",
          port: (details.port as number) || 5432,
          database_name: (details.database_name as string) || "—",
          username: (details.username as string) || "—",
          is_active: false,
          health_status: false,
          health_latency_ms: null,
          created_at: createdIso,
          updated_at: createdIso,
          dismissed_at: createdIso,
          created_by_user_id: al.user_id,
          created_by_name: u ? u.full_name : `User #${al.user_id}`,
          created_by_email: u ? u.email : null,
        });
      }
    }

    const active_databases = database_lifecycle.filter((d) => d.is_active === true).length;
    const dismissed_databases = database_lifecycle.filter((d) => d.is_active !== true).length;
    const total_databases = database_lifecycle.length;

    const nowMs = Date.now();
    const cutoffMs = nowMs - days * 86400_000;
    const timelineMap = new Map<string, { tokens: number; queries: number }>();
    for (let i = 0; i <= days; i++) {
      const d = new Date(cutoffMs + i * 86400_000).toISOString().slice(0, 10);
      timelineMap.set(d, { tokens: 0, queries: 0 });
    }

    for (const q of rawQueries) {
      const ts = new Date(toIsoString(q.created_at)).getTime();
      if (!Number.isNaN(ts) && ts >= cutoffMs) {
        const dayStr = new Date(ts).toISOString().slice(0, 10);
        const entry = timelineMap.get(dayStr) || { tokens: 0, queries: 0 };
        entry.tokens += q.tokens_used ?? 0;
        entry.queries += 1;
        timelineMap.set(dayStr, entry);
      }
    }

    const token_timeline = Array.from(timelineMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, stats]) => ({
        date,
        tokens: stats.tokens,
        queries_count: stats.queries,
      }));

    res.json({
      total_tokens,
      total_queries,
      total_databases,
      active_databases,
      dismissed_databases,
      total_users,
      recent_queries,
      database_lifecycle,
      token_timeline,
    });
  })
);

export default router;
