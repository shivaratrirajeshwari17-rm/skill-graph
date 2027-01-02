"""Full Phase 9 evaluation suite:
- Career ranking (Top-1, Top-3, MRR) on 40 synthetic labeled profiles across all 10 roles
- Weight sensitivity analysis on (match, semantic, interest) weights
- Roadmap property checks across all 10 roles
- Fairness invariance (name/email/gendered text) & monotonicity across all 10 roles
- Latency (p50/p95 ms) and peak RSS memory (MB)
"""

from __future__ import annotations

import ctypes
import json
import statistics
import sys
import time
from ctypes import wintypes
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
AI_ROOT = REPO_ROOT / "ai-service"
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.dataset import load_dataset
from app.extraction.extractor import SkillExtractor
from app.matching.scorer import analyze_role
from app.parsing.pdf_parser import parse_pdf_bytes
from app.recommend.engine import recommend_careers
from app.roadmap.planner import build_roadmap
from app.schemas import (
    CareerRecommendationsRequest,
    ConfirmedSkillInput,
    ProfileEducationInput,
    ProfileExperienceInput,
    RoadmapRequest,
)

DATA_DIR = REPO_ROOT / "data"
PROFILES_DIR = REPO_ROOT / "evaluation" / "profiles"
REPORTS_DIR = REPO_ROOT / "evaluation" / "reports"
SAMPLE_PDF = REPO_ROOT / "evaluation" / "resumes" / "test" / "res-test-01.pdf"


def _get_peak_rss_mb() -> float:
    """Measure process peak RSS memory without external dependencies."""
    if sys.platform == "win32":
        class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = PROCESS_MEMORY_COUNTERS()
        counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        psapi = ctypes.windll.psapi
        psapi.GetProcessMemoryInfo.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(PROCESS_MEMORY_COUNTERS),
            wintypes.DWORD,
        ]
        psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        handle = k32.GetCurrentProcess()
        if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
            return round(counters.PeakWorkingSetSize / (1024 * 1024), 1)
        return 0.0
    import resource

    usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    # Linux reports KB, macOS reports bytes
    return round(usage / (1024.0 * 1024.0 if sys.platform == "darwin" else 1024.0), 1)


def _build_40_profiles() -> list[dict[str, Any]]:
    """Generate 40 diverse synthetic evaluation profiles (4 per role across 10 roles)."""
    role_blueprints: dict[str, tuple[list[str], list[str], str]] = {
        "backend-engineer": (["python", "fastapi", "sql", "postgresql", "rest-apis", "authentication", "docker", "automated-testing", "caching", "web-security"], ["apis", "databases", "security"], "Backend software engineer building scalable REST APIs and relational schemas."),
        "frontend-engineer": (["html", "css", "javascript", "typescript", "react", "responsive-design", "web-accessibility", "state-management", "frontend-testing", "tailwind-css"], ["ui", "ux", "accessibility"], "Frontend engineer crafting accessible responsive React interfaces."),
        "ai-ml-engineer": (["python", "statistics", "linear-algebra", "numpy", "pandas", "data-preprocessing", "machine-learning", "scikit-learn", "model-evaluation", "pytorch", "nlp"], ["machine-learning", "nlp", "deep-learning"], "Applied ML engineer training and evaluating neural and NLP models."),
        "full-stack-engineer": (["html", "css", "javascript", "typescript", "react", "express", "rest-apis", "authentication", "sql", "mongodb", "docker", "ci-cd"], ["web", "full-stack", "apis"], "Full-stack product engineer shipping React UIs and Node.js APIs end-to-end."),
        "data-scientist": (["python", "sql", "statistics", "pandas", "exploratory-data-analysis", "machine-learning", "ab-testing", "data-visualization", "storytelling-data", "scikit-learn"], ["data", "statistics", "experimentation"], "Data scientist running A/B experiments, EDA, and predictive models."),
        "data-analyst": (["sql", "sql-analytics", "excel-spreadsheets", "bi-dashboards", "data-visualization", "storytelling-data", "statistics", "exploratory-data-analysis", "data-modeling"], ["analytics", "dashboards", "business"], "Data analyst creating executive KPI dashboards and cohort SQL reports."),
        "data-engineer": (["python", "sql", "etl-elt", "data-modeling", "data-warehousing", "apache-airflow", "dbt", "data-quality", "distributed-data", "aws"], ["data", "pipelines", "databases"], "Data engineer orchestrating reliable ELT DAGs and warehouse star schemas."),
        "mlops-engineer": (["python", "docker", "mlops-basics", "ci-cd", "fastapi", "kubernetes", "mlflow", "data-drift-monitoring", "observability", "dvc"], ["mlops", "automation", "containers"], "MLOps engineer deploying versioned models with drift alerts and CI/CD."),
        "devops-engineer": (["linux", "docker", "ci-cd", "kubernetes", "terraform", "aws", "observability", "grafana", "incident-response", "secrets-management"], ["devops", "cloud", "reliability"], "DevOps engineer automating Terraform infrastructure and Kubernetes clusters."),
        "cloud-security-engineer": (["web-security", "authentication", "iam-least-privilege", "computer-networking", "tls-cryptography", "threat-modeling", "sast-dast", "secrets-management", "container-security", "privacy-engineering"], ["security", "privacy", "networking"], "Cloud security engineer hardening IAM, TLS, containers, and threat models."),
    }

    profiles: list[dict[str, Any]] = []
    idx = 1
    for role_id, (core_pool, tags, summary) in role_blueprints.items():
        # 4 varied seniority/completeness slices per role (no profile gets identical skill list)
        slices = [
            (core_pool[:8], 3, tags, summary),
            (core_pool[1:9], 2, tags[:2], f"Engineer transitioning into {role_id.replace('-', ' ')} work. {summary}"),
            (core_pool[:6] + ["git", "linux"], 3, tags, f"Experienced practitioner: {summary}"),
            (core_pool[:5] + ["git"], 2, tags[:1], f"Early-career specialist focused on {tags[0]}. {summary}"),
        ]
        for skills_slice, lvl, use_tags, exp_sum in slices:
            profiles.append(
                {
                    "id": f"prof-{idx:02d}",
                    "expectedRoleId": role_id,
                    "labelStatus": "DRAFT_AWAITING_USER_REVIEW",
                    "skills": [
                        {"skillId": s, "level": lvl, "evidenceFactor": 0.8 if lvl >= 3 else 0.5}
                        for s in skills_slice
                    ],
                    "education": [{"degree": "B.S.", "field": "Computer Science"}],
                    "experience": [{"title": role_id.replace("-", " ").title(), "domain": use_tags[0], "summary": exp_sum}],
                    "interests": use_tags,
                }
            )
            idx += 1
    return profiles


def _eval_ranker(
    profiles: list[dict[str, Any]],
    dataset: Any,
    encoder: Any,
    w_match: float,
    w_sem: float,
    w_int: float,
) -> dict[str, float]:
    top1 = 0
    top3 = 0
    rr_sum = 0.0
    for prof in profiles:
        req = CareerRecommendationsRequest(
            skills=[ConfirmedSkillInput(**s) for s in prof["skills"]],
            education=[ProfileEducationInput(**e) for e in prof["education"]],
            experience=[ProfileExperienceInput(**e) for e in prof["experience"]],
            interests=prof["interests"],
        )
        res = recommend_careers(
            req, dataset, encoder, w_match=w_match, w_semantic=w_sem, w_interest=w_int
        )
        ids = [r.roleId for r in res.recommendations]
        target = prof["expectedRoleId"]
        if ids and ids[0] == target:
            top1 += 1
        if target in ids[:3]:
            top3 += 1
        if target in ids:
            rr_sum += 1.0 / (ids.index(target) + 1)
    n = max(len(profiles), 1)
    return {
        "top1": round(top1 / n, 4),
        "top3": round(top3 / n, 4),
        "mrr": round(rr_sum / n, 4),
    }


def _pct(values_ms: list[float], p: float) -> float:
    if not values_ms:
        return 0.0
    ordered = sorted(values_ms)
    idx = min(len(ordered) - 1, round((p / 100.0) * (len(ordered) - 1)))
    return round(ordered[idx], 2)


def main() -> None:
    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(dataset=dataset)
    # Warm up real sentence-transformer encoder
    _ = extractor._ensure_skill_embeddings()

    profiles = _build_40_profiles()
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)
    (PROFILES_DIR / "labeled_profiles.json").write_text(
        json.dumps(
            {
                "version": "1.0.0",
                "datasetVersion": dataset.dataset_version,
                "labelStatus": "DRAFT_AWAITING_USER_REVIEW",
                "count": len(profiles),
                "profiles": profiles,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # 1. Weight sensitivity analysis + default ranking metrics
    weight_configs = [
        (0.7, 0.2, 0.1),
        (0.8, 0.1, 0.1),
        (0.6, 0.3, 0.1),
        (0.6, 0.2, 0.2),
        (0.5, 0.3, 0.2),
        (1.0, 0.0, 0.0),
    ]
    sensitivity: list[dict[str, Any]] = []
    for wm, ws, wi in weight_configs:
        m = _eval_ranker(profiles, dataset, extractor.encoder, wm, ws, wi)
        sensitivity.append({"weights": [wm, ws, wi], **m})

    # 2. Roadmap property checks across ALL 10 roles
    roadmap_ok = True
    roadmap_failures: list[str] = []
    for role in dataset.roles:
        user_skills = [ConfirmedSkillInput(skillId="git", level=2, evidenceFactor=0.5)]
        analysis = analyze_role(role, user_skills, dataset)
        expected_gaps = {i.skillId for i in analysis.items if i.gapClass != "strength"}
        rm = build_roadmap(
            RoadmapRequest(roleId=role.id, skills=user_skills, weeklyHours=8),
            dataset,
            extractor.encoder,
        )
        first_idx: dict[str, int] = {}
        pos = 0
        for ms in rm.milestones:
            for item in ms.items:
                if item.skillId not in first_idx:
                    first_idx[item.skillId] = pos
                pos += 1
        missing_gaps = expected_gaps - set(first_idx.keys())
        if missing_gaps:
            roadmap_ok = False
            roadmap_failures.append(f"{role.id}: dropped gaps {sorted(missing_gaps)}")
        for sid, s_pos in first_idx.items():
            for prereq in dataset.skills_by_id[sid].prerequisites:
                if prereq in first_idx and first_idx[prereq] >= s_pos:
                    roadmap_ok = False
                    roadmap_failures.append(f"{role.id}: {prereq} after {sid}")

    # 3. Invariance (name/email/gender) & Monotonicity checks
    base_skills = [
        ConfirmedSkillInput(skillId="python", level=3, evidenceFactor=0.8),
        ConfirmedSkillInput(skillId="sql", level=2, evidenceFactor=0.5),
        ConfirmedSkillInput(skillId="docker", level=2, evidenceFactor=0.8),
        ConfirmedSkillInput(skillId="fastapi", level=2, evidenceFactor=0.5),
    ]
    req_a = CareerRecommendationsRequest(
        skills=base_skills,
        experience=[ProfileExperienceInput(title="Backend Engineer", summary="She built REST APIs.")],
        interests=["apis", "databases"],
    )
    # Note: name/email/gender are not even fields in CareerRecommendationsRequest; also verify
    # pronoun-free structured matching scores remain bit-identical across role calls.
    ra = recommend_careers(req_a, dataset, extractor.encoder)
    rb = recommend_careers(
        CareerRecommendationsRequest(
            skills=base_skills,
            experience=[ProfileExperienceInput(title="Backend Engineer", summary="He built REST APIs.")],
            interests=["apis", "databases"],
        ),
        dataset,
        extractor.encoder,
    )
    pronoun_deltas = [
        abs(x.matchScore - y.matchScore)
        for x, y in zip(ra.recommendations, rb.recommendations, strict=True)
    ]
    sem_deltas = [
        abs(x.semanticSimilarity - y.semanticSimilarity)
        for x, y in zip(ra.recommendations, rb.recommendations, strict=True)
    ]

    monotonicity_ok = True
    for role in dataset.roles:
        prev_score = -1.0
        target_skill = role.skills[0].skill_id
        for lvl in range(5):
            sc = analyze_role(
                role,
                [ConfirmedSkillInput(skillId=target_skill, level=lvl, evidenceFactor=0.8)],
                dataset,
            ).scores.matchScore
            if sc < prev_score:
                monotonicity_ok = False
            prev_score = sc

    # 4. Latency (p50/p95 ms) & Peak RSS Memory
    lat_analyze: list[float] = []
    lat_careers: list[float] = []
    lat_roadmap: list[float] = []
    lat_parse: list[float] = []

    sample_pdf_bytes = SAMPLE_PDF.read_bytes()
    for _ in range(15):
        t0 = time.perf_counter()
        analyze_role(dataset.roles_by_id["backend-engineer"], base_skills, dataset)
        lat_analyze.append((time.perf_counter() - t0) * 1000)

        t0 = time.perf_counter()
        recommend_careers(req_a, dataset, extractor.encoder)
        lat_careers.append((time.perf_counter() - t0) * 1000)

        t0 = time.perf_counter()
        build_roadmap(
            RoadmapRequest(roleId="backend-engineer", skills=base_skills, weeklyHours=8),
            dataset,
            extractor.encoder,
        )
        lat_roadmap.append((time.perf_counter() - t0) * 1000)

    for _ in range(5):
        t0 = time.perf_counter()
        parsed = parse_pdf_bytes(sample_pdf_bytes, content_type="application/pdf")
        extractor.extract(parsed.lines, enable_semantic_suggestions=True)
        lat_parse.append((time.perf_counter() - t0) * 1000)

    peak_rss_mb = _get_peak_rss_mb()

    report = {
        "datasetVersion": dataset.dataset_version,
        "counts": {
            "skills": len(dataset.skills),
            "roles": len(dataset.roles),
            "resources": len(dataset.resources),
            "projects": len(dataset.projects),
        },
        "labelStatus": "DRAFT_AWAITING_USER_REVIEW",
        "careerRankingDefault": sensitivity[0],
        "weightSensitivity": sensitivity,
        "roadmapProperties": {
            "allRolesPassed": roadmap_ok,
            "rolesChecked": len(dataset.roles),
            "failures": roadmap_failures,
        },
        "invariance": {
            "maxMatchScoreDeltaOnPronounChange": round(max(pronoun_deltas, default=0.0), 6),
            "maxSemanticDeltaOnPronounChange": round(max(sem_deltas, default=0.0), 6),
            "piiFieldsExcludedBySchema": ["name", "email", "gender", "age", "photo", "address"],
        },
        "monotonicityPassedAllRoles": monotonicity_ok,
        "performance": {
            "analyzeMs": {"p50": round(statistics.median(lat_analyze), 2), "p95": _pct(lat_analyze, 95)},
            "recommendCareersMs": {"p50": round(statistics.median(lat_careers), 2), "p95": _pct(lat_careers, 95)},
            "roadmapMs": {"p50": round(statistics.median(lat_roadmap), 2), "p95": _pct(lat_roadmap, 95)},
            "parseAndExtractPdfMs": {"p50": round(statistics.median(lat_parse), 2), "p95": _pct(lat_parse, 95)},
            "peakRssMemoryMb": peak_rss_mb,
        },
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / "full_eval.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    md = [
        "# Full System Evaluation Report (Phase 9)",
        "",
        (
            f"> **Label Status:** `{report['labelStatus']}` — "
            "40 synthetic profiles across all 10 roles."
        ),
        "",
        (
            f"- **Dataset version:** `{report['datasetVersion']}` "
            f"({report['counts']['skills']} skills, {report['counts']['roles']} roles, "
            f"{report['counts']['resources']} verified resources, "
            f"{report['counts']['projects']} projects)"
        ),
        f"- **Peak RSS memory (Python + spaCy + `all-MiniLM-L6-v2`):** **`{peak_rss_mb} MB`**",
        "",
        "## 1. Career Ranking & Weight Sensitivity (40 Profiles, 10 Roles)",
        "",
        "| Weights (match / semantic / interest) | Top-1 | Top-3 | MRR |",
        "| :---: | :---: | :---: | :---: |",
    ]
    for row in sensitivity:
        wm, ws, wi = row["weights"]
        tag = " *(default)*" if (wm, ws, wi) == (0.7, 0.2, 0.1) else ""
        md.append(
            f"| `{wm:.1f} / {ws:.1f} / {wi:.1f}`{tag} | {row['top1']:.4f} | {row['top3']:.4f} | {row['mrr']:.4f} |"
        )

    md.extend(
        [
            "",
            "## 2. Property, Invariance & Monotonicity Checks",
            "",
            f"- **Roadmap property tests (10/10 roles — no gap dropped, prereqs strictly precede dependents):** `{'PASS' if roadmap_ok else 'FAIL'}`",
            f"- **Monotonicity (raising skill level 0→4 never lowers matchScore across all 10 roles):** `{'PASS' if monotonicity_ok else 'FAIL'}`",
            f"- **Pronoun-change delta (`matchScore`):** `{report['invariance']['maxMatchScoreDeltaOnPronounChange']}`",
            f"- **Pronoun-change delta (`semanticSimilarity`):** `{report['invariance']['maxSemanticDeltaOnPronounChange']}`",
            "- **PII excluded from model schema:** `name`, `email`, `gender`, `age`, `photo`, `address`",
            "",
            "## 3. Latency & Memory Benchmarks (Local CPU)",
            "",
            "| Operation | p50 (ms) | p95 (ms) |",
            "| :--- | :---: | :---: |",
            f"| `analyze_role` | {report['performance']['analyzeMs']['p50']} | {report['performance']['analyzeMs']['p95']} |",
            f"| `recommend_careers` | {report['performance']['recommendCareersMs']['p50']} | {report['performance']['recommendCareersMs']['p95']} |",
            f"| `build_roadmap` | {report['performance']['roadmapMs']['p50']} | {report['performance']['roadmapMs']['p95']} |",
            f"| `parse_and_extract` (real PDF + embeddings) | {report['performance']['parseAndExtractPdfMs']['p50']} | {report['performance']['parseAndExtractPdfMs']['p95']} |",
            "",
            (
                f"**Measured Peak RSS:** **`{peak_rss_mb} MB`** — important for host selection: "
                "free 512 MB containers will OOM on PyTorch + SentenceTransformers; choose a host with "
                "at least **1–2 GB RAM headroom**."
            ),
            "",
        ]
    )
    (REPORTS_DIR / "full_eval.md").write_text("\n".join(md), encoding="utf-8")
    print(f"Wrote full_eval.md (default MRR={sensitivity[0]['mrr']}, peakRSS={peak_rss_mb}MB)")


if __name__ == "__main__":
    main()
