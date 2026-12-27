# Extraction Evaluation & Threshold Tuning Report

> **Label Status:** `DRAFT_AWAITING_USER_REVIEW` — Synthetic resumes drafted by engineering; final ground-truth sign-off by the project owner is required before treating test-set numbers as reviewed benchmarks.

- **Dataset version:** `1.0.0`
- **Model:** `spacy:en_core_web_sm` + `all-MiniLM-L6-v2` (CPU)
- **Corpus:** 36 synthetic PDFs (18 dev / 18 test)
- **Selected similarity threshold (tuned on dev only):** **`0.65`**
- **Runtime:** 31.76s

## 1. Parsing Metrics (All 36 Resumes)

| Metric | Measured |
| :--- | :--- |
| Parse failure rate | 0.00% (0/36) |
| Layout detection accuracy (1-col vs 2-col) | 100.00% (36/36) |
| Section detection precision | 0.7447 |
| Section detection recall | 1.0000 |
| Section detection F1 | 0.8537 |

## 2. Dev-Split Similarity Threshold Sweep

| Threshold | Suggested P | Suggested R | Suggested F1 | Full 3-Tier P | Full 3-Tier R | Full 3-Tier F1 |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.35` | 0.0504 | 0.8571 | 0.0952 | 0.5891 | 0.9878 | 0.7380 |
| `0.40` | 0.0750 | 0.8571 | 0.1379 | 0.6822 | 0.9817 | 0.8050 |
| `0.45` | 0.1111 | 0.8571 | 0.1967 | 0.7619 | 0.9756 | 0.8556 |
| `0.50` | 0.1515 | 0.7143 | 0.2500 | 0.8413 | 0.9695 | 0.9008 |
| `0.55` | 0.1905 | 0.5714 | 0.2857 | 0.8927 | 0.9634 | 0.9267 |
| `0.60` | 0.0000 | 0.0000 | 0.0000 | 0.9506 | 0.9390 | 0.9448 |
| `0.65` *(selected)* | 0.0000 | 0.0000 | 0.0000 | 0.9684 | 0.9329 | 0.9503 |

## 3. Test-Split Ablation (Evaluated Once at Selected Threshold)

| Stage | Precision | Recall | F1 | TP | FP | FN |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `exact_keywords` | 0.9100 | 0.5353 | 0.6741 | 91 | 9 | 79 |
| `phrasematcher_aliases` | 0.9847 | 0.7588 | 0.8571 | 129 | 2 | 41 |
| `phrasematcher_plus_inferred` | 0.9876 | 0.9353 | 0.9607 | 159 | 2 | 11 |
| `full_three_tier` | 0.9641 | 0.9471 | 0.9555 | 161 | 6 | 9 |

## 4. Per-Tier Metrics (Test Split vs Dev Split)

| Split | Result Type | Precision | Recall | F1 | TP | FP | FN |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| dev | `explicit` | 0.9179 | 0.9462 | 0.9318 | 123 | 11 | 7 |
| dev | `inferred` | 0.8636 | 0.7037 | 0.7755 | 19 | 3 | 8 |
| dev | `suggested` | 0.0000 | 0.0000 | 0.0000 | 0 | 2 | 7 |
| test | `explicit` | 0.9618 | 0.9545 | 0.9582 | 126 | 5 | 6 |
| test | `inferred` | 0.9667 | 0.9062 | 0.9355 | 29 | 1 | 3 |
| test | `suggested` | 0.3333 | 0.3333 | 0.3333 | 2 | 4 | 4 |

## 5. Negation, Aspiration & Ambiguous-Term Trap Exclusion (Test Split)

- **Traps tested:** 12
- **Traps leaked as positive candidates:** 0
- **Exclusion rate:** 100.00%

## 6. Real Error Examples (Test Split)

- **`res-test-05`** (single_classic): FN=['automated-testing']
- **`res-test-07`** (single_classic): FP=['machine-learning', 'pandas']
- **`res-test-08`** (single_compact): FP=['model-evaluation']
- **`res-test-09`** (single_classic): FN=['linux']
- **`res-test-10`** (two_col_sidebar): FN=['web-accessibility']
- **`res-test-11`** (single_classic): FN=['mlops-basics']
- **`res-test-13`** (single_classic): FP=['web-performance']
- **`res-test-15`** (single_classic): FN=['data-preprocessing', 'statistics']
- **`res-test-16`** (single_compact): FP=['kubernetes']
- **`res-test-17`** (single_classic): FN=['responsive-design', 'rest-apis']
- **`res-test-18`** (two_col_sidebar): FP=['vector-databases']; FN=['statistics']

## 7. Limitations

- Resumes in this corpus are **synthetic** and clean text-based PDFs; real-world resumes with multi-page tables, custom icons, or inconsistent fonts will produce more parsing noise.
- Ground-truth labels are currently **drafts awaiting human review**; adjusting labels (especially for ambiguous paraphrased lines) may shift reported F1.
- Semantic suggestions use cosine similarity over short lines; raising the threshold improves precision at the cost of recalling loosely paraphrased competencies.
