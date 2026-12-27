"""Deterministic skill matching, gap classification, priority, and readiness engine (Section 7)."""

from __future__ import annotations

from dataclasses import dataclass

from app.config import MODEL_VERSION, PLATFORM_DISCLAIMER, SCORING_VERSION, ScoringConfig
from app.core.dataset import AnyOfGroupReq, DatasetStore, RoleRecord, RoleSkillReq
from app.schemas import (
    AnalysisScores,
    AnalyzeResponse,
    ConfirmedSkillInput,
    GapClass,
    GapItemResult,
    ReadinessBand,
)


@dataclass(frozen=True)
class _EvaluatedTarget:
    id: str
    is_group: bool
    label: str
    skill_id: str
    group_options: tuple[str, ...]
    category: str
    weight: int
    required_level: int
    user_level: int
    direct_cov: float
    transfer_cov: float
    coverage: float
    coverage_source: str  # "direct" | "transfer" | "none"
    transfer_from: str | None
    transfer_value: float | None
    evidence_factor: float
    gap_class: GapClass
    rationale: str


def _evaluate_skill_coverage(
    skill_id: str,
    required_level: int,
    user_skills: dict[str, ConfirmedSkillInput],
    incoming_transfers: dict[str, tuple[tuple[str, float], ...]],
) -> tuple[int, float, float, float, str, str | None, float | None, float]:
    """Compute (user_level, direct, transfer, coverage, source, from_id, transfer_val, e_i)."""
    direct_entry = user_skills.get(skill_id)
    user_level = direct_entry.level if direct_entry else 0
    direct_cov = min(user_level / required_level, 1.0) if required_level > 0 else 0.0

    best_transfer = 0.0
    best_source_id: str | None = None
    best_transfer_val: float | None = None
    best_transfer_e = 0.0

    for source_id, transfer_val in incoming_transfers.get(skill_id, ()):
        src_entry = user_skills.get(source_id)
        if src_entry is None or src_entry.level <= 0:
            continue
        candidate_transfer = transfer_val * min(src_entry.level / required_level, 1.0)
        # Effective evidence for transferred coverage: e_s * transfer(s, i) (ADR-005)
        candidate_e = src_entry.evidenceFactor * transfer_val
        if candidate_transfer > best_transfer or (
            candidate_transfer == best_transfer
            and candidate_transfer > 0
            and (
                candidate_e > best_transfer_e
                or (
                    candidate_e == best_transfer_e
                    and (best_source_id is None or source_id < best_source_id)
                )
            )
        ):
            best_transfer = candidate_transfer
            best_source_id = source_id
            best_transfer_val = transfer_val
            best_transfer_e = candidate_e

    if direct_cov >= best_transfer and direct_cov > 0:
        return (
            user_level,
            direct_cov,
            best_transfer,
            direct_cov,
            "direct",
            None,
            None,
            direct_entry.evidenceFactor if direct_entry else 0.0,
        )
    if best_transfer > 0:
        return (
            user_level,
            direct_cov,
            best_transfer,
            best_transfer,
            "transfer",
            best_source_id,
            best_transfer_val,
            best_transfer_e,
        )
    return (user_level, 0.0, 0.0, 0.0, "none", None, None, 0.0)


def _gap_class_for(direct_cov: float, coverage: float) -> GapClass:
    if direct_cov >= 1.0:
        return "strength"
    if coverage > 0.0:
        return "weak"
    return "missing"


def _evaluate_role_skill(
    req: RoleSkillReq,
    dataset: DatasetStore,
    user_skills: dict[str, ConfirmedSkillInput],
) -> _EvaluatedTarget:
    skill = dataset.skills_by_id[req.skill_id]
    (
        user_level,
        direct_cov,
        transfer_cov,
        coverage,
        source,
        transfer_from,
        transfer_val,
        e_i,
    ) = _evaluate_skill_coverage(
        req.skill_id,
        req.required_level,
        user_skills,
        dataset.incoming_transfers,
    )
    return _EvaluatedTarget(
        id=req.skill_id,
        is_group=False,
        label=skill.name,
        skill_id=req.skill_id,
        group_options=(),
        category=skill.category,
        weight=req.weight,
        required_level=req.required_level,
        user_level=user_level,
        direct_cov=direct_cov,
        transfer_cov=transfer_cov,
        coverage=coverage,
        coverage_source=source,
        transfer_from=transfer_from,
        transfer_value=transfer_val,
        evidence_factor=e_i,
        gap_class=_gap_class_for(direct_cov, coverage),
        rationale=req.rationale,
    )


def _evaluate_any_of_group(
    group: AnyOfGroupReq,
    dataset: DatasetStore,
    user_skills: dict[str, ConfirmedSkillInput],
) -> _EvaluatedTarget:
    """Count an 'any one of' group once using its best member."""
    best: _EvaluatedTarget | None = None
    option_ids = tuple(opt.skill_id for opt in group.options)

    for opt in group.options:
        skill = dataset.skills_by_id[opt.skill_id]
        (
            user_level,
            direct_cov,
            transfer_cov,
            coverage,
            source,
            transfer_from,
            transfer_val,
            e_i,
        ) = _evaluate_skill_coverage(
            opt.skill_id,
            group.required_level,
            user_skills,
            dataset.incoming_transfers,
        )
        candidate = _EvaluatedTarget(
            id=group.id,
            is_group=True,
            label=f"{group.label} ({skill.name})",
            skill_id=opt.skill_id,
            group_options=option_ids,
            category=skill.category,
            weight=group.weight,
            required_level=group.required_level,
            user_level=user_level,
            direct_cov=direct_cov,
            transfer_cov=transfer_cov,
            coverage=coverage,
            coverage_source=source,
            transfer_from=transfer_from,
            transfer_value=transfer_val,
            evidence_factor=e_i,
            gap_class=_gap_class_for(direct_cov, coverage),
            rationale=group.rationale,
        )
        if best is None:
            best = candidate
            continue
        # Rank by highest coverage, then highest direct coverage, then highest e_i
        # Keep deterministic first-listed order when all scores tie (e.g. all 0)
        if (candidate.coverage, candidate.direct_cov, candidate.evidence_factor) > (
            best.coverage,
            best.direct_cov,
            best.evidence_factor,
        ):
            best = candidate

    assert best is not None
    return best


def _compute_dependents(
    targets: list[_EvaluatedTarget],
    dataset: DatasetStore,
) -> dict[str, int]:
    """Count how many OTHER gaps in this role directly or transitively require each skill."""
    gap_ids = {t.skill_id for t in targets if t.gap_class != "strength"}

    def _ancestors(skill_id: str) -> set[str]:
        visited: set[str] = set()
        stack = (
            list(dataset.skills_by_id[skill_id].prerequisites)
            if skill_id in dataset.skills_by_id
            else []
        )
        while stack:
            curr = stack.pop()
            if curr in visited:
                continue
            visited.add(curr)
            rec = dataset.skills_by_id.get(curr)
            if rec is not None:
                stack.extend(rec.prerequisites)
        return visited

    ancestors_by_gap = {sid: _ancestors(sid) for sid in gap_ids}
    dependents: dict[str, int] = {}
    for target in targets:
        if target.gap_class == "strength":
            dependents[target.id] = 0
            continue
        count = sum(
            1
            for other_gap in gap_ids
            if other_gap != target.skill_id and target.skill_id in ancestors_by_gap[other_gap]
        )
        dependents[target.id] = count
    return dependents


def _determine_band(
    match_score: float,
    evidence_score: float,
    targets: list[_EvaluatedTarget],
    core_project_count: int,
    config: ScoringConfig,
) -> tuple[ReadinessBand, str]:
    if match_score < config.developing_min:
        return (
            "Foundation",
            f"Match score ({match_score:.2f}) is below {config.developing_min:.0f}.",
        )
    if match_score < config.approaching_min:
        return (
            "Developing",
            f"Match score ({match_score:.2f}) is between "
            f"{config.developing_min:.0f} and {config.approaching_min - 0.01:.2f}.",
        )

    all_core_met = all(t.direct_cov >= 1.0 for t in targets if t.weight == 3)
    unmet_reasons: list[str] = []
    if match_score < config.meets_criteria_min:
        unmet_reasons.append(f"match score < {config.meets_criteria_min:.0f}")
    if not all_core_met:
        unmet_reasons.append("not every core skill meets its required level directly")
    if evidence_score < config.meets_evidence_min:
        unmet_reasons.append(
            f"evidence score ({evidence_score:.3f}) < {config.meets_evidence_min:.1f}"
        )
    if core_project_count < config.meets_min_core_projects:
        unmet_reasons.append(
            f"core projects ({core_project_count}) < {config.meets_min_core_projects}"
        )

    if not unmet_reasons:
        return (
            "Meets platform criteria",
            "Meets match score, core skill level, evidence score, and core project thresholds.",
        )
    return (
        "Approaching",
        f"Match score ({match_score:.2f}) is >= {config.approaching_min:.0f}, "
        f"pending: {'; '.join(unmet_reasons)}.",
    )


def analyze_role(
    role: RoleRecord,
    user_skills_list: list[ConfirmedSkillInput],
    dataset: DatasetStore,
    config: ScoringConfig | None = None,
    completed_or_described_core_projects: int | None = None,
) -> AnalyzeResponse:
    cfg = config or ScoringConfig()
    user_skills = {entry.skillId: entry for entry in user_skills_list}

    targets: list[_EvaluatedTarget] = [
        _evaluate_role_skill(req, dataset, user_skills) for req in role.skills
    ]
    targets.extend(
        _evaluate_any_of_group(group, dataset, user_skills) for group in role.any_of_groups
    )

    total_weight = sum(t.weight for t in targets)
    weighted_coverage = sum(t.weight * t.coverage for t in targets)
    weighted_evidence = sum(t.weight * t.coverage * t.evidence_factor for t in targets)

    match_score = round((100.0 * weighted_coverage / total_weight), 2) if total_weight > 0 else 0.0
    evidence_score = (
        round((weighted_evidence / weighted_coverage), 3) if weighted_coverage > 0 else 0.0
    )

    dependents_map = _compute_dependents(targets, dataset)

    core_skill_ids = {t.skill_id for t in targets if t.weight == 3}
    if completed_or_described_core_projects is not None:
        core_project_count = completed_or_described_core_projects
    else:
        # Fallback estimate if caller did not supply explicit project-level count
        core_project_count = sum(
            1
            for sid in core_skill_ids
            if sid in user_skills
            and (
                user_skills[sid].completedPlatformProject
                or user_skills[sid].describedInProjectOrExperience
            )
        )

    band, band_reason = _determine_band(
        match_score=match_score,
        evidence_score=evidence_score,
        targets=targets,
        core_project_count=core_project_count,
        config=cfg,
    )

    items: list[GapItemResult] = []
    counts: dict[GapClass, int] = {"strength": 0, "weak": 0, "missing": 0}
    for t in targets:
        counts[t.gap_class] += 1
        deps = dependents_map[t.id]
        priority = (
            round(t.weight * (1.0 - t.coverage) * (1.0 + cfg.dependent_boost * deps), 4)
            if t.gap_class != "strength"
            else 0.0
        )
        if t.coverage_source == "transfer" and t.transfer_from is not None:
            src_name = dataset.skills_by_id.get(t.transfer_from)
            src_label = src_name.name if src_name else t.transfer_from
            display_label = f"related experience ({src_label})"
        elif t.gap_class == "strength":
            display_label = "strength"
        elif t.gap_class == "weak":
            display_label = "weak"
        else:
            display_label = "missing"

        items.append(
            GapItemResult(
                id=t.id,
                isGroup=t.is_group,
                label=t.label,
                skillId=t.skill_id,
                groupOptions=list(t.group_options),
                category=t.category,
                weight=t.weight,
                requiredLevel=t.required_level,
                userLevel=t.user_level,
                directCoverage=round(t.direct_cov, 4),
                transferCoverage=round(t.transfer_cov, 4),
                coverage=round(t.coverage, 4),
                coverageSource=t.coverage_source,  # type: ignore[arg-type]
                transferFromSkillId=t.transfer_from,
                transferValue=t.transfer_value,
                displayLabel=display_label,
                evidenceFactor=round(t.evidence_factor, 4),
                gapClass=t.gap_class,
                dependentsCount=deps,
                priority=priority,
                rationale=t.rationale,
            )
        )

    gap_items = [item for item in items if item.gapClass != "strength"]
    gap_items.sort(key=lambda x: (-x.priority, -x.weight, x.id))
    priority_order = [item.id for item in gap_items]

    return AnalyzeResponse(
        roleId=role.id,
        roleTitle=role.title,
        scores=AnalysisScores(
            matchScore=match_score,
            evidenceScore=evidence_score,
            totalWeight=total_weight,
            weightedCoverage=round(weighted_coverage, 4),
            weightedEvidence=round(weighted_evidence, 4),
        ),
        band=band,
        bandReason=band_reason,
        disclaimer=PLATFORM_DISCLAIMER,
        items=items,
        priorityOrder=priority_order,
        countsByClass=counts,
        coreProjectCount=core_project_count,
        datasetVersion=dataset.dataset_version,
        modelVersion=MODEL_VERSION,
        scoringVersion=SCORING_VERSION,
    )
