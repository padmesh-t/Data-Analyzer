export function toBool(value: unknown, fallback = false): boolean {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  }
  return Boolean(value);
}

export function toNullableBool(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  return toBool(value);
}

export function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  const str = String(value);
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

export function toNullableIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIsoString(value);
}

export function parseJsonValue<T = unknown>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function serializeJsonParam(value: unknown, dialect: "postgres" | "sqlite"): unknown {
  if (value === null || value === undefined) return null;
  if (dialect === "sqlite") {
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  // pg handles objects/arrays cleanly when passed JSON.stringify for JSONB or object literals
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function makeJsonSafe(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return Buffer.from(val).toString("hex");
  }
  if (typeof val === "bigint") {
    const n = Number(val);
    return Number.isSafeInteger(n) ? n : val.toString();
  }
  if (typeof val === "object") {
    try {
      JSON.stringify(val);
      return val;
    } catch {
      return String(val);
    }
  }
  return val;
}

export function serializeRows(rows: unknown[][]): unknown[][] {
  return rows.map((row) => row.map((cell) => makeJsonSafe(cell)));
}
