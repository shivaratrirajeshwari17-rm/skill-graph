# Evaluation Methodology & Measured Results

> **Label Status:** `DRAFT_AWAITING_USER_REVIEW` — All synthetic resumes and labeled profiles in `evaluation/` are drafts awaiting human sign-off. Every reported number below was actually measured by the scripts in `evaluation/scripts/`.

## Reproducing Every Number

```powershell
# Regenerate 36 synthetic resumes (18 dev / 18 test)
.\ai-service\.venv\Scripts\python evaluation/scripts/generate_synthetic_resumes.py

# Extraction ablation, dev threshold sweep, parsing metrics, and error analysis
.\ai-service\.venv\Scripts\python evaluation/scripts/run_extraction_eval.py

# 40-profile career ranking, weight sensitivity, roadmap properties, invariance, latency, RSS memory
.\ai-service\.venv\Scripts\python evaluation/scripts/run_full_eval.py
```

Generated outputs:
- [`evaluation/reports/extraction_eval.md`](../evaluation/reports/extraction_eval.md) & [`extraction_eval.json`](../evaluation/reports/extraction_eval.json)
- [`evaluation/reports/full_eval.md`](../evaluation/reports/full_eval.md) & [`full_eval.json`](../evaluation/reports/full_eval.json)

## Highlights (`datasetVersion: 1.0.0`)

### 1. Extraction Ablation (Held-out Test Split, 18 Resumes)

| Stage | Precision | Recall | F1 | TP | FP | FN |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `exact_keywords` | 0.9100 | 0.5353 | 0.6741 | 91 | 9 | 79 |
| `phrasematcher_aliases` | 0.9847 | 0.7588 | 0.8571 | 129 | 2 | 41 |
| `phrasematcher_plus_inferred` | 0.9876 | 0.9353 | 0.9607 | 159 | 2 | 11 |
| `full_three_tier` | 0.9641 | 0.9471 | 0.9555 | 161 | 6 | 9 |

- Narrow 2-column line-merge hardening (Phase 9) increased `explicit` F1 from `0.9542` → **`0.9582`** (`res-test-18` recovered `"Linear Algebra"`).
- Base-rate shift when expanding 54 → 156 skills caused the dev-selected similarity threshold to move from `0.55` → `0.65` (more candidate skills compete for cosine similarity).
- Negation, aspiration, and ambiguous-term (`c`, `r`, `go`) trap exclusion: **`12/12` (`100.00%`)**.

### 2. Parsing Metrics (36 Resumes)

- Failure rate: **`0.00%` (`0/36`)**
- Layout detection accuracy (1-col vs 2-col): **`100.00%` (`36/36`)**
- Section detection: P=`0.7447`, R=`1.0000`, F1=`0.8537` (candidate name lines before the first heading are tagged `"other"`, lowering precision while keeping recall 100%).

### 3. Career Ranking & Weight Sensitivity (40 Profiles, 10 Roles)

| Weights (`match / semantic / interest`) | Top-1 | Top-3 | MRR |
| :---: | :---: | :---: | :---: |
| `0.7 / 0.2 / 0.1` *(default)* | 0.9500 | 1.0000 | 0.9750 |
| `0.8 / 0.1 / 0.1` | 0.9500 | 1.0000 | 0.9750 |
| `0.6 / 0.3 / 0.1` | 0.9750 | 1.0000 | 0.9875 |
| `0.6 / 0.2 / 0.2` | 0.9750 | 1.0000 | 0.9875 |
| `0.5 / 0.3 / 0.2` | 0.9750 | 1.0000 | 0.9875 |
| `1.0 / 0.0 / 0.0` | 0.9250 | 1.0000 | 0.9625 |

### 4. Property, Invariance & Performance

- Roadmap property checks (`10/10` roles): **PASS**
- Monotonicity (`0→4` never lowers `matchScore`, `10/10` roles): **PASS**
- Pronoun-change delta: `matchScore` **`0.0`**, `semanticSimilarity` **`0.0341`**
- Peak RSS memory (Python + spaCy + `all-MiniLM-L6-v2` + 156 skills): **`661.7 MB`**
- CPU latency (p50 / p95 ms):
  - `analyze_role`: `1.13 / 1.60 ms`
  - `parse_and_extract`: `138.34 / 296.87 ms`
  - `recommend_careers`: `251.04 / 362.01 ms`
  - `build_roadmap`: `852.32 / 1262.95 ms`
