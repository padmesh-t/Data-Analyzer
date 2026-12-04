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
import { runSeed } from "../src/seed.js";

describe("Dashboards, Activity, Notifications & Seeding", () => {
  let app: Awaited<ReturnType<typeof setupTestDb>>["app"];
  let db: Awaited<ReturnType<typeof setupTestDb>>["db"];
  let userId: number;
  let connId: number;

  beforeEach(async () => {
    const ctx = await setupTestDb();
    app = ctx.app;
    db = ctx.db;
    const perms = await seedStandardPermissions(db);
    const saRole = await createRoleWithPerms(db, "SuperAdmin", Array.from(perms.values()), true);
    const user = await createCompanyAndUser(db, {
      email: "dash@org.test",
      companyName: "DashOrg",
      roleIds: [saRole.id],
    });
    userId = user.id;

    const conn = await db
      .insertInto("database_connections")
      .values({
        name: "Analytics Warehouse",
        type: "postgresql",
        host: "localhost",
        port: 5432,
        database_name: "warehouse",
        username: "u",
        password: "p",
        created_by: user.id,
        company_id: user.company_id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    connId = conn.id;
  });

  afterEach(async () => {
    await closeDb();
  });

  it("supports dashboard, widget, layout updates, and auto-generate fallback", async () => {
    const created = await request(app)
      .post("/api/v1/dashboards")
      .set(authHeaderFor(userId))
      .send({ title: "Executive Overview", description: "KPIs" });
    expect(created.status).toBe(201);

    const w1 = await request(app)
      .post(`/api/v1/dashboards/${created.body.id}/widgets`)
      .set(authHeaderFor(userId))
      .send({
        widget_type: "bar_chart",
        title: "Revenue",
        position_x: 0,
        position_y: 0,
        width: 6,
        height: 4,
      });
    expect(w1.status).toBe(201);

    const layoutRes = await request(app)
      .put(`/api/v1/dashboards/${created.body.id}/layout`)
      .set(authHeaderFor(userId))
      .send({
        widgets: [{ id: w1.body.id, position_x: 6, position_y: 0, width: 6, height: 5 }],
      });
    expect(layoutRes.status).toBe(200);
    expect(layoutRes.body[0].position_x).toBe(6);

    const autoGen = await request(app)
      .post("/api/v1/dashboards/auto-generate")
      .set(authHeaderFor(userId))
      .send({ database_id: connId, query_text: "Sales overview" });
    expect(autoGen.status).toBe(201);
    expect(autoGen.body.auto_generated).toBe(true);
    expect(autoGen.body.widgets.length).toBeGreaterThanOrEqual(1);
  });

  it("computes company activity overview & runs idempotent seeding", async () => {
    const act = await request(app)
      .get("/api/v1/activity/overview?days=7")
      .set(authHeaderFor(userId));
    expect(act.status).toBe(200);
    expect(act.body.total_databases).toBe(1);
    expect(act.body.token_timeline.length).toBe(8);

    await runSeed();
    const rolesCount = await db.selectFrom("roles").select("id").execute();
    expect(rolesCount.length).toBeGreaterThanOrEqual(4);
  });
});
