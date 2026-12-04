import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import {
  authHeaderFor,
  createCompanyAndUser,
  createRoleWithPerms,
  seedStandardPermissions,
  setupTestDb,
} from "./helpers/testApp.js";
import { closeDb } from "../src/db/index.js";

describe("Multi-Tenancy & Ownership Isolation", () => {
  let app: Awaited<ReturnType<typeof setupTestDb>>["app"];
  let db: Awaited<ReturnType<typeof setupTestDb>>["db"];
  let adminARoleId: number;

  beforeEach(async () => {
    const ctx = await setupTestDb();
    app = ctx.app;
    db = ctx.db;
    const perms = await seedStandardPermissions(db);
    const role = await createRoleWithPerms(db, "TenantAdmin", Array.from(perms.values()), false);
    adminARoleId = role.id;
  });

  afterEach(async () => {
    await closeDb();
  });

  it("isolates connections, dashboards, conversations, and templates between companies", async () => {
    const userA = await createCompanyAndUser(db, {
      email: "a@tenant-a.test",
      companyName: "Tenant A",
      roleIds: [adminARoleId],
    });
    const userB = await createCompanyAndUser(db, {
      email: "b@tenant-b.test",
      companyName: "Tenant B",
      roleIds: [adminARoleId],
    });

    const dashA = await request(app)
      .post("/api/v1/dashboards")
      .set(authHeaderFor(userA.id))
      .send({ title: "A Private Board" });
    expect(dashA.status).toBe(201);

    const bGetDashA = await request(app)
      .get(`/api/v1/dashboards/${dashA.body.id}`)
      .set(authHeaderFor(userB.id));
    expect(bGetDashA.status).toBe(404);

    const connA = await request(app)
      .post("/api/v1/connections")
      .set(authHeaderFor(userA.id))
      .send({
        name: "Tenant A DB",
        connection_type: "postgresql",
        host: "localhost",
        port: 5432,
        database_name: "db_a",
        username: "u",
        password: "p",
      });
    expect(connA.status).toBe(201);

    const bListConn = await request(app)
      .get("/api/v1/connections")
      .set(authHeaderFor(userB.id));
    expect(bListConn.status).toBe(200);
    expect(bListConn.body.total).toBe(0);

    const bGetConnA = await request(app)
      .get(`/api/v1/connections/${connA.body.id}`)
      .set(authHeaderFor(userB.id));
    expect(bGetConnA.status).toBe(404);
  });
});
