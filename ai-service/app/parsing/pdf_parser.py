"""PDF validation, 1/2-column layout extraction, and section detection using pdfplumber.

Privacy rules (Section 4):
- Processes strictly in memory (BytesIO). No raw files written or retained.
- Never logs resume text.
"""

from __future__ import annotations

import io
import re
from collections import defaultdict
from dataclasses import dataclass

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfminer.pdfparser import PDFSyntaxError

from app.config import MAX_PDF_BYTES, MAX_PDF_PAGES, MIN_EXTRACTED_CHARS
from app.schemas import SectionName

PDF_MAGIC = b"%PDF-"
ALLOWED_MIME_TYPES = {"application/pdf"}


class PdfParseError(Exception):
    """Structured rejection error offering clear guidance and manual entry."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class ParsedLine:
    text: str
    section: SectionName
    char_start: int
    char_end: int
    page_number: int


@dataclass(frozen=True)
class ParsedResume:
    page_count: int
    layout_mode: str  # "single_column" | "two_column" | "mixed"
    sections_found: list[SectionName]
    lines: list[ParsedLine]
    full_text: str


_SECTION_PATTERNS: list[tuple[SectionName, re.Pattern[str]]] = [
    (
        "summary",
        re.compile(
            r"^(professional\s+)?(summary|profile|objective|about(\s+me)?|overview|career\s+summary)$",
            re.IGNORECASE,
        ),
    ),
    (
        "skills",
        re.compile(
            r"^(technical\s+|core\s+|key\s+|programming\s+|relevant\s+)?(skills|competencies|technologies|tech\s+stack|tools(\s*&\s*technologies)?|skills\s*&\s*tools)$",
            re.IGNORECASE,
        ),
    ),
    (
        "experience",
        re.compile(
            r"^(work\s+|professional\s+|relevant\s+|employment\s+|industry\s+)?(experience|employment|work\s+history|career\s+history|internships?)$",
            re.IGNORECASE,
        ),
    ),
    (
        "projects",
        re.compile(
            r"^(personal\s+|academic\s+|key\s+|selected\s+|notable\s+|software\s+|technical\s+)?(projects|portfolio)$",
            re.IGNORECASE,
        ),
    ),
    (
        "education",
        re.compile(
            r"^(education|academic\s+background|academics|qualifications|degrees?)$",
            re.IGNORECASE,
        ),
    ),
    (
        "certifications",
        re.compile(
            r"^(licenses?\s*(&|and)\s*)?(certifications?|certificates?|credentials?|courses?\s*(&|and)\s*certifications?)$",
            re.IGNORECASE,
        ),
    ),
]


def detect_section_heading(line: str) -> SectionName | None:
    """Return canonical section name if line looks like a section header, else None."""
    cleaned = line.strip().strip(":•|-–—*_#").strip()
    if not cleaned or len(cleaned) > 48:
        return None
    # Headings should not look like full sentences
    if len(cleaned.split()) > 5 or cleaned.endswith("."):
        return None
    for section, pattern in _SECTION_PATTERNS:
        if pattern.match(cleaned):
            return section
    return None


def _group_words_into_rows(words: list[dict], y_tolerance: float = 3.5) -> list[list[dict]]:
    if not words:
        return []
    sorted_words = sorted(words, key=lambda w: (float(w["top"]), float(w["x0"])))
    buckets: list[list[dict]] = []
    current_y: float | None = None
    for word in sorted_words:
        top = float(word["top"])
        if current_y is None or abs(top - current_y) > y_tolerance:
            buckets.append([word])
            current_y = top
        else:
            buckets[-1].append(word)
    return buckets


def _group_words_into_lines(words: list[dict], y_tolerance: float = 3.5) -> list[str]:
    """Group pdfplumber word dicts into horizontal lines sorted top-to-bottom, left-to-right."""
    lines: list[str] = []
    for bucket in _group_words_into_rows(words, y_tolerance=y_tolerance):
        bucket.sort(key=lambda w: float(w["x0"]))
        text = " ".join(str(w["text"]).strip() for w in bucket if str(w["text"]).strip())
        if text:
            lines.append(text)
    return lines


def _extract_page_lines(page: pdfplumber.page.Page) -> tuple[list[str], str]:
    """Extract ordered text lines from a page, handling 1-column and 2-column layouts."""
    words = page.extract_words(keep_blank_chars=False, use_text_flow=False) or []
    if not words:
        return [], "single_column"

    width = float(page.width or 612.0)
    height = float(page.height or 792.0)
    # Top header words often span full width even in 2-column resumes
    body_words = [w for w in words if float(w["top"]) > height * 0.12]
    if len(body_words) >= 16:
        body_rows = _group_words_into_rows(body_words)
        # Candidate splits: centered 50/50 first, then common sidebar layouts
        for split_frac in (0.50, 0.45, 0.55, 0.35, 0.40, 0.60):
            split_x = width * split_frac
            g_lo = split_x - 8.0
            g_hi = split_x + 8.0

            left_words = [w for w in body_words if float(w["x1"]) <= split_x + 4.0]
            right_words = [w for w in body_words if float(w["x0"]) >= split_x - 4.0]
            if len(left_words) < 6 or len(right_words) < 6:
                continue

            crossing_words = [
                w for w in body_words if float(w["x0"]) < g_lo and float(w["x1"]) > g_hi
            ]
            if len(crossing_words) / len(body_words) >= 0.05:
                continue

            in_gutter = [w for w in body_words if float(w["x0"]) >= g_lo and float(w["x1"]) <= g_hi]
            if in_gutter:
                continue

            # True two-column pages have multiple rows with words on BOTH sides
            # separated by a whitespace gutter wider than a normal word space (>= 18pt).
            dual_gap_rows = 0
            for row in body_rows:
                row_left = [w for w in row if (float(w["x0"]) + float(w["x1"])) / 2.0 < split_x]
                row_right = [w for w in row if (float(w["x0"]) + float(w["x1"])) / 2.0 >= split_x]
                if row_left and row_right:
                    gap = min(float(w["x0"]) for w in row_right) - max(
                        float(w["x1"]) for w in row_left
                    )
                    if gap >= 18.0:
                        dual_gap_rows += 1

            if dual_gap_rows >= 2:
                top_left = min(float(w["top"]) for w in left_words)
                top_right = min(float(w["top"]) for w in right_words)
                col_start_y = max(min(top_left, top_right), height * 0.12)
                header_words = [w for w in words if float(w["top"]) < col_start_y]
                col_left = [
                    w
                    for w in words
                    if float(w["top"]) >= col_start_y
                    and (float(w["x0"]) + float(w["x1"])) / 2.0 < split_x
                ]
                col_right = [
                    w
                    for w in words
                    if float(w["top"]) >= col_start_y
                    and (float(w["x0"]) + float(w["x1"])) / 2.0 >= split_x
                ]
                ordered_lines = (
                    _group_words_into_lines(header_words)
                    + _group_words_into_lines(col_left)
                    + _group_words_into_lines(col_right)
                )
                return ordered_lines, "two_column"

    return _group_words_into_lines(words), "single_column"


def parse_pdf_bytes(raw_bytes: bytes, content_type: str | None = None) -> ParsedResume:
    """Validate and parse an uploaded PDF resume strictly in memory."""
    if not raw_bytes:
        raise PdfParseError(
            "PDF_EMPTY",
            "The uploaded file is empty. Please upload a valid PDF or enter your skills manually.",
        )

    if len(raw_bytes) > MAX_PDF_BYTES:
        raise PdfParseError(
            "PDF_TOO_LARGE",
            f"PDF exceeds the {MAX_PDF_BYTES // (1024 * 1024)} MB maximum size limit.",
            status_code=413,
        )

    if content_type:
        normalized_mime = content_type.split(";")[0].strip().lower()
        if normalized_mime not in ALLOWED_MIME_TYPES:
            raise PdfParseError(
                "PDF_INVALID_MIME",
                "Only PDF files (application/pdf) are supported for MVP upload. "
                "You can also enter skills manually.",
                status_code=415,
            )

    if not raw_bytes.lstrip()[:8].startswith(PDF_MAGIC):
        raise PdfParseError(
            "PDF_INVALID_SIGNATURE",
            "The uploaded file does not have a valid PDF signature (%PDF-). "
            "Please upload a valid PDF or enter your skills manually.",
            status_code=415,
        )

    # Reject encrypted PDFs cleanly before full parsing
    if b"/Encrypt" in raw_bytes and b"/Filter" in raw_bytes:
        try:
            with pdfplumber.open(io.BytesIO(raw_bytes)) as pdf_check:
                if getattr(pdf_check.doc, "encryption", None) is not None:
                    raise PdfParseError(
                        "PDF_ENCRYPTED",
                        "This PDF is encrypted or password-protected. "
                        "Please upload an unencrypted PDF or enter your skills manually.",
                    )
        except PDFPasswordIncorrect as exc:
            raise PdfParseError(
                "PDF_ENCRYPTED",
                "This PDF is encrypted or password-protected. "
                "Please upload an unencrypted PDF or enter your skills manually.",
            ) from exc
        except PdfParseError:
            raise
        except Exception as exc:
            raise PdfParseError(
                "PDF_CORRUPT",
                "This PDF appears corrupt or unreadable. "
                "Please re-export it or enter your skills manually.",
            ) from exc

    page_layouts: set[str] = set()
    raw_page_lines: list[tuple[int, str]] = []
    page_count = 0

    try:
        with pdfplumber.open(io.BytesIO(raw_bytes)) as pdf:
            page_count = len(pdf.pages)
            if page_count == 0:
                raise PdfParseError(
                    "PDF_CORRUPT",
                    "This PDF has no readable pages. "
                    "Please re-export it or enter your skills manually.",
                )
            if page_count > MAX_PDF_PAGES:
                raise PdfParseError(
                    "PDF_TOO_MANY_PAGES",
                    f"PDF has {page_count} pages, exceeding the {MAX_PDF_PAGES}-page maximum.",
                    status_code=400,
                )
            for page_idx, page in enumerate(pdf.pages, start=1):
                lines, layout = _extract_page_lines(page)
                page_layouts.add(layout)
                for line in lines:
                    raw_page_lines.append((page_idx, line))
    except PdfParseError:
        raise
    except PDFPasswordIncorrect as exc:
        raise PdfParseError(
            "PDF_ENCRYPTED",
            "This PDF is encrypted or password-protected. "
            "Please upload an unencrypted PDF or enter your skills manually.",
        ) from exc
    except (PDFSyntaxError, Exception) as exc:
        raise PdfParseError(
            "PDF_CORRUPT",
            "This PDF appears corrupt or unreadable. "
            "Please re-export it or enter your skills manually.",
        ) from exc

    total_non_ws = sum(len("".join(line.split())) for _, line in raw_page_lines)
    if total_non_ws < MIN_EXTRACTED_CHARS:
        raise PdfParseError(
            "PDF_IMAGE_ONLY",
            "No selectable text was found in this PDF (it may be scanned or image-only). "
            "Please upload a text-based PDF or enter your skills manually.",
            status_code=422,
        )

    # Assemble full text with exact char offsets and assign sections
    current_section: SectionName = "other"
    sections_seen: list[SectionName] = []
    section_counts: dict[SectionName, int] = defaultdict(int)
    parsed_lines: list[ParsedLine] = []
    parts: list[str] = []
    cursor = 0

    for page_num, text in raw_page_lines:
        clean = " ".join(text.split())
        if not clean:
            continue
        heading = detect_section_heading(clean)
        if heading is not None:
            current_section = heading
            if heading not in sections_seen:
                sections_seen.append(heading)
            start = cursor
            end = cursor + len(clean)
            parts.append(clean)
            cursor = end + 1
            parsed_lines.append(
                ParsedLine(
                    text=clean,
                    section=current_section,
                    char_start=start,
                    char_end=end,
                    page_number=page_num,
                )
            )
            continue

        start = cursor
        end = cursor + len(clean)
        parts.append(clean)
        cursor = end + 1
        parsed_lines.append(
            ParsedLine(
                text=clean,
                section=current_section,
                char_start=start,
                char_end=end,
                page_number=page_num,
            )
        )
        section_counts[current_section] += 1
        if current_section not in sections_seen:
            sections_seen.append(current_section)

    # Phase 9 hardening: merge soft-wrapped consecutive lines inside narrow `skills` sections
    # (e.g., "Python, PyTorch, Linear" + "Algebra, Statistics") so multi-word skills stay intact.
    merged_lines: list[ParsedLine] = []
    for line in parsed_lines:
        if (
            merged_lines
            and line.section == "skills"
            and merged_lines[-1].section == "skills"
            and line.page_number == merged_lines[-1].page_number
            and detect_section_heading(merged_lines[-1].text) is None
            and detect_section_heading(line.text) is None
            and (merged_lines[-1].text.endswith(",") or "," in line.text)
            and len(merged_lines[-1].text) + len(line.text) < 280
        ):
            prev = merged_lines[-1]
            merged_lines[-1] = ParsedLine(
                text=f"{prev.text} {line.text}",
                section=prev.section,
                char_start=prev.char_start,
                char_end=line.char_end,
                page_number=prev.page_number,
            )
        else:
            merged_lines.append(line)
    parsed_lines = merged_lines

    if len(page_layouts) == 1:
        layout_mode = next(iter(page_layouts))
    elif page_layouts:
        layout_mode = "mixed"
    else:
        layout_mode = "single_column"

    return ParsedResume(
        page_count=page_count,
        layout_mode=layout_mode,
        sections_found=sections_seen or ["other"],
        lines=parsed_lines,
        full_text="\n".join(parts),
    )
