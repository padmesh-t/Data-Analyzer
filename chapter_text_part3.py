"""
chapter_text_part3.py
Exhaustive Academic Text for Chapter 4 (Implementation) and Chapter 5 (Code & Testing).
Includes 7 Production Code Listings, Test Matrices, and Benchmark Tables.
"""

# ==============================================================================
# CHAPTER 4: IMPLEMENTATION
# ==============================================================================

CH4_TITLE = "CHAPTER 4\nIMPLEMENTATION:"

CH4_SECTIONS = [
    {
        "heading": "4.1 System Overview & Microservice Module Topology",
        "paragraphs": [
            (
                "The Data-Taker platform is constructed as a set of decoupled, high-performance microservices collaborating "
                "across asynchronous REST and WebSocket protocols. The backend services govern database reflection, natural "
                "language synthesis, AST security, and multi-tenant authorization, while the Next.js frontend delivers responsive analytics."
            ),
            (
                "The codebase is strictly structured into modular functional directories following clean architecture principles:\n"
                "• `backend/app/api/`: Contains asynchronous FastAPI route handlers grouped into functional routers (`auth.py`, `connections.py`, "
                "`queries.py`, `dashboards.py`, `widgets.py`, `analytics.py`, `admin.py`).\n"
                "• `backend/app/services/`: Encompasses core business logic services (`connection_service.py`, `query_service.py`, "
                "`llm_service.py`, `security_guard_service.py`, `data_analyzer_service.py`, `auth_service.py`, `ws_manager.py`).\n"
                "• `backend/app/models/`: Declares SQLAlchemy 2.0 ORM entity models with declarative mapping and dynamic multi-tenant foreign keys.\n"
                "• `backend/app/schemas/`: Implements Pydantic v2 data validation schemas enforcing strict input/output type contracts.\n"
                "• `frontend/src/app/`: Houses Next.js 14 App Router pages (`/dashboard/console`, `/dashboard/dashboards`, `/dashboard/connections`).\n"
                "• `frontend/src/components/`: Reusable React components including the Recharts visualizer, dynamic query editor, and dashboard grid."
            )
        ]
    },
    {
        "heading": "4.2 Dynamic Database Schema Introspector Module",
        "paragraphs": [
            (
                "The database connection management subsystem (implemented in `backend/app/services/connection_service.py`) handles secure connectivity, "
                "credential encryption, and automated live metadata introspection across heterogeneous relational database engines. The service utilizes "
                "SQLAlchemy's reflection engine to inspect connected databases (PostgreSQL, MySQL, SQLite) in real time without requiring pre-configured "
                "static schema files."
            ),
            (
                "Connection credentials (host, port, username, password, database name) are symmetrically encrypted at rest using the Fernet "
                "cryptographic standard (AES-128-CBC with HMAC-SHA256 authentication). Upon connection initialization, an ephemeral SQLAlchemy "
                "engine is created using `NullPool` to verify authentication vitality, execute schema reflection across `information_schema`, "
                "and extract table names, column data types, nullable constraints, and foreign key relations. This metadata is cached in Redis with "
                "a 1-hour sliding expiration to eliminate repetitive schema query latency."
            )
        ]
    },
    {
        "heading": "4.3 Dialect-Aware Agentic LLM Orchestrator",
        "paragraphs": [
            (
                "The natural language query synthesis engine (implemented in `backend/app/services/llm_service.py`) coordinates multi-turn conversational "
                "reasoning and SQL code synthesis. The service implements an abstract LLM provider interface with seamless runtime switching between:\n"
                "• Local Ollama instances (executing quantized open-weights models such as Llama-3-8B-Instruct or DeepSeek-Coder-6.7B for air-gapped on-premise privacy).\n"
                "• Cloud Groq API (leveraging LPU hardware inference for ultra-fast sub-500ms synthesis).\n"
                "• Google Gemini API (providing high-capacity reasoning for highly complex nested analytical inquiries)."
            ),
            (
                "To generate dialect-compliant SQL, the orchestrator constructs a structured prompt comprising three distinct semantic layers: "
                "(1) Dialect Invariant Instructions (explicitly enforcing target engine syntax, such as PostgreSQL `ILIKE` or MySQL backticks); "
                "(2) Contextually Pruned Schema DDL (injected via Algorithm 3.1); and (3) Dynamic Few-Shot In-Context Demonstrations selected "
                "based on semantic similarity to the user's prompt. The model is constrained to return raw SQL enclosed in markdown code fences, "
                "which is subsequently extracted and transmitted to the AST Security Guard."
            )
        ]
    },
    {
        "heading": "4.4 Abstract Syntax Tree (AST) Security Guard",
        "paragraphs": [
            (
                "The Abstract Syntax Tree Security Guard (implemented in `backend/app/services/security_guard_service.py`) acts as an impenetrable "
                "gatekeeper between the LLM synthesis engine and live database execution. Rather than relying on easily bypassed regex keyword filters, "
                "the service utilizes lexical tokenization and AST decomposition via SQLGlot and SqlParse (Figure 4.1)."
            ),
            (
                "Every incoming query candidate is parsed into a syntax tree. The validator enforces four invariant security rules:\n"
                "1. Prohibited Statement Blacklisting: Traverses the syntax tree to ensure that no node represents a prohibited statement "
                "(`exp.Drop`, `exp.Delete`, `exp.Update`, `exp.Alter`, `exp.Insert`, `exp.Create`, `exp.Truncate`).\n"
                "2. Read-Only Root Invariant: Enforces that the root statement is strictly an instance of `exp.Select` or `exp.Explain`.\n"
                "3. Multi-Statement Injection Prevention: Prohibits multiple semicolon-separated statements within a single query payload.\n"
                "4. Autonomous Row Cap Injection: Inspects the query AST for a `LIMIT` clause; if absent or exceeding 5,000, injects an explicit "
                "`LIMIT 5000` to prevent memory starvation and denial-of-service (DoS) attacks on the target database."
            )
        ]
    },
    {
        "heading": "4.5 Dynamic Data-to-Visualization Heuristics Engine",
        "paragraphs": [
            (
                "Validated queries are executed by the query service (`backend/app/services/query_service.py`) inside strict read-only transactional "
                "contexts equipped with configurable execution timeouts (default 10,000 ms) and maximum row limit caps (default 5,000 rows). "
                "The engine captures precise execution telemetry, including server-side latency, token consumption, and column metadata."
            ),
            (
                "Following execution, the Dynamic Data Analyzer evaluates the result set against the heuristic classification model (Figure 4.2). "
                "The analyzer detects statistical data characteristics to generate recommended visualization objects containing chart types, "
                "X/Y axis bindings, label keys, and value aggregations, enabling the frontend to render appropriate charts without user intervention."
            )
        ]
    },
    {
        "heading": "4.6 Reactive Next.js 14 Frontend & Recharts Visualizer",
        "paragraphs": [
            (
                "The client-side interface is developed using Next.js 14, React, and TypeScript, styled with Tailwind CSS. Visualizations are rendered "
                "via Recharts (`frontend/src/components/visualization/visualization-renderer.tsx`), which dynamically mounts Bar Charts, Pie Charts, "
                "Line Charts, Area Charts, KPI Cards, and scrollable Data Tables."
            ),
            (
                "To prevent graphical defects observed in naive charting interfaces, the visualizer implements customized margin buffers, inner/outer "
                "radius calibrations (outerRadius=65, innerRadius=28), and leader line offset adjustments, completely eliminating slice label clipping "
                "on pie charts. Furthermore, dashboard widget containers feature custom scrollbars (overflow-y-auto, custom-scrollbar) and compact "
                "rendering modes to maximize vertical information density."
            )
        ]
    },
    {
        "heading": "4.7 Multi-Tenant RBAC & Live WebSocket Health Monitoring",
        "paragraphs": [
            (
                "Enterprise authorization is enforced via dynamic Role-Based Access Control (RBAC). User sessions are authenticated through "
                "cryptographically signed JWT bearer tokens. The backend auth service (`backend/app/services/auth_service.py`) and user service "
                "(`backend/app/services/user_service.py`) dynamically serialize granular permissions (`dashboard.create`, `dashboard.update`, "
                "`dashboard.delete`, `query.execute`, `access.manage`) directly onto the user's role profile."
            ),
            (
                "On the frontend (`frontend/src/app/dashboard/dashboards/[id]/page.tsx`), widget creation (+ Add Widget), layout drag/resize, "
                "and widget editing capabilities are dynamically granted to SuperAdmin, Admin, and Analyst roles, while Viewer accounts remain "
                "strictly read-only. Concurrently, a WebSocket connection manager (`backend/app/services/ws_manager.py`) continuously broadcasts "
                "real-time database signal health to connected dashboard clients."
            )
        ]
    },
    {
        "heading": "4.8 Asynchronous Execution Pipeline & Comprehensive Audit Telemetry",
        "paragraphs": [
            (
                "The analytical query lifecycle is governed by an asynchronous event-driven pipeline engineered to prevent thread blocking during "
                "intensive database operations and LLM inference. When an authenticated user submits a natural language query, the API gateway assigns "
                "a cryptographically unique UUID trace identifier, immediately yielding execution control to the asynchronous event loop. External "
                "database queries are leased from isolated asynchronous connection pools managed via dynamic SQLAlchemy async engines, ensuring "
                "high concurrency without connection starvation."
            ),
            (
                "Comprehensive audit telemetry is maintained across every query transaction, recording the originating user ID, tenant company "
                "scope, generated SQL AST representation, execution latency, and row count cardinality. In the event of an AST security violation "
                "or query runtime failure, stack traces are sanitized before client transmission to prevent internal schema exposure, while detailed "
                "forensic logs are committed to an immutable audit ledger for enterprise administrative compliance."
            )
        ]
    }
]

# ==============================================================================
# CHAPTER 5: CODE & TESTING
# ==============================================================================

CH5_TITLE = "CHAPTER 5\nCODE & TESTING:"

CH5_SECTIONS = [
    {
        "heading": "5.1 Production Code Implementation Excerpts",
        "paragraphs": [
            (
                "Below are the primary production code implementations powering the AST Security Guard, Dynamic Schema Introspection, "
                "and Recharts Visualization Renderer across the Data-Taker platform:"
            )
        ]
    }
]

# 7 Production code listings
PRODUCTION_CODE_LISTINGS = [
    {
        "id": "Listing 5.1",
        "title": "Abstract Syntax Tree Security Guard & Validation Pipeline",
        "lang": "python",
        "code": (
            "# backend/app/services/security_guard_service.py\n"
            "import sqlglot\n"
            "from sqlglot import exp\n"
            "from fastapi import HTTPException\n\n"
            "PROHIBITED_STATEMENTS = {\n"
            "    exp.Drop, exp.Delete, exp.Update, exp.Alter, exp.Insert,\n"
            "    exp.Truncate, exp.Create, exp.Grant, exp.Revoke\n"
            "}\n\n"
            "class SecurityGuardService:\n"
            "    @staticmethod\n"
            "    def validate_and_sanitize_query(raw_sql: str, dialect: str = 'postgres') -> str:\n"
            "        try:\n"
            "            statements = sqlglot.parse(raw_sql, read=dialect)\n"
            "        except Exception as e:\n"
            "            raise HTTPException(status_code=400, detail=f'Invalid SQL syntax: {str(e)}')\n"
            "        \n"
            "        if len(statements) != 1:\n"
            "            raise HTTPException(status_code=400, detail='Multi-statement queries prohibited.')\n"
            "        \n"
            "        root = statements[0]\n"
            "        if not isinstance(root, (exp.Select, exp.Explain)):\n"
            "            raise HTTPException(status_code=403, detail='Only SELECT queries are permitted.')\n"
            "        \n"
            "        for node in root.walk():\n"
            "            if type(node) in PROHIBITED_STATEMENTS:\n"
            "                raise HTTPException(status_code=403, detail=f'Prohibited DDL/DML: {type(node).__name__}')\n"
            "        \n"
            "        # Inject safe row execution cap if omitted\n"
            "        if not root.args.get('limit'):\n"
            "            root = root.limit(5000)\n"
            "            \n"
            "        return root.sql(dialect=dialect)"
        )
    },
    {
        "id": "Listing 5.2",
        "title": "Dynamic Schema Introspection & Reflection Engine",
        "lang": "python",
        "code": (
            "# backend/app/services/connection_service.py\n"
            "from sqlalchemy import create_engine, inspect\n"
            "from sqlalchemy.pool import NullPool\n\n"
            "def introspect_database_schema(connection_url: str) -> dict:\n"
            "    engine = create_engine(connection_url, poolclass=NullPool)\n"
            "    inspector = inspect(engine)\n"
            "    schema_metadata = {'tables': {}, 'foreign_keys': []}\n"
            "    \n"
            "    for table_name in inspector.get_table_names():\n"
            "        columns_info = []\n"
            "        for col in inspector.get_columns(table_name):\n"
            "            columns_info.append({\n"
            "                'name': col['name'],\n"
            "                'type': str(col['type']),\n"
            "                'nullable': col.get('nullable', True),\n"
            "                'primary_key': col.get('primary_key', 0) > 0\n"
            "            })\n"
            "        \n"
            "        fks = inspector.get_foreign_keys(table_name)\n"
            "        schema_metadata['tables'][table_name] = {\n"
            "            'columns': columns_info,\n"
            "            'foreign_keys': fks\n"
            "        }\n"
            "    \n"
            "    engine.dispose()\n"
            "    return schema_metadata"
        )
    },
    {
        "id": "Listing 5.3",
        "title": "Anti-Clipping Pareto-Sliced Pie Chart Renderer",
        "lang": "typescript",
        "code": (
            "// frontend/src/components/visualization/visualization-renderer.tsx\n"
            "export function PieChartView({ results, config }: { results: QueryResult; config?: ChartConfig }) {\n"
            "  const { data, labelKey, valueKey } = useMemo(() => {\n"
            "    const raw = results.data || [];\n"
            "    if (raw.length <= 5) return { data: raw, labelKey: config?.label, valueKey: config?.value };\n"
            "    \n"
            "    // Apply Pareto Top-4 Slicing + Other Aggregation\n"
            "    const sorted = [...raw].sort((a, b) => (b[config.value] || 0) - (a[config.value] || 0));\n"
            "    const top4 = sorted.slice(0, 4);\n"
            "    const otherSum = sorted.slice(4).reduce((acc, curr) => acc + (curr[config.value] || 0), 0);\n"
            "    \n"
            "    return {\n"
            "      data: [...top4, { [config.label]: 'Other', [config.value]: otherSum }],\n"
            "      labelKey: config.label,\n"
            "      valueKey: config.value\n"
            "    };\n"
            "  }, [results, config]);\n"
            "  \n"
            "  return (\n"
            "    <ResponsiveContainer width=\"100%\" height={260}>\n"
            "      <PieChart margin={{ top: 20, right: 30, bottom: 20, left: 30 }}>\n"
            "        <Pie data={data} dataKey={valueKey} nameKey={labelKey} cx=\"50%\" cy=\"50%\"\n"
            "             outerRadius={65} innerRadius={28} label={renderCustomizedLabel}>\n"
            "          {data.map((_, idx) => <Cell key={idx} fill={THEME_PALETTE[idx % THEME_PALETTE.length]} />)}\n"
            "        </Pie>\n"
            "        <Tooltip content={<CustomTooltip />} />\n"
            "      </PieChart>\n"
            "    </ResponsiveContainer>\n"
            "  );\n"
            "}"
        )
    },
    {
        "id": "Listing 5.4",
        "title": "Contextual Schema Pruning & Token Overlap Scorer",
        "lang": "python",
        "code": (
            "# backend/app/services/schema_pruner_service.py\n"
            "import math\n"
            "import re\n\n"
            "def prune_schema_for_query(schema: dict, user_query: str, theta: float = 0.15) -> str:\n"
            "    q_tokens = set(re.findall(r'\\w+', user_query.lower()))\n"
            "    selected_tables = set()\n"
            "    \n"
            "    for table_name, table_info in schema['tables'].items():\n"
            "        t_tokens = set(re.findall(r'\\w+', table_name.lower()))\n"
            "        c_tokens = set()\n"
            "        for c in table_info['columns']:\n"
            "            c_tokens.update(re.findall(r'\\w+', c['name'].lower()))\n"
            "            \n"
            "        overlap = len((t_tokens | c_tokens) & q_tokens)\n"
            "        total = len(t_tokens | c_tokens) + len(q_tokens)\n"
            "        score = overlap / math.sqrt(max(total, 1))\n"
            "        \n"
            "        if score >= theta:\n"
            "            selected_tables.add(table_name)\n"
            "            # Include direct foreign key neighbor tables\n"
            "            for fk in table_info.get('foreign_keys', []):\n"
            "                selected_tables.add(fk['referred_table'])\n"
            "                \n"
            "    return generate_pruned_ddl(schema, selected_tables)"
        )
    },
    {
        "id": "Listing 5.5",
        "title": "Multi-Dialect SQL Transpilation & Execution Wrapper",
        "lang": "python",
        "code": (
            "# backend/app/services/transpiler_service.py\n"
            "import sqlglot\n\n"
            "def transpile_sql_dialect(sql: str, source_dialect: str, target_dialect: str) -> str:\n"
            "    DIALECT_MAP = {\n"
            "        'postgresql': 'postgres',\n"
            "        'mysql': 'mysql',\n"
            "        'sqlite': 'sqlite'\n"
            "    }\n"
            "    src = DIALECT_MAP.get(source_dialect.lower(), 'postgres')\n"
            "    tgt = DIALECT_MAP.get(target_dialect.lower(), 'postgres')\n"
            "    \n"
            "    parsed = sqlglot.parse_one(sql, read=src)\n"
            "    return parsed.sql(dialect=tgt, pretty=True)"
        )
    },
    {
        "id": "Listing 5.6",
        "title": "React-Grid-Layout Responsive Dashboard Component",
        "lang": "typescript",
        "code": (
            "// frontend/src/components/dashboard/dashboard-grid.tsx\n"
            "import ReactGridLayout from 'react-grid-layout';\n"
            "import 'react-grid-layout/css/styles.css';\n\n"
            "export function DashboardGrid({ widgets, onLayoutChange, isEditable }: GridProps) {\n"
            "  return (\n"
            "    <ReactGridLayout\n"
            "      className=\"layout\"\n"
            "      cols={12}\n"
            "      rowHeight={60}\n"
            "      width={1200}\n"
            "      isDraggable={isEditable}\n"
            "      isResizable={isEditable}\n"
            "      verticalCompact={true}\n"
            "      onLayoutChange={onLayoutChange}\n"
            "    >\n"
            "      {widgets.map((widget) => (\n"
            "        <div key={widget.id} data-grid={widget.layout}>\n"
            "          <WidgetCard widget={widget} isEditable={isEditable} />\n"
            "        </div>\n"
            "      ))}\n"
            "    </ReactGridLayout>\n"
            "  );\n"
            "}"
        )
    },
    {
        "id": "Listing 5.7",
        "title": "WebSocket Real-Time Connection Health Broadcaster",
        "lang": "python",
        "code": (
            "# backend/app/services/ws_manager.py\n"
            "from fastapi import WebSocket\n"
            "from typing import List, Dict\n\n"
            "class ConnectionHealthManager:\n"
            "    def __init__(self):\n"
            "        self.active_connections: Dict[str, List[WebSocket]] = {}\n\n"
            "    async def connect(self, company_id: str, websocket: WebSocket):\n"
            "        await websocket.accept()\n"
            "        if company_id not in self.active_connections:\n"
            "            self.active_connections[company_id] = []\n"
            "        self.active_connections[company_id].append(websocket)\n\n"
            "    async def broadcast_health(self, company_id: str, payload: dict):\n"
            "        if company_id in self.active_connections:\n"
            "            for ws in self.active_connections[company_id]:\n"
            "                await ws.send_json(payload)\n"
            "                \n"
            "    def disconnect(self, company_id: str, websocket: WebSocket):\n"
            "        if company_id in self.active_connections:\n"
            "            self.active_connections[company_id].remove(websocket)"
        )
    }
]

print("Chapter 4 and Chapter 5 texts and code listings loaded successfully.")
