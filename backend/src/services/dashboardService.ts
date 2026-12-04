import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import { userHasPermissionById } from "../middleware/auth.js";
import { friendlyError } from "../utils/errorMessages.js";
import {
  parseJsonValue,
  serializeJsonParam,
  serializeRows,
  toBool,
  toIsoString,
} from "../utils/serialize.js";
import { getConnector, getDatabaseRow } from "./connectionService.js";
import { getDbDialect, llmService } from "./llmService.js";
import { getSchemaContext, validateSqlBeforeExecution } from "./queryService.js";

function normalizeChartType(value?: string | null): string {
  const v = (value || "bar_chart").toLowerCase().trim();
  if (["pie", "pie_chart", "donut"].includes(v)) return "pie_chart";
  if (["line", "line_chart"].includes(v)) return "line_chart";
  if (["area", "area_chart"].includes(v)) return "area_chart";
  if (["table", "data_table"].includes(v)) return "table";
  if (["kpi", "stat", "metric"].includes(v)) return "kpi";
  return "bar_chart";
}

export function getEmptyQueryResponse(connectionType = "postgresql"): string {
  return connectionType.toLowerCase() === "oracle"
    ? "SELECT 1 FROM DUAL WHERE 1=0"
    : "SELECT 1 WHERE 1=0";
}

export function heuristicSql(
  question: string,
  schemaContext: string,
  connectionType = "postgresql"
): string {
  const qLower = question.toLowerCase();
  const tableMatches = Array.from(schemaContext.matchAll(/Table:\s*(\w+)(?:\s*\([^\)]*\))?/gi));
  const tables = tableMatches.map((m) => m[1]);
  if (tables.length === 0) {
    return getEmptyQueryResponse(connectionType);
  }

  let targetTable = tables[0];
  for (const t of tables) {
    if (qLower.includes(t.toLowerCase())) {
      targetTable = t;
      break;
    }
  }

  const limitNum = qLower.includes("top 10") ? 10 : 100;
  const ct = connectionType.toLowerCase();
  if (ct === "oracle") {
    return `SELECT * FROM ${targetTable} FETCH FIRST ${limitNum} ROWS ONLY`;
  }
  if (ct === "sqlserver" || ct === "mssql") {
    return `SELECT TOP ${limitNum} * FROM ${targetTable}`;
  }
  return `SELECT * FROM ${targetTable} LIMIT ${limitNum}`;
}

export function heuristicSchemaPlan(schemaContext: string, queryText?: string | null) {
  const tables: Array<{ name: string; cols: string[] }> = [];
  const blockMatches = Array.from(schemaContext.matchAll(/Table:\s*(\w+)\s*\[([^\]]*)\]/gi));
  for (const m of blockMatches) {
    tables.push({
      name: m[1],
      cols: m[2]
        .split(",")
        .map((c) => c.trim().split(/\s+/)[0])
        .filter(Boolean),
    });
  }

  if (tables.length === 0) {
    for (const m of schemaContext.matchAll(/Table:\s*(\w+)/gi)) {
      tables.push({ name: m[1], cols: [] });
    }
  }

  if (tables.length === 0) {
    return [
      {
        title: "Database Overview",
        chart_type: "table",
        question: queryText || "Show overview records from database",
      },
    ];
  }

  const primary = tables[0].name;
  const cols = tables[0].cols;
  const numCol = cols.find((c) => /(salary|amount|price|total|revenue|sales|qty|quantity|cost|balance|rate|score)/i.test(c));
  const catCol = cols.find((c) => /(department|dept|category|status|role|type|gender|country|city|team)/i.test(c)) || cols[0];

  const specs = [
    {
      title: `${primary} Distribution`,
      chart_type: "pie_chart",
      question: catCol
        ? `Show count breakdown of ${primary} by ${catCol} as a pie chart`
        : `Show distribution of records in ${primary}`,
    },
    {
      title: numCol && catCol ? `${numCol} by ${catCol}` : `${primary} Metrics`,
      chart_type: "bar_chart",
      question:
        numCol && catCol
          ? `Show average and total ${numCol} per ${catCol} in ${primary}`
          : `Compare counts across ${primary}`,
    },
    {
      title: `Top ${primary} Records`,
      chart_type: "bar_chart",
      question: numCol
        ? `Show top 10 ${primary} ordered by ${numCol} descending`
        : `Show summary counts in ${primary}`,
    },
    {
      title: `${primary} Data Sample`,
      chart_type: "table",
      question: `Show top 10 rows from ${primary}`,
    },
  ];

  if (queryText) {
    specs[0].question = `${queryText} — ${specs[0].question}`;
  }
  return specs;
}

export async function planWidgets(
  queryText: string | null | undefined,
  schemaContext: string,
  dbName = ""
) {
  if (!llmService.useMock) {
    const prompt = `Design 4 analytical BI dashboard widgets for database "${dbName}".
User focus: ${queryText || "General whole-database overview"}
Schema:
${schemaContext.slice(0, 3000)}

Return ONLY a JSON array of 4 objects with fields: title, chart_type (pie_chart|bar_chart|table|line_chart), question.`;
    const raw = await llmService.callLlm(
      [{ role: "user", content: prompt }],
      0.2,
      1024
    );
    if (raw) {
      try {
        const cleaned = raw.replace(/```(?:json)?|```/gi, "").trim();
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const specs = parsed.slice(0, 6).map((s) => ({
            title: String(s.title || "Dashboard Widget"),
            chart_type: normalizeChartType(s.chart_type),
            question: String(s.question || queryText || "Overview"),
          }));
          if (specs.length >= 3) {
            const types = new Set(specs.map((s) => s.chart_type));
            if (!types.has("pie_chart")) specs[0].chart_type = "pie_chart";
            if (!types.has("bar_chart")) specs[1].chart_type = "bar_chart";
            if (!types.has("table")) specs[2].chart_type = "table";
          }
          return specs;
        }
      } catch {
        // fallback to heuristic
      }
    }
  }
  return heuristicSchemaPlan(schemaContext, queryText);
}

function formatWidget(w: {
  id: number;
  dashboard_id: number;
  query_id: number | null;
  widget_type: string;
  title: string;
  position_x: number;
  position_y: number;
  width: number;
  height: number;
  config: unknown;
  created_at: unknown;
  updated_at: unknown;
}) {
  return {
    id: w.id,
    dashboard_id: w.dashboard_id,
    query_id: w.query_id,
    widget_type: w.widget_type,
    title: w.title,
    position_x: w.position_x,
    position_y: w.position_y,
    width: w.width,
    height: w.height,
    config: parseJsonValue<Record<string, unknown>>(w.config, {}),
    created_at: toIsoString(w.created_at),
    updated_at: toIsoString(w.updated_at),
  };
}

export async function listDashboards(
  userId: number,
  opts: { skip?: number; limit?: number; companyId?: number | null } = {}
) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const skip = Math.max(0, opts.skip ?? 0);
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));
  const includeAll = await userHasPermissionById(userId, "access.manage");

  let q = db.selectFrom("dashboards").selectAll();
  const pubTrue = dialect === "sqlite" ? 1 : true;
  if (opts.companyId !== undefined && opts.companyId !== null) {
    q = q.where((eb) =>
      eb.or([
        eb("company_id", "=", opts.companyId!),
        eb("is_public", "=", pubTrue),
        ...(includeAll ? [] : [eb.and([eb("company_id", "is", null), eb("user_id", "=", userId)])]),
      ])
    );
  } else if (!includeAll) {
    q = q.where((eb) => eb.or([eb("user_id", "=", userId), eb("is_public", "=", pubTrue)]));
  }

  const all = await q.orderBy("updated_at", "desc").execute();
  const widgets = await db.selectFrom("dashboard_widgets").select(["id", "dashboard_id"]).execute();
  const countMap = new Map<number, number>();
  for (const w of widgets) {
    countMap.set(w.dashboard_id, (countMap.get(w.dashboard_id) ?? 0) + 1);
  }

  const sliced = all.slice(skip, skip + limit);
  return {
    dashboards: sliced.map((d) => ({
      id: d.id,
      title: d.title,
      description: d.description,
      layout_config: parseJsonValue<Record<string, unknown>>(d.layout_config, { columns: 12 }),
      is_template: toBool(d.is_template, false),
      is_public: toBool(d.is_public, false),
      auto_generated: toBool(d.auto_generated, false),
      widget_count: countMap.get(d.id) ?? 0,
      created_at: toIsoString(d.created_at),
      updated_at: toIsoString(d.updated_at),
    })),
    total: all.length,
  };
}

export async function getDashboardDetail(dashboardId: number, userId: number, companyId?: number | null) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const includeAll = await userHasPermissionById(userId, "access.manage");

  let q = db.selectFrom("dashboards").selectAll().where("id", "=", dashboardId);
  const pubTrue = dialect === "sqlite" ? 1 : true;
  if (companyId !== undefined && companyId !== null) {
    q = q.where((eb) =>
      eb.or([
        eb("company_id", "=", companyId),
        eb("is_public", "=", pubTrue),
        ...(includeAll ? [] : [eb.and([eb("company_id", "is", null), eb("user_id", "=", userId)])]),
      ])
    );
  } else if (!includeAll) {
    q = q.where((eb) => eb.or([eb("user_id", "=", userId), eb("is_public", "=", pubTrue)]));
  }

  const dash = await q.executeTakeFirst();
  if (!dash) {
    throw new HttpError(404, "Dashboard not found");
  }

  const widgets = await db
    .selectFrom("dashboard_widgets")
    .selectAll()
    .where("dashboard_id", "=", dash.id)
    .orderBy("position_y", "asc")
    .orderBy("position_x", "asc")
    .execute();

  return {
    id: dash.id,
    title: dash.title,
    description: dash.description,
    layout_config: parseJsonValue<Record<string, unknown>>(dash.layout_config, { columns: 12 }),
    is_template: toBool(dash.is_template, false),
    is_public: toBool(dash.is_public, false),
    auto_generated: toBool(dash.auto_generated, false),
    widgets: widgets.map(formatWidget),
    created_at: toIsoString(dash.created_at),
    updated_at: toIsoString(dash.updated_at),
  };
}

export async function createDashboard(
  data: { title: string; description?: string | null; is_template?: boolean },
  userId: number,
  companyId?: number | null
) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const isTpl = Boolean(data.is_template ?? false);

  const dash = await db
    .insertInto("dashboards")
    .values({
      user_id: userId,
      company_id: companyId ?? null,
      title: data.title,
      description: data.description ?? null,
      layout_config: serializeJsonParam({ columns: 12 }, dialect),
      is_template: dialect === "sqlite" ? (isTpl ? 1 : 0) : isTpl,
      is_public: dialect === "sqlite" ? 0 : false,
      auto_generated: dialect === "sqlite" ? 0 : false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return getDashboardDetail(dash.id, userId, companyId);
}

export async function updateDashboard(
  dashboardId: number,
  data: { title?: string; description?: string | null; is_template?: boolean; is_public?: boolean },
  userId: number,
  companyId?: number | null
) {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  const dialect = getCurrentDialect();

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (data.title !== undefined) updates.title = data.title;
  if (data.description !== undefined) updates.description = data.description;
  if (data.is_template !== undefined) {
    updates.is_template = dialect === "sqlite" ? (data.is_template ? 1 : 0) : data.is_template;
  }
  if (data.is_public !== undefined) {
    updates.is_public = dialect === "sqlite" ? (data.is_public ? 1 : 0) : data.is_public;
  }

  await db.updateTable("dashboards").set(updates).where("id", "=", dashboardId).execute();
  return getDashboardDetail(dashboardId, userId, companyId);
}

export async function deleteDashboard(
  dashboardId: number,
  userId: number,
  companyId?: number | null
): Promise<void> {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  await db.deleteFrom("dashboard_widgets").where("dashboard_id", "=", dashboardId).execute();
  await db.deleteFrom("dashboards").where("id", "=", dashboardId).execute();
}

export async function addWidget(
  dashboardId: number,
  data: {
    widget_type: string;
    title: string;
    position_x?: number;
    position_y?: number;
    width?: number;
    height?: number;
    config?: Record<string, unknown>;
    query_id?: number | null;
    refresh_interval?: number;
  },
  userId: number,
  companyId?: number | null
) {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  const dialect = getCurrentDialect();
  const cfg = { ...(data.config || {}) };
  if (data.refresh_interval && cfg.refresh_interval === undefined) {
    cfg.refresh_interval = data.refresh_interval;
  }

  if (data.query_id && (!cfg.sql || !cfg.database_id)) {
    const qRow = await db
      .selectFrom("queries")
      .select(["generated_sql", "database_id"])
      .where("id", "=", data.query_id)
      .executeTakeFirst();
    if (qRow) {
      cfg.sql = cfg.sql || qRow.generated_sql;
      cfg.database_id = cfg.database_id || qRow.database_id;
    }
  }

  const inserted = await db
    .insertInto("dashboard_widgets")
    .values({
      dashboard_id: dashboardId,
      query_id: data.query_id ?? null,
      widget_type: data.widget_type,
      title: data.title,
      position_x: data.position_x ?? 0,
      position_y: data.position_y ?? 0,
      width: data.width ?? 6,
      height: data.height ?? 4,
      config: serializeJsonParam(cfg, dialect),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  await db
    .updateTable("dashboards")
    .set({ updated_at: new Date().toISOString() })
    .where("id", "=", dashboardId)
    .execute();

  return formatWidget(inserted);
}

export async function updateWidget(
  dashboardId: number,
  widgetId: number,
  data: {
    widget_type?: string;
    title?: string;
    position_x?: number;
    position_y?: number;
    width?: number;
    height?: number;
    config?: Record<string, unknown>;
    query_id?: number | null;
  },
  userId: number,
  companyId?: number | null
) {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  const dialect = getCurrentDialect();

  const existing = await db
    .selectFrom("dashboard_widgets")
    .selectAll()
    .where("id", "=", widgetId)
    .where("dashboard_id", "=", dashboardId)
    .executeTakeFirst();
  if (!existing) {
    throw new HttpError(404, "Widget not found");
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (data.widget_type !== undefined) updates.widget_type = data.widget_type;
  if (data.title !== undefined) updates.title = data.title;
  if (data.position_x !== undefined) updates.position_x = data.position_x;
  if (data.position_y !== undefined) updates.position_y = data.position_y;
  if (data.width !== undefined) updates.width = data.width;
  if (data.height !== undefined) updates.height = data.height;
  if (data.query_id !== undefined) updates.query_id = data.query_id;
  if (data.config !== undefined) updates.config = serializeJsonParam(data.config, dialect);

  const updated = await db
    .updateTable("dashboard_widgets")
    .set(updates)
    .where("id", "=", widgetId)
    .where("dashboard_id", "=", dashboardId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatWidget(updated);
}

export async function deleteWidget(
  dashboardId: number,
  widgetId: number,
  userId: number,
  companyId?: number | null
): Promise<void> {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  const existing = await db
    .selectFrom("dashboard_widgets")
    .select("id")
    .where("id", "=", widgetId)
    .where("dashboard_id", "=", dashboardId)
    .executeTakeFirst();
  if (!existing) {
    throw new HttpError(404, "Widget not found");
  }
  await db
    .deleteFrom("dashboard_widgets")
    .where("id", "=", widgetId)
    .where("dashboard_id", "=", dashboardId)
    .execute();
}

export async function updateLayout(
  dashboardId: number,
  items: Array<{ id: number; position_x: number; position_y: number; width: number; height: number }>,
  userId: number,
  companyId?: number | null
) {
  await getDashboardDetail(dashboardId, userId, companyId);
  const db = getDb();
  const now = new Date().toISOString();

  for (const item of items) {
    await db
      .updateTable("dashboard_widgets")
      .set({
        position_x: item.position_x,
        position_y: item.position_y,
        width: item.width,
        height: item.height,
        updated_at: now,
      })
      .where("id", "=", item.id)
      .where("dashboard_id", "=", dashboardId)
      .execute();
  }

  const widgets = await db
    .selectFrom("dashboard_widgets")
    .selectAll()
    .where("dashboard_id", "=", dashboardId)
    .orderBy("position_y", "asc")
    .orderBy("position_x", "asc")
    .execute();

  return widgets.map(formatWidget);
}

export async function autoGenerateFromQuery(
  params: {
    database_id: number;
    query_text?: string | null;
    userId: number;
    companyId?: number | null;
  }
) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const includeAll = await userHasPermissionById(params.userId, "access.manage");
  const dbConn = await getDatabaseRow(params.database_id, {
    userId: params.userId,
    companyId: params.companyId,
    includeAll,
  });

  const effectiveCompanyId = params.companyId ?? dbConn.company_id ?? null;
  const sqlDialect = getDbDialect(dbConn.type);
  const { schemaContext, allTableCols, schemaMetadata } = await getSchemaContext(dbConn);
  const specs = await planWidgets(params.query_text, schemaContext, dbConn.name);

  let title = `${dbConn.name} Analytics Dashboard`;
  if (params.query_text?.trim()) {
    const cleanQ = params.query_text.trim().slice(0, 60);
    title = cleanQ.charAt(0).toUpperCase() + cleanQ.slice(1);
    if (!title.toLowerCase().includes("analytics")) {
      title = `${title} Analytics`;
    }
  }

  const dash = await db
    .insertInto("dashboards")
    .values({
      user_id: params.userId,
      company_id: effectiveCompanyId,
      title,
      description: params.query_text || `Auto-generated dashboard for ${dbConn.name}`,
      layout_config: serializeJsonParam({ columns: 12 }, dialect),
      is_template: dialect === "sqlite" ? 0 : false,
      is_public: dialect === "sqlite" ? 0 : false,
      auto_generated: dialect === "sqlite" ? 1 : true,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  let col = 0;
  let row = 0;

  for (const spec of specs) {
    let sqlText = "";
    let explanation = "";
    let tokens = 0;

    if (!llmService.useMock) {
      const gen = await llmService.generateSql(spec.question, schemaContext, dbConn.type);
      sqlText = gen.sql;
      explanation = gen.explanation;
      tokens = gen.tokens;
    }

    if (!sqlText || !sqlText.includes(";")) {
      sqlText = heuristicSql(spec.question, schemaContext, dbConn.type);
      explanation = `Heuristic query for ${spec.title}`;
    }

    const check = validateSqlBeforeExecution(sqlText, allTableCols, sqlDialect, [], schemaMetadata);
    if (!check.valid && !check.error?.includes("SECURITY VIOLATION")) {
      const fix = await llmService.fixSql(
        spec.question,
        sqlText,
        check.error || "Invalid SQL",
        schemaContext,
        dbConn.type
      );
      const recheck = validateSqlBeforeExecution(fix.sql, allTableCols, sqlDialect, [], schemaMetadata);
      if (recheck.valid) sqlText = recheck.sql;
    } else if (check.valid) {
      sqlText = check.sql;
    }

    let status = "completed";
    let resultCols: string[] = [];
    let resultRows: unknown[][] = [];
    let errMsg: string | null = null;
    const start = Date.now();

    try {
      const connector = await getConnector(dbConn);
      const execRes = await connector.executeQuery(sqlText);
      if (execRes.error) throw new Error(execRes.error);
      resultCols = execRes.columns || [];
      resultRows = serializeRows((execRes.rows || []).slice(0, 1000));
    } catch (err) {
      status = "failed";
      errMsg = friendlyError(err instanceof Error ? err.message : String(err)).slice(0, 300);
    }

    const qRow = await db
      .insertInto("queries")
      .values({
        user_id: params.userId,
        company_id: effectiveCompanyId,
        database_id: params.database_id,
        natural_language: spec.question,
        generated_sql: sqlText,
        explanation,
        status,
        result_columns: resultCols.length > 0 ? serializeJsonParam(resultCols, dialect) : null,
        result_rows: resultRows.length > 0 ? serializeJsonParam(resultRows, dialect) : null,
        row_count: resultRows.length,
        execution_time_ms: Date.now() - start,
        tokens_used: tokens,
        error_message: errMsg,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await db
      .insertInto("dashboard_widgets")
      .values({
        dashboard_id: dash.id,
        query_id: qRow.id,
        widget_type: spec.chart_type,
        title: spec.title,
        position_x: col * 6,
        position_y: row * 4,
        width: 6,
        height: 4,
        config: serializeJsonParam(
          {
            auto_generated: true,
            natural_language: spec.question,
            database_id: params.database_id,
            sql: sqlText,
          },
          dialect
        ),
      })
      .execute();

    col = 1 - col;
    if (col === 0) row += 1;
  }

  return getDashboardDetail(dash.id, params.userId, effectiveCompanyId);
}
