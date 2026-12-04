import { refreshSettings } from "../../src/config.js";
import { createApp } from "../../src/app.js";
import { createDbFromUrl, setDbInstance } from "../../src/db/index.js";
import { initDatabaseSchema } from "../../src/db/initSchema.js";
import { createAccessToken, getPasswordHash } from "../../src/utils/security.js";

export function applyTestEnv(): void {
  process.env.SECRET_KEY = "test-secret-key-that-is-long-enough-for-testing-0123456789abcdef";
  process.env.ENCRYPTION_KEY = "DY8rzqi2m1_S4zsK6EpTfc7qKiXIlsn4yypAo-61DtM=";
  process.env.MCP_API_KEY = "test-mcp-key";
  process.env.MCP_ENABLED = "true";
  process.env.DATABASE_URL = "sqlite:///:memory:";
  process.env.LLM_USE_MOCK = "true";
  process.env.LLM_PROVIDER = "mock";
  process.env.SMTP_HOST = "";
  process.env.OPENROUTER_API_KEY = "";
  process.env.GROQ_API_KEY = "";
  process.env.GROK_API_KEY = "";
  process.env.XAI_API_KEY = "";
  process.env.LOCAL_PROXY_URL = "";
  process.env.LOCAL_PROXY_API_KEY = "";
  process.env.OPENAI_API_KEY = "";
  refreshSettings(true);
}

export async function setupTestDb() {
  applyTestEnv();
  const { db, dialect } = createDbFromUrl("sqlite:///:memory:");
  setDbInstance(db, dialect);
  await initDatabaseSchema(db, "sqlite");
  return { db, app: createApp() };
}

export async function seedStandardPermissions(db: Awaited<ReturnType<typeof setupTestDb>>["db"]) {
  const names = [
    "database.read", "database.create", "database.update", "database.delete",
    "database.test", "database.sync", "database.schema", "database.connect",
    "query.read", "query.execute", "query.delete",
    "dashboard.read", "dashboard.create", "dashboard.update", "dashboard.delete",
    "access.manage", "audit.read",
    "user.read", "user.create", "user.update", "user.delete",
    "role.read", "role.create", "role.update", "role.delete",
    "import.csv", "import.history", "export.pdf", "export.excel", "export.png",
  ];
  const map = new Map<string, number>();
  for (const name of names) {
    const [resource, action] = name.split(".");
    const row = await db
      .insertInto("permissions")
      .values({ name, resource, action, description: name })
      .returningAll()
      .executeTakeFirstOrThrow();
    map.set(name, row.id);
  }
  return map;
}

export async function createRoleWithPerms(
  db: Awaited<ReturnType<typeof setupTestDb>>["db"],
  name: string,
  permIds: number[],
  isSystem = false
) {
  let role = await db.selectFrom("roles").selectAll().where("name", "=", name).executeTakeFirst();
  if (!role) {
    role = await db
      .insertInto("roles")
      .values({ name, description: name, is_system: isSystem ? 1 : 0 })
      .returningAll()
      .executeTakeFirstOrThrow();
  }
  for (const pid of permIds) {
    const exists = await db
      .selectFrom("role_permissions")
      .select("id")
      .where("role_id", "=", role.id)
      .where("permission_id", "=", pid)
      .executeTakeFirst();
    if (!exists) {
      await db.insertInto("role_permissions").values({ role_id: role.id, permission_id: pid }).execute();
    }
  }
  return role;
}

export async function createCompanyAndUser(
  db: Awaited<ReturnType<typeof setupTestDb>>["db"],
  opts: {
    email: string;
    fullName?: string;
    companyName?: string;
    companyId?: number | null;
    roleIds?: number[];
    isActive?: boolean;
    password?: string;
  }
) {
  let companyId = opts.companyId ?? null;
  if (companyId === null && opts.companyName) {
    const comp = await db
      .insertInto("companies")
      .values({ name: opts.companyName, description: opts.companyName, owner_id: null })
      .returningAll()
      .executeTakeFirstOrThrow();
    companyId = comp.id;
  }

  const user = await db
    .insertInto("users")
    .values({
      email: opts.email,
      password_hash: getPasswordHash(opts.password || "TestPass123!"),
      full_name: opts.fullName || opts.email,
      company_id: companyId,
      auth_provider: "local",
      is_active: opts.isActive === false ? 0 : 1,
      mfa_enabled: 0,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  for (const rid of opts.roleIds ?? []) {
    await db.insertInto("user_roles").values({ user_id: user.id, role_id: rid }).execute();
  }

  return user;
}

export function authHeaderFor(userId: number): { Authorization: string } {
  const token = createAccessToken({ sub: String(userId) });
  return { Authorization: `Bearer ${token}` };
}
