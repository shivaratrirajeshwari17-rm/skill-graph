# Algorithms & Scoring Formulas

## 1. Three-Tier Skill Extraction (`ai-service/app/extraction/extractor.py`)

1. **`explicit`:** `spacy` (`en_core_web_sm`) `PhraseMatcher(attr="LOWER")` over canonical names and aliases. Token-aligned matching prevents fuzzy short-name leakage and keeps `Java` distinct from `JavaScript`.
   - **Negation & aspiration filtering:** Local clause regex excludes mentions preceded by cues such as `"no experience with"`, `"never used"`, `"want to learn"`.
   - **Ambiguous skill guards (`c`, `r`, `go`):** Require domain context or unambiguous aliases (`golang`, `r programming`, `ansi c`) and reject common non-programming usages (`"go live"`, `"r&d"`, `"vitamin c"`).
2. **`inferred`:** Applies `skill.implies` rules strictly to accepted `explicit` skills (e.g., `express` → `nodejs`, `javascript`).
3. **`suggested`:** Cosine similarity (`all-MiniLM-L6-v2`, CPU, line-truncated to 300 chars) between each substantive non-negated line and canonical skill descriptions. Threshold is configurable in `app/config/__init__.py` (baseline `0.55` tuned on the Phase 4 dev split; see `docs/EVALUATION.md` for `1.0.0` base-rate notes).

## 2. Proficiency & Evidence (`Section 6`)

- Levels: `0` none, `1` beginner, `2` working, `3` proficient, `4` advanced. Unrated accepted resume mentions default to level `1` (`provisional: true`).
- Evidence factors (highest applying):
  - Self-declared only: `0.4`
  - Resume `skills` or `certifications` section: `0.5`
  - Resume `experience` or `projects` section: `0.8`
  - Completed platform project (all checklist items + repo URL): `0.9`
- Skills are never labeled `"verified"`.

## 3. Semantic Matching & Skill Gaps (`ai-service/app/matching/scorer.py`)

```text
direct_i   = min(u_i / r_i, 1)
transfer_i = max over related skills s: transfer(s, i) * min(u_s / r_i, 1)
coverage_i = max(direct_i, transfer_i)

matchScore    = 100 * sum(w_i * coverage_i) / sum(w_i)
evidenceScore = sum(w_i * coverage_i * e_i) / sum(w_i * coverage_i)
```

- Transferred coverage uses effective evidence `e_i = e_s * transfer(s, i)` (ADR-005) and is always displayed as `"related experience"`.
- Zero denominator for `evidenceScore` returns `0.0`.
- `"Any one of"` groups count once using their best member (highest coverage, tie-break direct coverage, then evidence factor).
- Classes: `strength` (`direct_i >= 1`), `weak` (`coverage_i > 0` and `direct_i < 1`), `missing` (`coverage_i == 0`).
- Priority: `w_i * (1 - coverage_i) * (1 + 0.1 * dependents_i)` where `dependents_i` counts other gaps in the role directly or transitively requiring `i`.
- Readiness bands: `Foundation` (`<40`), `Developing` (`40–64.99`), `Approaching` (`65+`), `Meets platform criteria` (`>=80`, all core skills directly at required level, `evidenceScore >= 0.7`, and `>=2` core projects).

## 4. Career Recommendation (`ai-service/app/recommend/engine.py`)

```text
fit = 0.7 * matchScore / 100
    + 0.2 * clip(cosine(profile_text, role_description), 0, 1)
    + 0.1 * (|user_interests ∩ role_tags| / |role_tags|)
```

Refuses to rank when fewer than 3 confirmed skills exist. `profile_text` includes only whitelisted non-PII fields.

## 5. Resource & Project Recommendations

- **Resources:** Filter by skill, level-range overlap, and non-disabled status. Score = `0.4 * levelFit + 0.3 * semanticSimilarity + 0.2 * preference + 0.1 * verificationRecency`. Returns up to 3 per skill prioritizing variety of `type`.
- **Projects:** Greedy weighted set cover over projects whose prerequisites are met, repeatedly picking the project maximizing `sum(remaining gap priority covered) / estimatedHours` (up to 3 projects).

## 6. Learning Roadmap (`ai-service/app/roadmap/planner.py`)

1. Collect weak/missing role skills plus unmet transitive prerequisites.
2. Propagate priority upward from unlocked gaps to prerequisites.
3. Topologically sort with Kahn's algorithm using a max-priority heap.
4. Pack into weekly milestones by `weeklyHours`, splitting items exceeding `weeklyHours`.
5. When regenerating, exclude `completedSkillIds` and archive the prior roadmap in `history[]`.
