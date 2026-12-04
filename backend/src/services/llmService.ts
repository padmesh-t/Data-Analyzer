import dns from "node:dns/promises";
import { settings } from "../config.js";

export interface LLMProviderConfig {
  provider: string; // "openrouter" | "groq" | "grok" | "local_proxy" | "openai" | "local" | "mock"
  baseUrl: string;
  apiKey: string;
  model: string;
  headers: Record<string, string>;
  timeoutMs: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function getDbDialect(connectionType: string): string {
  const map: Record<string, string> = {
    postgresql: "PostgreSQL",
    mysql: "MySQL",
    mariadb: "MySQL",
    sqlserver: "T-SQL",
    mssql: "T-SQL",
    oracle: "Oracle SQL",
    mongodb: "MongoDB Query",
    sqlite: "SQLite",
  };
  return map[connectionType.toLowerCase()] || "SQL";
}

export class LLMService {
  get useMock(): boolean {
    return settings.LLM_USE_MOCK || settings.LLM_PROVIDER.trim().toLowerCase() === "mock";
  }

  async resolveDockerHostUrl(rawUrl: string, targetHost: "ollama" | "host.docker.internal"): Promise<string> {
    if (!rawUrl) return rawUrl;
    if (rawUrl.includes("localhost") || rawUrl.includes("127.0.0.1")) {
      try {
        await dns.lookup(targetHost);
        return rawUrl.replace(/localhost/g, targetHost).replace(/127\.0\.0\.1/g, targetHost);
      } catch {
        return rawUrl;
      }
    }
    return rawUrl;
  }

  async getLocalProviderConfig(): Promise<LLMProviderConfig> {
    let rawUrl = settings.VLLM_API_URL || "http://localhost:11434/v1";
    if (rawUrl.includes("localhost:11434") || rawUrl.includes("127.0.0.1:11434")) {
      rawUrl = await this.resolveDockerHostUrl(rawUrl, "ollama");
    }
    return {
      provider: "local",
      baseUrl: rawUrl.replace(/\/+$/, ""),
      apiKey: settings.VLLM_API_KEY || "",
      model: settings.LLM_MODEL || "qwen2.5-coder:3b",
      headers: {},
      timeoutMs: 120000,
    };
  }

  async getProviderChain(): Promise<LLMProviderConfig[]> {
    if (this.useMock) {
      return [
        {
          provider: "mock",
          baseUrl: "",
          apiKey: "",
          model: "mock",
          headers: {},
          timeoutMs: 5000,
        },
      ];
    }

    const chain: LLMProviderConfig[] = [];
    const seen = new Set<string>();
    const addConfig = (cfg: LLMProviderConfig) => {
      if (!seen.has(cfg.provider)) {
        seen.add(cfg.provider);
        chain.push(cfg);
      }
    };

    if (settings.OPENROUTER_API_KEY.trim()) {
      addConfig({
        provider: "openrouter",
        baseUrl: (settings.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, ""),
        apiKey: settings.OPENROUTER_API_KEY.trim(),
        model: settings.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct",
        headers: {
          "HTTP-Referer": settings.OPENROUTER_SITE_URL || "http://localhost:3000",
          "X-Title": settings.OPENROUTER_APP_NAME || "Data-Analyzer",
        },
        timeoutMs: 120000,
      });
    }

    const groqKey = settings.GROQ_API_KEY.trim();
    const grokKey = (settings.GROK_API_KEY || settings.XAI_API_KEY || "").trim();
    if (groqKey || (grokKey && grokKey.startsWith("gsk_"))) {
      addConfig({
        provider: "groq",
        baseUrl: (settings.GROQ_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, ""),
        apiKey: groqKey || grokKey,
        model: settings.GROQ_MODEL || "openai/gpt-oss-120b",
        headers: {},
        timeoutMs: 120000,
      });
    } else if (grokKey) {
      addConfig({
        provider: "grok",
        baseUrl: (settings.GROK_BASE_URL || "https://api.x.ai/v1").replace(/\/+$/, ""),
        apiKey: grokKey,
        model: settings.GROK_MODEL || "grok-2-latest",
        headers: {},
        timeoutMs: 120000,
      });
    }

    if (settings.LOCAL_PROXY_URL.trim()) {
      const proxyUrl = await this.resolveDockerHostUrl(settings.LOCAL_PROXY_URL.trim(), "host.docker.internal");
      addConfig({
        provider: "local_proxy",
        baseUrl: proxyUrl.replace(/\/+$/, ""),
        apiKey: settings.LOCAL_PROXY_API_KEY.trim(),
        model: settings.LOCAL_PROXY_MODEL.trim() || settings.LLM_MODEL || "qwen2.5-coder:3b",
        headers: {},
        timeoutMs: 120000,
      });
    }

    if (settings.OPENAI_API_KEY.trim()) {
      addConfig({
        provider: "openai",
        baseUrl: (settings.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
        apiKey: settings.OPENAI_API_KEY.trim(),
        model: settings.OPENAI_MODEL || "gpt-4o-mini",
        headers: {},
        timeoutMs: 120000,
      });
    }

    addConfig(await this.getLocalProviderConfig());

    const override = settings.LLM_PROVIDER.trim().toLowerCase();
    if (override && override !== "auto" && override !== "mock") {
      const idx = chain.findIndex((c) => c.provider === override);
      if (idx > 0) {
        const [picked] = chain.splice(idx, 1);
        chain.unshift(picked);
      }
    }

    return chain;
  }

  async resolveProvider(): Promise<LLMProviderConfig> {
    const chain = await this.getProviderChain();
    return chain[0];
  }

  async callSingleProvider(
    config: LLMProviderConfig,
    messages: ChatMessage[],
    temperature = 0.1,
    maxTokens = 1024
  ): Promise<string | null> {
    if (config.provider === "mock") return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...config.headers,
      };
      if (config.apiKey && config.apiKey !== "not-needed") {
        headers["Authorization"] = `Bearer ${config.apiKey}`;
      }

      const resp = await fetch(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: config.model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        console.warn(`LLM provider ${config.provider} HTTP ${resp.status}`);
        return null;
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      return data?.choices?.[0]?.message?.content?.trim() || null;
    } catch (err) {
      console.warn(`LLM provider ${config.provider} failed:`, err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async callLlm(
    messages: ChatMessage[],
    temperature = 0.1,
    maxTokens = 1024
  ): Promise<string | null> {
    if (this.useMock) return null;
    const chain = await this.getProviderChain();
    for (const cfg of chain) {
      const res = await this.callSingleProvider(cfg, messages, temperature, maxTokens);
      if (res) return res;
    }
    return null;
  }

  buildSchemaPrompt(schemaContext: string, dialect: string): string {
    let dialectRules = "";
    if (dialect === "Oracle SQL") {
      dialectRules = `
ORACLE SQL RULES:
- Never use 'AS' on table aliases (write 'FROM EMPLOYEES e', NOT 'FROM EMPLOYEES AS e').
- Use 'FETCH FIRST n ROWS ONLY' (or 'FETCH FIRST n ROWS WITH TIES') instead of LIMIT.
- Append 'DESC NULLS LAST' on descending rankings so NULLs do not appear first.
- Concatenate strings with '||', never '+'.
- All non-aggregated SELECT columns must appear in GROUP BY.
- For table discovery use: SELECT table_name FROM user_tables;`;
    } else if (dialect === "T-SQL" || dialect === "SQL Server") {
      dialectRules = `
T-SQL RULES:
- Use 'SELECT TOP n' instead of LIMIT.
- Concatenate strings with '+'.
- For table discovery use: SELECT table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE';`;
    } else if (dialect === "PostgreSQL") {
      dialectRules = `
POSTGRESQL RULES:
- Use 'LIMIT n' for row limits and '||' or CONCAT() for string concatenation.
- Use 'DESC NULLS LAST' when appropriate.
- For table discovery use: SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';`;
    } else if (dialect === "MySQL") {
      dialectRules = `
MYSQL RULES:
- Use 'LIMIT n' for row limits and CONCAT() for string concatenation.
- For table discovery use: SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE();`;
    } else if (dialect === "SQLite") {
      dialectRules = `
SQLITE RULES:
- Use 'LIMIT n' for row limits and '||' for string concatenation.
- For table discovery use: SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';`;
    }

    return `You are an expert ${dialect} database engineer.
Convert the user's natural language question into a single accurate, read-only ${dialect} SELECT query strictly using the database schema provided below.

DATABASE SCHEMA:
${schemaContext}
${dialectRules}

STRICT ENGINEERING PRINCIPLES:
1. Only use verified table and column names present in the schema above. Never invent tables or columns.
2. When asked for group breakdowns ('each', 'every', 'all', 'per', 'by'), always use GROUP BY and never truncate with LIMIT 1. For per-group top records use ROW_NUMBER() OVER (PARTITION BY ...).
3. Prefer the minimum required joins and single-table queries when all attributes exist in one table.
4. Always include identifying entity names/labels alongside IDs and numeric metrics.
5. Strictly distinguish SPENT vs BUDGET vs (BUDGET - SPENT), guard division with NULLIF(..., 0), and use COUNT(DISTINCT ...) to avoid duplicate inflation.
6. Prevent many-to-one / one-to-many fan-out multiplication by pre-aggregating each child table inside a CTE (WITH clause) before joining.
7. Maintain temporal integrity: never group/rank by QUARTER alone when a table also has YEAR; always include both YEAR and QUARTER.
8. Only generate read-only SELECT / WITH / SHOW / DESCRIBE queries. Never write DDL or DML.
10. Never query protected credential/password/secret columns.
11. Wrap your SQL cleanly inside \`\`\`sql ... \`\`\` markdown fences.`;
  }

  fixupSql(rawOutput: string, dialect: string): string {
    if (!rawOutput) return "";
    let sqlText = "";
    const fenced = rawOutput.match(/```(?:sql|json)?\s*([\s\S]*?)\s*```/i);
    if (fenced) {
      sqlText = fenced[1].trim();
    } else {
      const kw = rawOutput.match(
        /\b(WITH\s+[a-zA-Z0-9_]+\s+AS|SELECT\b|INSERT\s+INTO|UPDATE\b|DELETE\s+FROM|SHOW\b|DESCRIBE\b)[\s\S]*/i
      );
      sqlText = kw ? kw[0].trim() : rawOutput.trim();
    }

    const firstStmt = sqlText
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)[0] || "";
    sqlText = firstStmt.replace(/\n+/g, "\n").trim();
    if (sqlText && !sqlText.endsWith(";")) {
      sqlText += ";";
    }

    if (dialect === "Oracle SQL") {
      sqlText = sqlText.replace(/\b(FROM|JOIN)\s+([a-zA-Z0-9_]+)\s+AS\s+([a-zA-Z0-9_]+)\b/gi, "$1 $2 $3");
      sqlText = sqlText.replace(/\bLIMIT\s+(\d+)\s*;?$/i, "FETCH FIRST $1 ROWS ONLY;");
      sqlText = sqlText.replace(/\bFETCH\s+FIRST\s+(\d+)\s+ROW\s+ONLY/gi, "FETCH FIRST $1 ROWS ONLY");
      sqlText = sqlText.replace(/\bDESC\b(?!\s+NULLS)/gi, "DESC NULLS LAST");
    }

    return sqlText;
  }

  estimateTokens(nl: string, sql: string): number {
    const nlWords = nl ? nl.trim().split(/\s+/).length : 0;
    const sqlWords = sql ? sql.trim().split(/\s+/).length : 0;
    return nlWords * 3 + sqlWords * 2;
  }

  async generateSql(
    naturalLanguage: string,
    schemaContext: string,
    connectionType = "postgresql"
  ): Promise<{ sql: string; explanation: string; tokens: number }> {
    const dialect = getDbDialect(connectionType);
    const sysPrompt = this.buildSchemaPrompt(schemaContext, dialect);
    const messages: ChatMessage[] = [
      { role: "system", content: sysPrompt },
      { role: "user", content: naturalLanguage },
    ];

    const raw = await this.callLlm(messages, 0.1, 1024);
    if (!raw || raw.startsWith("ERROR:")) {
      return {
        sql: "",
        explanation: "The AI model was unable to generate a SQL query for this question.",
        tokens: 0,
      };
    }

    if (raw.startsWith("UNRELATED:")) {
      return { sql: "UNRELATED", explanation: raw.slice("UNRELATED:".length).trim(), tokens: 10 };
    }
    if (raw.startsWith("AMBIGUOUS:")) {
      return { sql: "AMBIGUOUS", explanation: raw.slice("AMBIGUOUS:".length).trim(), tokens: 10 };
    }

    const sql = this.fixupSql(raw, dialect);
    const tokens = this.estimateTokens(naturalLanguage, sql);
    const explainRaw = await this.callLlm(
      [
        { role: "system", content: "Explain the following SQL query in 1-2 concise sentences for a business user." },
        { role: "user", content: `Question: ${naturalLanguage}\nSQL: ${sql}` },
      ],
      0.1,
      256
    );

    return {
      sql,
      explanation: explainRaw || `Executes query for: ${naturalLanguage}`,
      tokens,
    };
  }

  async fixSql(
    naturalLanguage: string,
    previousSql: string,
    errorMsg: string,
    schemaContext: string,
    connectionType = "postgresql"
  ): Promise<{ sql: string; explanation: string; tokens: number }> {
    const dialect = getDbDialect(connectionType);
    const sysPrompt = this.buildSchemaPrompt(schemaContext, dialect);
    const raw = await this.callLlm(
      [
        { role: "system", content: sysPrompt },
        {
          role: "user",
          content: `The previous SQL failed or had an issue. Fix it carefully using ONLY verified schema tables/columns.
Original Question: ${naturalLanguage}
Previous SQL: ${previousSql}
Diagnostic / Error: ${errorMsg}

Checklist:
1. Verify every table and column name exists in the schema.
2. Ensure JOIN keys and aliases are valid and non-Cartesian.
3. For Oracle SQL, omit 'AS' on table aliases and use FETCH FIRST N ROWS ONLY.
4. For group breakdowns ('each', 'every', 'by'), use GROUP BY without LIMIT 1.
5. Return ONLY a single valid read-only SQL query inside \`\`\`sql ... \`\`\` fences.`,
        },
      ],
      0.1,
      1024
    );

    if (!raw) {
      return {
        sql: previousSql,
        explanation: `Query execution failed: ${errorMsg}`,
        tokens: 0,
      };
    }

    const fixedSql = this.fixupSql(raw, dialect) || previousSql;
    const tokens = this.estimateTokens(naturalLanguage, fixedSql);
    return {
      sql: fixedSql,
      explanation: `Corrected SQL query for: ${naturalLanguage}`,
      tokens,
    };
  }

  async explainSql(sql: string, naturalLanguage: string): Promise<string> {
    const raw = await this.callLlm(
      [
        { role: "system", content: "Explain this SQL query clearly in plain English in 2-3 sentences." },
        { role: "user", content: `Question: ${naturalLanguage}\nSQL:\n${sql}` },
      ],
      0.1,
      256
    );
    return raw || "Executes the specified SQL query.";
  }

  async optimizeQuery(sql: string): Promise<Array<{ type: string; description: string; impact: "low" | "medium" | "high" }>> {
    const fallback = [
      {
        type: "general",
        description: "Ensure appropriate indexes exist on filtered and joined columns.",
        impact: "medium" as const,
      },
    ];
    const raw = await this.callLlm(
      [
        {
          role: "system",
          content: 'Analyze the SQL query and return ONLY a JSON array of optimization suggestions: [{"type": "index|join|filter|projection", "description": "...", "impact": "low|medium|high"}].',
        },
        { role: "user", content: sql },
      ],
      0.1,
      512
    );
    if (!raw) return fallback;
    try {
      const cleaned = raw.replace(/```(?:json)?|```/gi, "").trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item) => ({
          type: String(item.type || "general"),
          description: String(item.description || ""),
          impact: (["low", "medium", "high"].includes(String(item.impact)) ? item.impact : "medium") as
            | "low"
            | "medium"
            | "high",
        }));
      }
    } catch {
      // fall through
    }
    return fallback;
  }

  suggestVisualizations(
    columns: string[],
    rows?: unknown[][],
    naturalLanguage = ""
  ): Array<{ type: string; title?: string; config?: Record<string, unknown> }> {
    if (!columns || columns.length === 0 || !rows || rows.length === 0) {
      return [{ type: "table", title: "Data Table", config: {} }];
    }

    const sample = rows.slice(0, 20);
    const numericCols: string[] = [];
    const textCols: string[] = [];

    columns.forEach((col, idx) => {
      let numCount = 0;
      for (const r of sample) {
        const val = r[idx];
        if (val !== null && val !== undefined && val !== "" && !Number.isNaN(Number(val))) {
          numCount += 1;
        }
      }
      if (numCount >= 1) numericCols.push(col);
      else textCols.push(col);
    });

    if (rows.length === 1 && numericCols.length >= 1 && columns.length === 1) {
      return [
        { type: "kpi", title: numericCols[0], config: { valueColumn: numericCols[0] } },
        { type: "table", title: "Data Table", config: {} },
      ];
    }

    if (rows.length === 1 && textCols.length >= 1 && numericCols.length >= 1) {
      return [
        {
          type: "bar_chart",
          title: `${numericCols[0]} by ${textCols[0]}`,
          config: { xAxis: textCols[0], yAxis: numericCols[0] },
        },
        { type: "table", title: "Data Table", config: {} },
      ];
    }

    if (numericCols.length === 0) {
      return [{ type: "table", title: "Data Table", config: {} }];
    }

    const dimCol = textCols[0] || columns[0];
    const metricCol = numericCols[0];
    const nlLower = naturalLanguage.toLowerCase();
    const isTimeSeries = /(date|time|month|quarter|year|day)/i.test(dimCol);

    const suggestions: Array<{ type: string; title?: string; config?: Record<string, unknown> }> = [];
    if (nlLower.includes("pie") || nlLower.includes("share") || nlLower.includes("distribution")) {
      suggestions.push({
        type: "pie_chart",
        title: `${metricCol} Distribution`,
        config: { labelKey: dimCol, valueKey: metricCol },
      });
    } else if (isTimeSeries || nlLower.includes("trend") || nlLower.includes("line")) {
      suggestions.push({
        type: "line_chart",
        title: `${metricCol} Over ${dimCol}`,
        config: { xAxis: dimCol, yAxis: metricCol },
      });
    } else if (nlLower.includes("area")) {
      suggestions.push({
        type: "area_chart",
        title: `${metricCol} Over ${dimCol}`,
        config: { xAxis: dimCol, yAxis: metricCol },
      });
    } else {
      suggestions.push({
        type: "bar_chart",
        title: `${metricCol} by ${dimCol}`,
        config: { xAxis: dimCol, yAxis: metricCol },
      });
      if (rows.length <= 12) {
        suggestions.push({
          type: "pie_chart",
          title: `${metricCol} Share`,
          config: { labelKey: dimCol, valueKey: metricCol },
        });
      }
    }

    suggestions.push({ type: "table", title: "Data Table", config: {} });
    return suggestions;
  }

  async synthesizeDataSummary(
    naturalLanguage: string,
    sql: string,
    columns: string[],
    rows: unknown[][]
  ): Promise<string> {
    if (!columns.length || !rows.length) {
      return `Query executed successfully, but returned 0 rows for question: '${naturalLanguage}'.`;
    }

    const preview = rows.slice(0, 20);
    const raw = await this.callLlm(
      [
        {
          role: "system",
          content:
            "Summarize the SQL query results clearly and accurately in markdown. Only state numbers and entities present in the provided rows.",
        },
        {
          role: "user",
          content: `Question: ${naturalLanguage}\nSQL: ${sql}\nColumns: ${JSON.stringify(columns)}\nFirst ${preview.length} of ${rows.length} rows: ${JSON.stringify(preview)}`,
        },
      ],
      0.1,
      700
    );
    return raw || `Query executed successfully (${rows.length} rows returned).`;
  }

  analyzeIntentAndClarify(naturalLanguage: string, schemaContext: string): {
    status: "direct" | "clarify" | "unrelated";
    message?: string;
    options?: Array<{ id: string; label: string; prompt: string; description?: string }>;
  } {
    const qLower = naturalLanguage.toLowerCase().trim();
    const tables: string[] = [];
    for (const match of schemaContext.matchAll(/Table:\s*([a-zA-Z0-9_]+)/gi)) {
      if (!tables.includes(match[1])) tables.push(match[1]);
    }

    const isExplore =
      /(table|tables|schema|entities)/i.test(qLower) &&
      /(what|which|show|list|available)/i.test(qLower) &&
      !/(count|sum|avg|highest|lowest|calculate|spent|salary|revenue|price|cost)/i.test(qLower);

    if (isExplore && tables.length > 0) {
      return {
        status: "clarify",
        message: "Here are the available tables in your connected database. Select one to explore:",
        options: tables.slice(0, 6).map((t) => ({
          id: `tbl_${t}`,
          label: `Explore ${t}`,
          prompt: `Show top 10 rows from ${t}`,
          description: `Inspect sample records in ${t}`,
        })),
      };
    }

    const words = qLower.split(/\s+/).filter(Boolean);
    const hasActionKw = /(count|show|find|get|list|select|which|what|how|top|best|total)/i.test(qLower);
    const matchesSchema = tables.some((t) => qLower.includes(t.toLowerCase()));
    if (words.length <= 3 && !matchesSchema && !hasActionKw && tables.length > 0) {
      return {
        status: "unrelated",
        message: "Please clarify what you would like to analyze from the connected database:",
        options: tables.slice(0, 4).map((t) => ({
          id: `q_${t}`,
          label: `Count records in ${t}`,
          prompt: `How many rows are in ${t}?`,
          description: `Summarize ${t}`,
        })),
      };
    }

    return { status: "direct" };
  }

  generateFollowUpSuggestions(
    naturalLanguage: string,
    _sql: string,
    columns: string[],
    _rows: unknown[][]
  ): string[] {
    const dateCols: string[] = [];
    const numericCols: string[] = [];
    const textCols: string[] = [];

    for (const col of columns) {
      const low = col.toLowerCase();
      if (low === "id" || low.endsWith("_id") || low.endsWith("_code") || low.endsWith("_num") || low.endsWith("_no")) {
        continue;
      }
      if (/(date|time|month|quarter|year|day)/i.test(low)) dateCols.push(col);
      else if (/(total|sum|avg|count|salary|revenue|amount|price|cost|qty|quantity|budget|spent|score)/i.test(low)) {
        numericCols.push(col);
      } else {
        textCols.push(col);
      }
    }

    const suggestions: string[] = [];
    if (textCols[0] && numericCols[0]) {
      suggestions.push(`Show ${numericCols[0]} breakdown by ${textCols[0]} as a pie chart`);
    }
    if (dateCols[0] && numericCols[0]) {
      suggestions.push(`Show ${numericCols[0]} trend over ${dateCols[0]}`);
    }
    if (textCols[0]) {
      suggestions.push(`What are the top 10 ${textCols[0]} records?`);
    }
    if (numericCols[0]) {
      suggestions.push(`What is the average and total ${numericCols[0]}?`);
    }

    return Array.from(new Set(suggestions))
      .filter((s) => s.toLowerCase() !== naturalLanguage.toLowerCase())
      .slice(0, 4);
  }
}

export const llmService = new LLMService();
