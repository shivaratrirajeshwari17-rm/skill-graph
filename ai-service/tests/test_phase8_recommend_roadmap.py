"""Unit and property tests for Phase 8 career ranking, resources, projects, and roadmap."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from app.core.dataset import load_dataset
from app.matching.scorer import analyze_role
from app.recommend.engine import recommend_careers, recommend_projects, recommend_resources
from app.roadmap.planner import build_roadmap
from app.schemas import (
    CareerRecommendationsRequest,
    ConfirmedSkillInput,
    ProfileExperienceInput,
    ProjectGapInput,
    ProjectRecommendationsRequest,
    ResourceRecommendationsRequest,
    RoadmapRequest,
    SkillGapResourceQuery,
)

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


class _SimpleEncoder:
    def encode(self, texts: list[str], *, normalize_embeddings: bool = True) -> np.ndarray:
        out = np.zeros((len(texts), 3), dtype=np.float32)
        for i, text in enumerate(texts):
            low = text.lower()
            out[i, 0] = 1.0 if any(k in low for k in ["api", "backend", "sql", "docker"]) else 0.1
            out[i, 1] = 1.0 if any(k in low for k in ["react", "css", "frontend", "ui"]) else 0.1
            out[i, 2] = 1.0 if any(k in low for k in ["ml", "neural", "nlp", "python"]) else 0.1
        return out


def test_career_ranker_refuses_under_three_skills() -> None:
    dataset = load_dataset(DATA_DIR)
    req = CareerRecommendationsRequest(
        skills=[
            ConfirmedSkillInput(skillId="python", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="sql", level=2, evidenceFactor=0.5),
        ],
        interests=["apis"],
    )
    res = recommend_careers(req, dataset, _SimpleEncoder())
    assert res.sufficientData is False
    assert res.recommendations == []
    assert "3" in (res.message or "")


def test_career_ranker_returns_components_and_ranks_matching_role_first() -> None:
    dataset = load_dataset(DATA_DIR)
    req = CareerRecommendationsRequest(
        skills=[
            ConfirmedSkillInput(skillId="python", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="fastapi", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="sql", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="postgresql", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="rest-apis", level=3, evidenceFactor=0.8),
            ConfirmedSkillInput(skillId="docker", level=2, evidenceFactor=0.5),
        ],
        experience=[ProfileExperienceInput(title="Backend Engineer", summary="Built SQL APIs")],
        interests=["apis", "databases", "security"],
    )
    res = recommend_careers(req, dataset, _SimpleEncoder())
    assert res.sufficientData is True
    assert len(res.recommendations) == 5
    top = res.recommendations[0]
    assert top.roleId == "backend-engineer"
    assert set(top.components.keys()) == {"match", "semantic", "interest"}
    assert abs(top.fitScore - sum(top.components.values())) < 0.002
    assert "never a probability" in res.disclaimer.lower()


def test_resource_ranker_respects_disabled_and_limits_to_three() -> None:
    dataset = load_dataset(DATA_DIR)
    req = ResourceRecommendationsRequest(
        skills=[
            SkillGapResourceQuery(skillId="python", currentLevel=0, targetLevel=3),
            SkillGapResourceQuery(skillId="sql", currentLevel=0, targetLevel=3),
        ],
        costPreference="free",
        disabledResourceIds=["res-python-tutorial"],
    )
    res = recommend_resources(req, dataset, _SimpleEncoder())
    py_group = next(g for g in res.groups if g.skillId == "python")
    assert len(py_group.resources) <= 3
    assert all(r.id != "res-python-tutorial" for r in py_group.resources)
    assert all("level fit" in r.whyChosen for r in py_group.resources)


def test_project_recommender_uses_greedy_set_cover_and_prerequisites() -> None:
    dataset = load_dataset(DATA_DIR)
    req = ProjectRecommendationsRequest(
        gaps=[
            ProjectGapInput(skillId="rest-apis", priority=3.0),
            ProjectGapInput(skillId="authentication", priority=3.0),
            ProjectGapInput(skillId="docker", priority=2.0),
        ],
        confirmedSkills=[
            ConfirmedSkillInput(skillId="javascript", level=2, evidenceFactor=0.5),
            ConfirmedSkillInput(skillId="nodejs", level=2, evidenceFactor=0.5),
            ConfirmedSkillInput(skillId="rest-apis", level=1, evidenceFactor=0.5),
            ConfirmedSkillInput(skillId="git", level=2, evidenceFactor=0.5),
            ConfirmedSkillInput(skillId="linux", level=1, evidenceFactor=0.5),
        ],
    )
    res = recommend_projects(req, dataset)
    assert 1 <= len(res.projects) <= 3
    assert res.projects[0].priorityPerHour > 0
    assert len(res.projects[0].gapsAddressed) >= 1
    assert "not label skills 'verified'" in res.disclaimer.lower()


def test_roadmap_property_prereqs_first_no_gap_dropped_and_preserves_completed() -> None:
    dataset = load_dataset(DATA_DIR)
    role = dataset.roles_by_id["ai-ml-engineer"]
    user_skills = [ConfirmedSkillInput(skillId="git", level=2, evidenceFactor=0.5)]
    analysis = analyze_role(role, user_skills, dataset)
    expected_gaps = {item.skillId for item in analysis.items if item.gapClass != "strength"}

    req = RoadmapRequest(
        roleId="ai-ml-engineer",
        skills=user_skills,
        weeklyHours=6,
    )
    rm = build_roadmap(req, dataset, _SimpleEncoder())

    # Flatten first appearance index of each skill across weekly milestones
    first_week_idx: dict[str, int] = {}
    flat_idx = 0
    for ms in rm.milestones:
        for item in ms.items:
            if item.skillId not in first_week_idx:
                first_week_idx[item.skillId] = flat_idx
            flat_idx += 1

    # Property 1: no gap skill is dropped
    assert expected_gaps.issubset(set(first_week_idx.keys()))

    # Property 2: every prerequisite scheduled in the plan appears strictly before its dependent
    for sid, pos in first_week_idx.items():
        for prereq in dataset.skills_by_id[sid].prerequisites:
            if prereq in first_week_idx:
                assert first_week_idx[prereq] < pos, f"{prereq} must precede {sid}"

    # Property 3: completed skills are preserved and excluded from unfinished milestones
    rm2 = build_roadmap(
        RoadmapRequest(
            roleId="ai-ml-engineer",
            skills=user_skills,
            weeklyHours=6,
            completedSkillIds=["python", "statistics"],
        ),
        dataset,
        _SimpleEncoder(),
    )
    unfinished_ids = {item.skillId for ms in rm2.milestones for item in ms.items}
    assert "python" not in unfinished_ids
    assert "statistics" not in unfinished_ids
    assert rm2.preservedCompletedCount == 2
