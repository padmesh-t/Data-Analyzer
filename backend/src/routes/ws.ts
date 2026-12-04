import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { getDb } from "../db/index.js";
import { resolveUserFromAccessToken, userHasPermissionById } from "../middleware/auth.js";
import { pollManager } from "../services/widgetPoller.js";
import { wsManager } from "../services/wsManager.js";
import { parseJsonValue } from "../utils/serialize.js";

async function resolvePollTarget(widget: {
  query_id: number | null;
  config: unknown;
}): Promise<{ databaseId: number | null; sql: string | null; interval: number }> {
  const cfg = parseJsonValue<Record<string, unknown>>(widget.config, {});
  let databaseId = typeof cfg.database_id === "number" ? cfg.database_id : null;
  let sql = typeof cfg.sql === "string" ? cfg.sql : null;
  let interval = Number(cfg.refresh_interval || 0) || 0;

  if ((!sql || !databaseId) && widget.query_id) {
    const db = getDb();
    const q = await db
      .selectFrom("queries")
      .select(["generated_sql", "database_id"])
      .where("id", "=", widget.query_id)
      .executeTakeFirst();
    if (q) {
      sql = sql || q.generated_sql;
      databaseId = databaseId || q.database_id;
    }
  }

  if (interval <= 0 && sql && databaseId) {
    interval = 15;
  }

  return { databaseId, sql, interval };
}

export function attachDashboardWebSocket(wss: WebSocketServer): void {
  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    try {
      const urlObj = new URL(req.url || "/", "http://localhost");
      const match = urlObj.pathname.match(/^\/ws\/dashboards\/(\d+)$/);
      if (!match) {
        ws.close(4003, "Invalid WebSocket path");
        return;
      }
      const dashboardId = Number.parseInt(match[1], 10);
      const token = urlObj.searchParams.get("token");

      let user;
      try {
        user = await resolveUserFromAccessToken(token);
      } catch {
        ws.close(4001, "Unauthorized");
        return;
      }

      const db = getDb();
      const includeAll = await userHasPermissionById(user.id, "access.manage");
      let dashQuery = db.selectFrom("dashboards").selectAll().where("id", "=", dashboardId);
      if (!includeAll) {
        dashQuery = dashQuery.where((eb) =>
          eb.or([
            eb("user_id", "=", user.id),
            ...(user.company_id ? [eb("company_id", "=", user.company_id)] : []),
          ])
        );
      }
      const dash = await dashQuery.executeTakeFirst();
      if (!dash) {
        ws.close(4003, "Dashboard not found");
        return;
      }

      const widgets = await db
        .selectFrom("dashboard_widgets")
        .selectAll()
        .where("dashboard_id", "=", dashboardId)
        .execute();

      wsManager.connect(dashboardId, ws);

      const activePollers: number[] = [];
      for (const w of widgets) {
        const { databaseId, sql, interval } = await resolvePollTarget(w);
        if (interval > 0 && databaseId && sql) {
          pollManager.start(dashboardId, w.id, interval, databaseId, sql);
          activePollers.push(w.id);
        }
      }

      ws.send(
        JSON.stringify({
          type: "connected",
          dashboard_id: dashboardId,
          active_pollers: activePollers,
        })
      );

      ws.on("message", async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; widget_id?: number };
          if (msg.type === "ping") {
            ws.send(JSON.stringify({ type: "pong" }));
          } else if (msg.type === "refresh_all") {
            for (const w of widgets) {
              const { databaseId, sql, interval } = await resolvePollTarget(w);
              if (databaseId && sql) {
                pollManager.stop(dashboardId, w.id);
                pollManager.start(dashboardId, w.id, interval || 15, databaseId, sql);
              }
            }
            ws.send(JSON.stringify({ type: "refresh_all", status: "started" }));
          } else if (msg.type === "refresh_widget" && msg.widget_id) {
            const target = widgets.find((w) => w.id === msg.widget_id);
            let started = false;
            if (target) {
              const { databaseId, sql, interval } = await resolvePollTarget(target);
              if (databaseId && sql) {
                pollManager.stop(dashboardId, target.id);
                pollManager.start(dashboardId, target.id, interval || 15, databaseId, sql);
                started = true;
              }
            }
            ws.send(
              JSON.stringify({
                type: "refresh_widget",
                widget_id: msg.widget_id,
                status: started ? "started" : "skipped",
              })
            );
          }
        } catch {
          ws.send(JSON.stringify({ type: "error", message: "Invalid JSON" }));
        }
      });

      ws.on("close", () => {
        wsManager.disconnect(dashboardId, ws);
        if (!wsManager.hasConnections(dashboardId)) {
          pollManager.stopAll(dashboardId);
        }
      });
    } catch {
      ws.close(1011, "Internal server error");
    }
  });
}
