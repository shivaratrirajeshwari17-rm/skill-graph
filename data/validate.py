"""Validator for SkillGraph versioned datasets under data/.

Usage:
    python data/validate.py
    python data/validate.py --data-dir path/to/data
    python data/validate.py --check-urls
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

VALID_WEIGHTS = {1, 2, 3}
VALID_RESOURCE_TYPES = {"documentation", "guide", "interactive", "course", "video", "book"}
VALID_COSTS = {"free", "paid"}
VALID_DIFFICULTIES = {"beginner", "intermediate", "advanced"}
ID_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _normalize(value: str) -> str:
    return " ".join(value.strip().lower().split())


def _is_iso_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def _is_valid_http_url(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _find_prerequisite_cycle(skills_by_id: dict[str, dict[str, Any]]) -> list[str] | None:
    """Return a cycle path if prerequisites contain a cycle, else None."""
    state: dict[str, int] = {}  # 0=unvisited, 1=visiting, 2=visited
    stack: list[str] = []

    def dfs(node: str) -> list[str] | None:
        state[node] = 1
        stack.append(node)
        for prereq in skills_by_id[node].get("prerequisites", []):
            if prereq not in skills_by_id:
                continue
            prereq_state = state.get(prereq, 0)
            if prereq_state == 1:
                idx = stack.index(prereq)
                return stack[idx:] + [prereq]
            if prereq_state == 0:
                cycle = dfs(prereq)
                if cycle is not None:
                    return cycle
        stack.pop()
        state[node] = 2
        return None

    for skill_id in sorted(skills_by_id):
        if state.get(skill_id, 0) == 0:
            cycle = dfs(skill_id)
            if cycle is not None:
                return cycle
    return None


def validate_dataset(data_dir: Path) -> tuple[list[str], list[str]]:
    """Validate dataset files in data_dir.

    Returns (errors, warnings). Non-empty errors means validation failed.
    """
    errors: list[str] = []
    warnings: list[str] = []

    required_files = ["manifest.json", "skills.json", "roles.json", "resources.json", "projects.json"]
    loaded: dict[str, Any] = {}
    for filename in required_files:
        path = data_dir / filename
        if not path.exists():
            errors.append(f"Missing required dataset file: {filename}")
            continue
        try:
            loaded[filename] = _load_json(path)
        except json.JSONDecodeError as exc:
            errors.append(f"Invalid JSON in {filename}: {exc}")

    if errors:
        return errors, warnings

    manifest = loaded["manifest.json"]
    skills = loaded["skills.json"]
    roles = loaded["roles.json"]
    resources = loaded["resources.json"]
    projects = loaded["projects.json"]

    for name, value in [
        ("skills.json", skills),
        ("roles.json", roles),
        ("resources.json", resources),
        ("projects.json", projects),
    ]:
        if not isinstance(value, list):
            errors.append(f"{name} must contain a JSON array.")
    if not isinstance(manifest, dict):
        errors.append("manifest.json must contain a JSON object.")
    if errors:
        return errors, warnings

    # 1. Validate skills.json
    skills_by_id: dict[str, dict[str, Any]] = {}
    surface_owner: dict[str, str] = {}  # normalized name/alias/id -> owning skill id

    for idx, skill in enumerate(skills):
        if not isinstance(skill, dict):
            errors.append(f"skills[{idx}] must be an object.")
            continue
        skill_id = skill.get("id")
        if not isinstance(skill_id, str) or not ID_PATTERN.match(skill_id):
            errors.append(f"skills[{idx}].id invalid: {skill_id!r}")
            continue
        if skill_id in skills_by_id:
            errors.append(f"Duplicate skill id: {skill_id!r}")
            continue
        skills_by_id[skill_id] = skill

        for req_field in ["name", "category", "description"]:
            if not isinstance(skill.get(req_field), str) or not skill[req_field].strip():
                errors.append(f"skills[{skill_id}].{req_field} must be a non-empty string.")
        if not isinstance(skill.get("ambiguous"), bool):
            errors.append(f"skills[{skill_id}].ambiguous must be a boolean.")

        # Register id & name first
        for surface in [skill_id, skill.get("name", "")]:
            if isinstance(surface, str) and surface.strip():
                norm = _normalize(surface)
                owner = surface_owner.get(norm)
                if owner is not None and owner != skill_id:
                    errors.append(
                        f"Duplicate normalized skill term {norm!r} shared by {owner!r} and {skill_id!r}."
                    )
                surface_owner[norm] = skill_id

        aliases = skill.get("aliases")
        if not isinstance(aliases, list):
            errors.append(f"skills[{skill_id}].aliases must be a list.")
        else:
            seen_local_aliases: set[str] = set()
            for alias in aliases:
                if not isinstance(alias, str) or not alias.strip():
                    errors.append(f"skills[{skill_id}].aliases contains invalid entry: {alias!r}")
                    continue
                norm = _normalize(alias)
                if norm in seen_local_aliases:
                    errors.append(f"Duplicate alias {alias!r} within skill {skill_id!r}.")
                    continue
                seen_local_aliases.add(norm)
                owner = surface_owner.get(norm)
                if owner is not None and owner != skill_id:
                    errors.append(
                        f"Duplicate alias/term {alias!r} shared by {owner!r} and {skill_id!r}."
                    )
                surface_owner[norm] = skill_id

    # Cross-references & ranges within skills.json
    for skill_id, skill in skills_by_id.items():
        for field in ["prerequisites", "implies"]:
            refs = skill.get(field)
            if not isinstance(refs, list):
                errors.append(f"skills[{skill_id}].{field} must be a list.")
                continue
            for ref in refs:
                if ref == skill_id:
                    errors.append(f"skills[{skill_id}].{field} must not self-reference.")
                elif ref not in skills_by_id:
                    errors.append(f"Dangling reference in skills[{skill_id}].{field}: {ref!r}")

        related = skill.get("related")
        if not isinstance(related, list):
            errors.append(f"skills[{skill_id}].related must be a list.")
        else:
            seen_related: set[str] = set()
            for entry in related:
                if not isinstance(entry, dict):
                    errors.append(f"skills[{skill_id}].related entry must be an object.")
                    continue
                rel_id = entry.get("skillId")
                transfer = entry.get("transfer")
                if rel_id == skill_id:
                    errors.append(f"skills[{skill_id}].related must not self-reference.")
                elif rel_id not in skills_by_id:
                    errors.append(f"Dangling related skillId in skills[{skill_id}]: {rel_id!r}")
                elif rel_id in seen_related:
                    errors.append(f"Duplicate related skillId in skills[{skill_id}]: {rel_id!r}")
                seen_related.add(str(rel_id))

                if (
                    isinstance(transfer, bool)
                    or not isinstance(transfer, (int, float))
                    or not (0.0 <= float(transfer) <= 0.5)
                ):
                    errors.append(
                        f"Out-of-range transfer in skills[{skill_id}]->{rel_id}: {transfer!r} (expected 0..0.5)."
                    )

    cycle = _find_prerequisite_cycle(skills_by_id)
    if cycle is not None:
        errors.append(f"Prerequisite cycle detected: {' -> '.join(cycle)}")

    # 2. Validate resources.json
    resource_ids: set[str] = set()
    skills_with_resource: set[str] = set()
    for idx, res in enumerate(resources):
        if not isinstance(res, dict):
            errors.append(f"resources[{idx}] must be an object.")
            continue
        res_id = res.get("id")
        if not isinstance(res_id, str) or not ID_PATTERN.match(res_id):
            errors.append(f"resources[{idx}].id invalid: {res_id!r}")
            continue
        if res_id in resource_ids:
            errors.append(f"Duplicate resource id: {res_id!r}")
            continue
        resource_ids.add(res_id)

        for field in ["title", "provider"]:
            if not isinstance(res.get(field), str) or not res[field].strip():
                errors.append(f"resources[{res_id}].{field} must be a non-empty string.")
        if not _is_valid_http_url(res.get("url")):
            errors.append(f"resources[{res_id}].url invalid: {res.get('url')!r}")
        if res.get("type") not in VALID_RESOURCE_TYPES:
            errors.append(f"resources[{res_id}].type invalid: {res.get('type')!r}")
        if res.get("cost") not in VALID_COSTS:
            errors.append(f"resources[{res_id}].cost invalid: {res.get('cost')!r}")
        if not _is_iso_date(res.get("lastVerified")):
            errors.append(
                f"resources[{res_id}].lastVerified must be YYYY-MM-DD, got {res.get('lastVerified')!r}"
            )

        from_level = res.get("fromLevel")
        to_level = res.get("toLevel")
        if isinstance(from_level, bool) or not isinstance(from_level, int) or not (0 <= from_level <= 3):
            errors.append(f"resources[{res_id}].fromLevel out of range 0..3: {from_level!r}")
        if isinstance(to_level, bool) or not isinstance(to_level, int) or not (1 <= to_level <= 4):
            errors.append(f"resources[{res_id}].toLevel out of range 1..4: {to_level!r}")
        if isinstance(from_level, int) and isinstance(to_level, int) and from_level >= to_level:
            errors.append(f"resources[{res_id}] requires fromLevel < toLevel ({from_level} >= {to_level}).")

        hours = res.get("estimatedHours")
        if isinstance(hours, bool) or not isinstance(hours, (int, float)) or hours <= 0:
            errors.append(f"resources[{res_id}].estimatedHours must be > 0, got {hours!r}")

        skill_ids = res.get("skillIds")
        if not isinstance(skill_ids, list) or not skill_ids:
            errors.append(f"resources[{res_id}].skillIds must be a non-empty list.")
        else:
            for sid in skill_ids:
                if sid not in skills_by_id:
                    errors.append(f"Dangling skillId in resources[{res_id}]: {sid!r}")
                else:
                    skills_with_resource.add(sid)

    # 3. Validate projects.json
    project_ids: set[str] = set()
    skills_with_project: set[str] = set()
    for idx, proj in enumerate(projects):
        if not isinstance(proj, dict):
            errors.append(f"projects[{idx}] must be an object.")
            continue
        proj_id = proj.get("id")
        if not isinstance(proj_id, str) or not ID_PATTERN.match(proj_id):
            errors.append(f"projects[{idx}].id invalid: {proj_id!r}")
            continue
        if proj_id in project_ids:
            errors.append(f"Duplicate project id: {proj_id!r}")
            continue
        project_ids.add(proj_id)

        for field in ["title", "brief"]:
            if not isinstance(proj.get(field), str) or not proj[field].strip():
                errors.append(f"projects[{proj_id}].{field} must be a non-empty string.")
        if proj.get("difficulty") not in VALID_DIFFICULTIES:
            errors.append(f"projects[{proj_id}].difficulty invalid: {proj.get('difficulty')!r}")
        hours = proj.get("estimatedHours")
        if isinstance(hours, bool) or not isinstance(hours, (int, float)) or hours <= 0:
            errors.append(f"projects[{proj_id}].estimatedHours must be > 0, got {hours!r}")

        for list_field in ["deliverables", "acceptanceChecklist"]:
            val = proj.get(list_field)
            if not isinstance(val, list) or not val or not all(isinstance(x, str) and x.strip() for x in val):
                errors.append(f"projects[{proj_id}].{list_field} must be a non-empty list of strings.")

        prereqs = proj.get("prerequisites")
        if not isinstance(prereqs, list):
            errors.append(f"projects[{proj_id}].prerequisites must be a list.")
        else:
            for sid in prereqs:
                if sid not in skills_by_id:
                    errors.append(f"Dangling prerequisite in projects[{proj_id}]: {sid!r}")

        practiced = proj.get("skillsPracticed")
        if not isinstance(practiced, list) or not practiced:
            errors.append(f"projects[{proj_id}].skillsPracticed must be a non-empty list.")
        else:
            for entry in practiced:
                if not isinstance(entry, dict):
                    errors.append(f"projects[{proj_id}].skillsPracticed entry must be an object.")
                    continue
                sid = entry.get("skillId")
                level = entry.get("targetLevel")
                if sid not in skills_by_id:
                    errors.append(f"Dangling skillId in projects[{proj_id}]: {sid!r}")
                else:
                    skills_with_project.add(sid)
                if isinstance(level, bool) or not isinstance(level, int) or not (1 <= level <= 4):
                    errors.append(
                        f"projects[{proj_id}].skillsPracticed[{sid}].targetLevel out of range 1..4: {level!r}"
                    )

    # 4. Validate roles.json and core-skill coverage
    role_ids: set[str] = set()
    for idx, role in enumerate(roles):
        if not isinstance(role, dict):
            errors.append(f"roles[{idx}] must be an object.")
            continue
        role_id = role.get("id")
        if not isinstance(role_id, str) or not ID_PATTERN.match(role_id):
            errors.append(f"roles[{idx}].id invalid: {role_id!r}")
            continue
        if role_id in role_ids:
            errors.append(f"Duplicate role id: {role_id!r}")
            continue
        role_ids.add(role_id)

        for field in ["title", "description"]:
            if not isinstance(role.get(field), str) or not role[field].strip():
                errors.append(f"roles[{role_id}].{field} must be a non-empty string.")
        tags = role.get("interestTags")
        if not isinstance(tags, list) or not tags:
            errors.append(f"roles[{role_id}].interestTags must be a non-empty list.")

        seen_role_skills: set[str] = set()
        role_skills = role.get("skills")
        if not isinstance(role_skills, list) or not role_skills:
            errors.append(f"roles[{role_id}].skills must be a non-empty list.")
        else:
            for entry in role_skills:
                if not isinstance(entry, dict):
                    errors.append(f"roles[{role_id}].skills entry must be an object.")
                    continue
                sid = entry.get("skillId")
                req_level = entry.get("requiredLevel")
                weight = entry.get("weight")
                rationale = entry.get("rationale")

                if sid not in skills_by_id:
                    errors.append(f"Dangling skillId in roles[{role_id}].skills: {sid!r}")
                    continue
                if sid in seen_role_skills:
                    errors.append(f"Duplicate skillId in roles[{role_id}].skills: {sid!r}")
                seen_role_skills.add(sid)

                if isinstance(req_level, bool) or not isinstance(req_level, int) or not (1 <= req_level <= 4):
                    errors.append(
                        f"roles[{role_id}].skills[{sid}].requiredLevel out of range 1..4: {req_level!r}"
                    )
                if isinstance(weight, bool) or weight not in VALID_WEIGHTS:
                    errors.append(
                        f"roles[{role_id}].skills[{sid}].weight invalid: {weight!r} (expected 1, 2, or 3)"
                    )
                if not isinstance(rationale, str) or not rationale.strip():
                    errors.append(f"roles[{role_id}].skills[{sid}].rationale must be non-empty.")

                if weight == 3:
                    has_res = sid in skills_with_resource
                    has_proj = sid in skills_with_project
                    if not (has_res or has_proj):
                        errors.append(
                            f"Core skill {sid!r} in role {role_id!r} has no resource or project."
                        )
                    elif not has_res:
                        warnings.append(f"Core skill {sid!r} in role {role_id!r} has no resource (project only).")
                    elif not has_proj:
                        warnings.append(f"Core skill {sid!r} in role {role_id!r} has no project (resource only).")

        groups = role.get("anyOfGroups", [])
        if not isinstance(groups, list):
            errors.append(f"roles[{role_id}].anyOfGroups must be a list.")
        else:
            seen_group_ids: set[str] = set()
            for group in groups:
                if not isinstance(group, dict):
                    errors.append(f"roles[{role_id}].anyOfGroups entry must be an object.")
                    continue
                gid = group.get("id")
                if not isinstance(gid, str) or not ID_PATTERN.match(gid):
                    errors.append(f"roles[{role_id}].anyOfGroups invalid id: {gid!r}")
                    continue
                if gid in seen_group_ids:
                    errors.append(f"Duplicate anyOfGroup id in roles[{role_id}]: {gid!r}")
                seen_group_ids.add(gid)

                req_level = group.get("requiredLevel")
                weight = group.get("weight")
                if isinstance(req_level, bool) or not isinstance(req_level, int) or not (1 <= req_level <= 4):
                    errors.append(
                        f"roles[{role_id}].anyOfGroups[{gid}].requiredLevel out of range 1..4: {req_level!r}"
                    )
                if isinstance(weight, bool) or weight not in VALID_WEIGHTS:
                    errors.append(
                        f"roles[{role_id}].anyOfGroups[{gid}].weight invalid: {weight!r}"
                    )
                if not isinstance(group.get("label"), str) or not group["label"].strip():
                    errors.append(f"roles[{role_id}].anyOfGroups[{gid}].label must be non-empty.")
                if not isinstance(group.get("rationale"), str) or not group["rationale"].strip():
                    errors.append(f"roles[{role_id}].anyOfGroups[{gid}].rationale must be non-empty.")

                options = group.get("options")
                if not isinstance(options, list) or len(options) < 2:
                    errors.append(
                        f"roles[{role_id}].anyOfGroups[{gid}].options must contain at least 2 options."
                    )
                    continue
                seen_opts: set[str] = set()
                for opt in options:
                    sid = opt.get("skillId") if isinstance(opt, dict) else None
                    if sid not in skills_by_id:
                        errors.append(
                            f"Dangling skillId in roles[{role_id}].anyOfGroups[{gid}]: {sid!r}"
                        )
                        continue
                    if sid in seen_opts or sid in seen_role_skills:
                        errors.append(
                            f"Duplicate skillId {sid!r} in roles[{role_id}].anyOfGroups[{gid}]."
                        )
                    seen_opts.add(sid)
                    seen_role_skills.add(sid)
                    if weight == 3 and not (sid in skills_with_resource or sid in skills_with_project):
                        errors.append(
                            f"Core anyOf option {sid!r} in role {role_id!r} ({gid}) has no resource or project."
                        )

    # 5. Validate manifest.json
    if not isinstance(manifest.get("datasetVersion"), str) or not manifest["datasetVersion"].strip():
        errors.append("manifest.json must define a non-empty datasetVersion.")
    counts = manifest.get("counts")
    if isinstance(counts, dict):
        expected_counts = {
            "skills": len(skills),
            "roles": len(roles),
            "resources": len(resources),
            "projects": len(projects),
        }
        for key, actual in expected_counts.items():
            if counts.get(key) != actual:
                errors.append(
                    f"manifest.json counts.{key} ({counts.get(key)!r}) does not match actual count ({actual})."
                )
    else:
        errors.append("manifest.json must define a counts object.")

    return errors, warnings


def check_resource_urls(resources_path: Path, timeout: float = 10.0) -> list[tuple[str, str, str]]:
    """Perform live HTTP check on each resource URL.

    Returns list of (resource_id, url, error_or_status) for failures.
    """
    resources = _load_json(resources_path)
    failures: list[tuple[str, str, str]] = []
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; SkillGraphURLChecker/1.0)"
    }
    for res in resources:
        res_id = res["id"]
        url = res["url"]
        ok = False
        last_err = ""
        for method in ("HEAD", "GET"):
            req = urllib.request.Request(url, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    if 200 <= resp.status < 400:
                        ok = True
                        break
                    last_err = f"HTTP {resp.status}"
            except urllib.error.HTTPError as exc:
                last_err = f"HTTP {exc.code}"
                if method == "HEAD" and exc.code in {403, 405}:
                    continue
                if exc.code == 405:
                    continue
                break
            except Exception as exc:  # noqa: BLE001
                last_err = f"{type(exc).__name__}: {exc}"
                if method == "HEAD":
                    continue
                break
        if not ok:
            failures.append((res_id, url, last_err))
    return failures


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate SkillGraph datasets.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent,
        help="Path to directory containing dataset JSON files.",
    )
    parser.add_argument(
        "--check-urls",
        action="store_true",
        help="Also perform live HTTP checks on resources.json URLs.",
    )
    args = parser.parse_args()

    errors, warnings = validate_dataset(args.data_dir)
    for warning in warnings:
        print(f"WARNING: {warning}")
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)

    if args.check_urls and not errors:
        failures = check_resource_urls(args.data_dir / "resources.json")
        for res_id, url, reason in failures:
            print(f"URL ERROR: {res_id} -> {url} ({reason})", file=sys.stderr)
        if failures:
            print(f"\nURL check failed for {len(failures)} resource(s).", file=sys.stderr)
            return 1
        print("All resource URLs returned HTTP 2xx/3xx.")

    if errors:
        print(f"\nValidation failed with {len(errors)} error(s).", file=sys.stderr)
        return 1

    print(f"Validation passed ({len(warnings)} warning(s)).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
