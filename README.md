# AI-Based Natural Language to SQL & Business Intelligence Dashboard System (Data-Taker)

An enterprise-ready, multi-tenant **Natural Language to SQL (NL-to-SQL)** and **Business Intelligence (BI) Dashboard** platform built with **FastAPI**, **Next.js (React 19 + TypeScript)**, **SQLAlchemy**, **FastMCP**, and a **multi-provider LLM fallback chain**.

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
|                               FastAPI Backend (:8090)                             |
|  - Auth & RBAC: HTTPBearer, JWT (HS256), bcrypt, require_permission()             |
|  - Security Guard: DDL/DML blocking, Prompt Injection & Exfiltration protection   |
|  - Query & Dashboard Engines: Dialect-aware NL-to-SQL, Heuristic Auto-Dashboards  |
|  - FastMCP Server (/mcp): Streamable HTTP / SSE / stdio database tools            |
+-----------------------------------------------------------------------------------+
        |                              |                              |
        v                              v                              v
+----------------+          +--------------------+         +------------------------+
| App Metadata   |          | Multi-Provider LLM |         | Live External Engines  |
| PostgreSQL 16  |          | Fallback Chain     |         | - PostgreSQL           |
| Redis 7        |          | OpenRouter -> Groq |         | - MySQL / MariaDB      |
| MailHog (SMTP) |          | -> Grok/xAI ->     |         | - Microsoft SQL Server |
|                |          | Local Proxy ->     |         | - Oracle               |
|                |          | OpenAI -> Ollama   |         | - MongoDB              |
+----------------+          +--------------------+         +------------------------+
```

---

## Completed Features & Capabilities

### 1. Backend API & Core Services (`backend/app/`)
- **Modular FastAPI Architecture**: 12 REST API route modules under `/api/v1/` (`auth`, `users`, `roles`, `permissions`, `audit`, `connections`, `queries`, `conversations`, `templates`, `dashboards`, `activity`, `notifications`), plus `/health`, WebSockets (`/ws`), and `/mcp`.
- **Authentication & Account Lifecycle**:
  - JWT (`HS256`) access and refresh tokens with `bcrypt` password hashing.
  - Registration, login, logout, profile updates, password changes, and SMTP-backed forgot/reset password workflows (`email_service.py` integrated with MailHog in local Docker).
- **Dynamic RBAC & Multi-Tenancy**:
  - Database-backed roles and granular permissions evaluated dynamically via `require_permission(...)` and `access.manage`.
  - Viewer role scoping restricts navigation exclusively to Home, Dashboards, and Reports.
  - Strict `company_id` multi-tenant isolation and creator ownership checks across connections, queries, conversations, dashboards, and reports.
- **Live Database Connectors (`backend/app/mcp/`)**:
  - Full connectors for **PostgreSQL**, **MySQL / MariaDB**, **Microsoft SQL Server**, **Oracle**, and **MongoDB**.
  - Fernet-encrypted database credentials at rest, connection testing, parallel batch health checks, and dynamic schema/table/column/foreign-key introspection.
- **FastMCP Server (`backend/app/mcp_server.py`)**:
  - Mounted at `/mcp` (also runnable via `stdio`), exposing `list_databases`, `get_schema`, `get_tables`, `get_table_details`, `execute_sql`, and `query_data` protected by `MCP_API_KEY`.

### 2. Agentic NL-to-SQL & BI Dashboard Engine
- **Multi-Provider LLM Fallback Chain (`llm_service.py`)**:
  - Automatic ordered provider resolution and failover:
    `OpenRouter` → `GroqCloud` → `Grok / xAI` → `Local Proxy` → `OpenAI` → `Local LLM (Ollama, default qwen2.5-coder:3b)` → optional `Mock` mode (`LLM_USE_MOCK=true`).
  - Automatic Docker host resolution (`localhost` / `127.0.0.1` → `ollama` or `host.docker.internal`) when running containerized.
- **Intelligent Query Pipeline (`query_service.py`)**:
  - Dynamic schema context injection, categorical column profiling, single-table priority and join validation, `"of each"` / multi-group breakdown enforcement, follow-up conversation chains, SQL explanation/optimization, execution trace verification, and saved query templates.
- **Automated & Interactive Dashboards (`dashboard_service.py`, `widget_poller.py`, `ws.py`)**:
  - One-click **Auto-Generate Dashboard** directly from database schema analysis (supporting topic-focused schema filtering and whole-database fallback) plus manual widget creation.
  - Real-time widget polling (`WidgetPollManager`) streaming changes to clients via authenticated WebSockets (`use-dashboard-ws.ts`).

### 3. Security Guard & Governance (`security_guard_service.py`)
- **Read-Only Query Enforcement & Injection Defense**:
  - Strips SQL comments and literals before inspecting for destructive DDL/DML (`DROP`, `TRUNCATE`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, `MERGE`, `GRANT/REVOKE`, `EXEC/CALL`, `XP_CMDSHELL`, file read/write commands).
  - Detects natural language prompt injections, jailbreak overrides, and remote code execution attempts.
- **Credential & Secret Exfiltration Prevention**:
  - Blocks queries and prompts targeting sensitive columns (`password`, `password_hash`, `passwd`, `secret_key`, `api_key`, `private_key`, `auth_token`, `cvv`, `ssn`, etc.), paired with schema redaction and data masking.
- **Automated Incident Response**:
  - Logs `SECURITY_VIOLATION_BLOCKED` entries in the audit log, dispatches high-priority emails & in-app notifications to dynamically resolved SuperAdmins, and triggers the frontend `SecurityAlertModal`.

### 4. Frontend Application (`frontend/src/`)
- **Modern Next.js App Router UI**: Built with Next.js `16.3.0`, React `19`, TypeScript, Tailwind CSS, Radix UI, Zustand, Recharts, and `react-grid-layout`.
- **Implemented Pages & Modules**:
  - **Authentication**: `/login`, `/register`, `/forgot-password`, `/reset-password`.
  - **Analytics Workspace**: `/dashboard` (Home), `/dashboard/analytics` (NL-to-SQL Console with Execution Trace & Verification modal), `/dashboard/conversations` & `[id]` (Multi-turn conversational BI).
  - **Data & Dashboards**: `/dashboard/databases` & `[id]` (Connection manager & schema explorer), `/dashboard/dashboards` & `[id]` (Draggable/resizable live widget grids with scrollable containers and sticky headers).
  - **Governance, Reports & Settings**: `/dashboard/activity`, `/dashboard/reports` (Dashboard snapshot generator with full-page preview and PDF/print, CSV, JSON, HTML export), `/dashboard/profile`, and `/admin/*` (`users`, `roles`, `audit`, `settings` with live Compact Density, Motion, and High-Contrast accessibility toggles).
- **Client Caching & Error Handling**: In-memory Stale-While-Revalidate cache (`api-cache.ts`), normalized FastAPI validation error handling in UI toasts, confirmation dialogs on all delete actions, and dark/light theming.

### 5. Containerization, Testing & CI
- **6-Service Docker Compose Stack**: `postgres:16-alpine`, `redis:7-alpine`, `mailhog`, `ollama:0.5.12`, `backend`, and `frontend`, with automated startup seeding (`seed.py`).
- **Automated Verification**:
  - **17 backend Pytest modules** (`backend/tests/`) covering API auth gates, adversarial penetration testing, RBAC, multi-tenancy, ownership scoping, MCP auth & security guard, LLM provider fallback chains, grouped aggregations, heuristics/dialects, and notifications.
  - **GitHub Actions CI** (`.github/workflows/test.yml`) running `pytest` against PostgreSQL and `npm run lint` (`tsc --noEmit`) + `npm run build` on the frontend.

---

## Key Engineering Challenges Overcome

1. **Multi-Dialect SQL Syntax Divergence**:
   - Eliminated hardcoded `LIMIT 100` and `SELECT 1 WHERE 1=0` failures on **Oracle** (`FETCH FIRST 100 ROWS ONLY`, `FROM DUAL`) and **SQL Server** (`SELECT TOP 100`) by parameterizing heuristic fallback generators per dialect.
2. **Chart Clipping, Blank Renders & Stringified Decimals**:
   - Fixed blank Recharts containers caused by missing responsive heights, coerced stringified database decimals into numeric types for plotting, resolved top-slice pie chart label clipping with calibrated radii/margins (`outerRadius={65}`, `innerRadius={28}`), and enabled scrollable widget bodies (`overflow-y-auto`) with sticky table headers.
3. **LLM Accuracy, Broken Joins & Domain Bias**:
   - Removed leaked domain-specific stop-words from categorical entity extraction, prioritized single-table queries over erroneous cross-table string joins, and enforced multi-group aggregation for `"of each"` breakdown prompts instead of `LIMIT 1` results.
4. **Prompt Injection & Credential Exfiltration Hardening**:
   - Broadened NLP injection and sensitive-column regex guards, guarded the Execution Trace modal against unverified queries, and wired instant SuperAdmin audit + email + in-app alerts.
5. **Docker Networking & Local LLM Routing**:
   - Added runtime host resolution so containerized backend workers seamlessly communicate with Ollama (`ollama:11434`) or host-bound OpenAI-compatible proxies (`host.docker.internal`).
6. **Tenant Isolation & Role Permission Consistency**:
   - Fixed auto-generated dashboards to inherit `company_id` properly, restored `RoleInUser` permission resolution for widget creation across SuperAdmin/Admin/Analyst roles, and cleaned up duplicate role assignments.

---

## Remaining Work & Known Gaps

1. **Snowflake, BigQuery & SQLite Live Connectors**:
   - `DatabaseConnectionRequest` (`backend/app/schemas/connection.py`) accepts `snowflake`, `bigquery`, and `sqlite`, but `get_connector()` (`backend/app/services/connection_service.py`) currently implements dedicated connectors only for PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, and MongoDB (remaining types fall back to `PostgreSQLConnector`).
2. **Backend Report Persistence & Scheduled Delivery**:
   - The Reports module (`frontend/src/app/dashboard/reports/page.tsx`) builds and exports reports (PDF/print, CSV, JSON, HTML) from live widgets and saves snapshots in tenant-scoped browser `localStorage`; there is no backend `/api/v1/reports` persistence table or scheduled email report delivery yet.
3. **Server-Side Redis Caching & Live `/health` Probes**:
   - Redis 7 is deployed in Docker Compose and configured via `REDIS_URL`, but query caching currently operates client-side (`frontend/src/lib/api-cache.ts`), and `/health` in `backend/app/main.py` returns static service status strings rather than active PostgreSQL/Redis/LLM liveness probes.
4. **Versioned Alembic Migrations**:
   - `backend/alembic/` is initialized, while `backend/app/main.py` currently creates tables via `Base.metadata.create_all(bind=engine)` on startup rather than executing checked-in Alembic migration revisions.
5. **Automated Frontend Unit & E2E Test Suite**:
   - Frontend validation currently runs static TypeScript checks (`npm run lint` -> `tsc --noEmit`) and Next.js production builds (`npm run build`); Jest/Vitest component tests and Playwright E2E tests are not yet implemented.
6. **Repository Root Cleanup**:
   - Documentation/report generation scripts (`build_*.py`, `chapter_text*.py`, `report_*.py`, `export_pdf.ps1`) currently sit alongside project configuration files in the repository root and can be archived or moved to a `docs/` or `scripts/` folder.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js `16.3.0` (Turbopack), React `19`, TypeScript `5.7`, Tailwind CSS, Radix UI, Recharts `3.9`, `react-grid-layout`, Zustand, Zod |
| **Backend** | Python `3.11+`, FastAPI, Uvicorn, SQLAlchemy `2.0.36`, Pydantic `v2`, FastMCP (`mcp`), Pytest |
| **Databases & Drivers** | PostgreSQL (`psycopg2-binary`), MySQL/MariaDB (`pymysql`), SQL Server (`pymssql`), Oracle (`oracledb`), MongoDB (`pymongo`) |
| **Security** | JWT (`python-jose`), `bcrypt` / `passlib`, `cryptography` (Fernet), multi-layer SQL & prompt Security Guard |
| **Infrastructure** | Docker & Docker Compose, PostgreSQL 16, Redis 7, MailHog, Ollama `0.5.12`, GitHub Actions CI |

---

## Quick Start (Docker Compose)

### 1. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root (and `backend/.env` if running locally outside Docker) and set strong cryptographic keys:

```bash
cp .env.example .env
```

Generate required keys using Python:
```bash
# SECRET_KEY
python -c "import secrets; print(secrets.token_urlsafe(64))"

# ENCRYPTION_KEY (32-byte Fernet key)
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# MCP_API_KEY
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Update `.env` with your generated keys, `ADMIN_EMAIL` / `ADMIN_PASSWORD` (for initial superadmin seeding), and any desired LLM API key (`OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GROK_API_KEY`, `OPENAI_API_KEY`, or leave blank to use local Ollama).

### 2. Build and Start All Containers
```bash
docker compose build
docker compose up -d
```

If using local **Ollama**, pull the default coding model into the running Ollama container:
```bash
docker exec -it agentic-ollama ollama pull qwen2.5-coder:3b
```

### 3. Access the Services

| Service | URL |
| :--- | :--- |
| **Frontend Web App** | `http://localhost:3000` |
| **Backend API Docs (Swagger)** | `http://localhost:8090/docs` |
| **Backend Health Endpoint** | `http://localhost:8090/health` |
| **FastMCP Endpoint** | `http://localhost:8090/mcp` |
| **MailHog Email UI (Password Resets & Alerts)** | `http://localhost:8025` |
| **Ollama API** | `http://localhost:8001` |

---

## Environment Configuration

Key variables read via `backend/app/config.py` and `docker-compose.yml`:

- **Core & Security**: `DATABASE_URL`, `REDIS_URL`, `SECRET_KEY`, `ENCRYPTION_KEY`, `MCP_API_KEY`, `MCP_ENABLED`, `USE_MCP_TOOLS`, `CORS_ORIGINS`
- **Seeding & Email**: `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`, `FRONTEND_URL`
- **LLM Routing**: `LLM_PROVIDER` (`auto`, `openrouter`, `groq`, `grok`, `local_proxy`, `openai`, `local`, `mock`), `LLM_USE_MOCK`, `LLM_MODEL`, `VLLM_API_URL`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GROK_API_KEY`, `LOCAL_PROXY_URL`, `OPENAI_API_KEY`
- **Frontend**: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`

---

## Testing & Verification

### Backend Test Suite (Pytest)
Tests run against an in-memory SQLite database configured in `backend/tests/conftest.py` (no external PostgreSQL or Redis instance required locally):

```bash
cd backend
python -m pytest -v
```

See [TESTING.md](TESTING.md) for coverage options and test fixture conventions.

### Frontend Typecheck & Production Build
```bash
cd frontend
npm run lint    # Runs tsc --noEmit
npm run build   # Verifies Next.js production bundle
```

---

## Project Structure

```text
Data-Taker/
├── backend/
│   ├── alembic/                # Alembic migration environment
│   ├── app/
│   │   ├── api/                # REST endpoints & WebSocket router (/ws)
│   │   ├── mcp/                # PostgreSQL, MySQL, SQL Server, Oracle, MongoDB connectors
│   │   ├── models/             # SQLAlchemy ORM models
│   │   ├── schemas/            # Pydantic request/response schemas
│   │   ├── services/           # LLM, Query, Dashboard, Security Guard, RBAC, Poller, Email
│   │   ├── utils/              # Security utilities (JWT, bcrypt, Fernet) & error formatters
│   │   ├── config.py           # Pydantic BaseSettings configuration
│   │   ├── main.py             # FastAPI app entrypoint & FastMCP mount
│   │   └── mcp_server.py       # FastMCP server tool definitions
│   ├── tests/                  # 17 Pytest unit, integration, RBAC & security test suites
│   ├── Dockerfile
│   ├── requirements.txt
│   └── seed.py                 # Initial company, roles, permissions, and admin seed script
├── frontend/
│   ├── src/
│   │   ├── app/                # Next.js App Router pages (auth, dashboard, admin)
│   │   ├── components/         # UI primitives, layout, auth forms, Recharts renderer, alerts
│   │   ├── hooks/              # WebSocket hooks (use-dashboard-ws)
│   │   ├── lib/                # API client & SWR in-memory cache
│   │   ├── store/              # Zustand auth & theme stores
│   │   └── types/              # TypeScript API definitions
│   ├── Dockerfile
│   └── package.json
├── .github/workflows/test.yml  # CI pipeline (pytest + tsc + next build)
├── docker-compose.yml          # Multi-container orchestration
├── .env.example                # Environment variable template
└── TESTING.md                  # Backend testing guide
```
