import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";

// Load .env from backend/ or repo root if present (without overriding existing env vars)
const candidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "..", ".env"),
];
for (const envPath of candidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

export interface AppSettings {
  APP_NAME: string;
  APP_VERSION: string;
  DEBUG: boolean;
  PORT: number;

  DATABASE_URL: string;
  REDIS_URL: string;

  SECRET_KEY: string;
  ALGORITHM: string;
  ACCESS_TOKEN_EXPIRE_MINUTES: number;
  REFRESH_TOKEN_EXPIRE_DAYS: number;

  ENCRYPTION_KEY: string;
  CORS_ORIGINS: string[];

  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  SMTP_FROM_EMAIL: string;
  SMTP_FROM_NAME: string;
  APP_URL: string;
  FRONTEND_URL: string;

  LLM_PROVIDER: string;
  LLM_USE_MOCK: boolean;

  VLLM_API_URL: string;
  VLLM_API_KEY: string;
  LLM_MODEL: string;

  OPENROUTER_API_KEY: string;
  OPENROUTER_BASE_URL: string;
  OPENROUTER_MODEL: string;
  OPENROUTER_SITE_URL: string;
  OPENROUTER_APP_NAME: string;

  GROK_API_KEY: string;
  XAI_API_KEY: string;
  GROK_BASE_URL: string;
  GROK_MODEL: string;

  GROQ_API_KEY: string;
  GROQ_BASE_URL: string;
  GROQ_MODEL: string;

  LOCAL_PROXY_URL: string;
  LOCAL_PROXY_API_KEY: string;
  LOCAL_PROXY_MODEL: string;

  OPENAI_API_KEY: string;
  OPENAI_BASE_URL: string;
  OPENAI_MODEL: string;

  MCP_API_KEY: string;
  MCP_ENABLED: boolean;
  USE_MCP_TOOLS: boolean;
}

function parseBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === "") return fallback;
  return ["1", "true", "yes", "on"].includes(val.trim().toLowerCase());
}

function parseIntVal(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseCorsOrigins(val: string | undefined): string[] {
  if (!val || !val.trim()) {
    return ["http://localhost:3000", "http://localhost:3001"];
  }
  const trimmed = val.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map(String);
      }
    } catch {
      // fall back to comma split
    }
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadSettings(validateSecurity = true): AppSettings {
  const cfg: AppSettings = {
    APP_NAME: process.env.APP_NAME || "Agentic Analytics API",
    APP_VERSION: process.env.APP_VERSION || "1.0.0",
    DEBUG: parseBool(process.env.DEBUG, true),
    PORT: parseIntVal(process.env.PORT, 8090),

    DATABASE_URL: process.env.DATABASE_URL || "postgresql://user:pass@localhost:5432/agentic",
    REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379/0",

    SECRET_KEY: process.env.SECRET_KEY || "",
    ALGORITHM: process.env.ALGORITHM || "HS256",
    ACCESS_TOKEN_EXPIRE_MINUTES: parseIntVal(process.env.ACCESS_TOKEN_EXPIRE_MINUTES, 60),
    REFRESH_TOKEN_EXPIRE_DAYS: parseIntVal(process.env.REFRESH_TOKEN_EXPIRE_DAYS, 30),

    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || "",
    CORS_ORIGINS: parseCorsOrigins(process.env.CORS_ORIGINS),

    SMTP_HOST: process.env.SMTP_HOST || "",
    SMTP_PORT: parseIntVal(process.env.SMTP_PORT, 1025),
    SMTP_USER: process.env.SMTP_USER || "",
    SMTP_PASSWORD: process.env.SMTP_PASSWORD || "",
    SMTP_FROM_EMAIL: process.env.SMTP_FROM_EMAIL || "noreply@agentic-analytics.com",
    SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || "Agentic Analytics",
    APP_URL: process.env.APP_URL || "http://localhost:8090",
    FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:3000",

    LLM_PROVIDER: process.env.LLM_PROVIDER || "auto",
    LLM_USE_MOCK: parseBool(process.env.LLM_USE_MOCK, false),

    VLLM_API_URL: process.env.VLLM_API_URL || "http://localhost:11434/v1",
    VLLM_API_KEY: process.env.VLLM_API_KEY || "",
    LLM_MODEL: process.env.LLM_MODEL || "qwen2.5-coder:3b",

    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
    OPENROUTER_BASE_URL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct",
    OPENROUTER_SITE_URL: process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
    OPENROUTER_APP_NAME: process.env.OPENROUTER_APP_NAME || "Data-Analyzer",

    GROK_API_KEY: process.env.GROK_API_KEY || "",
    XAI_API_KEY: process.env.XAI_API_KEY || "",
    GROK_BASE_URL: process.env.GROK_BASE_URL || "https://api.x.ai/v1",
    GROK_MODEL: process.env.GROK_MODEL || "grok-2-latest",

    GROQ_API_KEY: process.env.GROQ_API_KEY || "",
    GROQ_BASE_URL: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
    GROQ_MODEL: process.env.GROQ_MODEL || "openai/gpt-oss-120b",

    LOCAL_PROXY_URL: process.env.LOCAL_PROXY_URL || "",
    LOCAL_PROXY_API_KEY: process.env.LOCAL_PROXY_API_KEY || "",
    LOCAL_PROXY_MODEL: process.env.LOCAL_PROXY_MODEL || "",

    OPENAI_API_KEY: process.env.OPENAI_API_KEY || "",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-4o-mini",

    MCP_API_KEY: process.env.MCP_API_KEY || "",
    MCP_ENABLED: parseBool(process.env.MCP_ENABLED, true),
    USE_MCP_TOOLS: parseBool(process.env.USE_MCP_TOOLS, false),
  };

  if (validateSecurity) {
    validateSecuritySettings(cfg);
  }
  return cfg;
}

export function validateSecuritySettings(cfg: AppSettings): void {
  const knownWeakKeys = new Set(["", "super-secret-key-change-in-production-abc123"]);
  if (knownWeakKeys.has(cfg.SECRET_KEY)) {
    throw new Error(
      'SECRET_KEY must be set to a strong random value in .env (e.g. generated with `python -c "import secrets; print(secrets.token_urlsafe(64))"`)'
    );
  }
  if (!cfg.ENCRYPTION_KEY) {
    throw new Error(
      'ENCRYPTION_KEY must be set in .env (generate with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`)'
    );
  }
  if (cfg.MCP_ENABLED && !cfg.MCP_API_KEY) {
    throw new Error("MCP_API_KEY must be set when MCP_ENABLED is true; set a strong random key in .env");
  }
}

export const settings: AppSettings = loadSettings(process.env.VITEST ? false : true);

export function refreshSettings(validateSecurity = false): AppSettings {
  const updated = loadSettings(validateSecurity);
  Object.assign(settings, updated);
  return settings;
}
