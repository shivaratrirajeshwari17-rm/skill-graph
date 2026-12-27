import json
import shutil
from pathlib import Path

from data.validate import validate_dataset

DATA_DIR = Path(__file__).resolve().parents[1]


def _copy_dataset(tmp_path: Path) -> Path:
    dest = tmp_path / "data"
    dest.mkdir()
    for name in ["manifest.json", "skills.json", "roles.json", "resources.json", "projects.json"]:
        shutil.copy2(DATA_DIR / name, dest / name)
    return dest


def test_real_dataset_passes_validation() -> None:
    errors, _warnings = validate_dataset(DATA_DIR)
    assert errors == []


def test_validator_catches_duplicate_skill_id(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    skills.append(skills[0])
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("Duplicate skill id" in e for e in errors)


def test_validator_catches_duplicate_alias_across_skills(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    skills[1]["aliases"].append("python3")
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("Duplicate alias" in e for e in errors)


def test_validator_catches_dangling_reference(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    skills[0]["prerequisites"].append("nonexistent-skill")
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("Dangling reference" in e for e in errors)


def test_validator_catches_prerequisite_cycle(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    by_id = {s["id"]: s for s in skills}
    by_id["python"]["prerequisites"].append("numpy")
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("Prerequisite cycle detected" in e for e in errors)


def test_validator_catches_out_of_range_transfer(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    skills[0]["related"][0]["transfer"] = 0.75
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("Out-of-range transfer" in e for e in errors)


def test_validator_catches_uncovered_core_role_skill(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    skills = json.loads((dest / "skills.json").read_text(encoding="utf-8"))
    skills.append(
        {
            "id": "orphan-core-skill",
            "name": "Orphan Core Skill",
            "aliases": [],
            "category": "fundamentals",
            "description": "Synthetic uncovered skill for test.",
            "prerequisites": [],
            "implies": [],
            "related": [],
            "ambiguous": False,
        }
    )
    (dest / "skills.json").write_text(json.dumps(skills), encoding="utf-8")
    roles = json.loads((dest / "roles.json").read_text(encoding="utf-8"))
    roles[0]["skills"].append(
        {
            "skillId": "orphan-core-skill",
            "requiredLevel": 3,
            "weight": 3,
            "rationale": "Test core skill without resource or project.",
        }
    )
    (dest / "roles.json").write_text(json.dumps(roles), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("orphan-core-skill" in e and "no resource or project" in e for e in errors)


def test_validator_catches_manifest_count_mismatch(tmp_path: Path) -> None:
    dest = _copy_dataset(tmp_path)
    manifest = json.loads((dest / "manifest.json").read_text(encoding="utf-8"))
    manifest["counts"]["skills"] = 999
    (dest / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    errors, _ = validate_dataset(dest)
    assert any("counts.skills" in e for e in errors)
