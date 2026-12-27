"""Matching engine unit tests, including the exact required Section 7 test."""

from pathlib import Path

from app.core.dataset import (
    AnyOfGroupReq,
    AnyOfOption,
    DatasetStore,
    RelatedSkill,
    RoleRecord,
    RoleSkillReq,
    SkillRecord,
    load_dataset,
)
from app.matching.scorer import analyze_role
from app.schemas import ConfirmedSkillInput

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def _make_skill(
    skill_id: str,
    name: str,
    category: str = "test",
    prerequisites: tuple[str, ...] = (),
    related: tuple[RelatedSkill, ...] = (),
) -> SkillRecord:
    return SkillRecord(
        id=skill_id,
        name=name,
        aliases=(),
        category=category,
        description=f"{name} skill description.",
        prerequisites=prerequisites,
        implies=(),
        related=related,
        ambiguous=False,
    )


def _make_store(skills: list[SkillRecord], roles: list[RoleRecord]) -> DatasetStore:
    incoming: dict[str, list[tuple[str, float]]] = {}
    for s in skills:
        for rel in s.related:
            if rel.transfer > 0:
                incoming.setdefault(rel.skill_id, []).append((s.id, rel.transfer))
    return DatasetStore(
        dataset_version="test-1.0",
        skills=tuple(skills),
        skills_by_id={s.id: s for s in skills},
        roles=tuple(roles),
        roles_by_id={r.id: r for r in roles},
        resources=(),
        projects=(),
        incoming_transfers={k: tuple(v) for k, v in incoming.items()},
    )


def test_required_section_7_worked_example() -> None:
    """Section 7 worked example: Python(3,3,3,0.8), SQL(3,3,2,0.5), Docker(2,2,0), Git(1,2,2,0.4).

    Expected: matchScore 66.67, evidenceScore 0.633, Docker ranked above SQL, band Approaching.
    """
    skills = [
        _make_skill("python", "Python", "language"),
        _make_skill("sql", "SQL", "database"),
        _make_skill("docker", "Docker", "devops"),
        _make_skill("git", "Git", "fundamentals"),
    ]
    role = RoleRecord(
        id="test-role",
        title="Test Role",
        description="Test role matching Section 7 worked example.",
        interest_tags=("backend",),
        skills=(
            RoleSkillReq("python", required_level=3, weight=3, rationale="core"),
            RoleSkillReq("sql", required_level=3, weight=3, rationale="core"),
            RoleSkillReq("docker", required_level=2, weight=2, rationale="supporting"),
            RoleSkillReq("git", required_level=2, weight=1, rationale="optional"),
        ),
        any_of_groups=(),
    )
    store = _make_store(skills, [role])
    user_skills = [
        ConfirmedSkillInput(skillId="python", level=3, evidenceFactor=0.8),
        ConfirmedSkillInput(skillId="sql", level=2, evidenceFactor=0.5),
        ConfirmedSkillInput(skillId="git", level=2, evidenceFactor=0.4),
    ]

    result = analyze_role(role, user_skills, store)

    assert result.scores.matchScore == 66.67
    assert result.scores.evidenceScore == 0.633
    assert result.band == "Approaching"
    assert result.priorityOrder == ["docker", "sql"]

    by_id = {item.id: item for item in result.items}
    assert by_id["python"].gapClass == "strength"
    assert by_id["git"].gapClass == "strength"
    assert by_id["sql"].gapClass == "weak"
    assert by_id["docker"].gapClass == "missing"
    assert by_id["docker"].priority == 2.0
    assert by_id["sql"].priority == 1.0


def test_evidence_score_zero_when_no_coverage() -> None:
    dataset = load_dataset(DATA_DIR)
    role = dataset.roles_by_id["backend-engineer"]
    result = analyze_role(role, [], dataset)

    assert result.scores.matchScore == 0.0
    assert result.scores.evidenceScore == 0.0
    assert result.band == "Foundation"
    assert result.countsByClass["strength"] == 0
    assert result.countsByClass["weak"] == 0
    assert result.countsByClass["missing"] > 0


def test_transfer_credit_is_marked_related_experience_and_uses_discounted_evidence() -> None:
    skills = [
        _make_skill("postgresql", "PostgreSQL", "database", related=(RelatedSkill("mysql", 0.4),)),
        _make_skill("mysql", "MySQL", "database"),
    ]
    role = RoleRecord(
        id="db-role",
        title="DB Role",
        description="Needs MySQL.",
        interest_tags=("db",),
        skills=(RoleSkillReq("mysql", required_level=2, weight=3, rationale="core"),),
        any_of_groups=(),
    )
    store = _make_store(skills, [role])
    user_skills = [ConfirmedSkillInput(skillId="postgresql", level=2, evidenceFactor=0.8)]

    result = analyze_role(role, user_skills, store)
    item = result.items[0]

    assert item.coverageSource == "transfer"
    assert item.transferFromSkillId == "postgresql"
    assert item.transferValue == 0.4
    assert item.coverage == 0.4
    assert item.evidenceFactor == round(0.8 * 0.4, 4)
    assert item.gapClass == "weak"
    assert "related experience" in item.displayLabel.lower()
    assert result.scores.matchScore == 40.0
    assert result.scores.evidenceScore == 0.32


def test_any_of_group_counts_once_using_best_member() -> None:
    skills = [
        _make_skill("react", "React", "frontend"),
        _make_skill("vue", "Vue", "frontend"),
        _make_skill("angular", "Angular", "frontend"),
    ]
    role = RoleRecord(
        id="fe-role",
        title="FE Role",
        description="Needs one frontend framework.",
        interest_tags=("ui",),
        skills=(),
        any_of_groups=(
            AnyOfGroupReq(
                id="frontend-framework",
                label="Frontend Framework",
                required_level=3,
                weight=3,
                rationale="one required",
                options=(
                    AnyOfOption("react", "r"),
                    AnyOfOption("vue", "v"),
                    AnyOfOption("angular", "a"),
                ),
            ),
        ),
    )
    store = _make_store(skills, [role])
    user_skills = [ConfirmedSkillInput(skillId="vue", level=3, evidenceFactor=0.8)]

    result = analyze_role(role, user_skills, store)
    assert len(result.items) == 1
    assert result.items[0].isGroup is True
    assert result.items[0].skillId == "vue"
    assert result.items[0].gapClass == "strength"
    assert result.scores.matchScore == 100.0
    assert result.scores.totalWeight == 3


def test_meets_platform_criteria_requires_all_four_conditions() -> None:
    skills = [
        _make_skill("python", "Python", "language"),
        _make_skill("sql", "SQL", "database"),
        _make_skill("docker", "Docker", "devops"),
    ]
    role = RoleRecord(
        id="r",
        title="R",
        description="R",
        interest_tags=("backend",),
        skills=(
            RoleSkillReq("python", required_level=3, weight=3, rationale="core"),
            RoleSkillReq("sql", required_level=3, weight=3, rationale="core"),
            RoleSkillReq("docker", required_level=2, weight=1, rationale="optional"),
        ),
        any_of_groups=(),
    )
    store = _make_store(skills, [role])

    # High matchScore (6/7 = 85.71) and strong evidence, but only 1 core project -> Approaching
    skills_one_proj = [
        ConfirmedSkillInput(
            skillId="python", level=3, evidenceFactor=0.8, describedInProjectOrExperience=True
        ),
        ConfirmedSkillInput(skillId="sql", level=3, evidenceFactor=0.8),
    ]
    res1 = analyze_role(role, skills_one_proj, store, completed_or_described_core_projects=1)
    assert res1.scores.matchScore == 85.71
    assert res1.band == "Approaching"

    # Now with 2 core projects -> Meets platform criteria
    res2 = analyze_role(role, skills_one_proj, store, completed_or_described_core_projects=2)
    assert res2.band == "Meets platform criteria"

    # Missing evidence threshold -> Approaching
    low_ev = [
        ConfirmedSkillInput(skillId="python", level=3, evidenceFactor=0.5),
        ConfirmedSkillInput(skillId="sql", level=3, evidenceFactor=0.5),
    ]
    res3 = analyze_role(role, low_ev, store, completed_or_described_core_projects=2)
    assert res3.scores.evidenceScore == 0.5
    assert res3.band == "Approaching"


def test_priority_boosts_gaps_with_dependents_and_monotonicity() -> None:
    skills = [
        _make_skill("linux", "Linux", "devops"),
        _make_skill("docker", "Docker", "devops", prerequisites=("linux",)),
        _make_skill("ci", "CI", "devops"),
    ]
    role = RoleRecord(
        id="ops",
        title="Ops",
        description="Ops",
        interest_tags=("devops",),
        skills=(
            RoleSkillReq("linux", required_level=2, weight=2, rationale="base"),
            RoleSkillReq("docker", required_level=2, weight=2, rationale="needs linux"),
            RoleSkillReq("ci", required_level=2, weight=2, rationale="independent"),
        ),
        any_of_groups=(),
    )
    store = _make_store(skills, [role])
    res0 = analyze_role(role, [], store)
    by_id = {i.id: i for i in res0.items}
    assert by_id["linux"].dependentsCount == 1
    assert by_id["linux"].priority == 2.2
    assert by_id["ci"].priority == 2.0
    assert res0.priorityOrder[0] == "linux"

    # Raising any skill level must never lower matchScore (monotonicity)
    res1 = analyze_role(
        role, [ConfirmedSkillInput(skillId="linux", level=1, evidenceFactor=0.4)], store
    )
    res2 = analyze_role(
        role, [ConfirmedSkillInput(skillId="linux", level=2, evidenceFactor=0.4)], store
    )
    assert res2.scores.matchScore >= res1.scores.matchScore >= res0.scores.matchScore
