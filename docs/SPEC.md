# SkillGraph: Master Development Prompt for Google Antigravity

Saved verbatim from the Phase 0 specification PDF for ongoing reference.

## 0. Role and working rules

You are a senior full-stack and ML engineer. Build **SkillGraph**, an AI-powered skill gap analysis and career recommendation platform, as a working, production-style portfolio project.

Rules that apply to every phase:

1. Implement real NLP and recommendation logic. No hardcoded predictions, mock analysis in production paths, or random scores. Test fixtures must live only in test folders.
2. Every score must be reproducible from stored inputs and explainable to the user.
3. Never present an inferred skill as explicitly stated. Never treat a keyword match as proof of proficiency or job readiness.
4. Never invent courses, URLs, ratings, dataset contents or evaluation results. Mark anything unverified.
5. Before writing code, inspect the workspace. Do not overwrite, move or delete unrelated files. Ask before any destructive action.
6. Work in the phases in section 19. At the end of each phase, run the tests, report what passed and failed, then stop and wait for my approval.
7. Use current stable library versions, pin them, and check official documentation when unsure of an API.
8. Never commit secrets. Provide `.env.example` files.
9. Record design decisions in `docs/DECISIONS.md` so I can explain them in interviews.

## 1. Requirements and roles

A user can: register and log in; build a profile (education, experience, interests, weekly study hours); upload a resume; review and correct extracted skills; rate proficiency; choose a target role; see a skill gap analysis; get ranked career recommendations; follow a learning roadmap; get resources and projects; record progress; view analytics; export or delete their data.

| Role | Permissions |
| :--- | :--- |
| Guest | Landing page, role catalog, register, log in |
| User | All features above, on their own data only |
| Admin | View dataset version and coverage, disable broken resources, review extraction feedback, deactivate users. No access to resume content |

MVP: everything listed above. Stretch (only after MVP is deployed): DOCX upload, job-description paste and compare, shareable read-only report, quiz-based skill verification.

No external LLM API is required. If one is ever added, it may only rephrase explanations, never decide scores or skills.

## 2. Stack and architecture

- Frontend: React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, Axios, Recharts.
- Main API: Node.js, Express, TypeScript, Mongoose, MongoDB Atlas, JWT, Zod.
- AI service: Python, FastAPI, Pydantic, Pandas, NumPy, scikit-learn, spaCy, Sentence Transformers, pdfplumber (preferred over PyMuPDF for its permissive license).

Boundaries:
- The browser calls only Express.
- Express owns authentication, authorization and all database writes.
- FastAPI is stateless, never touches MongoDB, and is reachable only with an internal service key.
- `data/` is the single source of truth. FastAPI loads it at startup; an idempotent seed script copies it to MongoDB for display. Every analysis stores `datasetVersion`, `modelVersion` and `scoringVersion`.

## 3. Skill taxonomy and datasets

Start with 10 to 12 technology roles and 150 to 250 canonical skills. Use O*NET and ESCO as references. Check their current license and attribution terms, and credit them. Where you curate values by judgment, say so in `data/README.md`.

- `skills.json`: `id`, `name`, `aliases`, `category`, `description`, `prerequisites` (acyclic), `implies` (inference only), `related` (`skillId`, `transfer` 0..0.5), `ambiguous`.
- `roles.json`: `id`, `title`, `description`, `interest tags`, skills with `requiredLevel` (1..4), `weight` (core 3, supporting 2, optional 1), one-line rationale, `"any one of"` groups.
- `resources.json`: `id`, `title`, `provider`, `URL`, `type`, `skill ids`, from-level, to-level, estimated hours, free/paid, `lastVerified`.
- `projects.json`: `id`, `title`, `brief`, skills practiced with target level, prerequisites, estimated hours, difficulty, deliverables, acceptance checklist.
- Validator fails on duplicate ids or aliases, dangling references, prerequisite cycles, out-of-range values, and core role skills with no resource or project.

## 4. Resume upload and parsing

- PDF only for MVP, max 4 MB and 10 pages. Check MIME type and file signature.
- Reject encrypted, corrupt, and image-only PDFs with a clear message. Offer manual skill entry instead.
- Handle one and two column layouts. Detect sections: summary, skills, experience, projects, education, certifications, other.
- Process in memory or temporary file deleted after parsing. Do not store raw files.
- Treat resume text as untrusted data. Never log it.

## 5. NLP skill extraction

- `explicit`: spaCy PhraseMatcher over canonical names and aliases (counts after user review).
- `suggested`: Sentence embedding similarity (`all-MiniLM-L6-v2`) between resume line and skill descriptions (counts only if user confirms).
- `inferred`: `implies` rules applied to explicit skills (counts only if user confirms).
- Use `en_core_web_sm` and `all-MiniLM-L6-v2`. Return `skillId`, type, evidence snippet, section, char offsets, detection confidence, rule/similarity.
- Handle negation and aspiration. Require context for ambiguous names (C, R, Go). Do not fuzzy-match short names. Keep Java and JavaScript distinct.
- Thresholds from dev set in config. Save rejections as feedback.

## 6. Proficiency and evidence

Levels: 0 none, 1 beginner, 2 working, 3 proficient, 4 advanced (provisional level 1 until rated).
Evidence factor `e` (highest applying): self-declared 0.4, resume skills/cert 0.5, experience/project 0.8, completed platform project with checklist + repo link 0.9. Never label a skill "verified".

## 7. Semantic matching and skill gaps

```text
direct_i   = min(u_i / r_i, 1)
transfer_i = max over related skills s: transfer(s,i) * min(u_s / r_i, 1)
coverage_i = max(direct_i, transfer_i)

matchScore    = 100 * sum(w_i * coverage_i) / sum(w_i)
evidenceScore = sum(w_i * coverage_i * e_i) / sum(w_i * coverage_i)
```

- Transferred coverage uses source skill's `e` multiplied by transfer value. Zero denominator returns 0.
- `"any one of"` group counts once using best member.
- Classes: `strength`, `weak`, `missing`. Show transfer as "related experience".
- Priority: `w_i * (1 - coverage_i) * (1 + 0.1 * dependents_i)`.
- Bands: Foundation (<40), Developing (40-64.99), Approaching (65+), Meets platform criteria (>=80, all core at required level, evidenceScore >=0.7, >=2 completed/resume-described projects covering core skills).
- Required unit test: Python (w=3, r=3, u=3, e=0.8), SQL (w=3, r=3, u=2, e=0.5), Docker (w=2, r=2, u=0), Git (w=1, r=2, u=2, e=0.4), no transfer → matchScore 66.67, evidenceScore 0.633, Docker ranked above SQL, band Approaching.

## 8. Career recommendation

`fit = 0.7 * matchScore/100 + 0.2 * semantic_similarity(profile, role_desc) + 0.1 * overlap(interests, role_tags)`
Top 5 with components, strengths, gaps. Exclude name, email, gender, age, photo, address. Sensitivity analysis. Refuse to rank with <3 confirmed skills.

## 9. Learning roadmap

Weak/missing skills + unmet prerequisites, topological sort by priority (prerequisites inherit priority), weekly packing by study hours, split long items, regenerate unfinished items only while preserving history.

## 10. Resource and project recommendations

- Resources: filter by skill & level range, rank by level fit (0.4), semantic similarity (0.3), user preference (0.2), verification recency (0.1). Max 3 per skill, varied types.
- Projects: greedy weighted set cover (max remaining gap priority per estimated hour, prerequisites met), up to 3.

## 11. Progress and analytics

Append-only event log + analysis snapshot. Recharts: match score over time, radar by category, gap counts by class, roadmap completion, evidence distribution. Hours/completion separate from level. Flag dataset/scoring version changes.

## 12. MongoDB schemas

Collections: `users`, `profiles`, `resumes`, `userSkills`, `analyses`, `roadmaps`, `progressEvents`, `refreshTokens`, `skills`/`roles`/`resources`/`projects`, `feedback`.

## 13. REST API

Express under `/api/v1` with `{error: {code, message, details, requestId}}` and pagination on lists.
FastAPI internal: `GET /health`, `/ready`; `POST /parse-extract`, `/analyze`, `/recommend/careers`, `/recommend/resources`, `/recommend/projects`, `/roadmap`.
Publish OpenAPI and test Express/FastAPI agreement.

## 14. Frontend

Pages: Landing, Register, Login, Onboarding, Dashboard, Profile, Resume Upload, Skill Review, My Skills, Role Explorer, Role Detail, Career Recommendations, Gap Analysis, Roadmap, Resources, Projects, Progress, Settings, Admin, 404.
Loading, empty, error states. Responsive, keyboard accessible, contrast, chart text alternatives. One Axios instance with shared 401 token refresh.

## 15. Integration, security and validation

Express authenticates, validates, calls FastAPI, stores results. Timeouts, safe retries only, cold-start/outage handling, request id propagation. Argon2 or bcrypt, 15-min in-memory access token, rotating httpOnly/Secure/SameSite refresh cookie with reuse detection, CSRF protection, Helmet, CORS allowlist, rate limits, body size limits, Zod + Pydantic, NoSQL injection protection, ownership checks, consent before resume processing, account deletion removes all user data.

## 16. Testing and AI evaluation

pytest, Vitest + Supertest + in-memory MongoDB, React Testing Library, Playwright E2E, GitHub Actions CI.
Evaluation: 30-50 synthetic/anonymized resumes (dev/test split), extraction P/R/F1 ablation, parsing accuracy/failure rate, career ranking top-1/top-3/MRR on ~40 profiles, roadmap property tests, invariance tests, p50/p95 latency and peak memory, error analysis.

## 17. Deployment

Client on Vercel (`/api` rewrite), Express on Render/similar, MongoDB Atlas least-privilege user, FastAPI Docker CPU-only PyTorch with build-time models, Docker Compose locally, health checks, structured logs without PII, env validation at startup, demo account.

## 18. Documentation

README + `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/ALGORITHMS.md`, `docs/DATASETS.md`, `docs/EVALUATION.md`, `docs/DEPLOYMENT.md`, `docs/INTERVIEW.md`.

## 19. Phases

0. Workspace check, plan, open questions
1. Repo scaffold, Docker Compose, CI, health checks
2. Datasets and validator, starting with 3 roles
3. AI service: parsing, extraction, matching
4. Extraction evaluation and threshold tuning
5. Express, schemas, auth, security
6. Service integration: upload, confirm, analyze
7. Frontend for that core flow
8. Career ranking, roadmap, resources, projects, progress, admin
9. Expand to all roles, full evaluation, hardening
10. Deployment and documentation
