import { getDb, getCurrentDialect } from "../db/index.js";
import { parseJsonValue, serializeJsonParam, toBool, toIsoString } from "../utils/serialize.js";

export interface NotificationCreateInput {
  userId: number;
  title: string;
  message: string;
  companyId?: number | null;
  type?: string;
  severity?: "critical" | "high" | "medium" | "low" | "info";
  data?: Record<string, unknown> | null;
}

export async function createNotification(input: NotificationCreateInput) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const row = await db
    .insertInto("notifications")
    .values({
      user_id: input.userId,
      company_id: input.companyId ?? null,
      title: input.title,
      message: input.message,
      type: input.type ?? "security_alert",
      severity: input.severity ?? "high",
      is_read: dialect === "sqlite" ? 0 : false,
      data: input.data ? serializeJsonParam(input.data, dialect) : null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatNotification(row);
}

export async function createSecurityViolationNotifications(params: {
  companyId: number | null;
  offenderUserId: number;
  offenderName: string;
  offenderEmail: string;
  violationType: string;
  reason: string;
  source: string;
  naturalLanguage?: string | null;
  attemptedSql?: string | null;
}) {
  const db = getDb();
  const { getDynamicSuperAdmins } = await import("./securityGuardService.js");
  const superadmins = await getDynamicSuperAdmins(params.companyId);

  const severity: "critical" | "high" =
    params.violationType.includes("DROP") || params.violationType.includes("INJECTION")
      ? "critical"
      : "high";

  const data = {
    violation_type: params.violationType,
    reason: params.reason,
    source: params.source,
    offender_user_id: params.offenderUserId,
    offender_email: params.offenderEmail,
    offender_name: params.offenderName,
    natural_language: params.naturalLanguage ?? null,
    attempted_sql: params.attemptedSql ?? null,
    timestamp: new Date().toISOString(),
  };

  const notifiedIds = new Set<number>();
  for (const sa of superadmins) {
    if (notifiedIds.has(sa.id)) continue;
    notifiedIds.add(sa.id);
    await createNotification({
      userId: sa.id,
      companyId: sa.company_id ?? params.companyId,
      title: `Security Violation Blocked (${params.violationType})`,
      message: `${params.offenderName} (${params.offenderEmail}) triggered ${params.violationType} from ${params.source}: ${params.reason}`,
      type: "security_alert",
      severity,
      data,
    });
  }

  if (params.offenderUserId > 0 && !notifiedIds.has(params.offenderUserId)) {
    const offender = await db
      .selectFrom("users")
      .select(["id", "company_id"])
      .where("id", "=", params.offenderUserId)
      .executeTakeFirst();
    if (offender) {
      await createNotification({
        userId: offender.id,
        companyId: offender.company_id ?? params.companyId,
        title: `Security Policy Warning (${params.violationType})`,
        message: `Your action in ${params.source} was blocked: ${params.reason}`,
        type: "security_warning",
        severity: "high",
        data,
      });
    }
  }
}

export async function listNotifications(
  userId: number,
  opts: { page?: number; limit?: number; unreadOnly?: boolean } = {}
) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));

  let q = db.selectFrom("notifications").selectAll().where("user_id", "=", userId);
  if (opts.unreadOnly) {
    q = q.where("is_read", "=", getCurrentDialect() === "sqlite" ? 0 : false);
  }

  const all = await q.orderBy("created_at", "desc").orderBy("id", "desc").execute();
  const allUserNotifs = await db
    .selectFrom("notifications")
    .select(["id", "is_read"])
    .where("user_id", "=", userId)
    .execute();

  const unread_count = allUserNotifs.filter((n) => !toBool(n.is_read, false)).length;
  const total = all.length;
  const offset = (page - 1) * limit;

  return {
    notifications: all.slice(offset, offset + limit).map(formatNotification),
    total,
    unread_count,
  };
}

export async function markNotificationRead(notificationId: number, userId: number): Promise<boolean> {
  const db = getDb();
  const existing = await db
    .selectFrom("notifications")
    .select("id")
    .where("id", "=", notificationId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!existing) return false;

  await db
    .updateTable("notifications")
    .set({ is_read: getCurrentDialect() === "sqlite" ? 1 : true })
    .where("id", "=", notificationId)
    .where("user_id", "=", userId)
    .execute();
  return true;
}

export async function markAllRead(userId: number): Promise<number> {
  const db = getDb();
  const dialect = getCurrentDialect();
  const rows = await db
    .updateTable("notifications")
    .set({ is_read: dialect === "sqlite" ? 1 : true })
    .where("user_id", "=", userId)
    .where("is_read", "=", dialect === "sqlite" ? 0 : false)
    .returning("id")
    .execute();
  return rows.length;
}

export async function deleteNotification(notificationId: number, userId: number): Promise<boolean> {
  const db = getDb();
  const existing = await db
    .selectFrom("notifications")
    .select("id")
    .where("id", "=", notificationId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!existing) return false;

  await db
    .deleteFrom("notifications")
    .where("id", "=", notificationId)
    .where("user_id", "=", userId)
    .execute();
  return true;
}

function formatNotification(row: {
  id: number;
  user_id: number;
  company_id: number | null;
  title: string;
  message: string;
  type: string;
  severity: string;
  is_read: unknown;
  data: unknown;
  created_at: unknown;
}) {
  return {
    id: row.id,
    user_id: row.user_id,
    company_id: row.company_id,
    title: row.title,
    message: row.message,
    type: row.type,
    severity: row.severity,
    is_read: toBool(row.is_read, false),
    data: parseJsonValue<Record<string, unknown> | null>(row.data, null),
    created_at: toIsoString(row.created_at),
  };
}
