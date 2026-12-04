# Testing

The backend has a Vitest + Supertest suite covering security utilities, RBAC permission
checks, connection/dashboard ownership & multi-tenant scoping, adversarial security guard defenses, MCP auth, LLM provider fallback rules, and API auth gates.

## Running the suite

```bash
cd backend
npm test              # Run all tests once
npm run test:watch    # Watch mode
npm run typecheck     # TypeScript check (tsc --noEmit)
```

All tests run against an in-memory SQLite database via Node's built-in `node:sqlite`
and Kysely (`tests/helpers/testApp.ts`), so no Postgres or Redis instance is required locally.

## What is covered

| Area | File | Notes |
|---|---|---|
| JWT tokens, bcrypt password hashing, Fernet encryption | `tests/securityUtils.test.ts` | Cross-compatible with Python cryptography Fernet tokens |
| API authentication gates (401/403 responses) | `tests/apiAuthGates.test.ts` | Public `/health` + all protected domains |
| RBAC permission checks & SuperAdmin protection | `tests/rbac.test.ts` | Viewer/Analyst/Admin/SuperAdmin boundaries |
| Multi-tenant `company_id` & ownership isolation | `tests/multiTenancy.test.ts` | Dashboards, connections across companies |
| Adversarial SQL, prompt injection & exfiltration guard | `tests/adversarialSecurity.test.ts` | Masking, audit log + SuperAdmin alerts |
| MCP server API-key auth & tool security guard | `tests/mcpAuthAndGuard.test.ts` | `/mcp/sse` 401 gate + `executeSql` / `queryData` |
| LLM provider chain & SQL dialect heuristics | `tests/llmProviders.test.ts` | Fallback ordering, Oracle SQL fixup, chart suggestions |
| Auth lifecycle, conversations, templates & notifications | `tests/authConversationsTemplates.test.ts` | Register, login, refresh, password reset/change, chat |
| Dashboards, widgets, layout, activity & seeding | `tests/dashboardsActivityNotifications.test.ts` | CRUD, auto-generate, activity timeline, idempotent seed |

## CI

GitHub Actions runs the backend `typecheck`, `build`, and `vitest` suite plus frontend `lint` and `build` (`.github/workflows/test.yml`).
