import { getDb, getCurrentDialect } from "../db/index.js";
import { parseJsonValue, serializeJsonParam, toIsoString } from "../utils/serialize.js";

export interface AuditLogInput {
  userId: number;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown> | null;
  status?: string;
  companyId?: number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function createAuditLog(input: AuditLogInput): Promise<void> {
  const db = getDb();
  const dialect = getCurrentDialect();
  let companyId = input.companyId ?? null;
  if (companyId === null && input.userId) {
    const u = await db
      .selectFrom("users")
      .select("company_id")
      .where("id", "=", input.userId)
      .executeTakeFirst();
    if (u) {
      companyId = u.company_id;
    }
  }

  await db
    .insertInto("audit_logs")
    .values({
      user_id: input.userId,
      company_id: companyId,
      action: input.action,
      resource_type: input.resourceType,
      resource_id: input.resourceId ?? null,
      details: input.details ? serializeJsonParam(input.details, dialect) : null,
      status: input.status ?? "success",
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ?? null,
    })
    .execute();
}

export interface AuditFilterOptions {
  page?: number;
  perPage?: number;
  userId?: number;
  action?: string;
  resourceType?: string;
  status?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  companyId?: number | null;
}

export async function getAuditLogs(opts: AuditFilterOptions) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(2000, opts.perPage ?? 50));

  let companyUserIds: number[] = [];
  if (opts.companyId !== undefined && opts.companyId !== null) {
    const cu = await db
      .selectFrom("users")
      .select("id")
      .where("company_id", "=", opts.companyId)
      .execute();
    companyUserIds = cu.map((u) => u.id);
  }

  let q = db.selectFrom("audit_logs").selectAll();
  if (opts.companyId !== undefined && opts.companyId !== null) {
    if (companyUserIds.length > 0) {
      q = q.where((eb) =>
        eb.or([
          eb("audit_logs.company_id", "=", opts.companyId!),
          eb.and([
            eb("audit_logs.company_id", "is", null),
            eb("audit_logs.user_id", "in", companyUserIds),
          ]),
        ])
      );
    } else {
      q = q.where("audit_logs.company_id", "=", opts.companyId);
    }
  }

  if (opts.userId !== undefined) q = q.where("audit_logs.user_id", "=", opts.userId);
  if (opts.action) q = q.where("audit_logs.action", "=", opts.action);
  if (opts.resourceType) q = q.where("audit_logs.resource_type", "=", opts.resourceType);
  if (opts.status) q = q.where("audit_logs.status", "=", opts.status);
  if (opts.startDate) q = q.where("audit_logs.created_at", ">=", opts.startDate);
  if (opts.endDate) q = q.where("audit_logs.created_at", "<=", opts.endDate);

  const allMatching = await q
    .orderBy(
      opts.sortBy === "action" ? "audit_logs.action" : "audit_logs.created_at",
      opts.sortOrder === "asc" ? "asc" : "desc"
    )
    .execute();

  const users = await db.selectFrom("users").select(["id", "email"]).execute();
  const userEmailMap = new Map<number, string>(users.map((u) => [u.id, u.email]));

  let filtered = allMatching;
  if (opts.search) {
    const term = opts.search.toLowerCase();
    filtered = allMatching.filter((row) => {
      const email = (userEmailMap.get(row.user_id) || "").toLowerCase();
      return (
        email.includes(term) ||
        row.action.toLowerCase().includes(term) ||
        row.resource_type.toLowerCase().includes(term)
      );
    });
  }

  const total = filtered.length;
  const offset = (page - 1) * perPage;
  const paged = filtered.slice(offset, offset + perPage);

  return {
    logs: paged.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      user_email: userEmailMap.get(r.user_id) || (r.user_id === 0 ? "mcp-agent@system.local" : "unknown@system.local"),
      action: r.action,
      resource_type: r.resource_type,
      resource_id: r.resource_id,
      details: parseJsonValue<Record<string, unknown> | null>(r.details, null),
      status: r.status,
      created_at: toIsoString(r.created_at),
    })),
    total,
    page,
    per_page: perPage,
  };
}

export async function getAuditStats(opts: {
  companyId?: number | null;
  startDate?: string;
  endDate?: string;
}) {
  const { logs } = await getAuditLogs({
    page: 1,
    perPage: 2000,
    companyId: opts.companyId,
    startDate: opts.startDate,
    endDate: opts.endDate,
  });

  const total_events = logs.length;
  const successful_events = logs.filter((l) => l.status === "success").length;
  const failed_events = logs.filter((l) => l.status !== "success").length;
  const uniqueUsers = new Set(logs.map((l) => l.user_id));

  const actionCounts = new Map<string, number>();
  const userCounts = new Map<number, { user_id: number; email: string; action_count: number }>();

  for (const log of logs) {
    actionCounts.set(log.action, (actionCounts.get(log.action) ?? 0) + 1);
    const existing = userCounts.get(log.user_id);
    if (existing) {
      existing.action_count += 1;
    } else {
      userCounts.set(log.user_id, {
        user_id: log.user_id,
        email: log.user_email,
        action_count: 1,
      });
    }
  }

  const top_actions = Array.from(actionCounts.entries())
    .map(([action, count]) => ({ action, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const top_users = Array.from(userCounts.values())
    .sort((a, b) => b.action_count - a.action_count)
    .slice(0, 10);

  return {
    total_events,
    successful_events,
    failed_events,
    unique_users: uniqueUsers.size,
    top_actions,
    top_users,
  };
}
