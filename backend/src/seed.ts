import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, getCurrentDialect, getDb, waitForDbAndInit } from "./db/index.js";
import { getPasswordHash } from "./utils/security.js";

const PERMISSIONS: Array<[string, string, string, string]> = [
  ["database.create", "database", "create", "Create database connections"],
  ["database.read", "database", "read", "Read database connections"],
  ["database.update", "database", "update", "Update database connections"],
  ["database.delete", "database", "delete", "Delete database connections"],
  ["database.test", "database", "test", "Test database connectivity"],
  ["database.sync", "database", "sync", "Synchronize database schema"],
  ["database.schema", "database", "schema", "Inspect database schemas"],
  ["database.connect", "database", "connect", "Connect to external databases"],
  ["query.execute", "query", "execute", "Execute natural language and SQL queries"],
  ["query.read", "query", "read", "Read saved queries and history"],
  ["query.delete", "query", "delete", "Delete saved queries"],
  ["dashboard.create", "dashboard", "create", "Create dashboards"],
  ["dashboard.read", "dashboard", "read", "View dashboards"],
  ["dashboard.update", "dashboard", "update", "Update dashboards and widgets"],
  ["dashboard.delete", "dashboard", "delete", "Delete dashboards"],
  ["user.create", "user", "create", "Create user accounts"],
  ["user.read", "user", "read", "View user accounts"],
  ["user.update", "user", "update", "Update user accounts"],
  ["user.delete", "user", "delete", "Delete user accounts"],
  ["role.create", "role", "create", "Create RBAC roles"],
  ["role.read", "role", "read", "View RBAC roles and permissions"],
  ["role.update", "role", "update", "Update RBAC roles"],
  ["role.delete", "role", "delete", "Delete RBAC roles"],
  ["access.manage", "access", "manage", "Manage role assignments and tenant-wide access"],
  ["import.csv", "import", "csv", "Import CSV data"],
  ["import.history", "import", "history", "View import history"],
  ["export.pdf", "export", "pdf", "Export reports as PDF"],
  ["export.excel", "export", "excel", "Export reports as Excel"],
  ["export.png", "export", "png", "Export charts as PNG"],
  ["audit.read", "audit", "read", "View audit logs and telemetry"],
];

export async function runSeed(): Promise<void> {
  await waitForDbAndInit();
  const db = getDb();
  const dialect = getCurrentDialect();
  const sysTrue = dialect === "sqlite" ? 1 : true;

  // Ensure Default Company exists
  let defaultCompany = await db.selectFrom("companies").selectAll().limit(1).executeTakeFirst();
  if (!defaultCompany) {
    defaultCompany = await db
      .insertInto("companies")
      .values({
        name: "Default Company",
        description: "Primary organization",
        owner_id: 1,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  // Backfill orphaned NULL company_id records
  await db.updateTable("users").set({ company_id: defaultCompany.id }).where("company_id", "is", null).execute();
  await db.updateTable("database_connections").set({ company_id: defaultCompany.id }).where("company_id", "is", null).execute();
  await db.updateTable("dashboards").set({ company_id: defaultCompany.id }).where("company_id", "is", null).execute();
  await db.updateTable("queries").set({ company_id: defaultCompany.id }).where("company_id", "is", null).execute();

  // Seed 30 permissions
  const permIdByName = new Map<string, number>();
  for (const [name, resource, action, description] of PERMISSIONS) {
    let existing = await db.selectFrom("permissions").selectAll().where("name", "=", name).executeTakeFirst();
    if (!existing) {
      existing = await db
        .insertInto("permissions")
        .values({ name, resource, action, description })
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    permIdByName.set(name, existing.id);
  }

  // Seed 4 system roles with additive reconciliation
  const roleDefs: Array<{ name: string; description: string; permNames: string[] }> = [
    {
      name: "SuperAdmin",
      description: "Full unrestricted platform administrator",
      permNames: PERMISSIONS.map((p) => p[0]),
    },
    {
      name: "Admin",
      description: "Organization administrator",
      permNames: PERMISSIONS.map((p) => p[0]).filter(
        (n) => !n.startsWith("role.create") && !n.startsWith("role.delete") && !n.startsWith("role.update")
      ),
    },
    {
      name: "Analyst",
      description: "BI analyst with query and dashboard creation permissions",
      permNames: PERMISSIONS.map((p) => p[0]).filter((n) =>
        ["database.", "query.", "dashboard.", "import.", "export."].some((pfx) => n.startsWith(pfx))
      ),
    },
    {
      name: "Viewer",
      description: "Read-only dashboard and database viewer",
      permNames: ["database.read", "query.read", "dashboard.read"],
    },
  ];

  let superAdminRoleId = 0;
  for (const rDef of roleDefs) {
    let role = await db.selectFrom("roles").selectAll().where("name", "=", rDef.name).executeTakeFirst();
    if (!role) {
      role = await db
        .insertInto("roles")
        .values({ name: rDef.name, description: rDef.description, is_system: sysTrue })
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    if (rDef.name === "SuperAdmin") superAdminRoleId = role.id;

    const granted = await db
      .selectFrom("role_permissions")
      .select("permission_id")
      .where("role_id", "=", role.id)
      .execute();
    const grantedSet = new Set(granted.map((g) => g.permission_id));

    for (const pName of rDef.permNames) {
      const pid = permIdByName.get(pName);
      if (pid && !grantedSet.has(pid)) {
        await db.insertInto("role_permissions").values({ role_id: role.id, permission_id: pid }).execute();
      }
    }
  }

  // Seed initial SuperAdmin user dynamically from environment variables
  const adminEmail =
    process.env.ADMIN_EMAIL || process.env.FIRST_SUPERUSER || "admin@agentic.com";
  const adminName =
    process.env.ADMIN_NAME || process.env.FIRST_SUPERUSER_NAME || "System Admin";
  const existingAdmin = await db
    .selectFrom("users")
    .selectAll()
    .where("email", "=", adminEmail)
    .executeTakeFirst();

  if (!existingAdmin) {
    const adminPassword =
      process.env.ADMIN_PASSWORD ||
      process.env.FIRST_SUPERUSER_PASSWORD ||
      crypto.randomBytes(12).toString("base64url");

    const insertedAdmin = await db
      .insertInto("users")
      .values({
        email: adminEmail,
        password_hash: getPasswordHash(adminPassword),
        full_name: adminName,
        company_id: defaultCompany.id,
        auth_provider: "local",
        is_active: sysTrue,
        mfa_enabled: dialect === "sqlite" ? 0 : false,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    if (!defaultCompany.owner_id) {
      await db
        .updateTable("companies")
        .set({ owner_id: insertedAdmin.id })
        .where("id", "=", defaultCompany.id)
        .execute();
    }

    if (superAdminRoleId) {
      await db
        .insertInto("user_roles")
        .values({ user_id: insertedAdmin.id, role_id: superAdminRoleId })
        .execute();
    }
    console.log(`Seed completed successfully!`);
    console.log(`Initial SuperAdmin initialized for ${adminEmail}`);
  } else {
    console.log("Seed completed successfully! Existing admin preserved.");
  }

  // Reconcile company owners -> SuperAdmin
  if (superAdminRoleId) {
    const companies = await db.selectFrom("companies").selectAll().execute();
    for (const comp of companies) {
      if (!comp.owner_id) continue;
      const ownerRow = await db.selectFrom("users").select("id").where("id", "=", comp.owner_id).executeTakeFirst();
      if (!ownerRow) continue;
      const hasSa = await db
        .selectFrom("user_roles")
        .select("id")
        .where("user_id", "=", comp.owner_id)
        .where("role_id", "=", superAdminRoleId)
        .executeTakeFirst();
      if (!hasSa) {
        await db
          .insertInto("user_roles")
          .values({ user_id: comp.owner_id, role_id: superAdminRoleId })
          .execute();
      }
    }
  }
}

const isDirectExecution = (() => {
  try {
    const thisFile = path.resolve(fileURLToPath(import.meta.url));
    const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
    return thisFile === entry;
  } catch {
    return false;
  }
})();

if (isDirectExecution) {
  runSeed()
    .then(async () => {
      await closeDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Seed error:", err);
      await closeDb();
      process.exit(1);
    });
}
