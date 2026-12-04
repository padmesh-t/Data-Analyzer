import crypto from "node:crypto";
import { settings } from "../config.js";
import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import type { AuthenticatedUser } from "../middleware/auth.js";
import {
  createAccessToken,
  createRefreshToken,
  decodeToken,
  getPasswordHash,
  verifyPassword,
} from "../utils/security.js";
import { toBool } from "../utils/serialize.js";
import { createAuditLog } from "./auditService.js";
import { sendResetEmail } from "./emailService.js";
import { getUserResponse, type UserDto } from "./userService.js";

export interface TokenResponseDto {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserDto;
}

export async function buildTokenResponse(user: AuthenticatedUser): Promise<TokenResponseDto> {
  return {
    access_token: createAccessToken({ sub: String(user.id) }),
    refresh_token: createRefreshToken({ sub: String(user.id) }),
    token_type: "bearer",
    expires_in: settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    user: await getUserResponse(user),
  };
}

export async function registerUser(data: {
  email: string;
  password: string;
  full_name: string;
  phone?: string | null;
  company_name?: string | null;
}): Promise<TokenResponseDto> {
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

  const companyName = data.company_name?.trim() || `${data.full_name}'s Company`;
  const company = await db
    .insertInto("companies")
    .values({
      name: companyName,
      description: `Workspace for ${companyName}`,
      owner_id: null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const insertedUser = await db
    .insertInto("users")
    .values({
      email: data.email,
      password_hash: getPasswordHash(data.password),
      full_name: data.full_name,
      phone: data.phone ?? null,
      company_id: company.id,
      auth_provider: "local",
      is_active: dialect === "sqlite" ? 1 : true,
      mfa_enabled: dialect === "sqlite" ? 0 : false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  await db
    .updateTable("companies")
    .set({ owner_id: insertedUser.id })
    .where("id", "=", company.id)
    .execute();

  let superAdminRole = await db
    .selectFrom("roles")
    .selectAll()
    .where("name", "=", "SuperAdmin")
    .executeTakeFirst();

  if (!superAdminRole) {
    superAdminRole = await db
      .insertInto("roles")
      .values({
        name: "SuperAdmin",
        description: "Full system administrator access",
        is_system: dialect === "sqlite" ? 1 : true,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  const allPermissions = await db.selectFrom("permissions").select("id").execute();
  const existingRps = await db
    .selectFrom("role_permissions")
    .select("permission_id")
    .where("role_id", "=", superAdminRole.id)
    .execute();
  const grantedIds = new Set(existingRps.map((rp) => rp.permission_id));
  for (const perm of allPermissions) {
    if (!grantedIds.has(perm.id)) {
      await db
        .insertInto("role_permissions")
        .values({ role_id: superAdminRole.id, permission_id: perm.id })
        .execute();
    }
  }

  await db
    .insertInto("user_roles")
    .values({
      user_id: insertedUser.id,
      role_id: superAdminRole.id,
      assigned_by: insertedUser.id,
    })
    .execute();

  await createAuditLog({
    userId: insertedUser.id,
    companyId: company.id,
    action: "register",
    resourceType: "auth",
    resourceId: String(insertedUser.id),
    details: { email: insertedUser.email, company_name: companyName },
  });

  const userObj: AuthenticatedUser = {
    ...insertedUser,
    is_active: toBool(insertedUser.is_active, true),
    mfa_enabled: toBool(insertedUser.mfa_enabled, false),
  };
  return buildTokenResponse(userObj);
}

export async function loginUser(data: { email: string; password: string }): Promise<TokenResponseDto> {
  const db = getDb();
  const userRow = await db
    .selectFrom("users")
    .selectAll()
    .where("email", "=", data.email)
    .executeTakeFirst();

  if (!userRow || !verifyPassword(data.password, userRow.password_hash)) {
    if (userRow) {
      await createAuditLog({
        userId: userRow.id,
        companyId: userRow.company_id,
        action: "login",
        resourceType: "auth",
        resourceId: String(userRow.id),
        status: "failure",
        details: { email: data.email, reason: "invalid_password" },
      });
    }
    throw new HttpError(401, "Invalid email or password");
  }

  const active = toBool(userRow.is_active, true);
  if (!active) {
    throw new HttpError(403, "User account is deactivated");
  }

  await createAuditLog({
    userId: userRow.id,
    companyId: userRow.company_id,
    action: "login",
    resourceType: "auth",
    resourceId: String(userRow.id),
    details: { email: userRow.email },
  });

  return buildTokenResponse({
    ...userRow,
    is_active: true,
    mfa_enabled: toBool(userRow.mfa_enabled, false),
  });
}

export async function refreshAuthToken(refreshTokenStr: string): Promise<TokenResponseDto> {
  const payload = decodeToken(refreshTokenStr);
  if (!payload || payload.type !== "refresh" || !payload.sub) {
    throw new HttpError(401, "Invalid or expired refresh token");
  }

  const userId = Number.parseInt(String(payload.sub), 10);
  if (!Number.isFinite(userId)) {
    throw new HttpError(401, "Invalid refresh token");
  }

  const db = getDb();
  const userRow = await db
    .selectFrom("users")
    .selectAll()
    .where("id", "=", userId)
    .executeTakeFirst();

  if (!userRow) {
    throw new HttpError(401, "User not found");
  }
  if (!toBool(userRow.is_active, true)) {
    throw new HttpError(403, "User account is deactivated");
  }

  return buildTokenResponse({
    ...userRow,
    is_active: true,
    mfa_enabled: toBool(userRow.mfa_enabled, false),
  });
}

export async function forgotPassword(email: string): Promise<void> {
  const db = getDb();
  const user = await db
    .selectFrom("users")
    .selectAll()
    .where("email", "=", email)
    .executeTakeFirst();
  if (!user) return;

  const token = crypto.randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .updateTable("users")
    .set({ reset_token: token, reset_token_expires: expires })
    .where("id", "=", user.id)
    .execute();

  await sendResetEmail(user.email, token);
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const db = getDb();
  const user = await db
    .selectFrom("users")
    .selectAll()
    .where("reset_token", "=", token)
    .executeTakeFirst();

  if (!user || !user.reset_token_expires) {
    throw new HttpError(400, "Invalid or expired reset token");
  }

  const expTime = new Date(String(user.reset_token_expires)).getTime();
  if (Number.isNaN(expTime) || Date.now() > expTime) {
    throw new HttpError(400, "Reset token has expired");
  }

  await db
    .updateTable("users")
    .set({
      password_hash: getPasswordHash(newPassword),
      reset_token: null,
      reset_token_expires: null,
      updated_at: new Date().toISOString(),
    })
    .where("id", "=", user.id)
    .execute();

  await createAuditLog({
    userId: user.id,
    companyId: user.company_id,
    action: "reset_password",
    resourceType: "auth",
    resourceId: String(user.id),
    details: { email: user.email },
  });
}

export async function changePassword(
  user: AuthenticatedUser,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!verifyPassword(currentPassword, user.password_hash)) {
    throw new HttpError(400, "Current password is incorrect");
  }

  const db = getDb();
  await db
    .updateTable("users")
    .set({
      password_hash: getPasswordHash(newPassword),
      updated_at: new Date().toISOString(),
    })
    .where("id", "=", user.id)
    .execute();

  await createAuditLog({
    userId: user.id,
    companyId: user.company_id,
    action: "change_password",
    resourceType: "auth",
    resourceId: String(user.id),
    details: { email: user.email },
  });
}
