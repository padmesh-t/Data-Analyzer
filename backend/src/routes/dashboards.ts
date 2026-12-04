import { Router } from "express";
import { z } from "zod";
import { requirePermission, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import {
  addWidget,
  autoGenerateFromQuery,
  createDashboard,
  deleteDashboard,
  deleteWidget,
  getDashboardDetail,
  listDashboards,
  updateDashboard,
  updateLayout,
  updateWidget,
} from "../services/dashboardService.js";

const router = Router();

const createDashboardSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().nullable().optional(),
  is_template: z.boolean().optional().default(false),
});

const updateDashboardSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  is_template: z.boolean().optional(),
  is_public: z.boolean().optional(),
});

const widgetConfigSchema = z.object({
  widget_type: z.string().min(1),
  title: z.string().min(1),
  position_x: z.number().int().optional().default(0),
  position_y: z.number().int().optional().default(0),
  width: z.number().int().optional().default(6),
  height: z.number().int().optional().default(4),
  config: z.record(z.unknown()).optional(),
  query_id: z.number().int().nullable().optional(),
  refresh_interval: z.number().int().optional().default(0),
});

const layoutUpdateSchema = z.object({
  widgets: z.array(
    z.object({
      id: z.number().int(),
      position_x: z.number().int(),
      position_y: z.number().int(),
      width: z.number().int(),
      height: z.number().int(),
    })
  ),
});

const autoGenerateSchema = z.object({
  database_id: z.number().int(),
  query_text: z.string().nullable().optional(),
});

router.get(
  "",
  requirePermission("dashboard.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const skip = Number.parseInt(String(req.query.skip || "0"), 10) || 0;
    const limit = Number.parseInt(String(req.query.limit || "50"), 10) || 50;
    res.json(
      await listDashboards(req.user!.id, {
        skip,
        limit,
        companyId: req.user!.company_id,
      })
    );
  })
);

router.post(
  "/auto-generate",
  requirePermission("dashboard.create"),
  validateBody(autoGenerateSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await autoGenerateFromQuery({
      database_id: req.body.database_id,
      query_text: req.body.query_text,
      userId: req.user!.id,
      companyId: req.user!.company_id,
    });
    res.status(201).json(created);
  })
);

router.post(
  "",
  requirePermission("dashboard.create"),
  validateBody(createDashboardSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await createDashboard(req.body, req.user!.id, req.user!.company_id);
    res.status(201).json(created);
  })
);

router.get(
  "/:dashboard_id",
  requirePermission("dashboard.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    res.json(await getDashboardDetail(dashId, req.user!.id, req.user!.company_id));
  })
);

router.put(
  "/:dashboard_id",
  requirePermission("dashboard.update"),
  validateBody(updateDashboardSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    res.json(await updateDashboard(dashId, req.body, req.user!.id, req.user!.company_id));
  })
);

router.delete(
  "/:dashboard_id",
  requirePermission("dashboard.delete"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    await deleteDashboard(dashId, req.user!.id, req.user!.company_id);
    res.status(204).send();
  })
);

router.post(
  "/:dashboard_id/widgets",
  requirePermission("dashboard.update"),
  validateBody(widgetConfigSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    const widget = await addWidget(dashId, req.body, req.user!.id, req.user!.company_id);
    res.status(201).json(widget);
  })
);

router.put(
  "/:dashboard_id/widgets/:widget_id",
  requirePermission("dashboard.update"),
  validateBody(widgetConfigSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    const widgetId = Number.parseInt(req.params.widget_id, 10);
    res.json(await updateWidget(dashId, widgetId, req.body, req.user!.id, req.user!.company_id));
  })
);

router.delete(
  "/:dashboard_id/widgets/:widget_id",
  requirePermission("dashboard.update"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    const widgetId = Number.parseInt(req.params.widget_id, 10);
    await deleteWidget(dashId, widgetId, req.user!.id, req.user!.company_id);
    res.status(204).send();
  })
);

router.put(
  "/:dashboard_id/layout",
  requirePermission("dashboard.update"),
  validateBody(layoutUpdateSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const dashId = Number.parseInt(req.params.dashboard_id, 10);
    res.json(
      await updateLayout(dashId, req.body.widgets, req.user!.id, req.user!.company_id)
    );
  })
);

export default router;
