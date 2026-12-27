"""Versioned configuration constants for parsing, extraction, and scoring."""

from dataclasses import dataclass

# Version identifiers recorded on every analysis snapshot
MODEL_VERSION = "spacy:en_core_web_sm+sbert:all-MiniLM-L6-v2"
SCORING_VERSION = "1.0.0"

# PDF upload limits (Section 4)
MAX_PDF_BYTES = 4 * 1024 * 1024  # 4 MB
MAX_PDF_PAGES = 10
MIN_EXTRACTED_CHARS = 40  # Below this, treat as image-only / empty PDF

# Evidence factors (Section 6)
EVIDENCE_FACTORS: dict[str, float] = {
    "self_declared": 0.4,
    "resume_skills_or_cert": 0.5,
    "resume_experience_or_project": 0.8,
    "completed_platform_project": 0.9,
}

# Extraction defaults — tuned on Phase 4 dev split (see evaluation/reports/extraction_eval.md)
DEFAULT_SUGGESTED_SIMILARITY_THRESHOLD = 0.55
DEFAULT_MAX_SUGGESTIONS_PER_LINE = 2
MAX_LINE_EMBED_CHARS = 300
MAX_EVIDENCE_SNIPPET_CHARS = 220

# Readiness band thresholds (Section 7) — design choices kept in config
READINESS_DEVELOPING_MIN = 40.0
READINESS_APPROACHING_MIN = 65.0
READINESS_MEETS_CRITERIA_MIN = 80.0
READINESS_MEETS_EVIDENCE_MIN = 0.7
READINESS_MEETS_MIN_CORE_PROJECTS = 2

PLATFORM_DISCLAIMER = (
    "This is the platform's estimate based on your stored inputs and not a hiring guarantee. "
    "Detection confidence reflects whether a skill appears mentioned, not proficiency."
)


@dataclass(frozen=True)
class ExtractionConfig:
    suggested_similarity_threshold: float = DEFAULT_SUGGESTED_SIMILARITY_THRESHOLD
    max_suggestions_per_line: int = DEFAULT_MAX_SUGGESTIONS_PER_LINE
    max_line_embed_chars: int = MAX_LINE_EMBED_CHARS
    max_snippet_chars: int = MAX_EVIDENCE_SNIPPET_CHARS


@dataclass(frozen=True)
class ScoringConfig:
    developing_min: float = READINESS_DEVELOPING_MIN
    approaching_min: float = READINESS_APPROACHING_MIN
    meets_criteria_min: float = READINESS_MEETS_CRITERIA_MIN
    meets_evidence_min: float = READINESS_MEETS_EVIDENCE_MIN
    meets_min_core_projects: int = READINESS_MEETS_MIN_CORE_PROJECTS
    dependent_boost: float = 0.1
