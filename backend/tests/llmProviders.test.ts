import { afterEach, describe, expect, it } from "vitest";
import { applyTestEnv } from "./helpers/testApp.js";
import { refreshSettings } from "../src/config.js";
import { heuristicSql } from "../src/services/dashboardService.js";
import { getDbDialect, llmService } from "../src/services/llmService.js";

describe("LLM Providers & Dialect Heuristics", () => {
  afterEach(() => {
    applyTestEnv();
  });

  it("builds sequential provider fallback chain respecting env overrides", async () => {
    applyTestEnv();
    process.env.LLM_USE_MOCK = "false";
    process.env.LLM_PROVIDER = "auto";
    process.env.OPENROUTER_API_KEY = "or-test-key";
    process.env.GROQ_API_KEY = "gsk_test_key";
    process.env.OPENAI_API_KEY = "sk-test-key";
    refreshSettings(true);

    const chain = await llmService.getProviderChain();
    expect(chain.map((c) => c.provider)).toEqual(["openrouter", "groq", "openai", "local"]);

    process.env.LLM_PROVIDER = "openai";
    refreshSettings(true);
    const overridden = await llmService.getProviderChain();
    expect(overridden[0].provider).toBe("openai");
  });

  it("translates Oracle SQL quirks in fixupSql", () => {
    const fixed = llmService.fixupSql(
      "```sql\nSELECT e.id FROM EMPLOYEES AS e ORDER BY e.salary DESC LIMIT 5\n```",
      "Oracle SQL"
    );
    expect(fixed).toContain("FROM EMPLOYEES e");
    expect(fixed).toContain("DESC NULLS LAST");
    expect(fixed).toContain("FETCH FIRST 5 ROWS ONLY;");
  });

  it("generates dialect-compliant fallback limits in heuristicSql", () => {
    const schema = "Table: ORDERS [id INT, total DECIMAL]";
    expect(heuristicSql("show orders", schema, "oracle")).toContain("FETCH FIRST 100 ROWS ONLY");
    expect(heuristicSql("show top 10 orders", schema, "sqlserver")).toContain("SELECT TOP 10");
    expect(heuristicSql("show orders", schema, "postgresql")).toContain("LIMIT 100");
    expect(getDbDialect("oracle")).toBe("Oracle SQL");
  });

  it("suggests charts matching data shape and NL keywords", () => {
    const kpi = llmService.suggestVisualizations(["total_users"], [[42]]);
    expect(kpi[0].type).toBe("kpi");

    const ts = llmService.suggestVisualizations(
      ["month", "revenue"],
      [
        ["2026-01", 100],
        ["2026-02", 200],
      ]
    );
    expect(ts[0].type).toBe("line_chart");

    const pie = llmService.suggestVisualizations(
      ["department", "count"],
      [
        ["Eng", 10],
        ["Sales", 5],
      ],
      "Show distribution as pie"
    );
    expect(pie[0].type).toBe("pie_chart");
  });
});
