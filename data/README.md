# SkillGraph Datasets

`data/` is the **single source of truth** for SkillGraph's canonical skill taxonomy, target roles, learning resources, and practice projects. FastAPI loads this directory read-only at startup; Express seeds MongoDB idempotently from these files for display and admin management.

## Current Scope (`datasetVersion: 1.0.0`)

Phase 9 full MVP dataset covering **10 technology roles**, **156 canonical skills**, **58 live-verified free resources**, and **15 practice projects**:

- `backend-engineer`, `frontend-engineer`, `ai-ml-engineer`, `full-stack-engineer`, `data-scientist`, `data-analyst`, `data-engineer`, `mlops-engineer`, `devops-engineer`, `cloud-security-engineer`

## Source Attributions & Licenses

- **O*NET® Content Model:**
  > This dataset includes information adapted from O*NET OnLine / the O*NET® Content Model by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) license. O*NET® is a trademark of USDOL/ETA. SkillGraph has modified and curated this information for software/ML role mapping. USDOL/ETA has not approved, endorsed, or tested these modifications.
- **ESCO Classification:**
  > This service uses the ESCO classification of the European Commission (reused under [Commission Decision 2011/833/EU](https://esco.ec.europa.eu/)). SkillGraph adapts and extends skill descriptions, groupings, and relationships; these modifications are not an official EU release.

## Curated by Judgment (Disclosure)

The following fields are curated by engineering judgment rather than copied verbatim from O*NET® or ESCO:

- `skills.json`: `prerequisites`, `implies` rules, `related[].transfer` values (`0.0..0.5`), `aliases`, and `ambiguous` flags (`c`, `r`, `go`)
- `roles.json`: `requiredLevel` (`1..4`), `weight` (`3` core / `2` supporting / `1` optional), `anyOfGroups`, and rationales
- `resources.json`: `fromLevel`, `toLevel`, and `estimatedHours` (estimates only; all 58 URLs passed live HTTP `2xx`/`3xx` verification on `2026-12-27`)
- `projects.json`: `estimatedHours`, `difficulty`, `deliverables`, and `acceptanceChecklist`

## Excluded / Unverified URLs

- `https://dev.mysql.com/doc/refman/8.4/en/tutorial.html` (`HTTP 403` on `2026-12-27`)
- `https://docs.djangoproject.com/en/stable/intro/tutorial01/` (`SSL: CERTIFICATE_VERIFY_FAILED` on `2026-12-27`)
- `https://recharts.org/en-US/guide` (`HTTP 404` on `2026-12-27`)

## Running Validation

```powershell
python data/validate.py
python data/validate.py --check-urls
.\ai-service\.venv\Scripts\pytest data/tests
```
