# Datasets & Taxonomy Guide

`data/` is the versioned single source of truth (`datasetVersion: 1.0.0`). See [`data/README.md`](../data/README.md) for the exact O*NET® and ESCO attribution notices and excluded URLs.

## Current Contents (`datasetVersion: 1.0.0`)

- **156 canonical skills** (`data/skills.json`) spanning languages, fundamentals, frontend, backend, databases, data science, data engineering, ML/AI, MLOps, DevOps/cloud, security, and testing.
- **10 technology roles** (`data/roles.json`): Backend Engineer, Frontend Engineer, AI/ML Engineer, Full-Stack Engineer, Data Scientist, Data Analyst, Data Engineer, MLOps Engineer, DevOps Engineer, Cloud Security Engineer.
- **58 live-verified free resources** (`data/resources.json`): every URL returned HTTP `2xx`/`3xx` on `2026-12-27`.
- **15 practice projects** (`data/projects.json`): deliverables, acceptance checklists, prerequisites, target levels, and estimated hours.

## Schema & Validation Rules (`data/validate.py`)

Validation fails on:
1. Missing/malformed JSON or invalid field types.
2. Duplicate `id` values in any collection.
3. Duplicate normalized skill `id`/`name`/`aliases` across skills (prevents `PhraseMatcher` collisions).
4. Dangling references across `prerequisites`, `implies`, `related`, `roles`, `resources`, and `projects`.
5. Cycles in `skills.json` `prerequisites` DAG (prints the cycle path).
6. Out-of-range values (`transfer` outside `0..0.5`, `requiredLevel` outside `1..4`, `weight` outside `{1, 2, 3}`, `fromLevel >= toLevel`, `estimatedHours <= 0`, invalid ISO `lastVerified`).
7. Core role skills (`weight == 3`) with neither a resource nor a project.
8. `manifest.json` count mismatches.

Live URL checking is available via `python data/validate.py --check-urls`.

## Omitted Unverified URLs

Per Rule 4, URLs that failed automated HTTP checks on `2026-12-27` were omitted:
- `https://dev.mysql.com/doc/refman/8.4/en/tutorial.html` (`HTTP 403`)
- `https://docs.djangoproject.com/en/stable/intro/tutorial01/` (`SSL: CERTIFICATE_VERIFY_FAILED`)
- `https://recharts.org/en-US/guide` (`HTTP 404`)
