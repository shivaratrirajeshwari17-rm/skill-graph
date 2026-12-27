# SkillGraph Architecture

## System Boundaries

```mermaid
flowchart TB
  subgraph Client["React + Vite Client (client/)"]
    UI["Pages, Components, Recharts"]
    Axios["Single Axios Instance\n(In-memory JWT + shared 401 refresh lock)"]
  end

  subgraph API["Express + TypeScript API (server/)"]
    MW["Helmet, CORS, CSRF, Rate Limit,\nNoSQL Sanitizer, Zod, Request ID"]
    Auth["JWT + Rotating Refresh Tokens\n(Family Reuse Detection)"]
    Routes["/api/v1/* Routers"]
    AiClient["AiServiceClient\n(Timeouts, Safe Retry, Service Key)"]
  end

  subgraph AI["FastAPI AI Service (ai-service/)"]
    KeyGuard["X-Internal-Service-Key Guard"]
    Parser["pdfplumber In-Memory Parser\n(1/2-col + section detection)"]
    Extractor["3-Tier Extractor\n(spaCy + implies + MiniLM)"]
    Engines["Matching, Career Ranker,\nResources, Projects, Roadmap"]
  end

  DB[("MongoDB Atlas\n(10+ Mongoose collections)")]
  Data["data/ (Single Source of Truth)\ndatasetVersion: 1.0.0"]

  UI --> Axios
  Axios -->|"/api/v1 (same-origin proxy)"| MW
  MW --> Auth --> Routes
  Routes --> DB
  Routes --> AiClient
  AiClient -->|"HTTP + X-Request-Id"| KeyGuard
  KeyGuard --> Parser & Extractor & Engines
  Data -.->|"read-only load at startup"| AI
  Data -.->|"idempotent seed script"| DB
```

## Key Architectural Invariants

1. **Browser calls only Express.** FastAPI is never exposed directly to browsers and requires `X-Internal-Service-Key`.
2. **Express owns auth, authorization, and all database writes.** FastAPI is stateless and has no MongoDB driver.
3. **Dataset single source of truth (`data/`).** Both services reference the same versioned taxonomy. Every stored analysis records `datasetVersion`, `modelVersion`, and `scoringVersion`.
4. **Zero raw resume persistence.** Uploaded PDFs are buffered in memory via Multer, forwarded to FastAPI (`BytesIO`), and discarded immediately. Resume text is never logged.
5. **Cross-service contract enforcement.** FastAPI exports `docs/ai-openapi.json`; Express tests verify Zod schemas stay property-identical.
6. **Request tracing.** `X-Request-Id` is validated/generated in Express, propagated to FastAPI, returned in responses, and attached to every structured JSON error envelope.
