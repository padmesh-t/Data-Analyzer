import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import { isUserSuperAdmin, type AuthenticatedUser } from "../middleware/auth.js";
import { getPasswordHash } from "../utils/security.js";
import { toBool, toIsoString } from "../utils/serialize.js";
import { createAuditLog } from "./auditService.js";
import { getRoleResponse, type RoleDto } from "./roleService.js";

export interface UserDto {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  bio: string | null;
  company_id: number | null;
  company_name: string | null;
  auth_provider: string;
  is_active: boolean;
  mfa_enabled: boolean;
  roles: RoleDto[];
  created_at: string;
  updated_at: string;
}

export async function getUserResponse(user: AuthenticatedUser): Promise<UserDto> {
  const db = getDb();
  const userRoles = await db
    .selectFrom("user_roles")
    .select("role_id")
    .where("user_id", "=", user.id)
    .execute();

  const roles: RoleDto[] = [];
  for (const ur of userRoles) {
    try {
      roles.push(await getRoleResponse(ur.role_id, user.company_id));
    } catch {
      // ignore orphaned role assignment
    }
  }

  let companyName: string | null = null;
  if (user.company_id !== null && user.company_id !== undefined) {
    const company = await db
      .selectFrom("companies")
      .select("name")
      .where("id", "=", user.company_id)
      .executeTakeFirst();
    companyName = company?.name ?? null;
  }

  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    phone: user.phone,
    avatar_url: user.avatar_url,
    bio: user.bio,
    company_id: user.company_id,
    company_name: companyName,
    auth_provider: user.auth_provider || "local",
    is_active: toBool(user.is_active, true),
    mfa_enabled: toBool(user.mfa_enabled, false),
    roles,
    created_at: toIsoString(user.created_at),
    updated_at: toIsoString(user.updated_at),
  };
}

export async function getUserById(userId: number): Promise<AuthenticatedUser> {
  const db = getDb();
  const user = await db
    .selectFrom("users")
    .selectAll()
    .where("id", "=", userId)
    .executeTakeFirst();
  if (!user) {
    throw new HttpError(404, "User not found");
  }
  return {
    ...user,
    is_active: toBool(user.is_active, true),
    mfa_enabled: toBool(user.mfa_enabled, false),
  };
}

export async function listUsers(opts: {
  page?: number;
  perPage?: number;
  search?: string;
  isActive?: boolean;
  roleId?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  companyId?: number | null;
}) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 20));

  let q = db.selectFrom("users").selectAll();
  if (opts.companyId !== undefined && opts.companyId !== null) {
    q = q.where("company_id", "=", opts.companyId);
  }
  if (opts.isActive !== undefined) {
    q = q.where("is_active", "=", dialect === "sqlite" ? (opts.isActive ? 1 : 0) : opts.isActive);
  }

  const orderField =
    opts.sortBy === "email"
      ? "email"
      : opts.sortBy === "full_name"
        ? "full_name"
        : "created_at";
  const allRows = await q.orderBy(orderField, opts.sortOrder === "asc" ? "asc" : "desc").execute();

  let filtered = allRows;
  if (opts.search) {
    const term = opts.search.toLowerCase();
    filtered = filtered.filter(
      (u) => u.email.toLowerCase().includes(term) || u.full_name.toLowerCase().includes(term)
    );
  }

  if (opts.roleId !== undefined) {
    const roleMembers = await db
      .selectFrom("user_roles")
      .select("user_id")
      .where("role_id", "=", opts.roleId)
      .execute();
    const memberIds = new Set(roleMembers.map((r) => r.user_id));
    filtered = filtered.filter((u) => memberIds.has(u.id));
  }

  const total = filtered.length;
  const pages = total > 0 ? Math.ceil(total / perPage) : 1;
  const offset = (page - 1) * perPage;
  const pageRows = filtered.slice(offset, offset + perPage);

  const users: UserDto[] = [];
  for (const row of pageRows) {
    users.push(
      await getUserResponse({
        ...row,
        is_active: toBool(row.is_active, true),
        mfa_enabled: toBool(row.mfa_enabled, false),
      })
    );
  }

  return { users, total, page, per_page: perPage, pages };
}

export async function createUser(
  data: {
    email: string;
    password: string;
    full_name: string;
    phone?: string | null;
    role?: string;
    role_id?: number;
    roles?: string[];
    role_ids?: number[];
  },
  creator: AuthenticatedUser
): Promise<UserDto> {
  const db = getDb();
  const dialect = getCurrentDialect();

  const existing = await db
    .selectFrom("users")
    .select("id")
    .where("email", "=", data.email)
    .executeTakeFirst();
  if (existing) {
    throw new HttpError(409, "User with this email already exists");
  }

  const inserted = await db
    .insertInto("users")
    .values({
      email: data.email,
      password_hash: getPasswordHash(data.password),
      full_name: data.full_name,
      phone: data.phone ?? null,
      company_id: creator.company_id ?? null,
      auth_provider: "local",
      is_active: dialect === "sqlite" ? 1 : true,
      mfa_enabled: dialect === "sqlite" ? 0 : false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const resolvedRoles: Array<{ id: number; name: string }> = [];
  const allDbRoles = await db.selectFrom("roles").select(["id", "name"]).execute();
  const byId = new Map(allDbRoles.map((r) => [r.id, r]));
  const byName = new Map(allDbRoles.map((r) => [r.name.toLowerCase(), r]));

  for (const rid of data.role_ids ?? []) {
    const found = byId.get(rid);
    if (found && !resolvedRoles.some((r) => r.id === found.id)) resolvedRoles.push(found);
  }
  if (data.role_id !== undefined) {
    const found = byId.get(data.role_id);
    if (found && !resolvedRoles.some((r) => r.id === found.id)) resolvedRoles.push(found);
  }
  for (const rName of data.roles ?? []) {
    const found = byName.get(rName.toLowerCase());
    if (found && !resolvedRoles.some((r) => r.id === found.id)) resolvedRoles.push(found);
  }
  if (data.role) {
    const found = byName.get(data.role.toLowerCase());
    if (found && !resolvedRoles.some((r) => r.id === found.id)) resolvedRoles.push(found);
  }

  // Prevent privilege escalation to SuperAdmin when creating subordinate users
  const finalRoles: Array<{ id: number; name: string }> = [];
  for (const r of resolvedRoles) {
    if (r.name === "SuperAdmin") {
      const adminRole = byName.get("admin");
      if (adminRole && !finalRoles.some((x) => x.id === adminRole.id)) {
        finalRoles.push(adminRole);
      }
    } else if (!finalRoles.some((x) => x.id === r.id)) {
      finalRoles.push(r);
    }
  }

  if (finalRoles.length === 0) {
    const defaultRole = byName.get("analyst") || byName.get("viewer");
    if (defaultRole) finalRoles.push(defaultRole);
  }

  for (const role of finalRoles) {
    await db
      .insertInto("user_roles")
      .values({ user_id: inserted.id, role_id: role.id, assigned_by: creator.id })
      .execute();
  }

  await createAuditLog({
    userId: creator.id,
    companyId: creator.company_id,
    action: "user.create",
    resourceType: "user",
    resourceId: String(inserted.id),
    details: { email: inserted.email, roles: finalRoles.map((r) => r.name) },
  });

  return getUserResponse({
    ...inserted,
    is_active: toBool(inserted.is_active, true),
    mfa_enabled: toBool(inserted.mfa_enabled, false),
  });
}

export async function updateProfile(
  targetUser: AuthenticatedUser,
  data: { full_name?: string; phone?: string | null; avatar_url?: string | null; bio?: string | null },
  actorUserId?: number
): Promise<UserDto> {
  const db = getDb();
  const updates: {
    full_name?: string;
    phone?: string | null;
    avatar_url?: string | null;
    bio?: string | null;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };

  if (data.full_name !== undefined) updates.full_name = data.full_name;
  if (data.phone !== undefined) updates.phone = data.phone;
  if (data.avatar_url !== undefined) updates.avatar_url = data.avatar_url;
  if (data.bio !== undefined) updates.bio = data.bio;

  const updated = await db
    .updateTable("users")
    .set(updates)
    .where("id", "=", targetUser.id)
    .returningAll()
    .executeTakeFirstOrThrow();

  await createAuditLog({
    userId: actorUserId ?? targetUser.id,
    companyId: targetUser.company_id,
    action: "user.update",
    resourceType: "user",
    resourceId: String(targetUser.id),
    details: { fields: Object.keys(data) },
  });

  return getUserResponse({
    ...updated,
    is_active: toBool(updated.is_active, true),
    mfa_enabled: toBool(updated.mfa_enabled, false),
  });
}

export async function deleteUser(
  targetUser: AuthenticatedUser,
  actor: AuthenticatedUser
): Promise<void> {
  if (targetUser.id === actor.id) {
    throw new HttpError(400, "Cannot delete your own account");
  }
  if (await isUserSuperAdmin(targetUser)) {
    throw new HttpError(403, "Cannot delete SuperAdmin account");
  }

  const db = getDb();
  const dialect = getCurrentDialect();
  await db
    .updateTable("users")
    .set({ is_active: dialect === "sqlite" ? 0 : false, updated_at: new Date().toISOString() })
    .where("id", "=", targetUser.id)
    .execute();

  await createAuditLog({
    userId: actor.id,
    companyId: actor.company_id,
    action: "user.delete",
    resourceType: "user",
    resourceId: String(targetUser.id),
    details: { email: targetUser.email },
  });
}
