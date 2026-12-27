"""Content-based career, resource, and project recommendation engines (Sections 8 & 10)."""

from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np

from app.config import MODEL_VERSION, SCORING_VERSION
from app.core.dataset import DatasetStore
from app.extraction.extractor import TextEncoder
from app.matching.scorer import analyze_role
from app.schemas import (
    CareerRecommendationItem,
    CareerRecommendationsRequest,
    CareerRecommendationsResponse,
    GapItemResult,
    ProjectRecommendationItem,
    ProjectRecommendationsRequest,
    ProjectRecommendationsResponse,
    ResourceRecommendationItem,
    ResourceRecommendationsRequest,
    ResourceRecommendationsResponse,
    SkillResourceGroup,
)

# Career ranker weights (Section 8)
CAREER_W_MATCH = 0.7
CAREER_W_SEMANTIC = 0.2
CAREER_W_INTEREST = 0.1
MIN_CONFIRMED_SKILLS_FOR_RANKING = 3

# Resource ranker weights (Section 10)
RES_W_LEVEL_FIT = 0.4
RES_W_SEMANTIC = 0.3
RES_W_PREFERENCE = 0.2
RES_W_RECENCY = 0.1
MAX_RESOURCES_PER_SKILL = 3
MAX_PROJECTS = 3


def _build_safe_profile_text(
    req: CareerRecommendationsRequest,
    dataset: DatasetStore,
) -> str:
    """Build non-PII profile text strictly from whitelisted structured fields.

    Explicitly excludes name, email, gender, age, photo, and address (Section 8).
    """
    parts: list[str] = []
    for edu in req.education:
        parts.append(f"{edu.degree} {edu.field}".strip())
    for exp in req.experience:
        parts.append(f"{exp.title} {exp.domain} {exp.summary}".strip())
    if req.interests:
        parts.append(" ".join(req.interests))
    confirmed_names = [
        dataset.skills_by_id[s.skillId].name
        for s in req.skills
        if s.skillId in dataset.skills_by_id
    ]
    if confirmed_names:
        parts.append("Skills: " + ", ".join(confirmed_names))
    return ". ".join(p for p in parts if p).strip()


def _interest_overlap(user_interests: list[str], role_tags: tuple[str, ...]) -> float:
    if not role_tags or not user_interests:
        return 0.0
    user_norm = {tag.strip().lower() for tag in user_interests if tag.strip()}
    role_norm = {tag.strip().lower() for tag in role_tags if tag.strip()}
    if not role_norm:
        return 0.0
    return len(user_norm & role_norm) / len(role_norm)


def _cosine_similarities(encoder: TextEncoder, query: str, docs: list[str]) -> list[float]:
    if not query or not docs:
        return [0.0 for _ in docs]
    q_vec = encoder.encode([query], normalize_embeddings=True)
    d_vecs = encoder.encode(docs, normalize_embeddings=True)
    q_norm = np.linalg.norm(q_vec, axis=1, keepdims=True)
    d_norm = np.linalg.norm(d_vecs, axis=1, keepdims=True)
    q_vec = q_vec / np.where(q_norm == 0, 1.0, q_norm)
    d_vecs = d_vecs / np.where(d_norm == 0, 1.0, d_norm)
    sims = (q_vec @ d_vecs.T)[0]
    return [float(np.clip(s, 0.0, 1.0)) for s in sims]


def recommend_careers(
    req: CareerRecommendationsRequest,
    dataset: DatasetStore,
    encoder: TextEncoder,
    *,
    w_match: float = CAREER_W_MATCH,
    w_semantic: float = CAREER_W_SEMANTIC,
    w_interest: float = CAREER_W_INTEREST,
) -> CareerRecommendationsResponse:
    """Rank top 5 careers using fit = 0.7*match/100 + 0.2*semantic + 0.1*interest."""
    if len(req.skills) < MIN_CONFIRMED_SKILLS_FOR_RANKING:
        return CareerRecommendationsResponse(
            sufficientData=False,
            message=(
                f"At least {MIN_CONFIRMED_SKILLS_FOR_RANKING} confirmed skills are required "
                f"before ranking career fit (currently {len(req.skills)})."
            ),
            disclaimer=(
                "Fit score measures profile alignment with platform role criteria and is never "
                "a probability of being hired."
            ),
            recommendations=[],
            datasetVersion=dataset.dataset_version,
            modelVersion=MODEL_VERSION,
            scoringVersion=SCORING_VERSION,
        )

    profile_text = _build_safe_profile_text(req, dataset)
    role_texts = [
        f"{r.title}. {r.description}. Tags: {', '.join(r.interest_tags)}" for r in dataset.roles
    ]
    sem_sims = _cosine_similarities(encoder, profile_text, role_texts)

    ranked: list[CareerRecommendationItem] = []
    for role, sem_sim in zip(dataset.roles, sem_sims, strict=True):
        analysis = analyze_role(role=role, user_skills_list=req.skills, dataset=dataset)
        match_norm = analysis.scores.matchScore / 100.0
        overlap = _interest_overlap(req.interests, role.interest_tags)

        match_comp = round(w_match * match_norm, 4)
        sem_comp = round(w_semantic * sem_sim, 4)
        int_comp = round(w_interest * overlap, 4)
        fit_score = round(match_comp + sem_comp + int_comp, 4)

        strengths = [item.label for item in analysis.items if item.gapClass == "strength"][:5]
        gap_map = {item.id: item for item in analysis.items}
        top_gaps = [gap_map[gid].label for gid in analysis.priorityOrder[:5] if gid in gap_map]

        ranked.append(
            CareerRecommendationItem(
                roleId=role.id,
                roleTitle=role.title,
                fitScore=fit_score,
                matchScore=analysis.scores.matchScore,
                semanticSimilarity=round(sem_sim, 4),
                interestOverlap=round(overlap, 4),
                components={
                    "match": match_comp,
                    "semantic": sem_comp,
                    "interest": int_comp,
                },
                band=analysis.band,
                topStrengths=strengths,
                topGaps=top_gaps,
            )
        )

    ranked.sort(key=lambda r: (-r.fitScore, -r.matchScore, r.roleId))
    return CareerRecommendationsResponse(
        sufficientData=True,
        message=None,
        disclaimer=(
            "Fit score measures profile alignment with platform role criteria and is never "
            "a probability of being hired. Personal identifiers (name, email, gender, age, "
            "photo, address) are excluded from model inputs."
        ),
        recommendations=ranked[:5],
        datasetVersion=dataset.dataset_version,
        modelVersion=MODEL_VERSION,
        scoringVersion=SCORING_VERSION,
    )


def _level_fit(from_level: int, to_level: int, current_level: int, target_level: int) -> float:
    """1.0 when resource cleanly covers [current, target], decaying for partial/overshoot."""
    overlap_lo = max(from_level, current_level)
    overlap_hi = min(to_level, target_level)
    needed = max(target_level - current_level, 1)
    if overlap_hi <= overlap_lo:
        return 0.0
    coverage = (overlap_hi - overlap_lo) / needed
    span = max(to_level - from_level, 1)
    tightness = (overlap_hi - overlap_lo) / span
    return round(0.7 * coverage + 0.3 * tightness, 4)


def _recency_score(last_verified_iso: str, today: date | None = None) -> float:
    ref = today or date.today()
    try:
        verified = date.fromisoformat(last_verified_iso)
    except ValueError:
        return 0.2
    age_days = max(0, (ref - verified).days)
    if age_days <= 90:
        return 1.0
    if age_days >= 365:
        return 0.2
    return round(1.0 - 0.8 * ((age_days - 90) / 275.0), 4)


def _preference_score(
    res: dict[str, Any],
    cost_pref: str,
    format_prefs: list[str],
) -> float:
    cost_ok = cost_pref == "any" or res.get("cost") == cost_pref
    fmt_ok = not format_prefs or res.get("type") in format_prefs
    if cost_ok and fmt_ok:
        return 1.0
    if cost_ok or fmt_ok:
        return 0.5
    return 0.0


def recommend_resources_for_skill(
    skill_id: str,
    current_level: int,
    target_level: int,
    dataset: DatasetStore,
    encoder: TextEncoder,
    cost_pref: str = "free",
    format_prefs: list[str] | None = None,
    disabled_ids: set[str] | None = None,
    today: date | None = None,
) -> SkillResourceGroup:
    skill = dataset.skills_by_id.get(skill_id)
    if skill is None:
        return SkillResourceGroup(
            skillId=skill_id,
            skillName=skill_id,
            resources=[],
            message="Unknown skill.",
        )

    disabled = disabled_ids or set()
    fmts = format_prefs or []
    candidates = [
        r
        for r in dataset.resources
        if r["id"] not in disabled
        and skill_id in r.get("skillIds", [])
        and int(r["fromLevel"]) < target_level
        and int(r["toLevel"]) > current_level
    ]

    if not candidates:
        return SkillResourceGroup(
            skillId=skill_id,
            skillName=skill.name,
            resources=[],
            message="No verified resources currently match this skill and level range.",
        )

    gap_query = f"{skill.name}. {skill.description} Level {current_level} to {target_level}."
    res_texts = [f"{r['title']} by {r['provider']} ({r['type']})" for r in candidates]
    sem_sims = _cosine_similarities(encoder, gap_query, res_texts)

    scored: list[ResourceRecommendationItem] = []
    for res, sem in zip(candidates, sem_sims, strict=True):
        lf = _level_fit(int(res["fromLevel"]), int(res["toLevel"]), current_level, target_level)
        pref = _preference_score(res, cost_pref, fmts)
        rec = _recency_score(str(res["lastVerified"]), today=today)
        total = round(
            RES_W_LEVEL_FIT * lf
            + RES_W_SEMANTIC * sem
            + RES_W_PREFERENCE * pref
            + RES_W_RECENCY * rec,
            4,
        )
        reasons = [
            f"level fit {lf:.2f} ({res['fromLevel']}→{res['toLevel']})",
            f"semantic match {sem:.2f}",
        ]
        if pref >= 1.0:
            reasons.append(f"matches {res['cost']}/{res['type']} preference")
        reasons.append(f"verified {res['lastVerified']}")

        scored.append(
            ResourceRecommendationItem(
                id=str(res["id"]),
                title=str(res["title"]),
                provider=str(res["provider"]),
                url=str(res["url"]),
                type=str(res["type"]),
                cost=str(res["cost"]),
                fromLevel=int(res["fromLevel"]),
                toLevel=int(res["toLevel"]),
                estimatedHours=float(res["estimatedHours"]),
                lastVerified=str(res["lastVerified"]),
                score=total,
                components={
                    "levelFit": lf,
                    "semantic": round(sem, 4),
                    "preference": pref,
                    "recency": rec,
                },
                whyChosen="; ".join(reasons),
            )
        )

    scored.sort(key=lambda x: (-x.score, x.estimatedHours, x.id))

    # Pick up to 3 prioritizing variety of resource type
    chosen: list[ResourceRecommendationItem] = []
    seen_types: set[str] = set()
    leftovers: list[ResourceRecommendationItem] = []
    for item in scored:
        if len(chosen) >= MAX_RESOURCES_PER_SKILL:
            break
        if item.type not in seen_types:
            chosen.append(item)
            seen_types.add(item.type)
        else:
            leftovers.append(item)
    for item in leftovers:
        if len(chosen) >= MAX_RESOURCES_PER_SKILL:
            break
        chosen.append(item)

    return SkillResourceGroup(
        skillId=skill_id,
        skillName=skill.name,
        resources=chosen,
        message=None,
    )


def recommend_resources(
    req: ResourceRecommendationsRequest,
    dataset: DatasetStore,
    encoder: TextEncoder,
) -> ResourceRecommendationsResponse:
    disabled_ids = set(req.disabledResourceIds)
    groups = [
        recommend_resources_for_skill(
            skill_id=item.skillId,
            current_level=item.currentLevel,
            target_level=item.targetLevel,
            dataset=dataset,
            encoder=encoder,
            cost_pref=req.costPreference,
            format_prefs=req.formatPreferences,
            disabled_ids=disabled_ids,
        )
        for item in req.skills
    ]
    return ResourceRecommendationsResponse(
        groups=groups,
        datasetVersion=dataset.dataset_version,
        modelVersion=MODEL_VERSION,
        scoringVersion=SCORING_VERSION,
    )


def recommend_projects(
    req: ProjectRecommendationsRequest,
    dataset: DatasetStore,
) -> ProjectRecommendationsResponse:
    """Greedy weighted set cover maximizing remaining gap priority per estimated hour."""
    remaining_priority: dict[str, float] = {
        gap.skillId: gap.priority for gap in req.gaps if gap.priority > 0
    }
    met_skills = {s.skillId for s in req.confirmedSkills if s.level >= 1}
    gap_label_by_id: dict[str, GapItemResult | str] = {
        gap.skillId: dataset.skills_by_id[gap.skillId].name
        if gap.skillId in dataset.skills_by_id
        else gap.skillId
        for gap in req.gaps
    }

    available = [
        proj
        for proj in dataset.projects
        if all(prereq in met_skills for prereq in proj.get("prerequisites", []))
    ]
    blocked_count = len(dataset.projects) - len(available)

    selected: list[ProjectRecommendationItem] = []
    used_ids: set[str] = set()

    for _ in range(MAX_PROJECTS):
        best_proj: dict[str, Any] | None = None
        best_ratio = 0.0
        best_covered: list[str] = []
        best_priority_gain = 0.0

        for proj in available:
            if proj["id"] in used_ids:
                continue
            covered_ids = [
                sp["skillId"]
                for sp in proj.get("skillsPracticed", [])
                if remaining_priority.get(sp["skillId"], 0.0) > 0
            ]
            if not covered_ids:
                continue
            gain = sum(remaining_priority[sid] for sid in covered_ids)
            hours = max(float(proj["estimatedHours"]), 0.5)
            ratio = gain / hours
            if ratio > best_ratio or (
                ratio == best_ratio and best_proj is not None and proj["id"] < best_proj["id"]
            ):
                best_proj = proj
                best_ratio = ratio
                best_covered = covered_ids
                best_priority_gain = gain

        if best_proj is None:
            break

        used_ids.add(best_proj["id"])
        for sid in best_covered:
            remaining_priority.pop(sid, None)

        selected.append(
            ProjectRecommendationItem(
                id=str(best_proj["id"]),
                title=str(best_proj["title"]),
                brief=str(best_proj["brief"]),
                difficulty=str(best_proj["difficulty"]),
                estimatedHours=float(best_proj["estimatedHours"]),
                prerequisites=list(best_proj.get("prerequisites", [])),
                gapsAddressed=sorted(best_covered),
                gapLabelsAddressed=[
                    str(gap_label_by_id.get(sid, sid)) for sid in sorted(best_covered)
                ],
                priorityCovered=round(best_priority_gain, 4),
                priorityPerHour=round(best_ratio, 4),
                deliverables=list(best_proj.get("deliverables", [])),
                acceptanceChecklist=list(best_proj.get("acceptanceChecklist", [])),
            )
        )

    return ProjectRecommendationsResponse(
        projects=selected,
        blockedByPrerequisitesCount=blocked_count,
        disclaimer=(
            "All project durations are estimates. "
            "Self-checked items do not label skills 'verified'."
        ),
        datasetVersion=dataset.dataset_version,
        scoringVersion=SCORING_VERSION,
    )
