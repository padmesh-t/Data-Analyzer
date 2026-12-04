import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import {
  authHeaderFor,
  createCompanyAndUser,
  setupTestDb,
} from "./helpers/testApp.js";
import { closeDb } from "../src/db/index.js";

describe("API Authentication Gates", () => {
  let app: Awaited<ReturnType<typeof setupTestDb>>["app"];
  let db: Awaited<ReturnType<typeof setupTestDb>>["db"];

  beforeEach(async () => {
    const ctx = await setupTestDb();
    app = ctx.app;
    db = ctx.db;
  });

  afterEach(async () => {
    await closeDb();
  });

  it("allows public /health without auth and exposes no secrets", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("healthy");
    expect(res.body.services).toEqual({
      database: "connected",
      redis: "connected",
      llm: "ready",
    });
  });

  it("rejects all protected endpoints with 401 when unauthenticated", async () => {
    const protectedEndpoints: Array<[string, string]> = [
      ["get", "/api/v1/users/me"],
      ["get", "/api/v1/users"],
      ["get", "/api/v1/roles"],
      ["get", "/api/v1/permissions"],
      ["get", "/api/v1/audit/logs"],
      ["get", "/api/v1/audit/stats"],
      ["get", "/api/v1/connections"],
      ["post", "/api/v1/connections"],
      ["get", "/api/v1/connections/health/batch"],
      ["get", "/api/v1/queries"],
      ["post", "/api/v1/queries"],
      ["post", "/api/v1/queries/sql"],
      ["get", "/api/v1/queries/suggestions?q=test"],
      ["get", "/api/v1/conversations"],
      ["post", "/api/v1/conversations"],
      ["get", "/api/v1/templates"],
      ["get", "/api/v1/dashboards"],
      ["post", "/api/v1/dashboards/auto-generate"],
      ["get", "/api/v1/activity/overview"],
      ["get", "/api/v1/notifications"],
      ["put", "/api/v1/notifications/read-all"],
    ];

    for (const [method, path] of protectedEndpoints) {
      const res = await (request(app) as unknown as Record<string, (p: string) => request.Test>)[method](path);
      expect(res.status).toBe(401);
    }
  });

  it("rejects deactivated user tokens with 403", async () => {
    const inactive = await createCompanyAndUser(db, {
      email: "inactive@example.test",
      isActive: false,
    });
    const res = await request(app)
      .get("/api/v1/users/me")
      .set(authHeaderFor(inactive.id));
    expect(res.status).toBe(403);
  });
});
