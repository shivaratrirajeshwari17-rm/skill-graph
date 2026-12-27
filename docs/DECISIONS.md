# Design Decisions Log (ADR)

This document records architectural and engineering decisions made during SkillGraph development so every trade-off can be explained clearly in reviews and interviews.

---

## ADR-001: Monorepo Layout and Service Boundaries

- **Phase:** 1
- **Status:** Accepted
- **Decision:** Keep `client/`, `server/`, `ai-service/`, `data/`, `evaluation/`, and `docs/` in one repository. The browser communicates only with Express (`/api/v1`), Express owns auth/authorization/MongoDB writes, and FastAPI is stateless with no database driver and protected by an internal service key (`X-Internal-Service-Key`).
- **Why:** Prevents split-brain writes, keeps database credentials out of the ML runtime, and lets FastAPI scale or deploy independently with a clean HTTP contract.
- **Trade-off:** Extra network hop between Express and FastAPI and need to keep OpenAPI/Zod contracts synchronized (mitigated via exported `docs/ai-openapi.json` contract tests).

## ADR-002: Dataset Versioning and Single Source of Truth

- **Phase:** 1
- **Status:** Accepted
- **Decision:** Store canonical `skills`, `roles`, `resources`, and `projects` datasets in `data/` with a `manifest.json` (`datasetVersion`). FastAPI reads `data/` read-only at startup; Express seeds MongoDB idempotently from `data/` for display and admin management. Every analysis stores `datasetVersion`, `modelVersion`, and `scoringVersion`.
- **Why:** Guarantees reproducible scores over time and allows analytics to flag score changes caused by taxonomy or scoring updates rather than user progress.

## ADR-003: Privacy-First Resume Processing (No Raw File Storage)

- **Phase:** 1
- **Status:** Accepted
- **Decision:** Parse uploaded PDFs in memory (or short-lived temp file immediately deleted) and never persist raw PDFs or log resume text. Admin feedback endpoints omit raw evidence snippets so Admin has no access to resume content.
- **Why:** Minimizes sensitive PII exposure and aligns with Section 1 and Section 4 of the specification.
- **Trade-off:** Users must re-upload their PDF if extraction thresholds or dataset versions change later.

## ADR-004: First-Party Cookie Strategy via Reverse Proxy

- **Phase:** 1
- **Status:** Accepted
- **Decision:** Route browser API calls through `/api/v1` on the same origin: Vite dev server proxy in local development, Vercel `/api` rewrite in production.
- **Why:** Keeps rotating `httpOnly`, `SameSite`, `Secure` refresh cookies first-party across environments without brittle third-party cookie workarounds.

## ADR-005: Transferred Evidence Formula (Literal Spec Interpretation)

- **Phase:** 1
- **Status:** Accepted
- **Decision:** For transferred skill coverage `transfer_i = transfer(s, i) * min(u_s / r_i, 1)`, compute effective evidence factor as `e_i = e_s * transfer(s, i)`.
- **Why:** Matches Section 7 literally and conservatively discounts indirect evidence compared to direct skill usage.

## ADR-006: Starter Roles & Password Hashing Choices

- **Phase:** 1
- **Status:** Accepted (Pending user override if desired)
- **Decision:**
  - Start Phase 2 with 3 roles: **Backend Engineer**, **Frontend Engineer**, and **AI/ML Engineer** (clear overlap for `transfer`, `implies`, and `"any one of"` groups).
  - Plan Phase 5 password hashing with `bcryptjs` (pure JS, avoids native C++ build friction on Windows/Node 24) or verify prebuilt `argon2` wheels at Phase 5 start.
  - Note on Python runtime: Workspace currently has Python 3.14.6 only. Phase 1 uses minimal FastAPI/Pydantic/pytest dependencies; before Phase 3 adds `spacy`, `torch`, and `sentence-transformers`, we will verify wheel compatibility or switch the AI service venv/Dockerfile to Python 3.12.

## ADR-007: Structured Logging & Request ID Propagation

- **Phase:** 1
- **Status:** Accepted
- **Decision:** Every request gets an `X-Request-Id` header (validated/forwarded or generated UUIDv4) in both Express (`pino`) and FastAPI (`logging` JSON formatter), and every error response uses `{ error: { code, message, details, requestId } }`.
- **Why:** Enables end-to-end tracing across browser → Express → FastAPI without logging PII or resume text.

## ADR-008: Strict Resource URL Verification Policy

- **Phase:** 2
- **Status:** Accepted
- **Decision:** Every entry in `data/resources.json` must pass live HTTP `2xx`/`3xx` verification (`python data/validate.py --check-urls`) before being committed. Any URL that returns `4xx`/`5xx` or cannot be verified is omitted rather than assumed valid.
- **Why:** Enforces Rule 4 ("never invent courses, URLs... leave out any you cannot verify"). In Phase 2, `https://dev.mysql.com/doc/refman/8.4/en/tutorial.html` returned `HTTP 403` and was omitted; the remaining 37 URLs returned `2xx`/`3xx` on `2026-12-27`.
- **Trade-off:** Automated checks can drop valid sites behind strict bot protection; those can be revisited later only with documented manual verification.

## ADR-009: Phase 3 Parser, Extractor, and Runtime Decisions

- **Phase:** 3
- **Status:** Accepted
- **Decision:**
  - Confirmed prebuilt Windows wheels exist for Python 3.14 (`cp314-win_amd64`) for `torch==2.16.0+cpu`, `spacy==3.8.21` (`en_core_web_sm==3.8.0`), `sentence-transformers==6.3.0`, `pdfplumber==0.11.11`, `numpy==2.5.5`, `pandas==3.1.2`, and `scikit-learn==1.10.0`. Docker/CI remain pinned to Python 3.12 until Python 3.14 base images are explicitly adopted.
  - Two-column PDF detection requires at least 2 body rows with content on both sides of a candidate split separated by a whitespace gap `>= 18pt`, `< 5%` crossing words, and zero words centered in the gutter band. This avoids misclassifying short-line single-column resumes as two-column.
  - Initial `suggested` similarity threshold is set to `0.50` as a baseline default in `app/config/__init__.py`; final thresholds will be tuned strictly on the development split in Phase 4.
  - Dependents count in `priority = w_i * (1 - coverage_i) * (1 + 0.1 * dependents_i)` counts other `weak`/`missing` gaps in the role that directly or transitively list skill `i` as a prerequisite.

## ADR-010: Dev-Set Threshold Tuning (Phase 4)

- **Phase:** 4
- **Status:** Accepted (labels currently `DRAFT_AWAITING_USER_REVIEW`)
- **Decision:** Set `DEFAULT_SUGGESTED_SIMILARITY_THRESHOLD = 0.55` in `ai-service/app/config/__init__.py` based strictly on the 18-resume **dev** split sweep (`0.35..0.65`).
- **Measured Rationale:** At `0.55`, dev full 3-tier F1 peaked at `0.9573` (P=`0.9573`, R=`0.9573`) and `suggested` F1 peaked at `0.4706`. At `0.60+`, `suggested` recall dropped to `0.0000`. On the held-out 18-resume **test** split, `full_three_tier` achieved P=`0.9586`, R=`0.9529`, F1=`0.9558`, recovering paraphrased skills (`+2.35` recall points over `phrasematcher_plus_inferred`) while keeping unconfirmed suggestions separate so users filter out false positives during Skill Review.
- **Observed Limitation (Real Error Analysis):** Narrow 2-column sidebars wrap multi-word skills like `"Linear Algebra"` across consecutive PDF lines, causing line-level `PhraseMatcher` misses (`res-test-18`). We will keep this documented and consider paragraph/skills-list line joining in Phase 9 hardening.

## ADR-011: Express 5 Security, Auth & Sanitization Choices

- **Phase:** 5
- **Status:** Accepted
- **Decision:**
  - Use custom recursive Express 5-safe NoSQL sanitization (`server/src/middleware/sanitize.ts`) stripping `$`-prefixed, dotted, and prototype-pollution keys from `req.body` and `req.params`, paired with strict Zod schemas for `req.body` and bounded numeric/regex-escaped handling for `req.query` (avoids mutating Express 5's read-only `req.query` getter).
  - Store only SHA-256 hashes of rotating opaque refresh tokens in MongoDB (`refreshTokens`) with TTL expiry and family-based reuse detection. Replaying a revoked token revokes the entire session family.
  - Protect cookie-authenticated endpoints (`/auth/refresh`, `/auth/logout`) with double-submit CSRF cookies (`sg_csrf` + `X-CSRF-Token` constant-time compare) plus `Origin` allowlist verification.
  - Keep `feedback` collection free of raw resume evidence snippets so Admin review endpoints never expose resume content.

## ADR-012: Phase 9 Taxonomy Expansion, Hardening & Honest Trade-Offs

- **Phase:** 9
- **Status:** Accepted
- **Decision:**
  - Expanded `data/` to `datasetVersion: "1.0.0"` (**156 skills**, **10 roles**, **58 live-verified URLs**, **15 projects**), dropping 2 new URLs (`res-django-docs` TLS verification error, `res-recharts-docs` HTTP 404) per ADR-008.
  - Added soft-wrap line merging inside narrow `skills` sections in `ai-service/app/parsing/pdf_parser.py` to fix wrapped multi-word phrases (e.g., `"Linear"` / `"Algebra"`). Confirmed `explicit` F1 improved `0.9542 → 0.9582` and `phrasematcher_plus_inferred` F1 improved `0.9576 → 0.9607` on the 36-resume corpus.
  - Added `React.lazy()` + `Suspense` route-level code splitting in `client/src/App.tsx`, dropping the initial JS bundle from `914 kB` (`263 kB` gzip) to `360 kB` (`115 kB` gzip).
  - Documented the real base-rate effect when expanding from 54 → 156 skills: `suggested` similarity threshold tuned on the 18-resume dev split shifted from `0.55` to `0.65` (precision vs. recall trade-off); we keep this documented alongside the measured pronoun perturbation delta (`matchScore` delta `0.0`, `semanticSimilarity` delta `0.0341`).





