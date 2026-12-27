# SkillGraph

An explainable AI-powered skill gap analysis, career recommendation, and learning roadmap platform built as a full-stack + ML portfolio project.

> **Deployment Status:** Not yet deployed to a public URL. Production deployment templates (`client/vercel.json`, `render.yaml`, `ai-service/Dockerfile`) and host memory guidance are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Problem & Core Features

Keyword scanners treat a single resume mention as proof of mastery and hide why scores happen. SkillGraph separates extraction from proficiency and keeps every score reproducible from stored inputs:

- **Privacy-first PDF parsing:** In-memory `pdfplumber` validation (4 MB, 10 pages, MIME + `%PDF-` signature, rejects encrypted/corrupt/image-only PDFs), 1- and 2-column layout ordering, section detection. Raw PDFs are never stored or logged.
- **Three-tier NLP skill extraction:**
  - `explicit`: `spacy` (`en_core_web_sm`) `PhraseMatcher` over canonical names and aliases (keeps `Java` ≠ `JavaScript`, guards ambiguous `C`, `R`, `Go`, filters negation/aspiration).
  - `inferred`: curated `implies` rules applied strictly to explicit skills.
  - `suggested`: `all-MiniLM-L6-v2` cosine similarity between resume lines and skill descriptions.
  - Only user-confirmed skills feed scores.
- **Reproducible gap analysis:** Weighted direct + curated transfer coverage (`"related experience"`), evidence factor weighting (`0.4` / `0.5` / `0.8` / `0.9`), `"any one of"` groups, priority ranking with dependent-gap boost, readiness bands with an explicit *"not a hiring guarantee"* disclaimer, and a **"How was this calculated?"** breakdown.
- **Career ranking & planning:** Content-based fit score (excludes name, email, gender, age, photo, address), prerequisite-aware topological roadmap with weekly packing and history preservation, resource ranking (max 3 varied types per skill), greedy weighted set-cover project selection.
- **Progress, Analytics & Security:** Recharts visualizations with accessible text alternatives (explicitly flagging dataset/scoring version changes), append-only event log, Argon2/bcrypt-compatible hashing (`bcryptjs`), 15-min in-memory JWT + rotating `httpOnly` refresh cookie with family reuse detection, double-submit CSRF, ownership checks, Admin RBAC with no resume-content access, data export, and cascading account deletion.

## Architecture

```mermaid
flowchart LR
  Browser["React + Vite Client\n(Vercel /api rewrite)"] -->|"HTTPS /api/v1\nfirst-party cookies + CSRF"| Express["Express + TypeScript API\n(Auth, RBAC, Ownership, Writes)"]
  Express -->|"X-Internal-Service-Key\nX-Request-Id"| FastAPI["FastAPI AI Service\n(Stateless NLP & Scoring)"]
  Express --> Mongo[("MongoDB Atlas")]
  FastAPI -.->|"read-only"| Data["data/ v1.0.0\n(156 skills, 10 roles)"]
  Express -.->|"idempotent seed"| Data
```

## Tech Stack

- **Frontend (`client/`):** React 19, Vite 8, TypeScript 5.9, Tailwind CSS v4, React Router 7, Axios (shared 401 refresh lock), Recharts, Lucide React
- **Main API (`server/`):** Node.js, Express 5, TypeScript, Mongoose 9, MongoDB, Zod, JWT + `bcryptjs`, Helmet, CORS, Pino, Multer (memory storage)
- **AI Service (`ai-service/`):** Python, FastAPI, Pydantic v2, `pdfplumber`, `spaCy` (`en_core_web_sm`), `sentence-transformers` (`all-MiniLM-L6-v2`), CPU-only PyTorch, NumPy, Pandas, scikit-learn
- **Testing & CI:** `pytest`, Vitest + Supertest + `mongodb-memory-server`, React Testing Library, Playwright (E2E + accessibility audit), GitHub Actions

## Local Setup

Copy the environment templates (never commit `.env` files):

```powershell
Copy-Item .env.example .env
Copy-Item server\.env.example server\.env
Copy-Item ai-service\.env.example ai-service\.env
Copy-Item client\.env.example client\.env
```

### Environment Variables

| Service | Key Variables |
| :--- | :--- |
| `ai-service/` | `AI_ENV`, `INTERNAL_SERVICE_KEY`, `DATASET_PATH`, `LOG_LEVEL` |
| `server/` | `NODE_ENV`, `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `AI_SERVICE_URL`, `INTERNAL_SERVICE_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATASET_PATH` |
| `client/` | `VITE_API_BASE_URL` (defaults to `/api/v1`), `VITE_DEV_PROXY_TARGET` (local dev proxy) |

### Running Locally

```powershell
# 1. AI service
cd ai-service
python -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
.\.venv\Scripts\python -m spacy download en_core_web_sm
.\.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Seed catalog into MongoDB (requires MONGODB_URI in server/.env)
cd server
npm install
npm run seed

# Optional synthetic demo account (never hardcode credentials)
# $env:DEMO_USER_EMAIL="demo@example.com"; $env:DEMO_USER_PASSWORD="ChangeMe123!"
# npx tsx src/scripts/seedDemo.ts

# 3. Express API
npm run dev

# 4. React Client
cd client
npm install
npm run dev
```

*(For local testing without MongoDB Atlas, `npx tsx tests/e2eServer.ts` inside `server/` boots Express with a seeded in-memory MongoDB.)*

### Docker Compose

```bash
docker compose --profile with-mongo up --build
```

## Verification & Test Commands

```powershell
# Dataset validation & live URL checks
python data/validate.py
python data/validate.py --check-urls
.\ai-service\.venv\Scripts\pytest data/tests

# AI service
cd ai-service
.\.venv\Scripts\ruff check app tests scripts
.\.venv\Scripts\pytest -v

# Server
cd server
npm run lint
npm run typecheck
npm test
npm run build

# Client
cd client
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Scoring Formulas & Worked Example

```text
direct_i   = min(u_i / r_i, 1)
transfer_i = max over related skills s: transfer(s, i) * min(u_s / r_i, 1)
coverage_i = max(direct_i, transfer_i)

matchScore    = 100 * sum(w_i * coverage_i) / sum(w_i)
evidenceScore = sum(w_i * coverage_i * e_i) / sum(w_i * coverage_i)   # 0 if denominator = 0
priority_i    = w_i * (1 - coverage_i) * (1 + 0.1 * dependents_i)
```

**Verified unit test:** Python (`w=3, r=3, u=3, e=0.8`), SQL (`w=3, r=3, u=2, e=0.5`), Docker (`w=2, r=2, u=0`), Git (`w=1, r=2, u=2, e=0.4`), no transfer:
- `matchScore = 100 * (3 + 2 + 0 + 1) / 9 = 66.67`
- `evidenceScore = (2.4 + 1.0 + 0 + 0.4) / 6 = 0.633`
- Priority: Docker (`2.0`) ranked above SQL (`1.0`)
- Readiness band: **Approaching** (platform estimate, not a hiring guarantee)

## Measured Evaluation Results (`datasetVersion: 1.0.0`)

> **Label Status:** `DRAFT_AWAITING_USER_REVIEW` — Results below are actually measured against synthetic draft labels in `evaluation/`; regenerate with the scripts in `evaluation/scripts/` after reviewing ground truth.

**Extraction ablation (18 held-out test resumes, `all-MiniLM-L6-v2` + `en_core_web_sm`):**

| Stage | Precision | Recall | F1 |
| :--- | :---: | :---: | :---: |
| `exact_keywords` | 0.9100 | 0.5353 | 0.6741 |
| `phrasematcher_aliases` | 0.9847 | 0.7588 | 0.8571 |
| `phrasematcher_plus_inferred` | 0.9876 | 0.9353 | 0.9607 |
| `full_three_tier` | 0.9641 | 0.9471 | 0.9555 |

- Negation / aspiration / ambiguous-term traps excluded (test): **12/12 (100.00%)**
- Parsing: **0.00% failure rate (0/36)**, **100.00% layout detection (36/36)**, section F1 **0.8537**
- Career ranking (40 profiles, 10 roles, default `0.7/0.2/0.1`): **Top-1 = 0.9500**, **Top-3 = 1.0000**, **MRR = 0.9750**
- Roadmap property checks (10/10 roles) & monotonicity (10/10 roles): **PASS**
- Pronoun-change delta: `matchScore` **0.0**, `semanticSimilarity` **0.0341**
- Peak RSS memory (Python + spaCy + `all-MiniLM-L6-v2` + 156 skills): **661.7 MB**
- Local CPU latency (p50 / p95): `analyze_role` **1.13 / 1.60 ms**, `parse_and_extract` **138.34 / 296.87 ms**, `recommend_careers` **251.04 / 362.01 ms**, `build_roadmap` **852.32 / 1262.95 ms**

See [evaluation/reports/extraction_eval.md](evaluation/reports/extraction_eval.md) and [evaluation/reports/full_eval.md](evaluation/reports/full_eval.md) for full tables and error analysis.

## Datasets & Attribution

`data/` (`datasetVersion: 1.0.0`) contains **156 canonical skills**, **10 engineering/data roles**, **58 live-verified free resources**, and **15 practice projects**.

- Adapted from **O*NET® Content Model** (USDOL/ETA, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). O*NET® is a trademark of USDOL/ETA. Modified by SkillGraph; USDOL/ETA has not endorsed these modifications.
- Uses the **ESCO classification of the European Commission** (Commission Decision 2011/833/EU, [esco.ec.europa.eu](https://esco.ec.europa.eu/)). Modified and extended by SkillGraph.

See [data/README.md](data/README.md) for curated-by-judgment disclosures and omitted unverified URLs.

## Security, Privacy & Limitations

- Raw PDFs are never persisted or logged; admin feedback endpoints omit resume snippets and PII.
- Access tokens live only in memory; refresh tokens are SHA-256 hashed in MongoDB with rotation and family reuse revocation.
- Limitations: synthetic clean text PDFs overestimate real-world graphic/table resume parsing; `semanticSimilarity` still shows minor sensitivity (`0.0341`) to pronoun wording inside free-text experience summaries; self-checked projects never label skills "verified".

## Documentation Index

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API.md](docs/API.md)
- [docs/ALGORITHMS.md](docs/ALGORITHMS.md)
- [docs/DATASETS.md](docs/DATASETS.md)
- [docs/EVALUATION.md](docs/EVALUATION.md)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [docs/DECISIONS.md](docs/DECISIONS.md)
- [docs/INTERVIEW.md](docs/INTERVIEW.md)
- [docs/SPEC.md](docs/SPEC.md)

## Stretch Roadmap (Post-MVP Deployment)

- DOCX resume upload
- Job-description paste & compare
- Shareable read-only skill gap report
- Optional quiz-based skill verification
