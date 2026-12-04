import type { WebSocket } from "ws";

export class ConnectionManager {
  private readonly connections = new Map<number, Set<WebSocket>>();

  connect(dashboardId: number, ws: WebSocket): void {
    let set = this.connections.get(dashboardId);
    if (!set) {
      set = new Set<WebSocket>();
      this.connections.set(dashboardId, set);
    }
    set.add(ws);
  }

  disconnect(dashboardId: number, ws: WebSocket): void {
    const set = this.connections.get(dashboardId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      this.connections.delete(dashboardId);
    }
  }

  broadcast(dashboardId: number, message: Record<string, unknown>): void {
    const set = this.connections.get(dashboardId);
    if (!set || set.size === 0) return;

    const payload = JSON.stringify(message);
    const dead: WebSocket[] = [];
    for (const ws of set) {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(payload);
        } catch {
          dead.push(ws);
        }
      } else if (ws.readyState === ws.CLOSED || ws.readyState === ws.CLOSING) {
        dead.push(ws);
      }
    }
    for (const ws of dead) {
      set.delete(ws);
    }
    if (set.size === 0) {
      this.connections.delete(dashboardId);
    }
  }

  hasConnections(dashboardId: number): boolean {
    const set = this.connections.get(dashboardId);
    return Boolean(set && set.size > 0);
  }

  getConnectionCount(dashboardId: number): number {
    return this.connections.get(dashboardId)?.size ?? 0;
  }
}

export const wsManager = new ConnectionManager();
