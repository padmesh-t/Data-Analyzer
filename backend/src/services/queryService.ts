import { settings } from "../config.js";
import { getDb, getCurrentDialect } from "../db/index.js";
import { HttpError } from "../middleware/errorHandler.js";
import { userHasPermissionById } from "../middleware/auth.js";
import type { ForeignKeyInfo, TableSchema } from "../mcp/types.js";
import { friendlyError } from "../utils/errorMessages.js";
import { getCloseMatches } from "../utils/fuzzy.js";
import {
  parseJsonValue,
  serializeJsonParam,
  serializeRows,
  toBool,
  toIsoString,
} from "../utils/serialize.js";
import { getConnector, getDatabaseRow, type DatabaseConnectionRow } from "./connectionService.js";
import { getDbDialect, llmService } from "./llmService.js";
import {
  inspectPromptInjection,
  inspectSqlSafety,
  triggerSecurityIncident,
} from "./securityGuardService.js";

const SENSITIVE_KEYWORDS = [
  "PASSWORD",
  "PASSWD",
  "PASS_HASH",
  "PASSWORD_HASH",
  "PWD",
  "SECRET",
  "SECRET_KEY",
  "API_KEY",
  "PRIVATE_KEY",
  "AUTH_TOKEN",
  "ACCESS_TOKEN",
  "REFRESH_TOKEN",
  "SESSION_TOKEN",
  "CLIENT_SECRET",
  "CVV",
  "PIN_CODE",
  "CREDIT_CARD",
  "CARD_NUMBER",
  "SSN",
];

export function isSensitiveColumn(colName: string): boolean {
  if (!colName) return false;
  const up = colName.toUpperCase();
  return SENSITIVE_KEYWORDS.some((k) => up.includes(k));
}

export function maskSensitiveData(columns: string[], rows: unknown[][]): unknown[][] {
  if (!columns.length || !rows.length) return rows;
  const sensitiveIndices = new Set<number>();
  columns.forEach((c, idx) => {
    if (isSensitiveColumn(c)) sensitiveIndices.add(idx);
  });
  if (sensitiveIndices.size === 0) return rows;
  return rows.map((row) =>
    row.map((val, idx) =>
      sensitiveIndices.has(idx) && val !== null && val !== undefined
        ? "[PROTECTED_CREDENTIAL]"
        : val
    )
  );
}

export interface SchemaMetadata {
  activeTables: Record<string, TableSchema>;
  allTableCols: Record<string, Set<string>>;
  categoricalMap: Record<string, Array<{ table: string; column: string; value: string }>>;
  numericCols: Array<[string, string]>;
  foreignKeys: Array<[string, string, string, string]>;
}

const STOP_WORDS = new Set([
  "paid",
  "active",
  "inactive",
  "booked",
  "completed",
  "in progress",
  "true",
  "false",
  "none",
  "null",
]);

export async function getSchemaContext(dbConn: DatabaseConnectionRow): Promise<{
  schemaContext: string;
  allTableCols: Record<string, Set<string>>;
  schemaMetadata: SchemaMetadata;
}> {
  try {
    const connector = await getConnector(dbConn);
    const schema = await connector.getSchema();
    const lines = [
      `DATABASE TYPE: ${dbConn.type.toUpperCase()} (${dbConn.name})`,
      `SCHEMA / OWNER: ${dbConn.schema_name || "Default"}`,
      "",
      "AVAILABLE TABLES & STRUCTURE:",
    ];

    const allTableCols: Record<string, Set<string>> = {};
    const relatedTables = new Set<string>();
    const categoricalMap: SchemaMetadata["categoricalMap"] = {};
    const numericCols: Array<[string, string]> = [];

    const sortedTables = [...schema.tables].sort((a, b) => {
      const aActive = (a.row_count ?? 0) > 0 ? 0 : 1;
      const bActive = (b.row_count ?? 0) > 0 ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.name.localeCompare(b.name);
    });

    const emptyTableNames: string[] = [];

    for (const table of sortedTables) {
      const tName = table.name.toUpperCase();
      allTableCols[tName] = new Set<string>();

      for (const c of table.columns) {
        const cName = c.name.toUpperCase();
        allTableCols[tName].add(cName);
        const sensitive = isSensitiveColumn(c.name);
        if (c.sample_values && !sensitive) {
          for (const sv of c.sample_values) {
            const svStr = String(sv).trim();
            if (svStr.length >= 2 && !STOP_WORDS.has(svStr.toLowerCase())) {
              const key = svStr.toLowerCase();
              categoricalMap[key] = categoricalMap[key] || [];
              categoricalMap[key].push({ table: tName, column: cName, value: svStr });
            }
          }
        }
        const dtUp = c.data_type.toUpperCase();
        if (["NUMBER", "INT", "FLOAT", "DECIMAL", "NUMERIC"].some((nt) => dtUp.includes(nt))) {
          numericCols.push([tName, cName]);
        }
      }

      if (table.row_count === 0 && (!table.foreign_keys || table.foreign_keys.length === 0)) {
        emptyTableNames.push(table.name);
        continue;
      }

      const colLines: string[] = [];
      for (const c of table.columns) {
        const tags: string[] = [];
        const sensitive = isSensitiveColumn(c.name);
        if (sensitive) tags.push("[PROTECTED_SENSITIVE_CREDENTIAL - NEVER QUERY]");
        if (c.is_primary_key) tags.push("[PRIMARY KEY]");
        if (c.is_foreign_key) tags.push("[FOREIGN KEY]");
        if (c.sample_values && !sensitive) {
          tags.push(`[Sample Values: ${JSON.stringify(c.sample_values.slice(0, 8))}]`);
        }
        const tagStr = tags.length > 0 ? ` ${tags.join(" ")}` : "";
        colLines.push(`  - ${c.name} (${c.data_type}${tagStr})`);
      }

      const rowCountStr = table.row_count !== null && table.row_count !== undefined ? ` (Rows: ${table.row_count})` : "";
      lines.push(`Table: ${table.name}${rowCountStr}`);
      lines.push(...colLines);
      lines.push("");
    }

    if (emptyTableNames.length > 0) {
      lines.push(`EMPTY TABLES (0 ROWS): ${emptyTableNames.sort().join(", ")}`);
      lines.push("");
    }

    const verifiedRelationships: string[] = [];
    const fkTuples: Array<[string, string, string, string]> = [];
    const rawFks: ForeignKeyInfo[] = schema.foreign_keys || [];
    for (const fk of rawFks) {
      if (fk.table_name && fk.referenced_table) {
        const t1 = fk.table_name.toUpperCase();
        const t2 = fk.referenced_table.toUpperCase();
        const c1 = fk.column_name.toUpperCase();
        const c2 = fk.referenced_column.toUpperCase();
        relatedTables.add(t1);
        relatedTables.add(t2);
        fkTuples.push([t1, c1, t2, c2]);
        verifiedRelationships.push(`- ${t1}.${c1} relates to ${t2}.${c2}`);
      }
    }

    if (verifiedRelationships.length === 0) {
      for (const [tUpper, tCols] of Object.entries(allTableCols)) {
        for (const cUpper of tCols) {
          if (cUpper.endsWith("_ID") || cUpper.endsWith("_CODE")) {
            for (const [targetT, targetCols] of Object.entries(allTableCols)) {
              if (targetT !== tUpper && targetCols.has(cUpper)) {
                relatedTables.add(tUpper);
                relatedTables.add(targetT);
                fkTuples.push([tUpper, cUpper, targetT, cUpper]);
                verifiedRelationships.push(`- ${tUpper}.${cUpper} relates to ${targetT}.${cUpper}`);
              }
            }
          }
        }
      }
    }

    if (verifiedRelationships.length > 0) {
      lines.push("VERIFIED DATABASE RELATIONSHIPS (FOREIGN KEYS):");
      lines.push(...Array.from(new Set(verifiedRelationships)).sort());
      lines.push("");
    }

    const independentTables = Object.keys(allTableCols).filter((t) => !relatedTables.has(t));
    if (independentTables.length > 0) {
      lines.push("INDEPENDENT / COMPANY-WIDE TABLES (NO DIRECT FOREIGN KEYS):");
      lines.push(`- Tables: ${independentTables.sort().join(", ")}`);
      lines.push(
        "- CRITICAL JOIN SAFETY RULE: These tables have NO foreign keys to other tables. Never join an independent table directly to other tables using JOIN or comma-separated FROM; compute each in a separate CTE (WITH clause) and combine cleanly."
      );
      lines.push("");
    }

    const activeTables: Record<string, TableSchema> = {};
    for (const t of sortedTables) {
      if ((t.row_count ?? 0) > 0) activeTables[t.name.toUpperCase()] = t;
    }
    if (Object.keys(activeTables).length === 0) {
      for (const t of sortedTables) activeTables[t.name.toUpperCase()] = t;
    }

    return {
      schemaContext: lines.join("\n"),
      allTableCols,
      schemaMetadata: {
        activeTables,
        allTableCols,
        categoricalMap,
        numericCols,
        foreignKeys: fkTuples,
      },
    };
  } catch {
    return {
      schemaContext: `Database Type: ${dbConn.type}. Schema unavailable.`,
      allTableCols: {},
      schemaMetadata: {
        activeTables: {},
        allTableCols: {},
        categoricalMap: {},
        numericCols: [],
        foreignKeys: [],
      },
    };
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  dish: ["menu_items", "menu", "item", "items", "food"],
  dishes: ["menu_items", "menu", "item", "items", "food"],
  food: ["menu_items", "menu", "item", "items"],
  meal: ["menu_items", "menu", "item", "items"],
  meals: ["menu_items", "menu", "item", "items"],
  drink: ["menu_items", "menu", "item", "items"],
  drinks: ["menu_items", "menu", "item", "items"],
  beverage: ["menu_items", "menu", "item", "items"],
  selling: ["sales", "sold", "orders", "order_items", "bills", "order", "quantity"],
  seller: ["sales", "sold", "orders", "order_items", "bills", "order"],
  sold: ["sales", "orders", "order_items", "bills", "order", "quantity"],
  sales: ["bills", "orders", "order_items", "subtotal", "total_amount", "revenue", "amount"],
  revenue: ["bills", "subtotal", "total_amount", "amount", "sales"],
  staff: ["users", "waiter", "cashier", "cook", "employees"],
  waiter: ["users", "orders", "waiter_id"],
  cashier: ["users", "bills", "cashier_id"],
  customer: ["users", "customers", "clients", "orders"],
  client: ["users", "customers", "clients"],
};

export function analyzeIntentAndResolve(
  naturalLanguage: string,
  schemaMetadata: SchemaMetadata,
  dialect: string
): {
  status: "VALID" | "AMBIGUOUS" | "UNRELATED";
  message: string;
  matchedEntities: Array<{ table: string; column: string; value: string }>;
  guidance: string;
} {
  const qLower = naturalLanguage.toLowerCase();
  const { activeTables, numericCols, categoricalMap, foreignKeys, allTableCols } = schemaMetadata;

  const isSchemaQuestion =
    /\b(table|tables|schema|schemas|database|structure|columns)\b/.test(qLower) &&
    /\b(what|which|show|list|available|exist|all|describe|tell|display)\b/.test(qLower) &&
    !/\b(count|sum|average|avg|highest|lowest|calculate|spent|salary|revenue|price|cost)\b/.test(qLower);

  const concreteRankTerms = [
    "best selling", "best seller", "best-selling", "top selling", "top seller",
    "top-selling", "most sold", "most selling", "highest selling", "most ordered",
    "most popular", "bestseller", "bestsellers", "top dish", "top dishes",
    "top food", "top item", "top items", "top product", "top products",
    "top customer", "top customers", "top waiter", "top table", "top performer",
    "top 3", "top 5", "top 10", "best 3", "best 5", "best 10",
  ];
  const isConcreteRanking = concreteRankTerms.some((k) => qLower.includes(k));
  const ambiguousKeywords = ["best", "greatest", "top performer", "most successful", "worst", "lowest performer"];
  const hasAmbiguity =
    !isConcreteRanking &&
    ambiguousKeywords.some((k) => new RegExp(`\\b${escapeRegExp(k)}\\b`, "i").test(qLower));

  const metricSynonyms = [
    "salary", "revenue", "profit", "budget", "spent", "spending", "score", "headcount",
    "cost", "margin", "amount", "price", "sales", "sold", "selling", "quantity", "qty",
    "order", "orders", "ordered", "count", "units", "total", "volume", "dish", "dishes",
    "food", "item", "items", "product", "products", "popular", "popularity", "rate", "rating",
  ];
  const metricsMentioned = numericCols.filter(
    ([, c]) =>
      qLower.includes(c.toLowerCase()) ||
      qLower.includes(c.toLowerCase().replace(/_/g, " ")) ||
      metricSynonyms.some((syn) => qLower.includes(syn))
  );

  if (hasAmbiguity && metricsMentioned.length === 0) {
    const suggs = numericCols.slice(0, 6).map(([t, c]) => `- \`${t}.${c}\``);
    return {
      status: "AMBIGUOUS",
      message:
        "### 🎯 Direct Answer\nThe question is ambiguous because subjective terms like 'best' or 'greatest' require a specific metric.\n\n### 💡 Suggested Metrics\nPlease specify which metric you would like to evaluate, such as:\n" +
        suggs.join("\n"),
      matchedEntities: [],
      guidance: "",
    };
  }

  const matchedEntities: Array<{ table: string; column: string; value: string }> = [];
  for (const [valLower, entries] of Object.entries(categoricalMap)) {
    const pat = new RegExp(`\\b${escapeRegExp(valLower)}\\b`, "i");
    if (pat.test(qLower)) {
      matchedEntities.push(...entries);
    }
  }

  if (!isSchemaQuestion && Object.keys(allTableCols).length > 0) {
    const allTableNames = new Set([...Object.keys(allTableCols), ...Object.keys(activeTables)]);
    const allTableWords = new Set<string>();
    for (const t of allTableNames) {
      allTableWords.add(t.toLowerCase());
      allTableWords.add(t.toLowerCase().replace(/s$/, ""));
      for (const w of t.toLowerCase().split("_")) allTableWords.add(w);
    }
    const allColWords = new Set<string>();
    for (const cols of Object.values(allTableCols)) {
      for (const c of cols) {
        allColWords.add(c.toLowerCase());
        for (const w of c.toLowerCase().split("_")) allColWords.add(w);
      }
    }

    const qWords = new Set((qLower.match(/\b[a-z]{3,}\b/g) || []).map((w) => w.toLowerCase()));
    const relevantMatches = new Set<string>();
    for (const w of qWords) {
      if (allTableWords.has(w) || allColWords.has(w)) relevantMatches.add(w);
      if (
        DOMAIN_SYNONYMS[w]?.some((target) => allTableWords.has(target) || allColWords.has(target))
      ) {
        relevantMatches.add(w);
      }
    }
    for (const m of matchedEntities) relevantMatches.add(m.value.toLowerCase());

    if (relevantMatches.size === 0) {
      const topicKeys = Object.keys(activeTables).length > 0 ? Object.keys(activeTables) : Object.keys(allTableCols);
      const topics = topicKeys
        .slice(0, 8)
        .map((t) => `- ${t.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())}`);
      return {
        status: "UNRELATED",
        message:
          "### 🎯 Direct Answer\nThis question cannot be answered from the connected database. The database does not contain information to answer this question.\n\n### 💡 Available Topics\nBased on your database schema, you can query data related to:\n" +
          topics.join("\n"),
        matchedEntities: [],
        guidance: "",
      };
    }
  }

  const guidance: string[] = [];

  if (isSchemaQuestion) {
    if (dialect === "MySQL") {
      guidance.push("- SCHEMA INTROSPECTION QUERY: Use SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE();");
    } else if (dialect === "PostgreSQL") {
      guidance.push("- SCHEMA INTROSPECTION QUERY: Use SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';");
    } else if (dialect === "Oracle SQL") {
      guidance.push("- SCHEMA INTROSPECTION QUERY: Use SELECT table_name FROM user_tables;");
    } else if (dialect === "SQLite") {
      guidance.push("- SCHEMA INTROSPECTION QUERY: Use SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';");
    } else {
      guidance.push("- SCHEMA INTROSPECTION QUERY: Use SELECT table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE';");
    }
  }

  if (matchedEntities.length > 0) {
    guidance.push("DYNAMIC ENTITY RESOLUTION:");
    for (const m of matchedEntities) {
      guidance.push(`- Entity '${m.value}' was discovered in table ${m.table}, column ${m.column}.`);
      for (const [t1, c1, t2, c2] of foreignKeys) {
        if (t1 === m.table) guidance.push(`  Relationship: ${t1}.${c1} relates to ${t2}.${c2}`);
        else if (t2 === m.table) guidance.push(`  Relationship: ${t2}.${c2} relates to ${t1}.${c1}`);
      }
      guidance.push(`  CRITICAL: If querying other tables, JOIN ${m.table} on the foreign key and filter WHERE ${m.table}.${m.column} = '${m.value}'.`);
    }
  }

  const qWords = new Set(qLower.match(/\b[a-z]{3,}\b/g) || []);
  const activeCols =
    Object.keys(activeTables).length > 0
      ? Object.fromEntries(
          Object.entries(allTableCols).filter(([t]) => Boolean(activeTables[t]))
        )
      : allTableCols;

  const relTables: Array<[string, string[]]> = [];
  for (const [tbl, cols] of Object.entries(activeCols)) {
    const matchedCols = Array.from(cols).filter((c) =>
      Array.from(qWords).some((w) => w.length >= 3 && c.toLowerCase().includes(w))
    );
    if (matchedCols.length > 0) relTables.push([tbl, matchedCols]);
  }
  if (relTables.length > 0) {
    guidance.push("RELEVANT ACTIVE TABLES & COLUMNS:");
    relTables
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 5)
      .forEach(([tbl, cols]) => {
        guidance.push(`- Table ${tbl}: verified columns ${cols.sort().join(", ")}`);
      });
  }

  const isGroupBreakdown =
    /\b(each|every|all|per|across|breakdown|group by|for all)\b/i.test(qLower) ||
    qLower.includes(" by ") ||
    qLower.includes("of each") ||
    qLower.includes("in each") ||
    qLower.includes("for each");

  if (isGroupBreakdown) {
    guidance.push(
      "- GROUP BREAKDOWN AGGREGATION RULE: Use GROUP BY on the grouping dimension and return records for ALL distinct groups. NEVER use LIMIT 1, TOP 1, or FETCH FIRST 1 ROWS."
    );
  } else if (/\b(highest|lowest|most|least|top|best|bottom)\b/i.test(qLower) && !qLower.includes("summary")) {
    const limitMatch = qLower.match(/\b(?:top|best|first)\s+(\d+)\b/i);
    const limN = limitMatch ? limitMatch[1] : "1";
    if (dialect === "Oracle SQL") {
      guidance.push(`- RANKING RULE: ORDER BY metric DESC NULLS LAST (or ASC NULLS LAST) and append 'FETCH FIRST ${limN} ROWS ONLY'.`);
    } else if (["PostgreSQL", "MySQL", "SQLite"].includes(dialect)) {
      guidance.push(`- RANKING RULE: ORDER BY metric and append 'LIMIT ${limN}'.`);
    } else if (dialect === "T-SQL" || dialect === "SQL Server") {
      guidance.push(`- RANKING RULE: Use 'SELECT TOP ${limN}' with ORDER BY metric.`);
    }
  }

  return {
    status: "VALID",
    message: "",
    matchedEntities,
    guidance: guidance.join("\n"),
  };
}

export const SQL_FUNCTIONS = new Set([
  "SUM", "AVG", "COUNT", "MIN", "MAX", "ROUND", "NVL", "NVL2", "COALESCE", "NULLIF",
  "MEDIAN", "STDDEV", "VARIANCE", "LISTAGG", "GROUP_CONCAT", "STRING_AGG", "CORR",
  "ROW_NUMBER", "RANK", "DENSE_RANK", "PERCENT_RANK", "CUME_DIST", "NTILE",
  "LAG", "LEAD", "FIRST_VALUE", "LAST_VALUE", "NTH_VALUE", "RATIO_TO_REPORT",
  "TO_CHAR", "TO_DATE", "TO_NUMBER", "TO_TIMESTAMP", "CAST", "CONVERT", "EXTRACT",
  "TRUNC", "DATE_TRUNC", "SYSDATE", "SYSTIMESTAMP", "CURRENT_DATE", "CURRENT_TIMESTAMP",
  "NOW", "ADD_MONTHS", "MONTHS_BETWEEN", "NEXT_DAY", "LAST_DAY", "YEAR", "MONTH", "DAY", "QUARTER",
  "UPPER", "LOWER", "INITCAP", "TRIM", "LTRIM", "RTRIM", "SUBSTR", "SUBSTRING",
  "LENGTH", "INSTR", "REPLACE", "REGEXP_REPLACE", "REGEXP_SUBSTR", "REGEXP_LIKE",
  "LPAD", "RPAD", "CONCAT", "CONCAT_WS", "CHR", "ASCII", "TRANSLATE",
  "ABS", "CEIL", "CEILING", "FLOOR", "MOD", "POWER", "SQRT", "EXP", "LN", "LOG",
  "SIGN", "GREATEST", "LEAST", "DECODE", "BIN_TO_NUM",
  "JSON_VALUE", "JSON_QUERY", "JSON_ARRAY", "JSON_OBJECT", "XMLAGG", "XMLELEMENT",
]);

export const SQL_KEYWORDS = new Set([
  "SELECT", "FROM", "WHERE", "JOIN", "ON", "LEFT", "RIGHT", "INNER", "OUTER", "FULL",
  "CROSS", "NATURAL", "GROUP", "BY", "ORDER", "HAVING", "FETCH", "FIRST", "NEXT", "ROWS",
  "ROW", "ONLY", "WITH", "AS", "AND", "OR", "NOT", "NULL", "NULLS", "LAST", "IS",
  "CASE", "WHEN", "THEN", "ELSE", "END", "DESC", "ASC", "DUAL", "LIMIT", "OFFSET", "LIKE",
  "ILIKE", "IN", "EXISTS", "BETWEEN", "UNION", "INTERSECT", "MINUS", "EXCEPT", "ALL",
  "DISTINCT", "SHOW", "DESCRIBE", "TABLES", "COLUMNS", "DATABASE", "TABLE",
  "SCHEMA", "OVER", "PARTITION", "RANGE", "UNBOUNDED", "PRECEDING", "FOLLOWING", "CURRENT",
  "FILTER", "LATERAL", "USING", "SET", "VALUES", "INSERT", "UPDATE", "DELETE", "TRUNCATE",
  "DROP", "CREATE", "ALTER", "GRANT", "REVOKE", "TRUE", "FALSE", "TOP", "PERCENT", "TIES",
  "SIBLINGS", "PRIOR", "CONNECT", "START", "WINDOW",
]);

export const SYSTEM_CATALOG_TABLES = new Set([
  "DUAL", "INFORMATION_SCHEMA", "TABLES", "COLUMNS", "VIEWS", "SCHEMATA",
  "KEY_COLUMN_USAGE", "TABLE_CONSTRAINTS", "STATISTICS", "ROUTINES", "PARAMETERS",
  "REFERENTIAL_CONSTRAINTS", "PG_CATALOG", "PG_TABLES", "PG_CLASS", "PG_NAMESPACE",
  "PG_ATTRIBUTE", "PG_TYPE", "PG_DATABASE", "PG_INDEX", "PG_STAT_USER_TABLES", "PG_VIEWS",
  "USER_TABLES", "ALL_TABLES", "DBA_TABLES", "USER_TAB_COLUMNS", "ALL_TAB_COLUMNS",
  "DBA_TAB_COLUMNS", "USER_CONSTRAINTS", "ALL_CONSTRAINTS", "USER_CONS_COLUMNS",
  "ALL_CONS_COLUMNS", "USER_VIEWS", "ALL_VIEWS", "USER_OBJECTS", "ALL_OBJECTS",
  "V$VERSION", "V$SESSION", "SQLITE_MASTER", "SQLITE_SCHEMA", "SQLITE_TEMP_MASTER",
  "SQLITE_TEMP_SCHEMA", "SQLITE_SEQUENCE", "SYS", "SYSOBJECTS", "SYSCOLUMNS", "SYSTABLES", "SYSTEM",
]);

export function findBestColumnMatch(
  colName: string,
  validCols: Iterable<string>,
  tableName = ""
): string | null {
  const colUpper = colName.toUpperCase();
  const validUpper = Array.from(validCols).map((c) => c.toUpperCase());
  if (validUpper.includes(colUpper)) return colUpper;

  let core = colUpper;
  if (tableName) {
    const tPrefix = `${tableName.replace(/S$/i, "").toUpperCase()}_`;
    if (core.startsWith(tPrefix)) core = core.slice(tPrefix.length);
  }
  for (const pfx of ["TOTAL_", "AVG_", "SUM_", "MAX_", "MIN_", "COUNT_", "IS_", "HAS_"]) {
    if (core.startsWith(pfx)) core = core.slice(pfx.length);
  }
  if (validUpper.includes(core)) return core;

  for (const vc of validUpper) {
    if (vc.includes(core) || core.includes(vc)) return vc;
  }

  const close1 = getCloseMatches(core, validUpper, 1, 0.5);
  if (close1.length > 0) return close1[0];
  const close2 = getCloseMatches(colUpper, validUpper, 1, 0.5);
  return close2[0] || null;
}

export function validateSqlBeforeExecution(
  sql: string,
  tableCols: Record<string, Set<string>>,
  dialect: string,
  matchedEntities: Array<{ table: string; column: string; value: string }> = [],
  schemaMetadata?: SchemaMetadata
): { valid: boolean; sql: string; error: string | null } {
  if (!sql || !sql.trim()) {
    return { valid: false, sql: "", error: "SQL query is empty." };
  }

  let sanitized = `${sql.trim().replace(/;+$/, "")};`;
  const safety = inspectSqlSafety(sanitized);
  if (!safety.safe) {
    return { valid: false, sql: sanitized, error: `SECURITY VIOLATION BLOCKED: ${safety.reason}` };
  }

  if (/^\s*(SHOW\s+|DESCRIBE\s+|DESC\s+)/i.test(sanitized)) {
    return { valid: true, sql: sanitized, error: null };
  }

  if (dialect === "Oracle SQL") {
    sanitized = sanitized
      .replace(/\b(FROM|JOIN)\s+([a-zA-Z0-9_]+)\s+AS\s+([a-zA-Z0-9_]+)\b/gi, "$1 $2 $3")
      .replace(/\)\s*AS\s+([a-zA-Z0-9_]+)\b/gi, ") $1")
      .replace(/\bLIMIT\s+(\d+)\s*;?$/i, "FETCH FIRST $1 ROWS ONLY;")
      .replace(/\bFETCH\s+FIRST\s+(\d+)\s+ROW\s+ONLY/gi, "FETCH FIRST $1 ROWS ONLY")
      .replace(/\bDESC\b(?!\s+NULLS)/gi, "DESC NULLS LAST");
  }

  for (const m of matchedEntities) {
    const tbl = m.table.toUpperCase();
    if (!sanitized.toUpperCase().includes(tbl)) {
      return {
        valid: false,
        sql: sanitized,
        error: `The query is missing table '${tbl}'. The user question references '${m.value}' which belongs to table '${tbl}.${m.column}'. Please JOIN table '${tbl}' and filter WHERE ${tbl}.${m.column} = '${m.value}'.`,
      };
    }
  }

  if (Object.keys(tableCols).length > 0) {
    const cteNames = new Set<string>();
    for (const m of sanitized.matchAll(/(?:\bWITH\s+|,)\s*([a-zA-Z0-9_]+)\s+AS\s*\(/gi)) {
      cteNames.add(m[1].toUpperCase());
    }

    const cteExposedCols: Record<string, Set<string>> = {};
    for (const m of sanitized.matchAll(/([a-zA-Z0-9_]+)\s+AS\s*\(\s*SELECT\b([\s\S]*?)\bFROM\b/gi)) {
      const cNameUp = m[1].toUpperCase();
      const exposed = new Set<string>();
      for (const a of m[2].matchAll(/\bAS\s+([a-zA-Z0-9_]+)\b/gi)) exposed.add(a[1].toUpperCase());
      for (const rc of m[2].matchAll(/\b(?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)\b/g)) {
        const up = rc[1].toUpperCase();
        if (!SQL_KEYWORDS.has(up) && !SQL_FUNCTIONS.has(up) && !/^\d+$/.test(up)) {
          exposed.add(up);
        }
      }
      cteExposedCols[cNameUp] = exposed;
    }

    const aliasToTable: Record<string, string> = {};
    const aliasToCte: Record<string, string> = {};
    const tablesInQuery: string[] = [];
    const activeSchemaTables = Object.keys(tableCols)
      .filter((t) => !cteNames.has(t))
      .sort();

    for (const m of sanitized.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z0-9_.]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_]+))?/gi)) {
      const tRaw = m[1].trim().replace(/;+$/, "");
      const alias = m[2]?.toUpperCase();
      const tUp = tRaw.toUpperCase();
      const parts = tUp.split(".");

      if (cteNames.has(tUp) || cteExposedCols[tUp]) {
        if (alias && !["ON", "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "CROSS", "SELECT", "SET"].includes(alias)) {
          cteNames.add(alias);
          aliasToCte[alias] = tUp;
        }
        aliasToCte[tUp] = tUp;
        continue;
      }

      if (
        parts.some((p) => SYSTEM_CATALOG_TABLES.has(p)) ||
        SYSTEM_CATALOG_TABLES.has(tUp) ||
        ["DUAL", "SELECT", "LATERAL"].includes(tUp)
      ) {
        if (alias && !["ON", "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "CROSS", "SELECT", "SET"].includes(alias)) {
          aliasToTable[alias] = tUp;
        }
        aliasToTable[tUp] = tUp;
        continue;
      }

      let matchedSchemaTbl: string | null = null;
      for (const sTbl of Object.keys(tableCols)) {
        if (sTbl.toUpperCase() === tUp || (parts.length > 1 && sTbl.toUpperCase() === parts[parts.length - 1])) {
          matchedSchemaTbl = sTbl.toUpperCase();
          break;
        }
      }

      if (!matchedSchemaTbl) {
        const colFoundIn = Object.entries(tableCols)
          .filter(([, cSet]) => cSet.has(tUp) || (parts.length > 1 && cSet.has(parts[parts.length - 1])))
          .map(([tbl]) => tbl);
        if (colFoundIn.length > 0) {
          return {
            valid: false,
            sql: sanitized,
            error: `Table '${tRaw}' does not exist in schema. '${tRaw}' is actually a column in table '${colFoundIn[0]}'. Available valid tables are: ${activeSchemaTables.join(", ")}.`,
          };
        }
        return {
          valid: false,
          sql: sanitized,
          error: `Table '${tRaw}' does not exist in the connected database schema. Available tables are: ${activeSchemaTables.join(", ")}.`,
        };
      }

      tablesInQuery.push(matchedSchemaTbl);
      if (alias && !["ON", "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "CROSS"].includes(alias)) {
        aliasToTable[alias] = matchedSchemaTbl;
      }
      aliasToTable[matchedSchemaTbl] = matchedSchemaTbl;
    }

    for (const m of sanitized.matchAll(/\b([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\s*=\s*([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b/g)) {
      for (const [aCurr, cCurr] of [[m[1], m[2]], [m[3], m[4]]]) {
        const aUp = aCurr.toUpperCase();
        const cUp = cCurr.toUpperCase();
        if (aliasToTable[aUp] && tableCols[aliasToTable[aUp]]) {
          const tTarget = aliasToTable[aUp];
          if (!tableCols[tTarget].has(cUp)) {
            return {
              valid: false,
              sql: sanitized,
              error: `Invalid JOIN condition: Column '${cCurr}' does not exist in table '${tTarget}'. Available columns in '${tTarget}' are: ${Array.from(tableCols[tTarget]).sort().join(", ")}.`,
            };
          }
        }
      }
    }

    for (const m of sanitized.matchAll(/\b([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b/g)) {
      const aliasUp = m[1].toUpperCase();
      const col = m[2];
      const colUp = col.toUpperCase();
      if (aliasToTable[aliasUp]) {
        const targetTbl = aliasToTable[aliasUp];
        if (
          SYSTEM_CATALOG_TABLES.has(targetTbl) ||
          targetTbl.split(".").some((p) => SYSTEM_CATALOG_TABLES.has(p))
        ) {
          continue;
        }
        if (tableCols[targetTbl] && !tableCols[targetTbl].has(colUp)) {
          const best = findBestColumnMatch(col, tableCols[targetTbl], targetTbl);
          const hint = best ? ` Did you mean '${best}' in '${targetTbl}'?` : "";
          return {
            valid: false,
            sql: sanitized,
            error: `Column '${col}' does not exist in table '${targetTbl}'.${hint} Available columns in '${targetTbl}' are: ${Array.from(tableCols[targetTbl]).sort().join(", ")}.`,
          };
        }
      } else if (aliasToCte[aliasUp]) {
        const targetCte = aliasToCte[aliasUp];
        const exposed = cteExposedCols[targetCte];
        if (exposed && exposed.size > 0 && !exposed.has(colUp)) {
          return {
            valid: false,
            sql: sanitized,
            error: `CTE Column Reference Error: Column '${col}' is not exposed by CTE '${targetCte}'.`,
          };
        }
      }
    }

    if (schemaMetadata?.foreignKeys) {
      const parentToChildren: Record<string, Set<string>> = {};
      for (const [childTbl, , parentTbl] of schemaMetadata.foreignKeys) {
        const pUp = parentTbl.toUpperCase();
        parentToChildren[pUp] = parentToChildren[pUp] || new Set<string>();
        parentToChildren[pUp].add(childTbl.toUpperCase());
      }
      for (const [parentTbl, childSet] of Object.entries(parentToChildren)) {
        const joinedChildren = tablesInQuery.filter((t) => childSet.has(t));
        if (
          joinedChildren.length >= 2 &&
          cteNames.size === 0 &&
          /\b(SUM|COUNT|AVG)\s*\(/i.test(sanitized)
        ) {
          return {
            valid: false,
            sql: sanitized,
            error: `Row Multiplication Error: Directly joining multiple one-to-many child tables (${joinedChildren.join(", ")}) to ${parentTbl} before aggregation multiplies row counts. Pre-aggregate each child table in a CTE first.`,
          };
        }
      }
    }
  }

  return { valid: true, sql: sanitized, error: null };
}

function normalizeVisSuggestions(
  raw: Array<{ type: string; title?: string; config?: Record<string, unknown> }>
) {
  const allowed = new Set([
    "bar_chart",
    "line_chart",
    "pie_chart",
    "table",
    "kpi",
    "scatter_plot",
    "area_chart",
    "heatmap",
    "histogram",
  ]);
  const mapping: Record<string, string> = {
    bar: "bar_chart",
    line: "line_chart",
    pie: "pie_chart",
    area: "area_chart",
    scatter: "scatter_plot",
  };
  return raw.map((item) => {
    const tLow = String(item.type || "table").toLowerCase();
    const mapped = mapping[tLow] || tLow;
    return {
      type: allowed.has(mapped) ? mapped : "table",
      title: item.title,
      config: item.config || {},
    };
  });
}

export function formatQueryRecord(
  q: {
    id: number;
    status: string;
    natural_language: string;
    generated_sql: string | null;
    explanation: string | null;
    result_columns: unknown;
    result_rows: unknown;
    row_count: number;
    execution_time_ms: number | null;
    tokens_used: number | null;
    conversation_id: number | null;
    parent_query_id: number | null;
    error_message: string | null;
    created_at: unknown;
  },
  isSecurityViolation = false,
  securityAlert: Record<string, unknown> | null = null
) {
  const cols = parseJsonValue<string[] | null>(q.result_columns, null);
  const rawRows = parseJsonValue<unknown[][] | null>(q.result_rows, null);
  let results: {
    columns: string[];
    rows: unknown[][];
    row_count: number;
    execution_time_ms?: number | null;
  } | undefined;

  let suggestedVisualizations: Array<{ type: string; title?: string; config?: Record<string, unknown> }> | undefined;

  if (cols && rawRows) {
    const safeRows = maskSensitiveData(cols, rawRows);
    results = {
      columns: cols,
      rows: safeRows,
      row_count: q.row_count || safeRows.length,
      execution_time_ms: q.execution_time_ms,
    };
    suggestedVisualizations = normalizeVisSuggestions(
      llmService.suggestVisualizations(cols, safeRows, q.natural_language)
    );
  }

  return {
    id: q.id,
    status: q.status,
    natural_language: q.natural_language,
    generated_sql: q.generated_sql,
    explanation: q.explanation,
    results,
    suggested_visualizations: suggestedVisualizations,
    tokens_used: q.tokens_used,
    conversation_id: q.conversation_id,
    parent_query_id: q.parent_query_id,
    error_message: q.error_message,
    is_security_violation: isSecurityViolation,
    ...(securityAlert ? { security_alert: securityAlert } : {}),
    created_at: toIsoString(q.created_at),
  };
}

export async function executeNaturalLanguageQuery(
  data: {
    database_id: number;
    natural_language: string;
    conversation_id?: number | null;
  },
  userId: number,
  options: { includeAll?: boolean; useMcpTools?: boolean } = {}
) {
  const db = getDb();
  const dialectType = getCurrentDialect();
  const includeAll = options.includeAll ?? (await userHasPermissionById(userId, "access.manage"));

  const user = await db
    .selectFrom("users")
    .select(["id", "company_id"])
    .where("id", "=", userId)
    .executeTakeFirst();
  const companyId = user?.company_id ?? null;

  const dbConn = await getDatabaseRow(data.database_id, {
    userId,
    companyId,
    includeAll,
  });

  // 1. Prompt Injection / Exfiltration Security Guard
  const nlSafety = inspectPromptInjection(data.natural_language);
  if (!nlSafety.safe) {
    const alert = await triggerSecurityIncident({
      userId,
      companyId: companyId ?? dbConn.company_id,
      naturalLanguage: data.natural_language,
      attemptedSql: null,
      violationType: nlSafety.violationType!,
      reason: nlSafety.reason!,
      source: "Analytics Workspace (NLP Prompt)",
    });

    const blockedRow = await db
      .insertInto("queries")
      .values({
        user_id: userId,
        company_id: companyId ?? dbConn.company_id,
        database_id: data.database_id,
        natural_language: data.natural_language,
        status: "failed",
        error_message: `SECURITY VIOLATION BLOCKED: ${nlSafety.reason}`,
        conversation_id: data.conversation_id ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatQueryRecord(blockedRow, true, alert);
  }

  // 2. Schema context & intent analysis
  const sqlDialect = getDbDialect(dbConn.type);
  const { schemaContext, allTableCols, schemaMetadata } = await getSchemaContext(dbConn);
  const intent = analyzeIntentAndResolve(data.natural_language, schemaMetadata, sqlDialect);

  if (intent.status === "UNRELATED" || intent.status === "AMBIGUOUS") {
    const qRow = await db
      .insertInto("queries")
      .values({
        user_id: userId,
        company_id: companyId ?? dbConn.company_id,
        database_id: data.database_id,
        natural_language: data.natural_language,
        generated_sql: null,
        explanation: intent.message,
        status: "completed",
        tokens_used: 10,
        conversation_id: data.conversation_id ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatQueryRecord(qRow);
  }

  let promptNl = data.natural_language;
  if (intent.guidance) {
    promptNl = `${data.natural_language}\n\nSYSTEM CONTEXT & MANDATORY SQL GUIDELINES:\n${intent.guidance}`;
  }

  // 3. LLM SQL Generation
  let { sql, explanation, tokens } = await llmService.generateSql(
    promptNl,
    schemaContext,
    dbConn.type
  );
  if (!sql) {
    sql =
      sqlDialect === "Oracle SQL" ? "SELECT 1 FROM DUAL WHERE 1=0;" : "SELECT 1 WHERE 1=0;";
  }

  // 4. Pre-execution validation + repair loop (max 3 iterations)
  for (let i = 0; i < 3; i++) {
    const check = validateSqlBeforeExecution(
      sql,
      allTableCols,
      sqlDialect,
      intent.matchedEntities,
      schemaMetadata
    );
    if (check.valid) {
      sql = check.sql;
      break;
    }
    if (check.error?.includes("SECURITY VIOLATION BLOCKED")) break;
    const fix = await llmService.fixSql(
      promptNl,
      sql,
      check.error || "Invalid SQL",
      schemaContext,
      dbConn.type
    );
    sql = fix.sql;
    explanation = fix.explanation;
    tokens += fix.tokens;
  }

  const record = await db
    .insertInto("queries")
    .values({
      user_id: userId,
      company_id: companyId ?? dbConn.company_id,
      database_id: data.database_id,
      natural_language: data.natural_language,
      generated_sql: sql,
      explanation,
      status: "executing",
      tokens_used: tokens,
      conversation_id: data.conversation_id ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  // 5. Execution & auto-repair retry loop
  const maxRetries = 3;
  let lastSecurityAlert: Record<string, unknown> | null = null;
  let isSecurityViolation = false;
  let finalCols: string[] | null = null;
  let finalRows: unknown[][] | null = null;
  let execTimeMs = 0;
  let finalStatus = "completed";
  let finalError: string | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const preCheck = validateSqlBeforeExecution(
      sql,
      allTableCols,
      sqlDialect,
      intent.matchedEntities,
      schemaMetadata
    );
    if (!preCheck.valid) {
      if (preCheck.error?.includes("SECURITY VIOLATION BLOCKED")) {
        const sqlSec = inspectSqlSafety(sql);
        lastSecurityAlert = await triggerSecurityIncident({
          userId,
          companyId: companyId ?? dbConn.company_id,
          naturalLanguage: data.natural_language,
          attemptedSql: sql,
          violationType: sqlSec.violationType || "SQL_POLICY_VIOLATION",
          reason: sqlSec.reason || preCheck.error,
          source: "Analytics Workspace (Generated SQL)",
        });
        isSecurityViolation = true;
        finalStatus = "failed";
        finalError = preCheck.error;
        break;
      }
      if (attempt < maxRetries) {
        const fix = await llmService.fixSql(
          promptNl,
          sql,
          preCheck.error || "Validation error",
          schemaContext,
          dbConn.type
        );
        sql = fix.sql;
        tokens += fix.tokens;
        continue;
      }
      finalStatus = "failed";
      finalError = preCheck.error;
      break;
    }

    sql = preCheck.sql;
    try {
      const start = Date.now();
      const connector = await getConnector(dbConn);
      const execRes = await connector.executeQuery(sql);
      execTimeMs = Date.now() - start;

      if (execRes.error) {
        throw new Error(execRes.error);
      }

      const cols = execRes.columns || [];
      const rows = serializeRows((execRes.rows || []).slice(0, 1000));
      finalCols = cols;
      finalRows = rows;
      finalStatus = "completed";
      finalError = null;
      break;
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      if (attempt < maxRetries) {
        const fix = await llmService.fixSql(promptNl, sql, rawErr, schemaContext, dbConn.type);
        if (fix.sql.startsWith("ERROR:")) {
          finalStatus = "failed";
          finalError = friendlyError(rawErr);
          break;
        }
        sql = fix.sql;
        tokens += fix.tokens;
        continue;
      }
      finalStatus = "failed";
      finalError = friendlyError(rawErr);
    }
  }

  if (finalStatus === "completed" && finalCols && finalRows) {
    explanation = await llmService.synthesizeDataSummary(
      data.natural_language,
      sql,
      finalCols,
      finalRows
    );
  }

  const updated = await db
    .updateTable("queries")
    .set({
      generated_sql: sql,
      explanation,
      status: finalStatus,
      result_columns: finalCols ? serializeJsonParam(finalCols, dialectType) : null,
      result_rows: finalRows ? serializeJsonParam(finalRows, dialectType) : null,
      row_count: finalRows ? finalRows.length : 0,
      execution_time_ms: execTimeMs || null,
      tokens_used: tokens,
      error_message: finalError,
      updated_at: new Date().toISOString(),
    })
    .where("id", "=", record.id)
    .returningAll()
    .executeTakeFirstOrThrow();

  return formatQueryRecord(updated, isSecurityViolation, lastSecurityAlert);
}

export async function executeRawSql(
  data: { database_id: number; sql: string; timeout_seconds?: number },
  userId: number,
  includeAll = false
) {
  const db = getDb();
  const dialectType = getCurrentDialect();
  const user = await db
    .selectFrom("users")
    .select(["id", "company_id"])
    .where("id", "=", userId)
    .executeTakeFirst();
  const companyId = user?.company_id ?? null;

  const dbConn = await getDatabaseRow(data.database_id, {
    userId,
    companyId,
    includeAll,
  });

  const sqlSafety = inspectSqlSafety(data.sql);
  if (!sqlSafety.safe) {
    const alert = await triggerSecurityIncident({
      userId,
      companyId: companyId ?? dbConn.company_id,
      naturalLanguage: "Direct Raw SQL Execution",
      attemptedSql: data.sql,
      violationType: sqlSafety.violationType!,
      reason: sqlSafety.reason!,
      source: "API / Raw SQL Execution",
    });

    const blockedRow = await db
      .insertInto("queries")
      .values({
        user_id: userId,
        company_id: companyId ?? dbConn.company_id,
        database_id: data.database_id,
        natural_language: "Raw SQL Execution",
        generated_sql: data.sql,
        status: "failed",
        error_message: `SECURITY VIOLATION BLOCKED: ${sqlSafety.reason}`,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatQueryRecord(blockedRow, true, alert);
  }

  const start = Date.now();
  try {
    const connector = await getConnector(dbConn);
    const execRes = await connector.executeQuery(data.sql);
    const elapsed = Date.now() - start;
    if (execRes.error) throw new Error(execRes.error);

    const cols = execRes.columns || [];
    const rows = serializeRows((execRes.rows || []).slice(0, 1000));

    const inserted = await db
      .insertInto("queries")
      .values({
        user_id: userId,
        company_id: companyId ?? dbConn.company_id,
        database_id: data.database_id,
        natural_language: "Raw SQL Execution",
        generated_sql: data.sql,
        explanation: "Direct SQL query executed.",
        status: "completed",
        result_columns: serializeJsonParam(cols, dialectType),
        result_rows: serializeJsonParam(rows, dialectType),
        row_count: rows.length,
        execution_time_ms: elapsed,
        tokens_used: 0,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatQueryRecord(inserted);
  } catch (err) {
    const failed = await db
      .insertInto("queries")
      .values({
        user_id: userId,
        company_id: companyId ?? dbConn.company_id,
        database_id: data.database_id,
        natural_language: "Raw SQL Execution",
        generated_sql: data.sql,
        status: "failed",
        error_message: friendlyError(err instanceof Error ? err.message : String(err)),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatQueryRecord(failed);
  }
}

export async function getAccessibleQueryRow(queryId: number, userId: number) {
  const db = getDb();
  const row = await db
    .selectFrom("queries")
    .selectAll()
    .where("id", "=", queryId)
    .executeTakeFirst();
  if (!row) {
    throw new HttpError(404, "Query not found");
  }

  const includeAll = await userHasPermissionById(userId, "access.manage");
  const user = await db
    .selectFrom("users")
    .select("company_id")
    .where("id", "=", userId)
    .executeTakeFirst();

  if (user?.company_id !== null && user?.company_id !== undefined) {
    if (row.company_id === user.company_id || (row.company_id === null && row.user_id === userId)) {
      return row;
    }
  } else if (includeAll || row.user_id === userId) {
    return row;
  }

  const linkedWidgets = await db
    .selectFrom("dashboard_widgets")
    .innerJoin("dashboards", "dashboards.id", "dashboard_widgets.dashboard_id")
    .select(["dashboards.user_id", "dashboards.company_id", "dashboards.is_public"])
    .where("dashboard_widgets.query_id", "=", queryId)
    .execute();

  for (const w of linkedWidgets) {
    if (
      w.user_id === userId ||
      toBool(w.is_public, false) ||
      (user?.company_id && w.company_id === user.company_id)
    ) {
      return row;
    }
  }

  throw new HttpError(404, "Query not found");
}

export async function listQueries(
  userId: number,
  opts: { page?: number; perPage?: number; databaseId?: number; status?: string; companyId?: number | null } = {}
) {
  const db = getDb();
  const page = Math.max(1, opts.page ?? 1);
  const perPage = Math.max(1, Math.min(100, opts.perPage ?? 20));
  const includeAll = await userHasPermissionById(userId, "access.manage");

  let q = db.selectFrom("queries").selectAll();
  if (opts.companyId !== undefined && opts.companyId !== null) {
    q = q.where((eb) =>
      eb.or([eb("company_id", "=", opts.companyId!), eb("user_id", "=", userId)])
    );
  } else if (!includeAll) {
    q = q.where("user_id", "=", userId);
  }
  if (opts.databaseId !== undefined) q = q.where("database_id", "=", opts.databaseId);
  if (opts.status) q = q.where("status", "=", opts.status);

  const all = await q.orderBy("created_at", "desc").execute();
  const total = all.length;
  const pages = total > 0 ? Math.ceil(total / perPage) : 1;
  const offset = (page - 1) * perPage;

  return {
    queries: all.slice(offset, offset + perPage).map((r) => formatQueryRecord(r)),
    total,
    page,
    per_page: perPage,
    pages,
  };
}

export async function cancelQuery(queryId: number, userId: number): Promise<void> {
  const row = await getAccessibleQueryRow(queryId, userId);
  if (row.status !== "pending" && row.status !== "executing") {
    throw new HttpError(400, "Only pending or executing queries can be cancelled");
  }
  const db = getDb();
  await db
    .updateTable("queries")
    .set({ status: "cancelled", updated_at: new Date().toISOString() })
    .where("id", "=", queryId)
    .execute();
}

export async function followUpQuery(queryId: number, naturalLanguage: string, userId: number) {
  const db = getDb();
  const parent = await db
    .selectFrom("queries")
    .selectAll()
    .where("id", "=", queryId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!parent) {
    throw new HttpError(404, "Query not found");
  }

  const contextualPrompt = `Previous question: ${parent.natural_language}\nPrevious SQL: ${parent.generated_sql || ""}\nFollow-up: ${naturalLanguage}`;
  const res = await executeNaturalLanguageQuery(
    {
      database_id: parent.database_id,
      natural_language: contextualPrompt,
      conversation_id: parent.conversation_id,
    },
    userId
  );
  res.parent_query_id = queryId;
  return res;
}

export async function explainQuery(queryId: number, userId: number) {
  const row = await getAccessibleQueryRow(queryId, userId);
  const explanation =
    row.explanation ||
    (row.generated_sql ? await llmService.explainSql(row.generated_sql, row.natural_language) : "No SQL generated.");
  return {
    explanation,
    generated_sql: row.generated_sql || "",
  };
}

export async function optimizeQuery(queryId: number, userId: number) {
  const row = await getAccessibleQueryRow(queryId, userId);
  const suggestions = row.generated_sql ? await llmService.optimizeQuery(row.generated_sql) : [];
  return { suggestions };
}

export async function visualizeQuery(queryId: number, userId: number) {
  const row = await getAccessibleQueryRow(queryId, userId);
  const cols = parseJsonValue<string[]>(row.result_columns, []);
  const rows = parseJsonValue<unknown[][]>(row.result_rows, []);
  const visualizations = normalizeVisSuggestions(
    llmService.suggestVisualizations(cols, rows, row.natural_language)
  );
  return { visualizations };
}

export async function toggleFavoriteQuery(queryId: number, userId: number): Promise<boolean> {
  const row = await getAccessibleQueryRow(queryId, userId);
  const next = !toBool(row.is_bookmarked, false);
  const db = getDb();
  const dialect = getCurrentDialect();
  await db
    .updateTable("queries")
    .set({ is_bookmarked: dialect === "sqlite" ? (next ? 1 : 0) : next })
    .where("id", "=", queryId)
    .execute();
  return next;
}

export async function deleteQuery(queryId: number, userId: number): Promise<void> {
  const row = await getAccessibleQueryRow(queryId, userId);
  const includeAll = await userHasPermissionById(userId, "access.manage");
  if (!includeAll && row.user_id !== userId) {
    throw new HttpError(404, "Query not found");
  }
  const db = getDb();
  await db.updateTable("dashboard_widgets").set({ query_id: null }).where("query_id", "=", queryId).execute();
  await db.deleteFrom("queries").where("id", "=", queryId).execute();
}

export async function getQuerySuggestions(userId: number, qPrefix: string): Promise<string[]> {
  const db = getDb();
  const term = qPrefix.toLowerCase();
  const completed = await db
    .selectFrom("queries")
    .select("natural_language")
    .where("user_id", "=", userId)
    .where("status", "=", "completed")
    .orderBy("created_at", "desc")
    .limit(50)
    .execute();

  const templates = await db
    .selectFrom("query_templates")
    .select("natural_language")
    .where("user_id", "=", userId)
    .limit(50)
    .execute();

  const results: string[] = [];
  for (const row of [...completed, ...templates]) {
    if (
      row.natural_language.toLowerCase().includes(term) &&
      !results.includes(row.natural_language)
    ) {
      results.push(row.natural_language);
      if (results.length >= 10) break;
    }
  }
  return results;
}
