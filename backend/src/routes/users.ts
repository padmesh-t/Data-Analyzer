import { Router } from "express";
import { z } from "zod";
import { getDb, getCurrentDialect } from "../db/index.js";
import {
  authenticate,
  isUserSuperAdmin,
  requirePermission,
  type AuthRequest,
} from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import { changePassword } from "../services/authService.js";
import { getRoleResponse } from "../services/roleService.js";
import {
  createUser,
  deleteUser,
  getUserById,
  getUserResponse,
  listUsers,
  updateProfile,
} from "../services/userService.js";

const router = Router();

const updateProfileSchema = z.object({
  full_name: z.string().min(1).optional(),
  phone: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8),
});

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().min(1),
  phone: z.string().nullable().optional(),
  role: z.string().optional(),
  role_id: z.number().int().optional(),
  roles: z.array(z.string()).optional(),
  role_ids: z.array(z.number().int()).optional(),
});

const roleAssignSchema = z.object({
  role_id: z.number().int().optional(),
  role: z.string().optional(),
  role_name: z.string().optional(),
});

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    res.json(await getUserResponse(req.user!));
  })
);

router.put(
  "/me",
  authenticate,
  validateBody(updateProfileSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    res.json(await updateProfile(req.user!, req.body, req.user!.id));
  })
);

router.put(
  "/me/password",
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    await changePassword(req.user!, req.body.current_password, req.body.new_password);
    res.json({ message: "Password updated successfully" });
  })
);

router.get(
  "",
  requirePermission("user.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "20"), 10) || 20;
    const isActive =
      req.query.is_active !== undefined
        ? String(req.query.is_active).toLowerCase() === "true"
        : undefined;
    const roleId =
      req.query.role_id !== undefined ? Number.parseInt(String(req.query.role_id), 10) : undefined;

    res.json(
      await listUsers({
        page,
        perPage,
        search: req.query.search ? String(req.query.search) : undefined,
        isActive,
        roleId: Number.isFinite(roleId) ? roleId : undefined,
        sortBy: req.query.sort_by ? String(req.query.sort_by) : "created_at",
        sortOrder: req.query.sort_order === "asc" ? "asc" : "desc",
        companyId: req.user!.company_id,
      })
    );
  })
);

router.post(
  "",
  requirePermission("user.create"),
  validateBody(createUserSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await createUser(req.body, req.user!);
    res.status(201).json(created);
  })
);

router.get(
  "/:user_id",
  requirePermission("user.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    res.json(await getUserResponse(target));
  })
);

router.put(
  "/:user_id",
  requirePermission("user.update"),
  validateBody(updateProfileSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    res.json(await updateProfile(target, req.body, req.user!.id));
  })
);

router.delete(
  "/:user_id",
  requirePermission("user.delete"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    if (req.user!.id === userId) {
      throw new HttpError(400, "Cannot delete your own account");
    }
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    await deleteUser(target, req.user!);
    res.json({ message: "User deleted successfully" });
  })
);

router.post(
  "/:user_id/activate",
  requirePermission("user.update"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    const db = getDb();
    await db
      .updateTable("users")
      .set({ is_active: getCurrentDialect() === "sqlite" ? 1 : true, updated_at: new Date().toISOString() })
      .where("id", "=", userId)
      .execute();
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "user.activate",
      resourceType: "user",
      resourceId: String(userId),
    });
    res.json({ message: "User activated successfully" });
  })
);

router.post(
  "/:user_id/deactivate",
  requirePermission("user.update"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const target = await getUserById(userId);
    if (
      target.id === req.user!.id ||
      target.email.toLowerCase() === req.user!.email.toLowerCase()
    ) {
      throw new HttpError(400, "Cannot deactivate your own account");
    }
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    if (await isUserSuperAdmin(target)) {
      throw new HttpError(403, "Cannot deactivate SuperAdmin account");
    }
    const db = getDb();
    await db
      .updateTable("users")
      .set({ is_active: getCurrentDialect() === "sqlite" ? 0 : false, updated_at: new Date().toISOString() })
      .where("id", "=", userId)
      .execute();
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "user.deactivate",
      resourceType: "user",
      resourceId: String(userId),
    });
    res.json({ message: "User deactivated successfully" });
  })
);

router.get(
  "/:user_id/roles",
  requirePermission("user.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    const db = getDb();
    const urs = await db
      .selectFrom("user_roles")
      .select("role_id")
      .where("user_id", "=", userId)
      .execute();
    const roles = [];
    for (const ur of urs) {
      roles.push(await getRoleResponse(ur.role_id, req.user!.company_id));
    }
    res.json({ roles, total: roles.length });
  })
);

router.put(
  "/:user_id/roles",
  requirePermission("access.manage"),
  validateBody(roleAssignSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    if (userId === req.user!.id) {
      throw new HttpError(400, "Cannot modify your own roles");
    }
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    if (await isUserSuperAdmin(target)) {
      throw new HttpError(403, "Cannot modify SuperAdmin roles");
    }

    const db = getDb();
    let roleRow;
    if (req.body.role_id !== undefined) {
      roleRow = await db.selectFrom("roles").selectAll().where("id", "=", req.body.role_id).executeTakeFirst();
    } else if (req.body.role || req.body.role_name) {
      const rName = req.body.role || req.body.role_name;
      roleRow = await db.selectFrom("roles").selectAll().where("name", "=", rName).executeTakeFirst();
    } else {
      throw new HttpError(400, "role_id or role name is required");
    }

    if (!roleRow) throw new HttpError(404, "Role not found");
    if (roleRow.name === "SuperAdmin") {
      throw new HttpError(403, "Cannot assign SuperAdmin role");
    }

    await db.deleteFrom("user_roles").where("user_id", "=", userId).execute();
    await db
      .insertInto("user_roles")
      .values({ user_id: userId, role_id: roleRow.id, assigned_by: req.user!.id })
      .execute();

    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "user.set_role",
      resourceType: "user",
      resourceId: String(userId),
      details: { role: roleRow.name },
    });
    res.json({ message: "User role updated successfully" });
  })
);

router.post(
  "/:user_id/roles",
  requirePermission("access.manage"),
  validateBody(roleAssignSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    if (userId === req.user!.id) {
      throw new HttpError(400, "Cannot modify your own roles");
    }
    if (req.body.role_id === undefined) {
      throw new HttpError(400, "role_id is required");
    }
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    const db = getDb();
    const roleRow = await db
      .selectFrom("roles")
      .selectAll()
      .where("id", "=", req.body.role_id)
      .executeTakeFirst();
    if (!roleRow) throw new HttpError(404, "Role not found");
    if (roleRow.name === "SuperAdmin") {
      throw new HttpError(403, "Cannot assign SuperAdmin role");
    }
    if ((await isUserSuperAdmin(target)) && !(await isUserSuperAdmin(req.user!))) {
      throw new HttpError(403, "Only SuperAdmin can modify a SuperAdmin user");
    }

    const existing = await db
      .selectFrom("user_roles")
      .select("id")
      .where("user_id", "=", userId)
      .where("role_id", "=", roleRow.id)
      .executeTakeFirst();
    if (existing) {
      throw new HttpError(409, "Role already assigned to user");
    }

    await db
      .insertInto("user_roles")
      .values({ user_id: userId, role_id: roleRow.id, assigned_by: req.user!.id })
      .execute();

    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "user.assign_role",
      resourceType: "user",
      resourceId: String(userId),
      details: { role_id: roleRow.id, role: roleRow.name },
    });
    res.json({ message: "Role assigned to user successfully" });
  })
);

router.delete(
  "/:user_id/roles/:role_id",
  requirePermission("access.manage"),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);
    const roleId = Number.parseInt(req.params.role_id, 10);
    if (userId === req.user!.id) {
      throw new HttpError(400, "Cannot modify your own roles");
    }
    const target = await getUserById(userId);
    if (req.user!.company_id !== null && target.company_id !== req.user!.company_id) {
      throw new HttpError(404, "User not found");
    }
    const db = getDb();
    const roleRow = await db.selectFrom("roles").selectAll().where("id", "=", roleId).executeTakeFirst();
    if (!roleRow) throw new HttpError(404, "Role not found");

    if (roleRow.name === "SuperAdmin" && (await isUserSuperAdmin(target))) {
      throw new HttpError(403, "Cannot remove SuperAdmin role from SuperAdmin");
    }
    if ((await isUserSuperAdmin(target)) && !(await isUserSuperAdmin(req.user!))) {
      throw new HttpError(403, "Cannot modify SuperAdmin roles");
    }

    const assignment = await db
      .selectFrom("user_roles")
      .select("id")
      .where("user_id", "=", userId)
      .where("role_id", "=", roleId)
      .executeTakeFirst();
    if (!assignment) {
      throw new HttpError(404, "Role assignment not found");
    }

    await db
      .deleteFrom("user_roles")
      .where("user_id", "=", userId)
      .where("role_id", "=", roleId)
      .execute();

    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "user.remove_role",
      resourceType: "user",
      resourceId: String(userId),
      details: { role_id: roleId },
    });
    res.json({ message: "Role removed from user successfully" });
  })
);

export default router;
