import { Router } from "express";
import { z } from "zod";
import {
  requireAnyPermission,
  requirePermission,
  userHasPermission,
  type AuthRequest,
} from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import {
  cancelQuery,
  deleteQuery,
  executeNaturalLanguageQuery,
  executeRawSql,
  explainQuery,
  followUpQuery,
  formatQueryRecord,
  getAccessibleQueryRow,
  getQuerySuggestions,
  listQueries,
  optimizeQuery,
  toggleFavoriteQuery,
  visualizeQuery,
} from "../services/queryService.js";

const router = Router();

const nlQuerySchema = z.object({
  database_id: z.number().int(),
  natural_language: z.string().min(1).max(5000),
  conversation_id: z.number().int().nullable().optional(),
  options: z
    .object({
      max_rows: z.number().int().optional(),
      timeout_seconds: z.number().int().optional(),
      include_metadata: z.boolean().optional(),
    })
    .optional(),
});

const rawSqlSchema = z.object({
  database_id: z.number().int(),
  sql: z.string().min(1).max(50000),
  timeout_seconds: z.number().int().min(5).max(300).optional().default(30),
});

const followUpSchema = z.object({
  natural_language: z.string().min(1).max(5000),
});

router.get(
  "",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "20"), 10) || 20;
    const databaseId = req.query.database_id
      ? Number.parseInt(String(req.query.database_id), 10)
      : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;

    res.json(
      await listQueries(req.user!.id, {
        page,
        perPage,
        databaseId: Number.isFinite(databaseId) ? databaseId : undefined,
        status,
        companyId: req.user!.company_id,
      })
    );
  })
);

router.post(
  "",
  requirePermission("query.execute"),
  validateBody(nlQuerySchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const result = await executeNaturalLanguageQuery(req.body, req.user!.id, { includeAll });
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "execute",
      resourceType: "query",
      resourceId: String(result.id),
      status: result.status === "completed" ? "success" : "failure",
      details: { database_id: req.body.database_id },
    });
    res.json(result);
  })
);

// Static routes BEFORE /:query_id
router.get(
  "/suggestions",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const q = String(req.query.q || "").trim();
    if (!q || q.length > 200) {
      throw new HttpError(422, "Query parameter 'q' must be 1 to 200 characters");
    }
    res.json(await getQuerySuggestions(req.user!.id, q));
  })
);

router.post(
  "/sql",
  requirePermission("query.execute"),
  validateBody(rawSqlSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const result = await executeRawSql(req.body, req.user!.id, includeAll);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "execute_sql",
      resourceType: "query",
      resourceId: String(result.id),
      status: result.status === "completed" ? "success" : "failure",
      details: { database_id: req.body.database_id },
    });
    res.json(result);
  })
);

router.get(
  "/:query_id",
  requireAnyPermission("query.read", "dashboard.read", "access.manage"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    const row = await getAccessibleQueryRow(queryId, req.user!.id);
    res.json(formatQueryRecord(row));
  })
);

router.post(
  "/:query_id/cancel",
  requirePermission("query.execute"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    await cancelQuery(queryId, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "cancel",
      resourceType: "query",
      resourceId: String(queryId),
    });
    res.json({ message: "Query cancelled" });
  })
);

router.post(
  "/:query_id/follow-up",
  requirePermission("query.execute"),
  validateBody(followUpSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    const result = await followUpQuery(queryId, req.body.natural_language, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "follow_up",
      resourceType: "query",
      resourceId: String(result.id),
      details: { parent_query_id: queryId },
    });
    res.json(result);
  })
);

router.get(
  "/:query_id/explain",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    res.json(await explainQuery(queryId, req.user!.id));
  })
);

router.post(
  "/:query_id/optimize",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    res.json(await optimizeQuery(queryId, req.user!.id));
  })
);

router.post(
  "/:query_id/visualize",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    res.json(await visualizeQuery(queryId, req.user!.id));
  })
);

router.post(
  "/:query_id/favorite",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    const bookmarked = await toggleFavoriteQuery(queryId, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "favorite",
      resourceType: "query",
      resourceId: String(queryId),
      details: { is_bookmarked: bookmarked },
    });
    res.json({ message: bookmarked ? "Query bookmarked" : "Query removed from bookmarks" });
  })
);

router.delete(
  "/:query_id",
  requirePermission("query.delete"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    await deleteQuery(queryId, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "delete",
      resourceType: "query",
      resourceId: String(queryId),
    });
    res.json({ message: "Query deleted successfully" });
  })
);

router.get(
  "/:query_id/export",
  requirePermission("query.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const queryId = Number.parseInt(req.params.query_id, 10);
    const row = await getAccessibleQueryRow(queryId, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "export",
      resourceType: "query",
      resourceId: String(queryId),
    });
    res.json(formatQueryRecord(row));
  })
);

export default router;
