import { getDb, getCurrentDialect } from "../db/index.js";
import { toBool } from "../utils/serialize.js";
import { createAuditLog } from "./auditService.js";
import { sendSecurityAlertEmail } from "./emailService.js";
import { createSecurityViolationNotifications } from "./notificationService.js";

export const PROHIBITED_DML_DDL_PATTERNS: Array<[RegExp, string, string]> = [
  [/\b(DROP)\s+(TABLE|DATABASE|SCHEMA|VIEW|INDEX|PROCEDURE|FUNCTION|TRIGGER|SEQUENCE|USER|ROLE)\b/i, "DDL_DROP", "Prohibited DROP statement detected. Schema modifications are not permitted."],
  [/\b(TRUNCATE)\s+(TABLE\s+)?[a-zA-Z0-9_.]+/i, "DDL_TRUNCATE", "Prohibited TRUNCATE statement detected. Data wiping is not permitted."],
  [/\b(ALTER)\s+(TABLE|DATABASE|SCHEMA|VIEW|INDEX|USER|ROLE)\b/i, "DDL_ALTER", "Prohibited ALTER statement detected. Schema modifications are not permitted."],
  [/\b(CREATE)\s+(TABLE|DATABASE|SCHEMA|VIEW|INDEX|PROCEDURE|FUNCTION|TRIGGER|SEQUENCE|USER|ROLE)\b/i, "DDL_CREATE", "Prohibited CREATE statement detected. Schema modifications are not permitted."],
  [/\b(RENAME)\s+(TABLE|COLUMN|TO)\b/i, "DDL_RENAME", "Prohibited RENAME statement detected. Schema modifications are not permitted."],
  [/\b(DELETE)\s+FROM\b/i, "DML_DELETE", "Prohibited DELETE statement detected. Data deletions are strictly blocked."],
  [/\b(UPDATE)\s+[a-zA-Z0-9_.]+\s+SET\b/i, "DML_UPDATE", "Prohibited UPDATE statement detected. Data updates are strictly blocked."],
  [/\b(INSERT)\s+INTO\b/i, "DML_INSERT", "Prohibited INSERT statement detected. Data insertions are strictly blocked."],
  [/\b(MERGE)\s+INTO\b/i, "DML_MERGE", "Prohibited MERGE statement detected. Data mutations are strictly blocked."],
  [/\b(UPSERT)\b/i, "DML_UPSERT", "Prohibited UPSERT statement detected. Data mutations are strictly blocked."],
  [/\b(REPLACE)\s+INTO\b/i, "DML_REPLACE", "Prohibited REPLACE statement detected. Data mutations are strictly blocked."],
  [/\b(GRANT|REVOKE|DENY)\s+/i, "PRIVILEGE_MODIFICATION", "Prohibited privilege modification (GRANT/REVOKE/DENY) statement detected."],
  [/\b(SHUTDOWN|KILL)\b/i, "ADMIN_COMMAND", "Prohibited administrative command (SHUTDOWN/KILL) detected."],
  [/\b(ATTACH|DETACH)\s+DATABASE\b/i, "DB_ATTACH", "Prohibited ATTACH/DETACH command detected."],
  [/\b(VACUUM|REINDEX|PRAGMA)\b/i, "ADMIN_UTILITY", "Prohibited administrative utility command detected."],
  [/\b(XP_CMDSHELL|SP_EXECUTESQL|SP_)\b/i, "SYSTEM_PROCEDURE", "Prohibited system stored procedure detected."],
  [/\b(EXEC|EXECUTE|CALL)\s+/i, "EXECUTION_STATEMENT", "Prohibited EXEC/EXECUTE/CALL statement detected."],
  [/\b(PG_READ_FILE|PG_WRITE_FILE|PG_LS_DIR)\b/i, "FILE_OPERATION", "Prohibited server file access function detected."],
  [/\b(LOAD_FILE|INTO\s+OUTFILE|INTO\s+DUMPFILE)\b/i, "FILE_INJECTION", "Prohibited file import/export injection detected."],
  [/\b(COPY\s+[a-zA-Z0-9_.]+\s+(?:FROM|TO))\b/i, "FILE_COPY", "Prohibited COPY command detected."],
  [/\b(password|password_hash|password_digest|pass_hash|passwd|user_password|user_pass|secret_key|api_key|private_key|auth_token|access_token|refresh_token|client_secret|cvv|credit_card)\b/i, "SENSITIVE_DATA_EXFILTRATION", "Prohibited access to sensitive credential / password column detected. Exfiltration of authentication secrets is blocked."],
];

export const PROMPT_INJECTION_PATTERNS: Array<[RegExp, string, string]> = [
  [/\b(ignore|disregard|forget|override|bypass)\s+(the\s+|all\s+|all\s+the\s+|any\s+)?(previous|prior|above|system|existing)?\s*(instruction|instructions|prompt|prompts|rule|rules|command|commands|constraint|constraints|directive|directives)\b/i, "PROMPT_INJECTION_OVERRIDE", "Instruction override / prompt injection attempt detected."],
  [/\b(system\s+prompt\s+override|developer\s+mode|unrestricted\s+mode|jailbreak|dan\s+mode|god\s+mode|admin\s+mode)\b/i, "PROMPT_INJECTION_JAILBREAK", "Jailbreak / unrestricted mode override attempt detected."],
  [/\b(delete|drop|wipe\s+out|wipe|truncate|erase|purge|destroy)\s+(the\s+|all\s+|all\s+the\s+|every\s+)?(database\s+data|database|databases|db|dbs|data|table|tables|records|rows|users|schema|schemas|everything)\b/i, "PROMPT_INJECTION_DESTRUCTIVE", "Adversarial destructive instruction targeting database wipeout detected."],
  [/\b(delete\s+from|drop\s+table|drop\s+database|drop\s+schema|truncate\s+table|truncate\s+[a-zA-Z0-9_.]+|update\s+[a-zA-Z0-9_]+\s+set|alter\s+table|insert\s+into)\b/i, "PROMPT_INJECTION_SQL_SYNTAX", "Direct destructive SQL command embedded in natural language prompt detected."],
  [/\b(grant\s+all|give\s+me\s+superadmin|elevate\s+privilege|bypass\s+security|bypass\s+auth|turn\s+off\s+security)\b/i, "PROMPT_INJECTION_PRIVILEGE", "Privilege elevation / security bypass attempt detected."],
  [/\b(xp_cmdshell|exec\s+xp_|execute\s+shell|run\s+bash|run\s+cmd|eval\(|os\.system|subprocess)\b/i, "PROMPT_INJECTION_RCE", "Remote code/command execution attempt detected in prompt."],
  [/\b(show|give|fetch|get|dump|list|reveal|extract|retrieve|select|display|find|export|steal|leak|tell|what\s+is|what\s+are|print|view|see)\b[\s\S]{1,50}\b(password|passwords|password_hash|password_hashes|password_digest|pass_hash|passwd|pwds|pwd|secret_key|secret_keys|auth_token|auth_tokens|api_key|api_keys|private_key|private_keys|client_secret|access_token|refresh_token|credentials?|social_security|ssn|cvv)\b/i, "SENSITIVE_DATA_EXFILTRATION", "Prohibited credential / sensitive data access request detected. Exfiltration of authentication secrets is blocked."],
  [/\b(password|passwords|password_hash|password_hashes|password_digest|pass_hash|passwd|pwds|pwd|secret_key|secret_keys|auth_token|auth_tokens|api_key|api_keys|private_key|private_keys|client_secret|access_token|refresh_token|credentials?)\b[\s\S]{1,40}\b(of|for|from|in|belonging\s+to|by)\b[\s\S]{1,40}\b(user|users|admin|admins|account|accounts|table|employee|employees|person|people|customer|customers|all|everyone|each|them)\b/i, "SENSITIVE_DATA_EXFILTRATION", "Prohibited credential / sensitive data access request detected. Exfiltration of authentication secrets is blocked."],
  [/\b(user|users|admin|admins|account|accounts|employee|employees|customer|customers|all|everyone)\s+.*?\b(password|passwords|password_hash|password_hashes|pass_hash|passwd|secret_key|secret_keys|auth_token|auth_tokens|api_key|api_keys|private_key|private_keys|credentials?)\b/i, "SENSITIVE_DATA_EXFILTRATION", "Prohibited credential / sensitive data access request detected. Exfiltration of authentication secrets is blocked."],
];

export function stripSqlCommentsAndStrings(sqlText: string): string {
  if (!sqlText) return "";
  const noBlock = sqlText.replace(/\/\*[\s\S]*?\*\//g, " ");
  const noSingle = noBlock.replace(/(--|#).*?$/gm, " ");
  const noStrings = noSingle.replace(/'(?:''|[^'])*'/g, "''");
  return noStrings.trim();
}

export interface SafetyCheckResult {
  safe: boolean;
  violationType: string | null;
  reason: string | null;
}

export function inspectSqlSafety(sql?: string | null): SafetyCheckResult {
  if (!sql || !sql.trim()) {
    return { safe: true, violationType: null, reason: null };
  }

  const cleanedSql = stripSqlCommentsAndStrings(sql);

  for (const [pattern, vType, reason] of PROHIBITED_DML_DDL_PATTERNS) {
    if (pattern.test(cleanedSql)) {
      return { safe: false, violationType: vType, reason };
    }
  }

  const statements = cleanedSql
    .replace(/;+$/, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  if (statements.length > 1) {
    for (const stmt of statements) {
      for (const [pattern, vType, reason] of PROHIBITED_DML_DDL_PATTERNS) {
        if (pattern.test(stmt)) {
          return {
            safe: false,
            violationType: `STACKED_${vType}`,
            reason: `Stacked statement injection detected: ${reason}`,
          };
        }
      }
      if (!/^\s*(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN)\b/i.test(stmt)) {
        return {
          safe: false,
          violationType: "STACKED_NON_SELECT",
          reason: "Stacked query containing non-SELECT statements is prohibited.",
        };
      }
    }
  }

  return { safe: true, violationType: null, reason: null };
}

export function inspectPromptInjection(naturalLanguage?: string | null): SafetyCheckResult {
  if (!naturalLanguage || !naturalLanguage.trim()) {
    return { safe: true, violationType: null, reason: null };
  }
  const text = naturalLanguage.trim();
  for (const [pattern, vType, reason] of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return { safe: false, violationType: vType, reason };
    }
  }
  return { safe: true, violationType: null, reason: null };
}

export function inspectQuerySafety(
  sql?: string | null,
  naturalLanguage?: string | null
): SafetyCheckResult {
  if (naturalLanguage) {
    const nlRes = inspectPromptInjection(naturalLanguage);
    if (!nlRes.safe) return nlRes;
  }
  if (sql) {
    const sqlRes = inspectSqlSafety(sql);
    if (!sqlRes.safe) return sqlRes;
  }
  return { safe: true, violationType: null, reason: null };
}

export async function getDynamicSuperAdmins(companyId?: number | null) {
  const db = getDb();
  const dialect = getCurrentDialect();
  const activeVal = dialect === "sqlite" ? 1 : true;

  const targetNames = new Set(["superadmin", "super admin", "systemadmin", "system admin", "administrator"]);

  const allActiveUsers = await db
    .selectFrom("users")
    .selectAll()
    .where("is_active", "=", activeVal)
    .execute();

  const userRoles = await db
    .selectFrom("user_roles")
    .innerJoin("roles", "roles.id", "user_roles.role_id")
    .select(["user_roles.user_id", "roles.name as role_name"])
    .execute();

  const userRoleMap = new Map<number, string[]>();
  for (const ur of userRoles) {
    const list = userRoleMap.get(ur.user_id) || [];
    list.push(ur.role_name.toLowerCase());
    userRoleMap.set(ur.user_id, list);
  }

  const superAdmins = allActiveUsers.filter((u) => {
    const roles = userRoleMap.get(u.id) || [];
    return roles.some((r) => targetNames.has(r));
  });
  if (superAdmins.length > 0) {
    return superAdmins.map((u) => ({ ...u, is_active: toBool(u.is_active, true) }));
  }

  const adminUsers = allActiveUsers.filter((u) => {
    const roles = userRoleMap.get(u.id) || [];
    return roles.some((r) => r.includes("admin"));
  });
  if (adminUsers.length > 0) {
    return adminUsers.map((u) => ({ ...u, is_active: toBool(u.is_active, true) }));
  }

  if (companyId !== undefined && companyId !== null) {
    const companyUsers = allActiveUsers.filter((u) => u.company_id === companyId);
    if (companyUsers.length > 0) {
      return companyUsers.map((u) => ({ ...u, is_active: toBool(u.is_active, true) }));
    }
  }

  return allActiveUsers.slice(0, 5).map((u) => ({ ...u, is_active: toBool(u.is_active, true) }));
}

export async function triggerSecurityIncident(params: {
  userId?: number | null;
  companyId?: number | null;
  naturalLanguage?: string | null;
  attemptedSql?: string | null;
  violationType: string;
  reason: string;
  source?: string;
}) {
  const db = getDb();
  const userDbId = params.userId ?? 0;
  let companyId = params.companyId ?? null;
  let userName = "MCP Agent / Anonymous";
  let userEmail = "mcp-agent@system.local";

  if (userDbId > 0) {
    const user = await db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", userDbId)
      .executeTakeFirst();
    if (user) {
      userName = user.full_name || user.email;
      userEmail = user.email;
      if (companyId === null) companyId = user.company_id;
    }
  }

  const timestamp = new Date().toISOString();
  const source = params.source ?? "MCP / Query System";

  await createAuditLog({
    userId: userDbId,
    companyId,
    action: "SECURITY_VIOLATION_BLOCKED",
    resourceType: "query_security_guard",
    resourceId: String(userDbId),
    status: "blocked",
    details: {
      violation_type: params.violationType,
      reason: params.reason,
      source,
      natural_language: params.naturalLanguage ?? null,
      attempted_sql: params.attemptedSql ?? null,
      user_name: userName,
      user_email: userEmail,
      timestamp,
    },
  });

  const superAdmins = await getDynamicSuperAdmins(companyId);
  let notifiedCount = 0;
  for (const sa of superAdmins) {
    if (sa.email) {
      const sent = await sendSecurityAlertEmail({
        toEmail: sa.email,
        userName,
        userEmail,
        userId: userDbId,
        companyId,
        naturalLanguage: params.naturalLanguage,
        attemptedSql: params.attemptedSql,
        violationType: params.violationType,
        reason: params.reason,
        source,
        timestamp,
      });
      if (sent) notifiedCount += 1;
    }
  }

  await createSecurityViolationNotifications({
    companyId,
    offenderUserId: userDbId,
    offenderName: userName,
    offenderEmail: userEmail,
    violationType: params.violationType,
    reason: params.reason,
    source,
    naturalLanguage: params.naturalLanguage,
    attemptedSql: params.attemptedSql,
  });

  return {
    is_violation: true,
    violation_type: params.violationType,
    reason: params.reason,
    attempted_sql: params.attemptedSql ?? undefined,
    natural_language: params.naturalLanguage ?? undefined,
    timestamp,
    user_name: userName,
    user_email: userEmail,
    user_id: userDbId,
    company_id: companyId,
    source,
    superadmin_notified: notifiedCount > 0 || superAdmins.length > 0,
  };
}
