"""Three-tier NLP skill extractor (Section 5).

Tiers:
1. explicit  — spaCy en_core_web_sm + PhraseMatcher over canonical names and aliases
2. inferred  — skill.implies rules applied strictly to accepted explicit skills
3. suggested — all-MiniLM-L6-v2 cosine similarity between resume lines and skill descriptions

Never logs resume text. Detection confidence means "this skill appears mentioned", not proficiency.
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Protocol

import numpy as np
import spacy
from spacy.language import Language
from spacy.matcher import PhraseMatcher

from app.config import EVIDENCE_FACTORS, ExtractionConfig
from app.core.dataset import DatasetStore, SkillRecord
from app.parsing.pdf_parser import ParsedLine, detect_section_heading
from app.schemas import ExtractedSkillCandidate, SectionName


class TextEncoder(Protocol):
    def encode(self, texts: list[str], *, normalize_embeddings: bool = True) -> np.ndarray: ...


# Negation & aspiration cues (Section 5)
_NEGATION_PATTERN = re.compile(
    r"\b("
    r"no\s+(?:prior\s+|hands[- ]on\s+|real[- ]world\s+|production\s+)?"
    r"(?:experience|background|knowledge|exposure|familiarity)\s+(?:with|in|of)|"
    r"without\s+(?:any\s+)?(?:experience\s+(?:with|in)|using)|"
    r"not\s+(?:familiar|experienced|proficient|comfortable)\s+(?:with|in)|"
    r"unfamiliar\s+(?:with|in)|"
    r"(?:lack|lacking|lacks)\s+(?:experience\s+(?:with|in)|knowledge\s+of)?|"
    r"never\s+(?:used|worked\s+with|learned|built\s+with)|"
    r"(?:haven['’]?t|have\s+not|didn['’]?t|did\s+not)\s+(?:used|worked\s+with|learned)|"
    r"(?:don['’]?t|do\s+not)\s+(?:know|use|have\s+experience\s+(?:with|in))|"
    r"zero\s+experience\s+(?:with|in)"
    r")\b",
    re.IGNORECASE,
)

_ASPIRATION_PATTERN = re.compile(
    r"\b("
    r"(?:want|wants|wanted|would\s+like|like|hope|hoping|eager|excited|planning|plan|aiming|looking|wish|wishing|need|needs)\s+to\s+(?:learn|study|explore|pick\s+up|master|get\s+into)|"
    r"interested\s+in\s+(?:learning|exploring|studying)|"
    r"goal\s+(?:is\s+)?to\s+(?:learn|master|build\s+with)|"
    r"aspiring\s+to\s+(?:learn|use)"
    r")\b",
    re.IGNORECASE,
)

# Clause splitters so negation in one clause does not falsely cancel an earlier positive clause
_CLAUSE_SPLIT = re.compile(r"[.;!?]|\bbut\b|\bhowever\b|\balthough\b|\bwhile\b", re.IGNORECASE)

# Ambiguous skill context patterns (Section 5: require context for C, R, Go)
_AMBIGUOUS_NEGATIVE: dict[str, re.Pattern[str]] = {
    "c": re.compile(
        r"\b(c/o|vitamin\s+c|grade\s+c|track\s+c|part\s+c|appendix\s+c|"
        r"c[- ]level|section\s+c|plan\s+c|series\s+c)\b",
        re.IGNORECASE,
    ),
    "r": re.compile(
        r"\b(r\s*&\s*d|h\.?r\.?|m\.?r\.?|r\.?s\.?|section\s+r|vitamin\s+r|appendix\s+r)\b",
        re.IGNORECASE,
    ),
    "go": re.compile(
        r"\b("
        r"go\s+(?:to|live|through|back|over|ahead|beyond|into|out|up|down|with|wrong|away|from|for|further|fast)|"
        r"let['’]?s\s+go|on\s+the\s+go|good\s+to\s+go|go[- ]to[- ]market|go\s+getter|go[- ]live"
        r")\b",
        re.IGNORECASE,
    ),
}

_AMBIGUOUS_POSITIVE_CONTEXT: dict[str, re.Pattern[str]] = {
    "c": re.compile(
        r"(c/c\+\+|c\+\+|\bgcc\b|\bclang\b|\bcmake\b|\bembedded\b|\bkernel\b|\bmicrocontroller\b|\bprogramming\b|\blanguage\b|\bposix\b|\bsystems?\b|\bpointers?\b|\bmalloc\b|\bpython\b|\bjava\b|\brust\b|\bgo\b|\blinux\b)",
        re.IGNORECASE,
    ),
    "r": re.compile(
        r"(\brstudio\b|\btidyverse\b|\bggplot2?\b|\bdplyr\b|\bshiny\b|\bcran\b|\brstats\b|\bstatistical\b|\bstatistics\b|\bregression\b|\bprogramming\b|\blanguage\b|\bdata\s+(?:analysis|science)\b|\bpython\b|\bsql\b|\bpandas\b)",
        re.IGNORECASE,
    ),
    "go": re.compile(
        r"(\bgolang\b|\bgoroutines?\b|\bgrpc\b|\bgin\b|\becho\b|\bfiber\b|\bmicroservices?\b|\bbackend\b|\bapi\b|\bwritten\s+in\s+go\b|\bbuilt\s+(?:in|with)\s+go\b|\busing\s+go\b|\bgo\s+(?:programming|language|service|services|backend|api|worker|cli|developer|engineer)\b|\bpython\b|\bjava\b|\bdocker\b|\bkubernetes\b|\bpostgresql\b|\bnode\.?js\b)",
        re.IGNORECASE,
    ),
}

# Explicit aliases that are unambiguously technical even for ambiguous skills
_UNAMBIGUOUS_ALIASES_BY_SKILL: dict[str, set[str]] = {
    "c": {"c programming", "ansi c"},
    "r": {"r programming", "rstats"},
    "go": {"golang"},
}


def evidence_factor_for_section(section: SectionName) -> float:
    if section in {"skills", "certifications"}:
        return EVIDENCE_FACTORS["resume_skills_or_cert"]
    if section in {"experience", "projects"}:
        return EVIDENCE_FACTORS["resume_experience_or_project"]
    return EVIDENCE_FACTORS["self_declared"]


def _truncate(text: str, max_chars: int) -> str:
    clean = " ".join(text.split())
    if len(clean) <= max_chars:
        return clean
    return clean[: max_chars - 1].rstrip() + "…"


def _clause_around(text: str, start: int, end: int) -> tuple[str, int, int]:
    """Extract the local clause surrounding [start, end] so negation checks stay tightly scoped."""
    left = 0
    for m in _CLAUSE_SPLIT.finditer(text, 0, start):
        left = m.end()
    right_match = _CLAUSE_SPLIT.search(text, end)
    right = right_match.start() if right_match else len(text)
    return text[left:right], left, right


def is_negated_or_aspirational(
    text: str, match_start: int | None = None, match_end: int | None = None
) -> bool:
    """Return True if a skill mention (or full line) is negated or aspirational."""
    if match_start is not None and match_end is not None:
        clause, c_start, _ = _clause_around(text, match_start, match_end)
        rel_start = match_start - c_start
        prefix = clause[:rel_start]
        # Check cue preceding the mention inside the same clause
        if _NEGATION_PATTERN.search(prefix) or _ASPIRATION_PATTERN.search(prefix):
            return True
        return False
    return bool(_NEGATION_PATTERN.search(text) or _ASPIRATION_PATTERN.search(text))


def _passes_ambiguous_context(
    skill_id: str,
    matched_text: str,
    line_text: str,
    match_start: int,
    match_end: int,
    section: SectionName,
) -> bool:
    norm_match = matched_text.strip().lower()
    if norm_match in _UNAMBIGUOUS_ALIASES_BY_SKILL.get(skill_id, set()):
        return True

    # Reject obvious non-programming contexts (e.g., "go to", "r&d", "vitamin c")
    neg_pat = _AMBIGUOUS_NEGATIVE.get(skill_id)
    if neg_pat is not None:
        window_lo = max(0, match_start - 14)
        window_hi = min(len(line_text), match_end + 14)
        window = line_text[window_lo:window_hi]
        for nm in neg_pat.finditer(window):
            abs_lo = window_lo + nm.start()
            abs_hi = window_lo + nm.end()
            if abs_lo <= match_start and match_end <= abs_hi:
                return False

    pos_pat = _AMBIGUOUS_POSITIVE_CONTEXT.get(skill_id)
    if pos_pat is None:
        return True

    # For "go" lowercase in prose outside a skills list, require strong tech context
    if skill_id == "go" and section != "skills" and matched_text == "go":
        return bool(pos_pat.search(line_text))

    # For "c" or "r", reject lowercase single-letter tokens unless unmistakable programming context
    if skill_id in {"c", "r"} and matched_text.islower() and section != "skills":
        return bool(
            re.search(
                r"(c/c\+\+|programming\s+language|written\s+in\s+[cr]\b)", line_text, re.IGNORECASE
            )
        )

    if pos_pat.search(line_text):
        # Make sure the positive match isn't ONLY the skill token itself
        other_text = line_text[:match_start] + " " + line_text[match_end:]
        if pos_pat.search(other_text) or pos_pat.search(matched_text):
            return True
    if section == "skills":
        # Inside a skills section, require a delimiter or multiple tech tokens
        if re.search(r"[,/|•·:]", line_text) and len(line_text.split()) >= 2:
            return True
    return False


@lru_cache(maxsize=1)
def get_spacy_nlp() -> Language:
    return spacy.load("en_core_web_sm", disable=["ner", "parser", "lemmatizer"])


class _LazySentenceEncoder:
    """Lazy-loading wrapper around SentenceTransformer('all-MiniLM-L6-v2')."""

    def __init__(self, model_name: str = "all-MiniLM-L6-v2") -> None:
        self.model_name = model_name
        self._model = None

    def encode(self, texts: list[str], *, normalize_embeddings: bool = True) -> np.ndarray:
        if self._model is None:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(self.model_name, device="cpu")
        vectors = self._model.encode(
            texts,
            normalize_embeddings=normalize_embeddings,
            show_progress_bar=False,
        )
        return np.asarray(vectors, dtype=np.float32)


class SkillExtractor:
    """Stateful-cache extractor over a single immutable DatasetStore."""

    def __init__(
        self,
        dataset: DatasetStore,
        config: ExtractionConfig | None = None,
        nlp: Language | None = None,
        encoder: TextEncoder | None = None,
    ) -> None:
        self.dataset = dataset
        self.config = config or ExtractionConfig()
        self.nlp = nlp if nlp is not None else get_spacy_nlp()
        self.encoder: TextEncoder = encoder if encoder is not None else _LazySentenceEncoder()
        self._matcher = self._build_phrase_matcher()
        self._skill_ids_order: list[str] = [s.id for s in self.dataset.skills]
        self._skill_embeddings: np.ndarray | None = None

    def _build_phrase_matcher(self) -> PhraseMatcher:
        # attr="LOWER" matches token-aligned phrases without fuzzy matching or substring leakage
        # so "JavaScript" never matches "Java".
        matcher = PhraseMatcher(self.nlp.vocab, attr="LOWER")
        for skill in self.dataset.skills:
            terms: set[str] = {skill.name}
            for alias in skill.aliases:
                clean = alias.strip()
                if clean:
                    terms.add(clean)
            patterns = [self.nlp.make_doc(term) for term in sorted(terms) if term.strip()]
            if patterns:
                matcher.add(skill.id, patterns)
        return matcher

    def _ensure_skill_embeddings(self) -> np.ndarray:
        if self._skill_embeddings is None:
            texts = [f"{s.name}. {s.description}" for s in self.dataset.skills]
            vecs = self.encoder.encode(texts, normalize_embeddings=True)
            norms = np.linalg.norm(vecs, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1.0, norms)
            self._skill_embeddings = vecs / norms
        return self._skill_embeddings

    def extract(
        self,
        lines: list[ParsedLine],
        *,
        enable_semantic_suggestions: bool = True,
    ) -> tuple[list[ExtractedSkillCandidate], int]:
        """Run all 3 extraction tiers over parsed resume lines.

        Returns (candidates, excluded_negated_or_aspirational_count).
        """
        explicit_best: dict[str, ExtractedSkillCandidate] = {}
        excluded_count = 0
        semantic_lines: list[ParsedLine] = []

        # Tier 1: explicit via spaCy PhraseMatcher
        for line in lines:
            text = line.text.strip()
            if not text:
                continue
            if detect_section_heading(text) is not None:
                continue

            doc = self.nlp(text)
            matches = self._matcher(doc)
            # Track matched spans so longer overlapping phrases win over shorter substrings
            raw_spans: list[tuple[int, int, str, str]] = []
            for match_id, start_tok, end_tok in matches:
                skill_id = self.nlp.vocab.strings[match_id]
                span = doc[start_tok:end_tok]
                raw_spans.append((span.start_char, span.end_char, skill_id, span.text))

            # Prefer longest spans when overlapping identically on same chars
            raw_spans.sort(key=lambda item: (item[0], -(item[1] - item[0])))
            accepted_spans: list[tuple[int, int]] = []
            line_had_negation = False

            for s_char, e_char, skill_id, matched_text in raw_spans:
                # Skip strictly nested shorter overlap (keep distinct non-nested tokens)
                if any(a_lo <= s_char and e_char <= a_hi for a_lo, a_hi in accepted_spans):
                    continue

                skill: SkillRecord = self.dataset.skills_by_id[skill_id]

                # Strict guard: keep Java and JavaScript distinct
                if (
                    skill_id == "java"
                    and "javascript" in text[max(0, s_char - 2) : e_char + 8].lower()
                ):
                    continue

                # Ambiguous short names require programming/domain context
                if skill.ambiguous and not _passes_ambiguous_context(
                    skill_id=skill_id,
                    matched_text=matched_text,
                    line_text=text,
                    match_start=s_char,
                    match_end=e_char,
                    section=line.section,
                ):
                    continue

                # Negation and aspiration filter
                if is_negated_or_aspirational(text, s_char, e_char):
                    excluded_count += 1
                    line_had_negation = True
                    continue

                accepted_spans.append((s_char, e_char))
                ev_factor = evidence_factor_for_section(line.section)
                confidence = 0.95 if not skill.ambiguous else 0.85
                rule = f"phrase_match:{matched_text.lower()}"
                candidate = ExtractedSkillCandidate(
                    skillId=skill.id,
                    name=skill.name,
                    type="explicit",
                    evidenceSnippet=_truncate(text, self.config.max_snippet_chars),
                    section=line.section,
                    charStart=line.char_start + s_char,
                    charEnd=line.char_start + e_char,
                    detectionConfidence=confidence,
                    rule=rule,
                    similarity=None,
                    suggestedEvidenceFactor=ev_factor,
                )

                existing = explicit_best.get(skill.id)
                if (
                    existing is None
                    or candidate.suggestedEvidenceFactor > existing.suggestedEvidenceFactor
                ):
                    explicit_best[skill.id] = candidate

            # Queue line for semantic suggestion if not negated/aspirational and substantive
            if not line_had_negation and not is_negated_or_aspirational(text) and len(text) >= 18:
                semantic_lines.append(line)

        # Tier 2: inferred strictly from explicit skills via skill.implies
        inferred_best: dict[str, ExtractedSkillCandidate] = {}
        for explicit_id, exp_cand in explicit_best.items():
            src_skill = self.dataset.skills_by_id[explicit_id]
            for implied_id in src_skill.implies:
                if implied_id in explicit_best:
                    continue
                target_skill = self.dataset.skills_by_id.get(implied_id)
                if target_skill is None:
                    continue
                candidate = ExtractedSkillCandidate(
                    skillId=target_skill.id,
                    name=target_skill.name,
                    type="inferred",
                    evidenceSnippet=exp_cand.evidenceSnippet,
                    section=exp_cand.section,
                    charStart=exp_cand.charStart,
                    charEnd=exp_cand.charEnd,
                    detectionConfidence=0.75,
                    rule=f"implied_by:{explicit_id}",
                    similarity=None,
                    suggestedEvidenceFactor=exp_cand.suggestedEvidenceFactor,
                )
                existing = inferred_best.get(target_skill.id)
                if (
                    existing is None
                    or candidate.suggestedEvidenceFactor > existing.suggestedEvidenceFactor
                ):
                    inferred_best[target_skill.id] = candidate

        # Tier 3: suggested via Sentence Transformer cosine similarity
        suggested_best: dict[str, ExtractedSkillCandidate] = {}
        if enable_semantic_suggestions and semantic_lines:
            known_ids = set(explicit_best) | set(inferred_best)
            skill_vecs = self._ensure_skill_embeddings()
            truncated_texts = [
                _truncate(line.text, self.config.max_line_embed_chars) for line in semantic_lines
            ]
            line_vecs = self.encoder.encode(truncated_texts, normalize_embeddings=True)
            norms = np.linalg.norm(line_vecs, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1.0, norms)
            line_vecs = line_vecs / norms

            similarities = line_vecs @ skill_vecs.T  # shape: (n_lines, n_skills)
            threshold = self.config.suggested_similarity_threshold
            max_per_line = self.config.max_suggestions_per_line

            for line_idx, line in enumerate(semantic_lines):
                scores = similarities[line_idx]
                top_indices = np.argsort(scores)[::-1]
                added_for_line = 0
                for skill_idx in top_indices:
                    if added_for_line >= max_per_line:
                        break
                    sim = float(scores[skill_idx])
                    if sim < threshold:
                        break
                    skill_id = self._skill_ids_order[int(skill_idx)]
                    if skill_id in known_ids:
                        continue
                    skill = self.dataset.skills_by_id[skill_id]
                    # Skip ambiguous short-name skills for weak embedding-only suggestions
                    if skill.ambiguous:
                        continue
                    ev_factor = evidence_factor_for_section(line.section)
                    candidate = ExtractedSkillCandidate(
                        skillId=skill.id,
                        name=skill.name,
                        type="suggested",
                        evidenceSnippet=_truncate(line.text, self.config.max_snippet_chars),
                        section=line.section,
                        charStart=line.char_start,
                        charEnd=line.char_end,
                        detectionConfidence=round(max(0.0, min(1.0, sim)), 4),
                        rule="semantic_similarity",
                        similarity=round(max(0.0, min(1.0, sim)), 4),
                        suggestedEvidenceFactor=ev_factor,
                    )
                    existing = suggested_best.get(skill.id)
                    if existing is None or (candidate.similarity or 0.0) > (
                        existing.similarity or 0.0
                    ):
                        suggested_best[skill.id] = candidate
                    added_for_line += 1

        all_candidates = (
            sorted(explicit_best.values(), key=lambda c: (c.charStart, c.skillId))
            + sorted(inferred_best.values(), key=lambda c: c.skillId)
            + sorted(suggested_best.values(), key=lambda c: -(c.similarity or 0.0))
        )
        return all_candidates, excluded_count
