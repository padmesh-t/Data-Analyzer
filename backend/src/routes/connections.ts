import { Router } from "express";
import { z } from "zod";
import { requirePermission, userHasPermission, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import {
  checkAllHealth,
  checkHealth,
  createDatabase,
  deleteDatabase,
  formatDatabaseResponse,
  getDatabaseRow,
  getDatabaseSchema,
  getDatabaseTableDetails,
  getDatabaseTables,
  listDatabases,
  syncDatabaseSchema,
  testAdhocConnection,
  testSavedConnection,
  updateDatabase,
} from "../services/connectionService.js";

const router = Router();

const connectionTypeRegex =
  /^(postgresql|mysql|sqlserver|mariadb|mongodb|oracle|snowflake|bigquery|sqlite)$/;

const createConnectionSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().nullable().optional(),
  connection_type: z.string().regex(connectionTypeRegex),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  database_name: z.string().min(1),
  schema_name: z.string().optional().default("public"),
  username: z.string(),
  password: z.string(),
  ssl: z.boolean().optional().default(false),
  pool_size: z.number().int().min(1).max(100).optional().default(10),
  timeout_seconds: z.number().int().min(5).max(300).optional().default(30),
});

const updateConnectionSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  connection_type: z.string().regex(connectionTypeRegex).optional(),
  host: z.string().optional(),
  port: z.number().int().min(1).max(65535).optional(),
  database_name: z.string().optional(),
  schema_name: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  ssl: z.boolean().optional(),
  pool_size: z.number().int().min(1).max(100).optional(),
  timeout_seconds: z.number().int().min(5).max(300).optional(),
  is_active: z.boolean().optional(),
});

router.get(
  "",
  requirePermission("database.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "20"), 10) || 20;
    const isActive =
      req.query.is_active !== undefined
        ? String(req.query.is_active).toLowerCase() === "true"
        : undefined;

    res.json(
      await listDatabases({
        page,
        perPage,
        search: req.query.search ? String(req.query.search) : undefined,
        typeFilter: req.query.type
          ? String(req.query.type)
          : req.query.connection_type
            ? String(req.query.connection_type)
            : undefined,
        isActive,
        userId: req.user!.id,
        companyId: req.user!.company_id,
        includeAll,
      })
    );
  })
);

router.post(
  "",
  requirePermission("database.create"),
  validateBody(createConnectionSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await createDatabase(req.body, req.user!.id, req.user!.company_id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "create",
      resourceType: "database",
      resourceId: String(created.id),
      details: { name: created.name, type: created.connection_type },
    });
    res.status(201).json(created);
  })
);

// Static paths BEFORE /:database_id
router.post(
  "/test",
  requirePermission("database.test"),
  validateBody(createConnectionSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const result = await testAdhocConnection(req.body);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "test",
      resourceType: "database",
      resourceId: null,
      details: { host: req.body.host, success: result.success },
    });
    res.json(result);
  })
);

router.get(
  "/health/batch",
  requirePermission("database.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const includeAll = await userHasPermission(req.user!, "access.manage");
    res.json(
      await checkAllHealth({
        userId: req.user!.id,
        companyId: req.user!.company_id,
        includeAll,
      })
    );
  })
);

router.get(
  "/:database_id",
  requirePermission("database.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const row = await getDatabaseRow(dbId, {
      userId: req.user!.id,
      companyId: req.user!.company_id,
      includeAll,
    });
    res.json(formatDatabaseResponse(row));
  })
);

router.put(
  "/:database_id",
  requirePermission("database.update"),
  validateBody(updateConnectionSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const updated = await updateDatabase(dbId, req.body, {
      userId: req.user!.id,
      companyId: req.user!.company_id,
      includeAll,
    });
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "update",
      resourceType: "database",
      resourceId: String(dbId),
    });
    res.json(updated);
  })
);

router.delete(
  "/:database_id",
  requirePermission("database.delete"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const deleted = await deleteDatabase(dbId, {
      userId: req.user!.id,
      companyId: req.user!.company_id,
      includeAll,
    });
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "delete",
      resourceType: "database",
      resourceId: String(dbId),
      details: {
        name: deleted.name,
        type: deleted.type,
        host: deleted.host,
        port: deleted.port,
        database_name: deleted.database_name,
        username: deleted.username,
      },
    });
    res.json({ message: "Database connection deleted" });
  })
);

router.post(
  "/:database_id/test",
  requirePermission("database.test"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    const result = await testSavedConnection(dbId, {
      userId: req.user!.id,
      companyId: req.user!.company_id,
      includeAll,
    });
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "test",
      resourceType: "database",
      resourceId: String(dbId),
      details: { success: result.success },
    });
    res.json(result);
  })
);

router.get(
  "/:database_id/health",
  requirePermission("database.read"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    res.json(
      await checkHealth(dbId, {
        userId: req.user!.id,
        companyId: req.user!.company_id,
        includeAll,
      })
    );
  })
);

const syncHandler = asyncHandler(async (req: AuthRequest, res) => {
  const dbId = Number.parseInt(req.params.database_id, 10);
  const includeAll = await userHasPermission(req.user!, "access.manage");
  const result = await syncDatabaseSchema(dbId, {
    userId: req.user!.id,
    companyId: req.user!.company_id,
    includeAll,
  });
  await createAuditLog({
    userId: req.user!.id,
    companyId: req.user!.company_id,
    action: "sync",
    resourceType: "database",
    resourceId: String(dbId),
    details: { status: result.status, tables_synced: result.tables_synced },
  });
  res.json(result);
});

router.post("/:database_id/sync", requirePermission("database.sync"), syncHandler);
router.post("/:database_id/refresh-schema", requirePermission("database.sync"), syncHandler);

router.get(
  "/:database_id/schema",
  requirePermission("database.schema"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    try {
      res.json(
        await getDatabaseSchema(dbId, {
          userId: req.user!.id,
          companyId: req.user!.company_id,
          includeAll,
        })
      );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, err instanceof Error ? err.message : "Failed to fetch schema");
    }
  })
);

router.get(
  "/:database_id/tables",
  requirePermission("database.schema"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    try {
      const tables = await getDatabaseTables(dbId, {
        userId: req.user!.id,
        companyId: req.user!.company_id,
        includeAll,
      });
      res.json({ tables });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, err instanceof Error ? err.message : "Failed to fetch tables");
    }
  })
);

router.get(
  "/:database_id/tables/:table_name",
  requirePermission("database.schema"),
  asyncHandler(async (req: AuthRequest, res) => {
    const dbId = Number.parseInt(req.params.database_id, 10);
    const includeAll = await userHasPermission(req.user!, "access.manage");
    try {
      res.json(
        await getDatabaseTableDetails(dbId, req.params.table_name, {
          userId: req.user!.id,
          companyId: req.user!.company_id,
          includeAll,
        })
      );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, err instanceof Error ? err.message : "Failed to fetch table details");
    }
  })
);

export default router;
