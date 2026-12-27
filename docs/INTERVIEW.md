# Interview Notes: Design Choices, Trade-Offs & Likely Questions

Pair this summary with [`docs/DECISIONS.md`](DECISIONS.md) (full ADR log) when explaining SkillGraph in engineering and ML interviews.

## Core Design Choices & Trade-Offs

1. **Why separate Express and FastAPI?**
   - Keeps database credentials, auth, RBAC, and PII writes inside Node/Express while isolating heavy CPU ML libraries (`torch`, `spacy`, `sentence-transformers`) in a stateless Python service protected by `X-Internal-Service-Key`. Trade-off: extra HTTP hop and schema synchronization overhead (solved via exported `docs/ai-openapi.json` contract tests).
2. **Why no external LLM API?**
   - Scores must be reproducible, deterministic, explainable, and immune to prompt injection from untrusted resume text. Pretrained local encoders (`all-MiniLM-L6-v2`) map phrasing to canonical skill descriptions, while deterministic formulas compute every score.
3. **Why three separate extraction tiers (`explicit`, `inferred`, `suggested`)?**
   - On the held-out test set, exact canonical names alone got only `0.5353` recall (`F1 = 0.6741`). Adding aliases raised F1 to `0.8571`; `implies` rules raised it to `0.9607`. Adding embedding suggestions recovered paraphrased lines but lowered precision (`0.9876 → 0.9641`). Keeping `inferred` and `suggested` uncounted until human confirmation captures the recall upside without polluting scores with false positives.
4. **Why delete raw PDFs immediately?**
   - Minimizes sensitive PII exposure and breach blast radius. Trade-off: re-tuning extraction thresholds later requires users to re-upload their PDF.
5. **Why shared 401 refresh lock + token-family reuse detection?**
   - With rotating refresh tokens, two parallel API calls firing after access-token expiry would race and trigger a false reuse revocation. A single shared `refreshPromise` serializes rotation, while server-side family revocation stops genuine replay attacks.
6. **Why reject 512 MB free hosting for FastAPI?**
   - Real measured Peak RSS is **`661.7 MB`** with CPU-only PyTorch + `spacy` + `all-MiniLM-L6-v2` + 156 skills. Deploying on Render's 512 MB free tier would OOM; pairing Render (Express) with a >=1–2 GB container (e.g., Hugging Face Spaces CPU Basic 16 GB) prevents crashes.

## Likely Questions & Concise Answers

- **"How did you catch real bugs with evaluation?"**
  - Error analysis on `res-test-18` (narrow 2-column sidebar) caught `"Linear"` / `"Algebra"` wrapping across PDF lines and missing `PhraseMatcher`. Adding soft-wrap merging inside `skills` sections raised `explicit` F1 from `0.9542` → `0.9582`.
- **"What changed when scaling from 54 to 156 skills?"**
  - Base-rate competition increased false positives in cosine similarity suggestions at `0.55`, moving the dev-selected threshold to `0.65`. That showed why thresholds belong in config and must be re-tuned on a held-out dev split per `datasetVersion`.
- **"Is the model completely invariant to protected attributes?"**
  - Structured matching excludes `name`, `email`, `gender`, `age`, `photo`, and `address` completely (`matchScore` delta = `0.0`). On free-text `experience.summary`, changing pronouns shifted `semanticSimilarity` by `0.0341` — a real limitation documented honestly in `docs/EVALUATION.md`.
- **"Why don't you label completed projects 'verified'?"**
  - A repository link and self-checked checklist are stronger evidence than a plain resume line (`e = 0.9` vs `0.5`), but they are not an independent assessment.
