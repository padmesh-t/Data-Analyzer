import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db/index.js";
import { requirePermission, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import {
  createRole,
  deleteRole,
  getRoleResponse,
  listRoles,
  updateRole,
} from "../services/roleService.js";
import { toBool } from "../utils/serialize.js";

const router = Router();

const createRoleSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().nullable().optional(),
  permission_ids: z.array(z.number().int()).optional(),
});

const updateRoleSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().nullable().optional(),
  permission_ids: z.array(z.number().int()).optional(),
});

const addPermSchema = z.object({
  permission_id: z.number().int(),
});

router.get(
  "",
  requirePermission("role.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "20"), 10) || 20;
    res.json(await listRoles({ page, perPage, companyId: req.user!.company_id }));
  })
);

router.post(
  "",
  requirePermission("role.create"),
  validateBody(createRoleSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const role = await createRole(req.body, req.user!.id, req.user!.company_id);
    res.status(201).json(role);
  })
);

router.get(
  "/:role_id",
  requirePermission("role.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number.parseInt(req.params.role_id, 10);
    res.json(await getRoleResponse(roleId, req.user!.company_id));
  })
);

router.put(
  "/:role_id",
  requirePermission("role.update"),
  validateBody(updateRoleSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number.parseInt(req.params.role_id, 10);
    res.json(await updateRole(roleId, req.body, req.user!.id, req.user!.company_id));
  })
);

router.delete(
  "/:role_id",
  requirePermission("role.delete"),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number.parseInt(req.params.role_id, 10);
    await deleteRole(roleId, req.user!.id, req.user!.company_id);
    res.json({ message: "Role deleted successfully" });
  })
);

router.post(
  "/:role_id/permissions",
  requirePermission("role.update"),
  validateBody(addPermSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number.parseInt(req.params.role_id, 10);
    const db = getDb();
    const role = await db.selectFrom("roles").selectAll().where("id", "=", roleId).executeTakeFirst();
    if (!role) throw new HttpError(404, "Role not found");
    if (toBool(role.is_system, false)) throw new HttpError(400, "Cannot modify system role");

    const perm = await db
      .selectFrom("permissions")
      .select("id")
      .where("id", "=", req.body.permission_id)
      .executeTakeFirst();
    if (!perm) throw new HttpError(404, "Permission not found");

    const existing = await db
      .selectFrom("role_permissions")
      .select("id")
      .where("role_id", "=", roleId)
      .where("permission_id", "=", perm.id)
      .executeTakeFirst();
    if (!existing) {
      await db.insertInto("role_permissions").values({ role_id: roleId, permission_id: perm.id }).execute();
      await createAuditLog({
        userId: req.user!.id,
        companyId: req.user!.company_id,
        action: "role.add_permission",
        resourceType: "role",
        resourceId: String(roleId),
        details: { permission_id: perm.id },
      });
    }
    res.json({ message: "Permission added to role" });
  })
);

router.delete(
  "/:role_id/permissions/:permission_id",
  requirePermission("role.update"),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number.parseInt(req.params.role_id, 10);
    const permId = Number.parseInt(req.params.permission_id, 10);
    const db = getDb();
    const role = await db.selectFrom("roles").selectAll().where("id", "=", roleId).executeTakeFirst();
    if (!role) throw new HttpError(404, "Role not found");
    if (toBool(role.is_system, false)) throw new HttpError(400, "Cannot modify system role");

    const existing = await db
      .selectFrom("role_permissions")
      .select("id")
      .where("role_id", "=", roleId)
      .where("permission_id", "=", permId)
      .executeTakeFirst();
    if (!existing) throw new HttpError(404, "Permission not assigned to role");

    await db
      .deleteFrom("role_permissions")
      .where("role_id", "=", roleId)
      .where("permission_id", "=", permId)
      .execute();

    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "role.remove_permission",
      resourceType: "role",
      resourceId: String(roleId),
      details: { permission_id: permId },
    });
    res.json({ message: "Permission removed from role" });
  })
);

export default router;
