import cors from "cors";
import express from "express";
import { settings } from "./config.js";
import { createMcpRouter } from "./mcpServer.js";
import { globalErrorHandler } from "./middleware/errorHandler.js";
import activityRouter from "./routes/activity.js";
import auditRouter from "./routes/audit.js";
import authRouter from "./routes/auth.js";
import connectionsRouter from "./routes/connections.js";
import conversationsRouter from "./routes/conversations.js";
import dashboardsRouter from "./routes/dashboards.js";
import notificationsRouter from "./routes/notifications.js";
import permissionsRouter from "./routes/permissions.js";
import queriesRouter from "./routes/queries.js";
import rolesRouter from "./routes/roles.js";
import templatesRouter from "./routes/templates.js";
import usersRouter from "./routes/users.js";

export function createApp(): express.Express {
  const app = express();

  app.use(
    cors({
      origin: settings.CORS_ORIGINS,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["*"],
    })
  );

  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true }));

  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.json({
      status: "healthy",
      version: settings.APP_VERSION,
      timestamp: new Date().toISOString(),
      services: {
        database: "connected",
        redis: "connected",
        llm: "ready",
      },
    });
  };

  app.get("/health", healthHandler);
  app.get("/api/v1/health", healthHandler);

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/users", usersRouter);
  app.use("/api/v1/roles", rolesRouter);
  app.use("/api/v1/permissions", permissionsRouter);
  app.use("/api/v1/audit", auditRouter);
  app.use("/api/v1/connections", connectionsRouter);
  app.use("/api/v1/queries", queriesRouter);
  app.use("/api/v1/conversations", conversationsRouter);
  app.use("/api/v1/templates", templatesRouter);
  app.use("/api/v1/dashboards", dashboardsRouter);
  app.use("/api/v1/activity", activityRouter);
  app.use("/api/v1/notifications", notificationsRouter);

  if (settings.MCP_ENABLED) {
    app.use("/mcp", createMcpRouter());
  }

  app.use(globalErrorHandler);

  return app;
}
