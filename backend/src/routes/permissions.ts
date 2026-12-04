import { Router } from "express";
import { getDb } from "../db/index.js";
import { requirePermission } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import { toIsoString } from "../utils/serialize.js";

const router = Router();

router.get(
  "",
  requirePermission("role.read"),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const perPage = Math.max(1, Math.min(200, Number.parseInt(String(req.query.per_page || "100"), 10) || 100));
    const resource = req.query.resource ? String(req.query.resource) : undefined;

    let q = db.selectFrom("permissions").selectAll();
    if (resource) q = q.where("resource", "=", resource);

    const all = await q.orderBy("id", "asc").execute();
    const offset = (page - 1) * perPage;
    res.json({
      permissions: all.slice(offset, offset + perPage).map((p) => ({
        id: p.id,
        name: p.name,
        resource: p.resource,
        action: p.action,
        description: p.description,
        created_at: toIsoString(p.created_at),
      })),
      total: all.length,
    });
  })
);

router.get(
  "/:permission_id",
  requirePermission("role.read"),
  asyncHandler(async (req, res) => {
    const permId = Number.parseInt(req.params.permission_id, 10);
    const db = getDb();
    const p = await db
      .selectFrom("permissions")
      .selectAll()
      .where("id", "=", permId)
      .executeTakeFirst();
    if (!p) throw new HttpError(404, "Permission not found");

    res.json({
      id: p.id,
      name: p.name,
      resource: p.resource,
      action: p.action,
      description: p.description,
      created_at: toIsoString(p.created_at),
    });
  })
);

export default router;
