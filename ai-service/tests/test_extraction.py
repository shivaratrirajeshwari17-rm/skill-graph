"""Unit tests for 3-tier NLP extraction (explicit, inferred, suggested, negation, context)."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from app.config import ExtractionConfig
from app.core.dataset import load_dataset
from app.extraction.extractor import SkillExtractor
from app.parsing.pdf_parser import ParsedLine

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


class _FakeEncoder:
    """Deterministic unit-vector encoder for fast offline unit tests of Tier 3 logic."""

    def __init__(self, target_skill_text: str) -> None:
        self.target_skill_text = target_skill_text

    def encode(self, texts: list[str], *, normalize_embeddings: bool = True) -> np.ndarray:
        vecs = np.zeros((len(texts), 2), dtype=np.float32)
        for i, text in enumerate(texts):
            if (
                "semantic vector search" in text.lower()
                or self.target_skill_text.lower() in text.lower()
            ):
                vecs[i] = [1.0, 0.0]
            else:
                vecs[i] = [0.0, 1.0]
        return vecs


def _line(text: str, section: str = "experience", offset: int = 0) -> ParsedLine:
    return ParsedLine(
        text=text,
        section=section,  # type: ignore[arg-type]
        char_start=offset,
        char_end=offset + len(text),
        page_number=1,
    )


def test_explicit_and_inferred_extraction_and_java_vs_javascript() -> None:
    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(
        dataset=dataset,
        encoder=_FakeEncoder("transformers & embeddings"),
    )
    lines = [
        _line("Built backend APIs with Express.js and TypeScript.", section="experience", offset=0),
        _line("Built interactive pages using JavaScript.", section="projects", offset=60),
    ]
    candidates, excluded = extractor.extract(lines, enable_semantic_suggestions=False)
    assert excluded == 0

    explicit = {c.skillId: c for c in candidates if c.type == "explicit"}
    inferred = {c.skillId: c for c in candidates if c.type == "inferred"}

    assert "express" in explicit
    assert "typescript" in explicit
    assert "javascript" in explicit
    # Java MUST NOT match JavaScript
    assert "java" not in explicit
    assert "java" not in inferred
    # Express implies Node.js (inferred only, never explicit!)
    assert "nodejs" in inferred
    assert "nodejs" not in explicit
    assert inferred["nodejs"].rule == "implied_by:express"
    # Experience/project section yields 0.8 suggested evidence factor
    assert explicit["express"].suggestedEvidenceFactor == 0.8


def test_negation_and_aspiration_are_excluded() -> None:
    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(dataset=dataset, encoder=_FakeEncoder("none"))
    lines = [
        _line(
            "Built services with Python, but no experience with Docker.",
            section="experience",
            offset=0,
        ),
        _line("Want to learn Kubernetes and PyTorch next year.", section="summary", offset=70),
        _line("Never used TensorFlow in production.", section="experience", offset=125),
    ]
    candidates, excluded = extractor.extract(lines, enable_semantic_suggestions=False)
    found_ids = {c.skillId for c in candidates}

    assert "python" in found_ids
    assert "docker" not in found_ids
    assert "pytorch" not in found_ids
    assert "tensorflow" not in found_ids
    assert excluded >= 3


def test_ambiguous_skills_require_context() -> None:
    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(dataset=dataset, encoder=_FakeEncoder("none"))

    non_tech_lines = [
        _line("Let's go to market and go live with the plan.", section="summary", offset=0),
        _line("Managed R&D budgets and Vitamin C compliance.", section="experience", offset=60),
    ]
    cands_non_tech, _ = extractor.extract(non_tech_lines, enable_semantic_suggestions=False)
    ids_non_tech = {c.skillId for c in cands_non_tech}
    assert "go" not in ids_non_tech
    assert "r" not in ids_non_tech
    assert "c" not in ids_non_tech

    tech_lines = [
        _line(
            "Built concurrent backend microservices in Go (Golang) and Docker.",
            section="experience",
            offset=0,
        ),
        _line(
            "Statistical modeling with RStudio and R programming.", section="experience", offset=80
        ),
        _line("Embedded systems written in C/C++ on Linux.", section="experience", offset=140),
    ]
    cands_tech, _ = extractor.extract(tech_lines, enable_semantic_suggestions=False)
    ids_tech = {c.skillId for c in cands_tech if c.type == "explicit"}
    assert "go" in ids_tech
    assert "r" in ids_tech
    assert "c" in ids_tech


def test_semantic_suggestions_stay_separate_and_respect_threshold() -> None:
    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(
        dataset=dataset,
        config=ExtractionConfig(suggested_similarity_threshold=0.8),
        encoder=_FakeEncoder("Transformers & Embeddings"),
    )
    lines = [
        _line(
            "Implemented dense semantic vector search across internal documents.",
            section="projects",
        ),
    ]
    candidates, _ = extractor.extract(lines, enable_semantic_suggestions=True)
    suggested = [c for c in candidates if c.type == "suggested"]
    assert any(c.skillId == "transformers-embeddings" for c in suggested)
    for cand in suggested:
        assert cand.rule == "semantic_similarity"
        assert cand.similarity is not None and cand.similarity >= 0.8
        assert cand.suggestedEvidenceFactor == 0.8
