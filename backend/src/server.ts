import http from "node:http";
import { WebSocketServer } from "ws";
import { settings } from "./config.js";
import { closeDb, waitForDbAndInit } from "./db/index.js";
import { attachDashboardWebSocket } from "./routes/ws.js";
import { pollManager } from "./services/widgetPoller.js";
import { wsManager } from "./services/wsManager.js";
import { createApp } from "./app.js";

async function startServer(): Promise<void> {
  await waitForDbAndInit();

  const app = createApp();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });

  pollManager.setBroadcastCallback((dashboardId, msg) => {
    wsManager.broadcast(dashboardId, msg);
  });
  attachDashboardWebSocket(wss);

  server.listen(settings.PORT, "0.0.0.0", () => {
    console.log(`Express backend listening on http://0.0.0.0:${settings.PORT}`);
  });

  const shutdown = async () => {
    console.log("Shutting down backend server...");
    wss.close();
    server.close();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
