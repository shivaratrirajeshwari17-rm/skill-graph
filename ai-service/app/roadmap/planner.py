"""Prerequisite-aware topological learning roadmap planner (Section 9)."""

from __future__ import annotations

import heapq
import math
from collections import defaultdict

from app.config import MODEL_VERSION, SCORING_VERSION
from app.core.dataset import DatasetStore
from app.extraction.extractor import TextEncoder
from app.matching.scorer import analyze_role
from app.recommend.engine import recommend_resources_for_skill
from app.schemas import RoadmapItem, RoadmapMilestone, RoadmapRequest, RoadmapResponse


def _estimate_hours(current_level: int, target_level: int, resources: list) -> float:
    level_delta = max(1, target_level - current_level)
    if resources:
        avg_res_hours = sum(float(r.estimatedHours) for r in resources[:2]) / min(len(resources), 2)
        return round(max(4.0, min(avg_res_hours, 24.0)), 1)
    return float(level_delta * 6)


def build_roadmap(
    req: RoadmapRequest,
    dataset: DatasetStore,
    encoder: TextEncoder,
) -> RoadmapResponse:
    role = dataset.roles_by_id[req.roleId]
    analysis = analyze_role(role=role, user_skills_list=req.skills, dataset=dataset)
    user_levels = {s.skillId: s.level for s in req.skills}
    completed_ids = set(req.completedSkillIds)
    disabled_ids = set(req.disabledResourceIds)

    # 1. Gather weak and missing skills + unmet transitive prerequisites
    target_levels: dict[str, int] = {}
    own_priority: dict[str, float] = {}

    for item in analysis.items:
        if item.gapClass == "strength":
            continue
        target_levels[item.skillId] = item.requiredLevel
        own_priority[item.skillId] = max(own_priority.get(item.skillId, 0.0), item.priority)

    queue = list(target_levels.keys())
    while queue:
        sid = queue.pop()
        rec = dataset.skills_by_id.get(sid)
        if rec is None:
            continue
        for prereq_id in rec.prerequisites:
            if user_levels.get(prereq_id, 0) >= 1 and prereq_id not in target_levels:
                # Prerequisite already met at working/beginner level
                continue
            if prereq_id not in target_levels:
                target_levels[prereq_id] = 1
                own_priority[prereq_id] = 0.0
                queue.append(prereq_id)

    # Preserve completed items separately (regenerate unfinished only)
    active_ids = {sid for sid in target_levels if sid not in completed_ids}

    # Build DAG edges within active_ids: prereq -> dependent
    dependents: dict[str, list[str]] = defaultdict(list)
    prereqs_in_active: dict[str, set[str]] = {sid: set() for sid in active_ids}
    for sid in active_ids:
        rec = dataset.skills_by_id.get(sid)
        if rec is None:
            continue
        for prereq_id in rec.prerequisites:
            if prereq_id in active_ids:
                dependents[prereq_id].append(sid)
                prereqs_in_active[sid].add(prereq_id)

    # 2. Propagate priority from gaps UP to prerequisites they unlock
    effective_priority: dict[str, float] = dict(own_priority)

    def _compute_rev_topo() -> list[str]:
        indeg = {sid: len(prereqs_in_active[sid]) for sid in active_ids}
        q = [sid for sid in active_ids if indeg[sid] == 0]
        order: list[str] = []
        while q:
            u = q.pop()
            order.append(u)
            for v in dependents[u]:
                indeg[v] -= 1
                if indeg[v] == 0:
                    q.append(v)
        return list(reversed(order))

    for sid in _compute_rev_topo():
        for dep in dependents[sid]:
            effective_priority[sid] = max(
                effective_priority[sid],
                round(effective_priority[dep] + 0.01, 4),
            )

    # Kahn topological sort using max-priority heap (tie-break alphabetically for determinism)
    in_degree = {sid: len(prereqs_in_active[sid]) for sid in active_ids}
    heap: list[tuple[float, str]] = [
        (-effective_priority[sid], sid) for sid in active_ids if in_degree[sid] == 0
    ]
    heapq.heapify(heap)
    ordered_skills: list[str] = []

    while heap:
        _, sid = heapq.heappop(heap)
        ordered_skills.append(sid)
        for dep in dependents[sid]:
            in_degree[dep] -= 1
            if in_degree[dep] == 0:
                heapq.heappush(heap, (-effective_priority[dep], dep))

    # 3. Build rich roadmap items with resources, practice task, and checklist
    weekly_hours = max(1.0, float(req.weeklyHours))
    raw_items: list[RoadmapItem] = []

    for sid in ordered_skills:
        skill = dataset.skills_by_id[sid]
        cur_lvl = user_levels.get(sid, 0)
        tgt_lvl = (
            max(cur_lvl + 1, target_levels[sid])
            if target_levels[sid] > cur_lvl
            else target_levels[sid]
        )
        res_group = recommend_resources_for_skill(
            skill_id=sid,
            current_level=cur_lvl,
            target_level=tgt_lvl,
            dataset=dataset,
            encoder=encoder,
            cost_pref=req.costPreference,
            format_prefs=req.formatPreferences,
            disabled_ids=disabled_ids,
        )
        est_hours = _estimate_hours(cur_lvl, tgt_lvl, res_group.resources)
        is_prereq_only = own_priority.get(sid, 0.0) == 0.0
        practice_task = (
            f"Build a small hands-on exercise demonstrating {skill.name} from level "
            f"{cur_lvl} to {tgt_lvl} (documented in a Git repo)."
        )
        checklist = [
            f"Review core concepts for {skill.name}",
            "Complete at least one recommended resource",
            f"Finish practice task: {skill.name} mini-exercise",
            "Reassess proficiency level manually in My Skills",
        ]
        raw_items.append(
            RoadmapItem(
                itemId=f"{sid}-part-1",
                skillId=sid,
                skillName=skill.name,
                currentLevel=cur_lvl,
                targetLevel=tgt_lvl,
                priority=round(effective_priority[sid], 4),
                isPrerequisiteOnly=is_prereq_only,
                prerequisitesMetByPlan=sorted(prereqs_in_active[sid]),
                estimatedHours=est_hours,
                partIndex=1,
                totalParts=1,
                practiceTask=practice_task,
                checklist=checklist,
                resources=res_group.resources,
                completed=False,
            )
        )

    # 4. Pack items into weekly milestones; split long items across consecutive weeks
    milestones: list[RoadmapMilestone] = []
    current_week = 1
    week_hours_used = 0.0
    week_items: list[RoadmapItem] = []

    def _flush_week() -> None:
        nonlocal current_week, week_hours_used, week_items
        if week_items:
            milestones.append(
                RoadmapMilestone(
                    week=current_week,
                    totalEstimatedHours=round(week_hours_used, 1),
                    items=week_items,
                )
            )
            current_week += 1
            week_hours_used = 0.0
            week_items = []

    for item in raw_items:
        remaining = item.estimatedHours
        if remaining > weekly_hours:
            total_parts = max(2, math.ceil(remaining / weekly_hours))
            part_num = 1
            while remaining > 0.01:
                space = weekly_hours - week_hours_used
                if space < min(2.0, weekly_hours) and week_items:
                    _flush_week()
                    space = weekly_hours
                chunk = round(min(remaining, space), 1)
                week_items.append(
                    item.model_copy(
                        update={
                            "itemId": f"{item.skillId}-part-{part_num}",
                            "estimatedHours": chunk,
                            "partIndex": part_num,
                            "totalParts": total_parts,
                        }
                    )
                )
                week_hours_used += chunk
                remaining = round(remaining - chunk, 1)
                part_num += 1
                if week_hours_used >= weekly_hours - 0.01:
                    _flush_week()
        else:
            if week_hours_used + remaining > weekly_hours + 0.01 and week_items:
                _flush_week()
            week_items.append(item)
            week_hours_used += remaining

    _flush_week()

    total_hours = round(sum(m.totalEstimatedHours for m in milestones), 1)
    return RoadmapResponse(
        roleId=role.id,
        roleTitle=role.title,
        weeklyHours=weekly_hours,
        totalEstimatedHours=total_hours,
        totalWeeks=len(milestones),
        preservedCompletedCount=len(completed_ids & set(target_levels)),
        milestones=milestones,
        disclaimer=(
            "All durations and weekly schedules are estimates only. Completing checklist items "
            "or resources never raises your skill level automatically — reassess manually."
        ),
        datasetVersion=dataset.dataset_version,
        modelVersion=MODEL_VERSION,
        scoringVersion=SCORING_VERSION,
    )
