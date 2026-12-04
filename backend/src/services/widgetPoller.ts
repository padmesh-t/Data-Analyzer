import crypto from "node:crypto";
import { getDb } from "../db/index.js";
import { serializeRows } from "../utils/serialize.js";
import { getConnector, type DatabaseConnectionRow } from "./connectionService.js";

type BroadcastCallback = (dashboardId: number, message: Record<string, unknown>) => void;

const RETRY_INTERVAL_MS = 5000;

export class WidgetPollManager {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly activeFlags = new Map<string, boolean>();
  private readonly hashes = new Map<string, string>();
  private broadcastCb: BroadcastCallback | null = null;

  setBroadcastCallback(cb: BroadcastCallback): void {
    this.broadcastCb = cb;
  }

  private key(dashboardId: number, widgetId: number): string {
    return `${dashboardId}:${widgetId}`;
  }

  isPolling(dashboardId: number, widgetId: number): boolean {
    return this.activeFlags.get(this.key(dashboardId, widgetId)) === true;
  }

  start(
    dashboardId: number,
    widgetId: number,
    intervalSeconds: number,
    databaseId: number,
    sql: string
  ): void {
    const k = this.key(dashboardId, widgetId);
    if (this.activeFlags.get(k)) return;
    this.activeFlags.set(k, true);

    const runPoll = async () => {
      if (!this.activeFlags.get(k)) return;
      try {
        const db = getDb();
        const conn = (await db
          .selectFrom("database_connections")
          .selectAll()
          .where("id", "=", databaseId)
          .executeTakeFirst()) as DatabaseConnectionRow | undefined;

        if (!conn) {
          this.hashes.delete(k);
          this.broadcastCb?.(dashboardId, {
            type: "widget_error",
            widget_id: widgetId,
            error: `Database connection #${databaseId} no longer exists`,
          });
          this.timers.set(k, setTimeout(runPoll, RETRY_INTERVAL_MS));
          return;
        }

        const connector = await getConnector(conn);
        const raw = await connector.executeQuery(sql);
        if (raw.error) throw new Error(raw.error);

        const cols = raw.columns || [];
        const rows = serializeRows((raw.rows || []).slice(0, 1000));
        const results = { columns: cols, rows, row_count: rows.length };
        const hash = crypto.createHash("sha256").update(JSON.stringify(results)).digest("hex");

        if (this.hashes.get(k) !== hash) {
          this.hashes.set(k, hash);
          this.broadcastCb?.(dashboardId, {
            type: "widget_update",
            widget_id: widgetId,
            results,
          });
        }

        if (this.activeFlags.get(k)) {
          this.timers.set(k, setTimeout(runPoll, Math.max(5, intervalSeconds) * 1000));
        }
      } catch {
        this.hashes.delete(k);
        this.broadcastCb?.(dashboardId, {
          type: "widget_error",
          widget_id: widgetId,
          error: "Database unreachable or query failed",
        });
        if (this.activeFlags.get(k)) {
          this.timers.set(k, setTimeout(runPoll, RETRY_INTERVAL_MS));
        }
      }
    };

    // Kick off first poll immediately
    void runPoll();
  }

  stop(dashboardId: number, widgetId: number): void {
    const k = this.key(dashboardId, widgetId);
    this.activeFlags.delete(k);
    const t = this.timers.get(k);
    if (t) clearTimeout(t);
    this.timers.delete(k);
  }

  stopAll(dashboardId: number): void {
    const prefix = `${dashboardId}:`;
    for (const k of Array.from(this.activeFlags.keys())) {
      if (k.startsWith(prefix)) {
        this.activeFlags.delete(k);
        const t = this.timers.get(k);
        if (t) clearTimeout(t);
        this.timers.delete(k);
      }
    }
  }
}

export const pollManager = new WidgetPollManager();
