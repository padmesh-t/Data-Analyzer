import { Router } from "express";
import { requirePermission, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { getAuditLogs, getAuditStats } from "../services/auditService.js";

const router = Router();

router.get(
  "/logs",
  requirePermission("audit.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "50"), 10) || 50;
    const userId = req.query.user_id ? Number.parseInt(String(req.query.user_id), 10) : undefined;

    res.json(
      await getAuditLogs({
        page,
        perPage,
        userId: Number.isFinite(userId) ? userId : undefined,
        action: req.query.action ? String(req.query.action) : undefined,
        resourceType: req.query.resource_type ? String(req.query.resource_type) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
        startDate: req.query.start_date ? String(req.query.start_date) : undefined,
        endDate: req.query.end_date ? String(req.query.end_date) : undefined,
        sortBy: req.query.sort_by ? String(req.query.sort_by) : "created_at",
        sortOrder: req.query.sort_order === "asc" ? "asc" : "desc",
        companyId: req.user!.company_id,
      })
    );
  })
);

router.get(
  "/stats",
  requirePermission("audit.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    res.json(
      await getAuditStats({
        companyId: req.user!.company_id,
        startDate: req.query.start_date ? String(req.query.start_date) : undefined,
        endDate: req.query.end_date ? String(req.query.end_date) : undefined,
      })
    );
  })
);

router.get(
  "/logs/export",
  requirePermission("audit.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const data = await getAuditLogs({
      page: 1,
      perPage: 1000,
      companyId: req.user!.company_id,
    });
    res.json({
      logs: data.logs,
      total: data.total,
      page: 1,
      per_page: data.total,
    });
  })
);

export default router;
