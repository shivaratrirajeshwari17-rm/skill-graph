"""Read-only loader for versioned SkillGraph datasets under data/."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class RelatedSkill:
    skill_id: str
    transfer: float


@dataclass(frozen=True)
class SkillRecord:
    id: str
    name: str
    aliases: tuple[str, ...]
    category: str
    description: str
    prerequisites: tuple[str, ...]
    implies: tuple[str, ...]
    related: tuple[RelatedSkill, ...]
    ambiguous: bool


@dataclass(frozen=True)
class RoleSkillReq:
    skill_id: str
    required_level: int
    weight: int
    rationale: str


@dataclass(frozen=True)
class AnyOfOption:
    skill_id: str
    rationale: str


@dataclass(frozen=True)
class AnyOfGroupReq:
    id: str
    label: str
    required_level: int
    weight: int
    rationale: str
    options: tuple[AnyOfOption, ...]


@dataclass(frozen=True)
class RoleRecord:
    id: str
    title: str
    description: str
    interest_tags: tuple[str, ...]
    skills: tuple[RoleSkillReq, ...]
    any_of_groups: tuple[AnyOfGroupReq, ...]


@dataclass(frozen=True)
class DatasetStore:
    dataset_version: str
    skills: tuple[SkillRecord, ...]
    skills_by_id: dict[str, SkillRecord]
    roles: tuple[RoleRecord, ...]
    roles_by_id: dict[str, RoleRecord]
    resources: tuple[dict[str, Any], ...]
    projects: tuple[dict[str, Any], ...]
    # Reverse lookup: target_skill_id -> list of (source_skill_id, transfer)
    incoming_transfers: dict[str, tuple[tuple[str, float], ...]]


def _read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_dataset(data_dir: Path) -> DatasetStore:
    manifest = _read_json(data_dir / "manifest.json")
    raw_skills = _read_json(data_dir / "skills.json")
    raw_roles = _read_json(data_dir / "roles.json")
    raw_resources = _read_json(data_dir / "resources.json")
    raw_projects = _read_json(data_dir / "projects.json")

    skills: list[SkillRecord] = []
    skills_by_id: dict[str, SkillRecord] = {}
    incoming_map: dict[str, list[tuple[str, float]]] = {}

    for item in raw_skills:
        related = tuple(
            RelatedSkill(skill_id=r["skillId"], transfer=float(r["transfer"]))
            for r in item.get("related", [])
        )
        record = SkillRecord(
            id=item["id"],
            name=item["name"],
            aliases=tuple(item.get("aliases", [])),
            category=item["category"],
            description=item["description"],
            prerequisites=tuple(item.get("prerequisites", [])),
            implies=tuple(item.get("implies", [])),
            related=related,
            ambiguous=bool(item.get("ambiguous", False)),
        )
        skills.append(record)
        skills_by_id[record.id] = record
        for rel in related:
            if rel.transfer > 0:
                incoming_map.setdefault(rel.skill_id, []).append((record.id, rel.transfer))

    roles: list[RoleRecord] = []
    roles_by_id: dict[str, RoleRecord] = {}
    for item in raw_roles:
        role_skills = tuple(
            RoleSkillReq(
                skill_id=s["skillId"],
                required_level=int(s["requiredLevel"]),
                weight=int(s["weight"]),
                rationale=s["rationale"],
            )
            for s in item.get("skills", [])
        )
        groups = tuple(
            AnyOfGroupReq(
                id=g["id"],
                label=g["label"],
                required_level=int(g["requiredLevel"]),
                weight=int(g["weight"]),
                rationale=g["rationale"],
                options=tuple(
                    AnyOfOption(skill_id=o["skillId"], rationale=o.get("rationale", ""))
                    for o in g.get("options", [])
                ),
            )
            for g in item.get("anyOfGroups", [])
        )
        role = RoleRecord(
            id=item["id"],
            title=item["title"],
            description=item["description"],
            interest_tags=tuple(item.get("interestTags", [])),
            skills=role_skills,
            any_of_groups=groups,
        )
        roles.append(role)
        roles_by_id[role.id] = role

    incoming_transfers = {k: tuple(v) for k, v in incoming_map.items()}

    return DatasetStore(
        dataset_version=str(manifest["datasetVersion"]),
        skills=tuple(skills),
        skills_by_id=skills_by_id,
        roles=tuple(roles),
        roles_by_id=roles_by_id,
        resources=tuple(raw_resources),
        projects=tuple(raw_projects),
        incoming_transfers=incoming_transfers,
    )
