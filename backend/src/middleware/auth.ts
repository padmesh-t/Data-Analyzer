import type { Request, Response, NextFunction } from "express";
import { getDb } from "../db/index.js";
import { decodeToken } from "../utils/security.js";
import { toBool } from "../utils/serialize.js";
import { HttpError } from "./errorHandler.js";

export interface AuthenticatedUser {
  id: number;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  company_id: number | null;
  avatar_url: string | null;
  bio: string | null;
  auth_provider: string;
  auth_provider_id: string | null;
  is_active: boolean;
  mfa_enabled: boolean;
  reset_token: string | null;
  reset_token_expires: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export async function getUserByIdRaw(userId: number): Promise<AuthenticatedUser | null> {
  const db = getDb();
  const row = await db
    .selectFrom("users")
    .selectAll()
    .where("id", "=", userId)
    .executeTakeFirst();
  if (!row) return null;
  return {
    ...row,
    is_active: toBool(row.is_active, true),
    mfa_enabled: toBool(row.mfa_enabled, false),
  };
}

export async function userHasPermissionById(userId: number, permissionName: string): Promise<boolean> {
  const db = getDb();
  const roleRows = await db
    .selectFrom("user_roles")
    .select("role_id")
    .where("user_id", "=", userId)
    .execute();
  const roleIds = roleRows.map((r) => r.role_id);
  if (roleIds.length === 0) return false;

  const perm = await db
    .selectFrom("role_permissions")
    .innerJoin("permissions", "permissions.id", "role_permissions.permission_id")
    .select("role_permissions.id")
    .where("role_permissions.role_id", "in", roleIds)
    .where("permissions.name", "=", permissionName)
    .executeTakeFirst();

  return Boolean(perm);
}

export async function userHasPermission(user: AuthenticatedUser, permissionName: string): Promise<boolean> {
  return userHasPermissionById(user.id, permissionName);
}

export async function isUserSuperAdmin(user: AuthenticatedUser): Promise<boolean> {
  const db = getDb();
  if (user.company_id !== null && user.company_id !== undefined) {
    const company = await db
      .selectFrom("companies")
      .select("owner_id")
      .where("id", "=", user.company_id)
      .executeTakeFirst();
    if (company && company.owner_id === user.id) {
      return true;
    }
  }

  const role = await db
    .selectFrom("user_roles")
    .innerJoin("roles", "roles.id", "user_roles.role_id")
    .select("roles.name")
    .where("user_roles.user_id", "=", user.id)
    .where("roles.name", "=", "SuperAdmin")
    .executeTakeFirst();

  return Boolean(role);
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer" || !parts[1]) {
    return null;
  }
  return parts[1];
}

export async function resolveUserFromAccessToken(token: string | null): Promise<AuthenticatedUser> {
  if (!token) {
    throw new HttpError(401, "Not authenticated", { "WWW-Authenticate": "Bearer" });
  }
  const payload = decodeToken(token);
  if (!payload || payload.type !== "access") {
    throw new HttpError(401, "Invalid or expired token", { "WWW-Authenticate": "Bearer" });
  }
  const sub = payload.sub;
  if (!sub) {
    throw new HttpError(401, "Invalid token payload");
  }
  const userId = Number.parseInt(String(sub), 10);
  if (!Number.isFinite(userId)) {
    throw new HttpError(401, "Invalid token payload");
  }
  const user = await getUserByIdRaw(userId);
  if (!user) {
    throw new HttpError(401, "User not found");
  }
  if (!user.is_active) {
    throw new HttpError(403, "User account is deactivated");
  }
  return user;
}

export const authenticate = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = extractBearerToken(req);
    req.user = await resolveUserFromAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
};

export function requirePermission(permissionName: string) {
  return async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      const user = req.user ?? (await resolveUserFromAccessToken(token));
      req.user = user;
      const allowed = await userHasPermission(user, permissionName);
      if (!allowed) {
        throw new HttpError(403, "Insufficient permissions");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAnyPermission(...permissionNames: string[]) {
  return async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      const user = req.user ?? (await resolveUserFromAccessToken(token));
      req.user = user;
      for (const perm of permissionNames) {
        if (await userHasPermission(user, perm)) {
          next();
          return;
        }
      }
      throw new HttpError(403, "Insufficient permissions");
    } catch (err) {
      next(err);
    }
  };
}
