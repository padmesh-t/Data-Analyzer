import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import { toBool, toIsoString } from "../utils/serialize.js";
import { createAuditLog } from "./auditService.js";

export interface PermissionDto {
  id: number;
  name: string;
  resource: string;
  action: string;
  description: string | null;
  created_at: string;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  is_system: boolean;
  permissions: PermissionDto[];
  user_count: number;
  created_at: string;
  updated_at: string;
}

export async function getRoleResponse(roleId: number, companyId?: number | null): Promise<RoleDto> {
  const db = getDb();
  const role = await db
    .selectFrom("roles")
    .selectAll()
    .where("id", "=", roleId)
    .executeTakeFirst();
  if (!role) {
    throw new HttpError(404, "Role not found");
  }

  const perms = await db
    .selectFrom("role_permissions")
    .innerJoin("permissions", "permissions.id", "role_permissions.permission_id")
    .selectAll("permissions")
    .where("role_permissions.role_id", "=", role.id)
    .execute();

  let userCountQuery = db
    .selectFrom("user_roles")
    .innerJoin("users", "users.id", "user_roles.user_id")
    .select("user_roles.user_id")
    .where("user_roles.role_id", "=", role.id);

  if (companyId !== undefined && companyId !== null) {
    userCountQuery = userCountQuery.where("users.company_id", "=", companyId);
  }

  const userRows = await userCountQuery.execute();
  const uniqueUserIds = new Set(userRows.map((u) => u.user_id));

  return {
    id: role.id,
    name: role.name,
    description: role.description,
    is_system: toBool(role.is_system, false),
    permissions: perms.map((p) => ({
      id: p.id,
      name: p.name,
      resource: p.resource,
      action: p.action,
      description: p.description,
      created_at: toIsoString(p.created_at),
    })),
    user_count: uniqueUserIds.size,
    created_at: toIsoString(role.created_at),
    updated_at: toIsoString(role.updated_at),
  };
}

export async function listRoles(
  opts: { page?: number; perPage?: number; companyId?: number | null } = {}
) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 20));

  const allRoles = await db.selectFrom("roles").select("id").orderBy("id", "asc").execute();
  const total = allRoles.length;
  const offset = (page - 1) * perPage;
  const slice = allRoles.slice(offset, offset + perPage);

  const roles: RoleDto[] = [];
  for (const r of slice) {
    roles.push(await getRoleResponse(r.id, opts.companyId));
  }

  return { roles, total };
}

export async function createRole(
  data: { name: string; description?: string | null; permission_ids?: number[] },
  actorUserId?: number,
  companyId?: number | null
): Promise<RoleDto> {
  const db = getDb();
  const dialect = getCurrentDialect();

  const existing = await db
    .selectFrom("roles")
    .select("id")
    .where("name", "=", data.name)
    .executeTakeFirst();
  if (existing) {
    throw new HttpError(409, "Role with this name already exists");
  }

  const role = await db
    .insertInto("roles")
    .values({
      name: data.name,
      description: data.description ?? null,
      is_system: dialect === "sqlite" ? 0 : false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  for (const permId of data.permission_ids ?? []) {
    const perm = await db
      .selectFrom("permissions")
      .select("id")
      .where("id", "=", permId)
      .executeTakeFirst();
    if (perm) {
      await db
        .insertInto("role_permissions")
        .values({ role_id: role.id, permission_id: permId })
        .execute();
    }
  }

  if (actorUserId) {
    await createAuditLog({
      userId: actorUserId,
      companyId,
      action: "role.create",
      resourceType: "role",
      resourceId: String(role.id),
      details: { name: role.name },
    });
  }

  return getRoleResponse(role.id, companyId);
}

export async function updateRole(
  roleId: number,
  data: { name?: string; description?: string | null; permission_ids?: number[] },
  actorUserId?: number,
  companyId?: number | null
): Promise<RoleDto> {
  const db = getDb();
  const role = await db
    .selectFrom("roles")
    .selectAll()
    .where("id", "=", roleId)
    .executeTakeFirst();
  if (!role) {
    throw new HttpError(404, "Role not found");
  }

  const isSystem = toBool(role.is_system, false);
  if (isSystem && data.name && data.name !== role.name) {
    throw new HttpError(400, "Cannot rename system role");
  }

  const updates: { name?: string; description?: string | null; updated_at: string } = {
    updated_at: new Date().toISOString(),
  };
  if (data.name !== undefined) updates.name = data.name;
  if (data.description !== undefined) updates.description = data.description;

  await db.updateTable("roles").set(updates).where("id", "=", roleId).execute();

  if (data.permission_ids !== undefined) {
    await db.deleteFrom("role_permissions").where("role_id", "=", roleId).execute();
    for (const permId of data.permission_ids) {
      const perm = await db
        .selectFrom("permissions")
        .select("id")
        .where("id", "=", permId)
        .executeTakeFirst();
      if (perm) {
        await db
          .insertInto("role_permissions")
          .values({ role_id: roleId, permission_id: permId })
          .execute();
      }
    }
  }

  if (actorUserId) {
    await createAuditLog({
      userId: actorUserId,
      companyId,
      action: "role.update",
      resourceType: "role",
      resourceId: String(roleId),
      details: { name: data.name ?? role.name },
    });
  }

  return getRoleResponse(roleId, companyId);
}

export async function deleteRole(
  roleId: number,
  actorUserId?: number,
  companyId?: number | null
): Promise<void> {
  const db = getDb();
  const role = await db
    .selectFrom("roles")
    .selectAll()
    .where("id", "=", roleId)
    .executeTakeFirst();
  if (!role) {
    throw new HttpError(404, "Role not found");
  }
  if (toBool(role.is_system, false)) {
    throw new HttpError(400, "Cannot delete system role");
  }

  await db.deleteFrom("role_permissions").where("role_id", "=", roleId).execute();
  await db.deleteFrom("user_roles").where("role_id", "=", roleId).execute();
  await db.deleteFrom("roles").where("id", "=", roleId).execute();

  if (actorUserId) {
    await createAuditLog({
      userId: actorUserId,
      companyId,
      action: "role.delete",
      resourceType: "role",
      resourceId: String(roleId),
      details: { name: role.name },
    });
  }
}
