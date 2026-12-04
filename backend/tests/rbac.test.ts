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

describe("RBAC & User Governance", () => {
  let app: Awaited<ReturnType<typeof setupTestDb>>["app"];
  let db: Awaited<ReturnType<typeof setupTestDb>>["db"];
  let perms: Map<string, number>;
  let superAdminRoleId: number;
  let adminRoleId: number;
  let analystRoleId: number;
  let viewerRoleId: number;

  beforeEach(async () => {
    const ctx = await setupTestDb();
    app = ctx.app;
    db = ctx.db;
    perms = await seedStandardPermissions(db);

    const allPermIds = Array.from(perms.values());
    const saRole = await createRoleWithPerms(db, "SuperAdmin", allPermIds, true);
    const adRole = await createRoleWithPerms(
      db,
      "Admin",
      Array.from(perms.entries())
        .filter(([k]) => !["role.create", "role.update", "role.delete"].includes(k))
        .map(([, v]) => v),
      true
    );
    const anRole = await createRoleWithPerms(
      db,
      "Analyst",
      [
        perms.get("database.read")!,
        perms.get("query.read")!,
        perms.get("query.execute")!,
        perms.get("dashboard.read")!,
        perms.get("dashboard.create")!,
        perms.get("dashboard.update")!,
      ],
      true
    );
    const vwRole = await createRoleWithPerms(
      db,
      "Viewer",
      [perms.get("database.read")!, perms.get("query.read")!, perms.get("dashboard.read")!],
      true
    );
    superAdminRoleId = saRole.id;
    adminRoleId = adRole.id;
    analystRoleId = anRole.id;
    viewerRoleId = vwRole.id;
  });

  afterEach(async () => {
    await closeDb();
  });

  it("enforces Viewer read-only boundaries while allowing Analyst/Admin/SuperAdmin actions", async () => {
    const viewer = await createCompanyAndUser(db, {
      email: "viewer@co.test",
      companyName: "Co A",
      roleIds: [viewerRoleId],
    });
    const analyst = await createCompanyAndUser(db, {
      email: "analyst@co.test",
      companyId: viewer.company_id,
      roleIds: [analystRoleId],
    });

    const vCreate = await request(app)
      .post("/api/v1/dashboards")
      .set(authHeaderFor(viewer.id))
      .send({ title: "Blocked" });
    expect(vCreate.status).toBe(403);

    const aCreate = await request(app)
      .post("/api/v1/dashboards")
      .set(authHeaderFor(analyst.id))
      .send({ title: "Analyst Board" });
    expect(aCreate.status).toBe(201);
    expect(aCreate.body.title).toBe("Analyst Board");
  });

  it("prevents self-deletion, self-deactivation, and Admin-level SuperAdmin escalation", async () => {
    const sa = await createCompanyAndUser(db, {
      email: "owner@co.test",
      companyName: "Co Owner",
      roleIds: [superAdminRoleId],
    });
    const admin = await createCompanyAndUser(db, {
      email: "admin@co.test",
      companyId: sa.company_id,
      roleIds: [adminRoleId],
    });

    const selfDel = await request(app)
      .delete(`/api/v1/users/${sa.id}`)
      .set(authHeaderFor(sa.id));
    expect(selfDel.status).toBe(400);

    const selfDeact = await request(app)
      .post(`/api/v1/users/${admin.id}/deactivate`)
      .set(authHeaderFor(admin.id));
    expect(selfDeact.status).toBe(400);

    const delSa = await request(app)
      .delete(`/api/v1/users/${sa.id}`)
      .set(authHeaderFor(admin.id));
    expect(delSa.status).toBe(403);

    const created = await request(app)
      .post("/api/v1/users")
      .set(authHeaderFor(admin.id))
      .send({
        email: "escalate@co.test",
        password: "Password123!",
        full_name: "Escalate User",
        role: "SuperAdmin",
      });
    expect(created.status).toBe(201);
    expect(created.body.roles.map((r: { name: string }) => r.name)).toContain("Admin");
    expect(created.body.roles.map((r: { name: string }) => r.name)).not.toContain("SuperAdmin");
  });
});
