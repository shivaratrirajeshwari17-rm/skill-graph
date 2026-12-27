# Full System Evaluation Report (Phase 9)

> **Label Status:** `DRAFT_AWAITING_USER_REVIEW` — 40 synthetic profiles across all 10 roles.

- **Dataset version:** `1.0.0` (156 skills, 10 roles, 58 verified resources, 15 projects)
- **Peak RSS memory (Python + spaCy + `all-MiniLM-L6-v2`):** **`661.7 MB`**

## 1. Career Ranking & Weight Sensitivity (40 Profiles, 10 Roles)

| Weights (match / semantic / interest) | Top-1 | Top-3 | MRR |
| :---: | :---: | :---: | :---: |
| `0.7 / 0.2 / 0.1` *(default)* | 0.9500 | 1.0000 | 0.9750 |
| `0.8 / 0.1 / 0.1` | 0.9500 | 1.0000 | 0.9750 |
| `0.6 / 0.3 / 0.1` | 0.9750 | 1.0000 | 0.9875 |
| `0.6 / 0.2 / 0.2` | 0.9750 | 1.0000 | 0.9875 |
| `0.5 / 0.3 / 0.2` | 0.9750 | 1.0000 | 0.9875 |
| `1.0 / 0.0 / 0.0` | 0.9250 | 1.0000 | 0.9625 |

## 2. Property, Invariance & Monotonicity Checks

- **Roadmap property tests (10/10 roles — no gap dropped, prereqs strictly precede dependents):** `PASS`
- **Monotonicity (raising skill level 0→4 never lowers matchScore across all 10 roles):** `PASS`
- **Pronoun-change delta (`matchScore`):** `0.0`
- **Pronoun-change delta (`semanticSimilarity`):** `0.0341`
- **PII excluded from model schema:** `name`, `email`, `gender`, `age`, `photo`, `address`

## 3. Latency & Memory Benchmarks (Local CPU)

| Operation | p50 (ms) | p95 (ms) |
| :--- | :---: | :---: |
| `analyze_role` | 0.94 | 1.09 |
| `recommend_careers` | 188.58 | 221.51 |
| `build_roadmap` | 620.34 | 745.64 |
| `parse_and_extract` (real PDF + embeddings) | 125.94 | 354.35 |

**Measured Peak RSS:** **`661.7 MB`** — important for host selection: free 512 MB containers will OOM on PyTorch + SentenceTransformers; choose a host with at least **1–2 GB RAM headroom**.
