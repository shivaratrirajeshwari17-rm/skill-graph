# SkillGraph Evaluation

Labeled resume/profile evaluation splits, reproducible evaluation scripts, and generated reports.

## Current Assets (Phase 4)

- `resumes/dev/` & `resumes/test/` — 36 synthetic text-based PDF resumes (18 dev / 18 test) across 4 layouts (`single_classic`, `single_compact`, `two_col_even`, `two_col_sidebar`).
- `resumes/manifest.json` — Draft ground-truth labels (`labelStatus: "DRAFT_AWAITING_USER_REVIEW"`).
- `scripts/generate_synthetic_resumes.py` — Deterministically regenerates the 36 synthetic PDFs and draft manifest.
- `scripts/run_extraction_eval.py` — Runs parsing evaluation, dev-only similarity threshold sweep, 4-stage ablation (`exact_keywords` → `phrasematcher_aliases` → `phrasematcher_plus_inferred` → `full_three_tier`), trap exclusion check, and test-set error analysis.
- `reports/extraction_eval.md` & `reports/extraction_eval.json` — Generated reports with exact measured numbers.

## Re-running After Reviewing Ground-Truth Labels

1. Review and update any labels in `evaluation/resumes/manifest.json`, then change `labelStatus` to `"USER_REVIEWED"`.
2. Re-run:

```powershell
.\ai-service\.venv\Scripts\python evaluation/scripts/run_extraction_eval.py
```

3. Never tune thresholds on the `test` split; only inspect `devSweep` when changing `DEFAULT_SUGGESTED_SIMILARITY_THRESHOLD` in `ai-service/app/config/__init__.py`.
