import { getDb } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import { toIsoString } from "../utils/serialize.js";

function toTemplateResponse(row: {
  id: number;
  title: string;
  description: string | null;
  natural_language: string;
  generated_sql: string | null;
  database_id: number | null;
  created_at: unknown;
  updated_at: unknown;
}) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    natural_language: row.natural_language,
    generated_sql: row.generated_sql,
    database_id: row.database_id,
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

export async function listTemplates(
  userId: number,
  opts: { page?: number; perPage?: number; search?: string } = {}
) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 50));

  const rows = await db
    .selectFrom("query_templates")
    .selectAll()
    .where("user_id", "=", userId)
    .orderBy("updated_at", "desc")
    .execute();

  let filtered = rows;
  if (opts.search) {
    const term = opts.search.toLowerCase();
    filtered = rows.filter(
      (t) =>
        t.title.toLowerCase().includes(term) ||
        t.natural_language.toLowerCase().includes(term)
    );
  }

  const total = filtered.length;
  const offset = (page - 1) * perPage;
  return {
    templates: filtered.slice(offset, offset + perPage).map(toTemplateResponse),
    total,
  };
}

export async function createTemplate(
  data: {
    title: string;
    description?: string | null;
    natural_language: string;
    generated_sql?: string | null;
    database_id?: number | null;
  },
  userId: number,
  companyId?: number | null
) {
  const db = getDb();
  const row = await db
    .insertInto("query_templates")
    .values({
      user_id: userId,
      company_id: companyId ?? null,
      database_id: data.database_id ?? null,
      title: data.title,
      description: data.description ?? null,
      natural_language: data.natural_language,
      generated_sql: data.generated_sql ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return toTemplateResponse(row);
}

export async function getTemplate(templateId: number, userId: number) {
  const db = getDb();
  const row = await db
    .selectFrom("query_templates")
    .selectAll()
    .where("id", "=", templateId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!row) {
    throw new HttpError(404, "Template not found");
  }
  return toTemplateResponse(row);
}

export async function updateTemplate(
  templateId: number,
  data: {
    title?: string;
    description?: string | null;
    natural_language?: string;
    generated_sql?: string | null;
  },
  userId: number
) {
  await getTemplate(templateId, userId);
  const db = getDb();
  const updates: {
    title?: string;
    description?: string | null;
    natural_language?: string;
    generated_sql?: string | null;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };

  if (data.title !== undefined) updates.title = data.title;
  if (data.description !== undefined) updates.description = data.description;
  if (data.natural_language !== undefined) updates.natural_language = data.natural_language;
  if (data.generated_sql !== undefined) updates.generated_sql = data.generated_sql;

  const updated = await db
    .updateTable("query_templates")
    .set(updates)
    .where("id", "=", templateId)
    .where("user_id", "=", userId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return toTemplateResponse(updated);
}

export async function deleteTemplate(templateId: number, userId: number): Promise<void> {
  await getTemplate(templateId, userId);
  const db = getDb();
  await db
    .deleteFrom("query_templates")
    .where("id", "=", templateId)
    .where("user_id", "=", userId)
    .execute();
}
