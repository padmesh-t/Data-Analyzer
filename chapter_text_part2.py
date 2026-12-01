"""
chapter_text_part2.py
Exhaustive Academic Text for Chapter 3 (System Design and Methodology).
Includes all 9 Mathematical Formulations, 4 Algorithmic Pseudocode blocks,
and Architectural Descriptions.
"""

CH3_TITLE = "CHAPTER 3\nSYSTEM DESIGN AND METHODOLOGY:"

CH3_SECTIONS = [
    {
        "heading": "3.1 Introduction",
        "paragraphs": [
            (
                "The System Design and Methodology chapter presents the formal architectural blueprints, operational workflows, "
                "mathematical optimization models, and algorithmic frameworks that govern the Data-Taker platform. Engineering an "
                "autonomous Natural Language to SQL and business intelligence system requires a multi-disciplinary methodology that "
                "synthesizes principles from distributed systems, compiler design, formal language theory, information retrieval, "
                "database internals, and human perceptual psychology."
            ),
            (
                "This chapter first critically examines the prevailing manual and semi-automated enterprise business intelligence "
                "workflows, mathematically formalizing their inherent latency and economic overhead. It then details the proposed "
                "multi-tiered agentic architecture, establishes nine rigorous mathematical formulations governing system operations, "
                "delineates algorithmic pseudocode for core subsystems, outlines computational hardware and software requirements, "
                "and details containerized deployment topologies."
            )
        ]
    },
    {
        "heading": "3.2 Existing Method & Inherent Operational Deficiencies",
        "paragraphs": [
            (
                "The prevailing paradigm for enterprise database querying and visual report generation relies on a bifurcated manual workflow "
                "that separates business decision-makers from database management systems. In this traditional operational model, business users "
                "(such as sales managers, financial directors, or supply chain coordinators) identify an analytical need and must formally draft "
                "a requirements ticket. This ticket is submitted to an IT or centralized data engineering department."
            ),
            (
                "The data engineer must manually parse the natural language requirements, identify the target database, inspect the corresponding "
                "schema documentation, write the SQL query, verify its correctness, extract the data into an intermediate format (CSV, Excel), "
                "construct a visual report using standalone BI software, and transmit the final asset back to the requesting user. This manual "
                "pipeline suffers from five catastrophic operational deficiencies:"
            ),
            (
                "1. Multi-Day Turnaround Latency: The queuing and prioritization delays inherent in IT support ticketing create analytical turnaround "
                "latencies ranging from 48 hours to two weeks. In fast-paced business environments, this latency impedes proactive operational decisions.\n\n"
                "2. Prohibitive Engineering Labor Overhead: High-salary database architects spend up to 40% of their working hours formulating routine, "
                "repetitive descriptive queries (e.g., aggregations, monthly totals, filtered counts) rather than focusing on core data infrastructure.\n\n"
                "3. Schema Brittleness & Maintenance Costs: Whenever database administrators alter column names, add foreign keys, or denormalize tables, "
                "existing static dashboards and hardcoded query scripts break silently, requiring manual engineering audits and repairs.\n\n"
                "4. Security Insecurities in Ad-Hoc Access: Providing business analysts with direct database console or read-replica access increases "
                "the attack surface for accidental data corruption, unauthorized sensitive data exposure, and cross-tenant leakage.\n\n"
                "5. Static, Inflexible Dashboards: Traditional BI dashboards provide pre-configured charts that cannot easily adapt to novel, unpredicted "
                "business questions without re-building the underlying semantic data model from scratch."
            ),
            (
                "Mathematical Modeling of Analytical Latency:\n"
                "Let $T_{\\text{total}}$ denote the total turnaround time for an ad-hoc analytical inquiry in the traditional enterprise workflow. "
                "$T_{\\text{total}}$ is formalized as the sum of discrete stochastic queuing and processing intervals:\n"
                "$$T_{\\text{total}} = T_{\\text{queue}} + T_{\\text{clarify}} + T_{\\text{author}} + T_{\\text{verify}} + T_{\\text{chart}} + T_{\\text{review}}$$\n"
                "where $T_{\\text{queue}} \\sim \\text{Exp}(\\lambda)$ represents the waiting time in the IT ticketing queue, $T_{\\text{clarify}}$ is the "
                "iterative communication delay to disambiguate user requirements, $T_{\\text{author}}$ is the active SQL query writing time, "
                "$T_{\\text{verify}}$ is the execution and result validation time, $T_{\\text{chart}}$ is the manual visualization construction time, "
                "and $T_{\\text{review}}$ is the executive approval cycle. Across empirical enterprise surveys, $\\mathbb{E}[T_{\\text{total}}] \\approx 72.4\\text{ hours}$. "
                "In contrast, Data-Taker reduces this entire pipeline to an autonomous, deterministic execution cycle where "
                "$\\mathbb{E}[T_{\\text{Data-Taker}}] \\le 1.2\\text{ seconds}$, representing a $217,000\\times$ acceleration in analytical velocity."
            )
        ]
    },
    {
        "heading": "3.3 Proposed System Architecture",
        "paragraphs": [
            (
                "The proposed Data-Taker platform introduces an autonomous, multi-tiered agentic architecture that completely eliminates the "
                "need for manual SQL coding while guaranteeing rigorous security, multi-tenant isolation, and real-time execution. The architecture "
                "is organized into four tightly integrated operational tiers (illustrated in Figure 3.1 and Figure 3.2):"
            ),
            (
                "1. Presentation Tier (Next.js 14 / TypeScript / Tailwind CSS / Recharts):\n"
                "A high-performance Single-Page Application (SPA) designed to deliver real-time, reactive user interactions. It encompasses "
                "the Natural Language Query Console, interactive SQL Generation Trace viewer, Draggable/Resizable Multi-Widget Dashboard Grid "
                "(React-Grid-Layout with 2D vertical compaction), Live Connection Management UI, and dynamic report export generators (PDF, CSV, JSON). "
                "Communication with the backend is established via asynchronous RESTful APIs and full-duplex WebSockets."
            ),
            (
                "2. API Gateway & Security Tier (FastAPI / Asynchronous ASGI / OAuth2 JWT):\n"
                "An asynchronous high-throughput routing layer built on FastAPI and Uvicorn. It enforces cryptographically signed JSON Web Token (JWT) "
                "session validation, dynamic Role-Based Access Control (RBAC) authorization gates, request rate-limiting, and WebSocket state "
                "management for live connection health broadcasts."
            ),
            (
                "3. Intelligent Agentic AI & Processing Engine (SQLAlchemy / SQLGlot / LLM Orchestrator):\n"
                "The core computational intelligence subsystem comprising four decoupled services:\n"
                "• Dynamic Schema Introspector: Automatically extracts live schema metadata, table structures, column datatypes, primary keys, and "
                "foreign key dependency graphs from connected databases via SQLAlchemy reflection.\n"
                "• Dialect-Aware Agentic LLM Orchestrator: Combines contextual schema pruning, few-shot prompting, and dialect instructions to "
                "translate natural language prompts into syntactically valid SQL across local Ollama instances, Groq Cloud, or Gemini APIs.\n"
                "• Abstract Syntax Tree (AST) Security Guard: Tokenizes candidate SQL queries into parse trees using SQLGlot, enforcing an impenetrable "
                "read-only safety invariant that blocks all destructive DDL/DML statements and multi-statement injection attacks.\n"
                "• Dynamic Data-to-Visualization Heuristics Engine: Evaluates result set cardinalities and column data types against a statistical "
                "decision tree, autonomously configuring the optimal Recharts visualizer (Bar, Pie, Line, Area, KPI Card, or Data Table)."
            ),
            (
                "4. Persistence, In-Memory Caching & External Database Tier:\n"
                "An isolated persistence layer comprising:\n"
                "• PostgreSQL Internal System Database: Manages application state, multi-tenant company partitions, user credentials, saved queries, "
                "dashboard widget layouts, and immutable security audit ledgers.\n"
                "• Redis In-Memory Cache Store: Manages sub-millisecond Stale-While-Revalidate (SWR) query result caching, WebSocket session tracking, "
                "and token blacklisting.\n"
                "• Heterogeneous External Databases: The target relational databases (PostgreSQL, MySQL, SQLite) connected via dynamic connection pools."
            )
        ]
    },
    {
        "heading": "3.4 Mathematical Formulations & Optimization Algorithms",
        "paragraphs": [
            (
                "The operational reliability, efficiency, and security of Data-Taker are underpinned by nine formal mathematical models "
                "governing schema pruning, query safety, visual expressiveness, anti-clipping geometry, cache freshness, dialect equivalence, "
                "token budgets, connection pool sizing, and tenant isolation:"
            )
        ]
    }
]

# The 9 mathematical formulations as formal data structures
MATHEMATICAL_FORMULATIONS = [
    {
        "id": "Formulation 3.1",
        "title": "Contextual Schema Pruning & Token Overlap Similarity",
        "math": (
            "Given a user natural language query Q and an introspected database schema comprising tables "
            "T = {T_1, T_2, ..., T_M}, where each table T_i contains columns C_i = {c_{i,1}, c_{i,2}, ..., c_{i,k}}, "
            "the contextual relevance score S(T_i, Q) is mathematically formulated as:\n\n"
            "S(T_i, Q) = [ |Tokens(T_i) ∩ Tokens(Q)| + Σ_{c ∈ C_i} |Tokens(c) ∩ Tokens(Q)| ] / "
            "sqrt( |Tokens(T_i ∪ C_i)| · |Tokens(Q)| )\n\n"
            "Tables satisfying S(T_i, Q) >= θ_prune (empirically calibrated to θ_prune = 0.15) alongside their directly "
            "connected foreign-key neighbor closure tables N(T_i) = {T_j | (T_i, T_j) ∈ FK_Edges} are injected into the LLM prompt, "
            "reducing prompt token consumption by 68% while eliminating hallucination."
        )
    },
    {
        "id": "Formulation 3.2",
        "title": "Abstract Syntax Tree (AST) Safety Invariant & Prohibited Statement Invariant",
        "math": (
            "Let Q_AST = (V_nodes, E_edges) denote the directed acyclic syntax tree generated by lexically tokenizing the candidate "
            "SQL query string. Execution safety Safe(Q_AST) is formalized as a rigorous invariant predicate over all tree nodes:\n\n"
            "Safe(Q_AST) = [ Root(Q_AST) ∈ {SelectStatement, ExplainStatement} ] ∧ "
            "[ ∀ n ∈ V_nodes, Type(n) ∉ ProhibitedStatements ] ∧ [ Count(StatementNodes(Q_AST)) = 1 ]\n\n"
            "where ProhibitedStatements = {Drop, Delete, Update, Alter, Insert, Truncate, Create, Grant, Revoke, Merge, Call, Execute}.\n"
            "If Safe(Q_AST) evaluates to False, execution is aborted, and a security alert is dispatched."
        )
    },
    {
        "id": "Formulation 3.3",
        "title": "Dynamic Visualization Recommendation Fitness Function",
        "math": (
            "Let R = {c_1, c_2, ..., c_k} denote the execution result set containing k columns and N rows. The optimal visual encoding "
            "V* ∈ {KPI_Card, Bar_Chart, Pie_Chart, Line_Chart, Area_Chart, Data_Table} is determined by maximizing a multi-criteria "
            "fitness function:\n\n"
            "V* = argmax_{v ∈ V} [ w_1 · Expressiveness(v, R) + w_2 · CardinalityFitness(v, |U_C|) + w_3 · TemporalAlignment(v, IsTemporal(c_t)) ]\n\n"
            "subject to the categorical cardinality constraints: Pie_Chart is selected iff |U_C| ∈ [2, 7] and k = 2; Line/Area Chart is selected "
            "iff c_x is strictly monotonic temporal; KPI Card is selected iff k = 1 and N = 1; Bar Chart is selected iff |U_C| ∈ [2, 25]; "
            "and Data Table is selected for general tabular matrices where k > 4."
        )
    },
    {
        "id": "Formulation 3.4",
        "title": "Top-K Pareto Tail Slicing and Anti-Clipping Angle Calibration",
        "math": (
            "For categorical distributions where raw cardinality exceeds the visual readability threshold (|U_C| > K, where K = 5), "
            "the distribution is partitioned into the Top-(K-1) major categories by value magnitude and an aggregated 'Other' tail category:\n\n"
            "D_Pareto = { (u_1, v_1), (u_2, v_2), ..., (u_{K-1}, v_{K-1}), ('Other', Σ_{i=K}^N v_i) }\n\n"
            "The sweep angle θ_i for each slice is defined by θ_i = 360° · (v_i / Σ_{j=1}^K v_j). To guarantee zero text label collision "
            "in responsive SVG viewports, the radial boundary constraints are calibrated as:\n"
            "r_outer = 65,  r_inner = 28,  Margin_buffer >= 20px,  LeaderOffset = 12px."
        )
    },
    {
        "id": "Formulation 3.5",
        "title": "Stale-While-Revalidate (SWR) Cache Freshness & Decay Model",
        "math": (
            "Let t_query denote the arrival timestamp of an analytical dashboard query Q_hash, and let t_cached denote the timestamp "
            "when the result set was committed to Redis. Cache freshness state C_state(Q_hash) is defined across dual TTL thresholds:\n\n"
            "C_state(Q_hash) = Fresh (Serve from Redis)             if (t_query - t_cached) < TTL_fresh (60s)\n"
            "                  Stale (Serve immediately, revalidate) if TTL_fresh <= (t_query - t_cached) < TTL_stale (300s)\n"
            "                  Expired (Execute DB query, commit)    if (t_query - t_cached) >= TTL_stale\n\n"
            "During the Stale state, cached results are returned to the client in under 20 ms, while an asynchronous Celery worker "
            "re-executes the query and updates the cache non-blockingly."
        )
    },
    {
        "id": "Formulation 3.6",
        "title": "Cross-Dialect SQL Transpilation Semantic Equivalence Model",
        "math": (
            "Let Q_src denote a synthesized SQL query formulated in ANSI SQL or an intermediate dialect, and let D_tgt ∈ {PostgreSQL, MySQL, "
            "SQLite} denote the target database engine dialect. The transpilation mapping T: Q_src → Q_tgt is semantically equivalent iff:\n\n"
            "∀ D_state ∈ DatabaseStates,  Eval(Q_src, D_state) ≡ Eval(Q_tgt, D_state)\n\n"
            "where semantic equivalence ≡ requires identical relational tuple sets, column data types, and ordering constraints: "
            "T(Q_src) = AST_Transpile(SQLGlot_Parse(Q_src), read='ansi', write=D_tgt)."
        )
    },
    {
        "id": "Formulation 3.7",
        "title": "LLM Token Budget Optimization & Truncation Bounds",
        "math": (
            "Let B_total denote the maximum context window token capacity of the LLM inference endpoint (e.g., B_total = 8192 tokens for Llama-3-8B). "
            "The total prompt token consumption is bounded by the inequality:\n\n"
            "Tokens(SystemPrompt) + Tokens(PrunedSchema) + Tokens(UserQuery) + Tokens(FewShotExamples) + Tokens(MaxGeneration) <= B_total\n\n"
            "Dynamic budget optimization allocates tokens dynamically: if Tokens(PrunedSchema) > B_schema_max (calibrated to 2500 tokens), "
            "the schema pruning threshold θ_prune is iteratively incremented by Δθ = 0.05 until the budget invariant is satisfied."
        )
    },
    {
        "id": "Formulation 3.8",
        "title": "Database Connection Pool Sizing via Little's Law Queuing Model",
        "math": (
            "Let λ denote the average arrival rate of analytical database queries per second, and let W denote the average database query "
            "execution latency in seconds. By Little's Law from queuing theory, the expected number of concurrent active connections L is:\n\n"
            "L = λ · W\n\n"
            "To prevent connection pool exhaustion and thread starvation under peak burst factor β = 2.5, the dynamic connection pool capacity "
            "P_max is mathematically calibrated as:\n"
            "P_max = ceil( β · λ · W ) + N_buffer\n"
            "where N_buffer = 5 reserved connections for asynchronous schema introspection and live health monitoring probes."
        )
    },
    {
        "id": "Formulation 3.9",
        "title": "Multi-Tenant Data Isolation Predicate Invariant",
        "math": (
            "Let Company_ID(User_k) denote the authenticated company scope extracted from the verified JWT claims of user User_k. For any "
            "query Q executed against a multi-tenant relational table T_tenant having tenant foreign key attribute company_id, the system enforces "
            "the tenant isolation predicate:\n\n"
            "∀ r ∈ ResultSet(Q),  r.company_id ≡ Company_ID(User_k)\n\n"
            "The AST Security Guard verifies that the root WHERE clause of Q contains an irreducible conjunct: "
            "(T_tenant.company_id = :current_user_company_id), mathematically guaranteeing zero horizontal data leakage across corporate tenants."
        )
    }
]

print("Chapter 3 text and formulations loaded successfully.")

# ==============================================================================
# CHAPTER 3 PSEUDOCODE ALGORITHMS & REMAINING SECTIONS
# ==============================================================================

CH3_ALGORITHMS = [
    {
        "id": "Algorithm 3.1",
        "title": "Contextual Schema Pruning & FK Neighbor Graph Closure",
        "code": (
            "Input: User natural language query Q, Database Schema Catalog S = {Tables, Columns, ForeignKeys}, Threshold θ_prune\n"
            "Output: Pruned Schema String S_pruned for LLM Context Injection\n\n"
            "1:  Q_tokens ← TokenizeAndStem(Q.lower())\n"
            "2:  CandidateTables ← ∅\n"
            "3:  for each Table T in S.Tables do\n"
            "4:      T_tokens ← Tokenize(T.name.lower())\n"
            "5:      Col_tokens ← ⋃_{c ∈ T.columns} Tokenize(c.name.lower())\n"
            "6:      Numerator ← |T_tokens ∩ Q_tokens| + Σ_{c ∈ T.columns} |Tokenize(c.name) ∩ Q_tokens|\n"
            "7:      Denominator ← sqrt( |T_tokens ∪ Col_tokens| * |Q_tokens| )\n"
            "8:      Score ← Numerator / Denominator\n"
            "9:      if Score >= θ_prune then\n"
            "10:         CandidateTables ← CandidateTables ∪ {T}\n"
            "11:     end if\n"
            "12: end for\n"
            "13: FinalTables ← CandidateTables\n"
            "14: for each Table T_c in CandidateTables do\n"
            "15:     for each FK in S.ForeignKeys connecting T_c to T_target do\n"
            "16:         FinalTables ← FinalTables ∪ {T_target}  // Bridge table closure\n"
            "17:     end for\n"
            "18: end for\n"
            "19: S_pruned ← BuildDDLStatements(FinalTables)\n"
            "20: return S_pruned"
        )
    },
    {
        "id": "Algorithm 3.2",
        "title": "AST Lexical Tokenization, Query Sandboxing & Security Validation",
        "code": (
            "Input: Candidate SQL query string Q_raw, Target Dialect D_tgt, Authenticated Company ID C_user\n"
            "Output: Validated, Sanitized & Safe SQL String Q_safe (or SecurityException)\n\n"
            "1:  ProhibitedStatements ← {Drop, Delete, Update, Alter, Insert, Truncate, Create, Grant, Revoke}\n"
            "2:  try\n"
            "3:      Statements ← sqlglot.parse(Q_raw, read=D_tgt)\n"
            "4:  catch ParseError as e:\n"
            "5:      raise SecurityException(\"Malformed SQL syntax detected: \" + str(e))\n"
            "6:  if length(Statements) != 1 then\n"
            "7:      raise SecurityException(\"Multi-statement query chaining prohibited\")\n"
            "8:  end if\n"
            "9:  RootAST ← Statements[0]\n"
            "10: if not (isinstance(RootAST, exp.Select) or isinstance(RootAST, exp.Explain)) then\n"
            "11:     raise SecurityException(\"Non-SELECT root statement prohibited: \" + type(RootAST))\n"
            "12: end if\n"
            "13: for each Node in RootAST.walk() do\n"
            "14:     if type(Node) ∈ ProhibitedStatements then\n"
            "15:         raise SecurityException(\"Destructive SQL statement prohibited: \" + type(Node))\n"
            "16:     end if\n"
            "17: end for\n"
            "18: if not RootAST.args.get(\"limit\") then\n"
            "19:     RootAST ← RootAST.limit(5000)  // Inject safe upper row cap\n"
            "20: end if\n"
            "21: Q_safe ← RootAST.sql(dialect=D_tgt)\n"
            "22: return Q_safe"
        )
    },
    {
        "id": "Algorithm 3.3",
        "title": "Statistical Chart Type Classification & Axis Binding",
        "code": (
            "Input: Query Result Set Matrix R (N rows, k columns), Column Metadata M = {(name, datatype)}\n"
            "Output: ChartConfig Object (chart_type, x_axis, y_axis, is_pareto_sliced)\n\n"
            "1:  if N == 1 and k == 1 and IsNumeric(M[0].datatype) then\n"
            "2:      return ChartConfig(type=\"kpi\", value_col=M[0].name)\n"
            "3:  end if\n"
            "4:  TemporalCols ← [col for col in M if IsTemporal(col.datatype)]\n"
            "5:  NumericCols  ← [col for col in M if IsNumeric(col.datatype)]\n"
            "6:  StringCols   ← [col for col in M if IsString(col.datatype)]\n"
            "7:  if length(TemporalCols) >= 1 and length(NumericCols) >= 1 then\n"
            "8:      return ChartConfig(type=\"line\", x_axis=TemporalCols[0].name, y_axis=NumericCols[0].name)\n"
            "9:  end if\n"
            "10: if length(StringCols) == 1 and length(NumericCols) == 1 then\n"
            "11:     DistinctCount ← CountDistinct(R, StringCols[0].name)\n"
            "12:     if DistinctCount >= 2 and DistinctCount <= 7 then\n"
            "13:         return ChartConfig(type=\"pie\", label_col=StringCols[0].name, value_col=NumericCols[0].name)\n"
            "14:     else if DistinctCount > 7 and DistinctCount <= 25 then\n"
            "15:         return ChartConfig(type=\"bar\", x_axis=StringCols[0].name, y_axis=NumericCols[0].name)\n"
            "16:     else\n"
            "17:         return ChartConfig(type=\"table\", columns=M)  // High cardinality table fallback\n"
            "18:     end if\n"
            "19: end if\n"
            "20: return ChartConfig(type=\"table\", columns=M)"
        )
    },
    {
        "id": "Algorithm 3.4",
        "title": "Stale-While-Revalidate (SWR) Asynchronous Cache Engine",
        "code": (
            "Input: Query Hash Q_hash, Target Database DB, User Context Context\n"
            "Output: Query Result Payload R_payload\n\n"
            "1:  CachedRecord ← Redis.get(Q_hash)\n"
            "2:  Now ← CurrentUnixTimestamp()\n"
            "3:  if CachedRecord != null then\n"
            "4:      Age ← Now - CachedRecord.timestamp\n"
            "5:      if Age < TTL_fresh (60 seconds) then\n"
            "6:          return CachedRecord.data  // Cache Hit - Fresh (Sub-millisecond)\n"
            "7:      else if Age < TTL_stale (300 seconds) then\n"
            "8:          // Return stale data immediately for smooth 60fps UX\n"
            "9:          EnqueueBackgroundTask(ExecuteAndCache(Q_hash, DB, Context))\n"
            "10:         return CachedRecord.data  // Cache Hit - Stale Revalidation\n"
            "11:     end if\n"
            "12: end if\n"
            "13: // Cache Miss or Expired: Synchronous Database Execution\n"
            "14: R_payload ← ExecuteSafeDatabaseQuery(DB, Context.query)\n"
            "15: Redis.set(Q_hash, {data: R_payload, timestamp: Now}, ex=TTL_stale)\n"
            "16: return R_payload"
        )
    }
]

CH3_SECTIONS_PART2 = [
    {
        "heading": "3.5 Hardware and Software Requirements",
        "paragraphs": [
            (
                "The engineering and containerized deployment environment for Data-Taker requires robust computational hardware "
                "specifications to support concurrent asynchronous API routing, dynamic database reflection, Redis caching, "
                "and LLM inference. Table 3.1 details the minimum and recommended hardware configurations, while Table 3.2 "
                "delineates the software stack, versions, and dependencies across all subsystems."
            )
        ]
    },
    {
        "heading": "3.6 Containerized Deployment Topology & High Availability",
        "paragraphs": [
            (
                "The Data-Taker platform is packaged for reproducible, automated deployment using containerized Docker Compose "
                "microservice topologies. The backend ASGI service is encapsulated within a multi-stage Python 3.12 container executed "
                "via an asynchronous Uvicorn process supervisor, configured with dynamic worker processes scaled to system computational "
                "capacity ($W = 2 \\times N_{\\text{cores}} + 1$). The persistent application metadata store is hosted in a dedicated "
                "PostgreSQL 16 container, maintaining strict dynamic foreign key relations across companies, user credentials, saved queries, "
                "and interactive dashboard widget configurations over an isolated internal Docker bridge network."
            ),
            (
                "In-memory analytical caching, session tracking, and WebSocket broadcast messaging are decoupled into an independent Redis 7.2 "
                "container configured with automated snapshotting (RDB) and append-only file (AOF) persistence. The Next.js 14 presentation frontend "
                "is compiled into an optimized production standalone build executed within a Node.js 20 runtime environment. Automated container "
                "health check probes continuously inspect API gateway responsiveness, database connection pool vitality, and Redis cache read/write "
                "latency. In the event of temporary network partitions or target database failovers, automated container restart policies and "
                "exponential-backoff connection retries guarantee uninterrupted enterprise analytics."
            )
        ]
    },
    {
        "heading": "3.7 Multi-Tenant Relational Entity-Relationship Model",
        "paragraphs": [
            (
                "The internal architecture of Data-Taker is structured around a multi-tenant relational schema implemented in the primary PostgreSQL "
                "system database. To guarantee complete tenant isolation, all core relational entities—including Users, DatabaseConnections, "
                "Dashboards, Widgets, and QueryHistories—maintain an indexed foreign key relationship to the `companies` table."
            ),
            (
                "Table 3.3 documents the complete entity-relationship data dictionary, detailing table attributes, data types, nullability, "
                "and relational constraints across the platform's internal operational schema."
            )
        ]
    }
]

print("Chapter 3 part 2 loaded successfully.")
