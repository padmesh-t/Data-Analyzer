# AI-Based Natural Language to SQL & Business Intelligence Dashboard System (Data-Taker)

An enterprise-ready, multi-tenant **Natural Language to SQL (NL-to-SQL)** and **Business Intelligence (BI) Dashboard** platform powered by **Node.js + Express + TypeScript** on the backend, **Next.js (React 19 + TypeScript)** on the frontend, **Kysely (PostgreSQL)**, **Model Context Protocol (`@modelcontextprotocol/sdk`)**, and a **multi-provider LLM fallback chain**.

Users can connect live databases, explore schemas dynamically, ask analytical questions in plain English, inspect SQL execution traces, auto-generate interactive drag-and-drop dashboards with real-time WebSocket updates, and export reports—protected by a multi-layer Security Guard, RBAC, and tenant isolation.

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Completed Features & Capabilities](#completed-features--capabilities)
3. [Key Engineering Challenges Overcome](#key-engineering-challenges-overcome)
4. [Remaining Work & Known Gaps](#remaining-work--known-gaps)
5. [Tech Stack](#tech-stack)
6. [Quick Start (Docker Compose)](#quick-start-docker-compose)
7. [Environment Configuration](#environment-configuration)
8. [Testing & Verification](#testing--verification)
9. [Project Structure](#project-structure)

---

## System Architecture

```text
+-----------------------------------------------------------------------------------+
|                        Next.js 16 Frontend (React 19 / TS)                        |
|   App Router | Tailwind CSS | Radix UI | Recharts | react-grid-layout | Zustand   |
+-----------------------------------------------------------------------------------+
                       |                                      ^
         HTTPS / JSON  | REST (/api/v1/*)                     | WebSocket (/ws)
                       v                                      | Live Widget Updates
+-----------------------------------------------------------------------------------+
|                   Node.js + Express + TypeScript Backend (:8090)                  |
|  - Auth & RBAC: Bearer JWT (HS256), bcryptjs, Zod, requirePermission()            |
|  - Security Guard: DDL/DML blocking, Prompt Injection & Exfiltration protection   |
|  - Query & Dashboard Engines: Dialect-aware NL-to-SQL, Heuristic Auto-Dashboards  |
|  - MCP Server (/mcp): @modelcontextprotocol/sdk SSE & database tools              |
+-----------------------------------------------------------------------------------+
        |                              |                              |
        v                              v                              v
+----------------+          +--------------------+         +------------------------+
| App Metadata   |          | Multi-Provider LLM |         | Live External Engines  |
| PostgreSQL 16  |          | Fallback Chain     |         | - PostgreSQL (pg)      |
| Redis 7        |          | OpenRouter -> Groq |         | - MySQL/MariaDB (mysql2)|
| MailHog (SMTP) |          | -> Grok/xAI ->     |         | - SQL Server (mssql)   |
|                |          | Local Proxy ->     |         | - Oracle (oracledb)    |
|                |          | OpenAI -> Ollama   |         | - MongoDB (mongodb)    |
+----------------+          +--------------------+         +------------------------+
```

---

## Completed Features & Capabilities

### 1. Node.js + Express + TypeScript Backend (`backend/src/`)
- **Modular Express Architecture**: 12 REST API route modules under `/api/v1/` (`auth`, `users`, `roles`, `permissions`, `audit`, `connections`, `queries`, `conversations`, `templates`, `dashboards`, `activity`, `notifications`), plus `/health`, WebSockets (`/ws/dashboards/:dashboard_id`), and `/mcp`.
- **Authentication & Account Lifecycle**:
  - JWT (`HS256`) access and refresh tokens (`jsonwebtoken`) with `bcryptjs` password hashing.
  - Registration (auto-provisioning Company + SuperAdmin), login, logout, profile updates, password changes, and SMTP-backed forgot/reset password workflows (`nodemailer` wired to MailHog in Docker).
- **Dynamic RBAC & Multi-Tenancy**:
  - Database-backed roles and 30 granular permissions evaluated dynamically via `requirePermission(...)` and `access.manage`.
  - Viewer role scoping restricts navigation exclusively to Home, Dashboards, and Reports.
  - Strict `company_id` multi-tenant isolation and creator ownership checks across connections, queries, conversations, dashboards, and reports.
- **Live Database Connectors (`backend/src/mcp/`)**:
  - Dedicated TypeScript connectors for **PostgreSQL (`pg`)**, **MySQL / MariaDB (`mysql2`)**, **Microsoft SQL Server (`mssql`)**, **Oracle (`oracledb` thin mode)**, and **MongoDB (`mongodb`)**.
  - Node `node:crypto` AES-128-CBC + HMAC-SHA256 encryption 100% compatible with Fernet tokens for credentials at rest, connection testing, parallel batch health checks, and dynamic schema/table/column/foreign-key introspection.
- **MCP Server (`backend/src/mcpServer.ts`)**:
  - Powered by `@modelcontextprotocol/sdk`, mounted at `/mcp` (`/mcp/sse` & `/mcp/messages`), exposing `list_databases`, `get_schema`, `get_tables`, `get_table_details`, `execute_sql`, `query_data`, and `check_health` protected by `MCP_API_KEY`.

### 2. Agentic NL-to-SQL & BI Dashboard Engine
- **Multi-Provider LLM Fallback Chain (`llmService.ts`)**:
  - Automatic ordered provider resolution and failover:
    `OpenRouter` → `GroqCloud` → `Grok / xAI` → `Local Proxy` → `OpenAI` → `Local LLM (Ollama, default qwen2.5-coder:3b)` → optional `Mock` mode (`LLM_USE_MOCK=true`).
  - Automatic Docker host resolution (`localhost` / `127.0.0.1` → `ollama` or `host.docker.internal`).
- **Intelligent Query Pipeline (`queryService.ts`)**:
  - Dynamic schema context injection, categorical column profiling, join/CTE fan-out validation, SQL auto-repair loop, SQL explanation/optimization, natural language follow-up conversations, and saved query templates.
- **Automated & Interactive Dashboards (`dashboardService.ts`, `widgetPoller.ts`, `routes/ws.ts`)**:
  - One-click **Auto-Generate Dashboard** from database schema analysis plus manual widget creation.
  - Real-time timer-based widget polling (`WidgetPollManager`) streaming SHA-256 diffs to clients via authenticated WebSockets (`use-dashboard-ws.ts`).

### 3. Security Guard & Governance (`securityGuardService.ts`)
- **Read-Only Query Enforcement & Injection Defense**:
  - Strips SQL comments and string literals before inspecting against 21 DDL/DML/exfiltration rules and stacked-statement checks.
  - Detects 9 natural language prompt injection, jailbreak override, and RCE patterns.
- **Credential & Secret Exfiltration Prevention**:
  - Blocks queries and prompts targeting sensitive columns (`password`, `password_hash`, `passwd`, `secret_key`, `api_key`, etc.), paired with automatic result masking (`[PROTECTED_CREDENTIAL]`).
- **Automated Incident Response**:
  - Logs `SECURITY_VIOLATION_BLOCKED` in `audit_logs`, dispatches high-priority emails & in-app notifications to dynamically resolved SuperAdmins, and triggers the frontend `SecurityAlertModal`.

### 4. Frontend Application (`frontend/src/`)
- **Next.js App Router UI**: Next.js `16.3.0`, React `19`, TypeScript `5.7`, Tailwind CSS, Radix UI, Zustand, Recharts, and `react-grid-layout`.
- **Pages & Modules**: Auth flows, Home, AI Analytics Console (with Execution Trace modal), Multi-turn Conversations, Databases & Schema Explorer, Interactive Drag/Resize Dashboards, Activity Telemetry, Reports (PDF/print, CSV, JSON, HTML export), User Profile, and Admin Suite (`users`, `roles`, `audit`, `settings` with Compact Density, Motion, and High-Contrast accessibility toggles).

### 5. Containerization, Testing & CI
- **6-Service Docker Compose Stack**: `postgres:16-alpine`, `redis:7-alpine`, `mailhog`, `ollama:0.5.12`, Node.js `backend`, and Next.js `frontend`, with startup seeding (`dist/seed.js`).
- **Automated Verification**: Vitest + Supertest integration/security suite (`backend/tests/`), strict TypeScript checking (`tsc --noEmit` in both backend and frontend), and GitHub Actions CI (`.github/workflows/test.yml`).

---

## Key Engineering Challenges Overcome

1. **Full Backend Migration to Node.js + Express + TypeScript**: Ported all 12 API route domains, Kysely ORM schema (supporting both PostgreSQL 16 and in-memory `node:sqlite` for zero-dependency tests), Fernet-compatible cryptography, 5 database connectors, FastMCP-compatible MCP server, Security Guard, and LLM/Query/Dashboard engines while maintaining exact REST & WebSocket contract parity with the Next.js frontend.
2. **Multi-Dialect SQL Syntax Divergence**: Dialect-aware SQL fixups and limits for Oracle (`FETCH FIRST n ROWS ONLY`, `FROM DUAL`, `DESC NULLS LAST`), SQL Server (`SELECT TOP n`), PostgreSQL, MySQL, and SQLite.
3. **Chart Clipping, Blank Renders & Stringified Decimals**: Fixed blank Recharts containers, numeric coercion, top-slice pie chart label clipping (`outerRadius={65}`, `innerRadius={28}`), and scrollable widget containers.
4. **Prompt Injection & Credential Exfiltration Hardening**: Multi-layer SQL/NLP security guardrails, column masking, and automated SuperAdmin alerts.
5. **Multi-Tenant & Role Permission Isolation**: Strict `company_id` isolation across dashboards, queries, connections, activity telemetry, and user management—even for company-level admins with `access.manage`.

---

## Remaining Work & Known Gaps

1. **Snowflake, BigQuery & SQLite Live External Connectors**: `createConnectionSchema` accepts `snowflake`, `bigquery`, and `sqlite`, while `getConnector()` currently implements dedicated connectors for PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, and MongoDB.
2. **Backend Report Persistence & Scheduled Delivery**: The Reports page currently stores report snapshots in tenant-scoped browser `localStorage` without backend `/api/v1/reports` database persistence.
3. **Server-Side Redis Caching & Live `/health` Probes**: Caching currently runs client-side (`api-cache.ts`), and `/health` reports static service strings rather than live PostgreSQL/Redis/LLM probes.
4. **Automated Frontend Unit & E2E Test Suite**: Frontend runs `tsc --noEmit` and `next build`, with Jest/Vitest UI tests and Playwright E2E tests remaining.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js `16.3.0` (React `19`, Turbopack), TypeScript `5.7`, Tailwind CSS, Radix UI, Recharts `3.9`, `react-grid-layout`, Zustand, Zod |
| **Backend** | Node.js `24`, Express `4`, TypeScript `5.7`, Kysely ORM, `ws` WebSockets, Zod, `@modelcontextprotocol/sdk`, Vitest + Supertest |
| **Databases & Drivers** | PostgreSQL (`pg`), MySQL/MariaDB (`mysql2`), SQL Server (`mssql`), Oracle (`oracledb`), MongoDB (`mongodb`) |
| **Security** | JWT (`jsonwebtoken`), `bcryptjs`, Node `crypto` Fernet-compatible AES-128-CBC + HMAC-SHA256, Security Guard |
| **Infrastructure** | Docker & Docker Compose, PostgreSQL 16, Redis 7, MailHog, Ollama `0.5.12`, GitHub Actions CI |

---

## Quick Start (Docker Compose)

### 1. Configure Environment Variables
```bash
cp .env.example .env
```

Generate cryptographic keys (`SECRET_KEY`, `ENCRYPTION_KEY`, `MCP_API_KEY`) and configure `ADMIN_EMAIL` / `ADMIN_PASSWORD` plus your preferred LLM keys in `.env`.

### 2. Build and Start All Containers
```bash
docker compose build
docker compose up -d
```

If using local **Ollama**, pull the default model:
```bash
docker exec -it agentic-ollama ollama pull qwen2.5-coder:3b
```

### 3. Access the Services

| Service | URL |
| :--- | :--- |
| **Frontend Web App** | `http://localhost:3000` |
| **Backend API Base** | `http://localhost:8090/api/v1` |
| **Backend Health Endpoint** | `http://localhost:8090/health` |
| **MCP SSE Endpoint** | `http://localhost:8090/mcp/sse` |
| **MailHog Email UI** | `http://localhost:8025` |
| **Ollama API** | `http://localhost:8001` |

---

## Testing & Verification

### Backend Tests & Typecheck (Vitest + TypeScript)
```bash
cd backend
npm test          # Runs Vitest suite against in-memory node:sqlite
npm run typecheck # Runs tsc --noEmit
npm run build     # Compiles dist/
```

See [TESTING.md](TESTING.md) for test coverage details.

### Frontend Typecheck & Production Build
```bash
cd frontend
npm run lint      # Runs tsc --noEmit
npm run build     # Verifies Next.js production bundle
```

---

## Project Structure

```text
Data-Taker/
├── backend/
│   ├── src/
│   │   ├── db/                 # Kysely schema, Postgres + node:sqlite dialects, schema init
│   │   ├── mcp/                # PostgreSQL, MySQL, SQL Server, Oracle, MongoDB connectors
│   │   ├── middleware/         # Auth/RBAC middleware, Zod validation, global error handler
│   │   ├── routes/             # 12 Express REST routers + WebSocket dashboard router
│   │   ├── services/           # LLM, Query, Dashboard, Conversation, Security Guard, Poller, Email
│   │   ├── utils/              # Security (Fernet/JWT/bcrypt), error messages, serialization, fuzzy match
│   │   ├── app.ts              # Express app factory
│   │   ├── config.ts           # Environment settings & startup security checks
│   │   ├── mcpServer.ts        # @modelcontextprotocol/sdk server & API-key middleware
│   │   ├── seed.ts             # Idempotent DB seeder (30 perms, 4 roles, Default Company, admin)
│   │   └── server.ts           # HTTP + WebSocket entrypoint (:8090)
│   ├── tests/                  # Vitest + Supertest test suites
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/                    # Next.js App Router pages, Radix/Recharts UI, stores, hooks
│   ├── Dockerfile
│   └── package.json
├── .github/workflows/test.yml  # CI pipeline (backend typecheck/build/vitest + frontend lint/build)
├── docker-compose.yml          # 6-container orchestration
├── .env.example                # Environment variable template
└── TESTING.md                  # Testing documentation
```
