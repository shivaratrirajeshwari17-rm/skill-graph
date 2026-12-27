"""PDF validation, layout ordering, and section detection unit tests."""

from __future__ import annotations

import io

import pytest
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.parsing.pdf_parser import PdfParseError, detect_section_heading, parse_pdf_bytes


def _build_single_column_pdf(lines: list[str], pages: int = 1) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    for page_idx in range(pages):
        y = 740
        for line in lines:
            c.drawString(60, y, line if page_idx == 0 else f"{line} (page {page_idx + 1})")
            y -= 18
        c.showPage()
    c.save()
    return buf.getvalue()


def _build_two_column_pdf() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    # Full-width top header
    c.drawString(60, 750, "Sample Candidate — Software Engineer")
    # Left column
    left_lines = [
        "Skills",
        "Python, FastAPI, SQL",
        "PostgreSQL, Docker, Git",
        "Education",
        "B.S. Computer Science",
    ]
    y = 660
    for line in left_lines:
        c.drawString(50, y, line)
        y -= 20
    # Right column
    right_lines = [
        "Experience",
        "Built REST APIs using Python and FastAPI",
        "Designed PostgreSQL schemas and indexes",
        "Projects",
        "Automated testing pipeline with pytest",
    ]
    y = 660
    for line in right_lines:
        c.drawString(330, y, line)
        y -= 20
    c.showPage()
    c.save()
    return buf.getvalue()


def test_section_heading_detection() -> None:
    assert detect_section_heading("Technical Skills:") == "skills"
    assert detect_section_heading("WORK EXPERIENCE") == "experience"
    assert detect_section_heading("Personal Projects") == "projects"
    assert detect_section_heading("Academic Background") == "education"
    assert detect_section_heading("Licenses & Certifications") == "certifications"
    assert detect_section_heading("Professional Summary") == "summary"
    assert detect_section_heading("Built REST APIs with experience in SQL.") is None


def test_parse_single_column_pdf_detects_sections() -> None:
    pdf_bytes = _build_single_column_pdf(
        [
            "Alex Developer",
            "Summary",
            "Backend engineer building reliable Python and SQL web APIs.",
            "Skills",
            "Python, FastAPI, SQL, Docker, Git",
            "Experience",
            "Designed authenticated REST APIs with PostgreSQL and pytest.",
            "Education",
            "B.Tech Computer Science",
        ]
    )
    parsed = parse_pdf_bytes(pdf_bytes, content_type="application/pdf")
    assert parsed.page_count == 1
    assert parsed.layout_mode == "single_column"
    assert "summary" in parsed.sections_found
    assert "skills" in parsed.sections_found
    assert "experience" in parsed.sections_found
    assert "education" in parsed.sections_found


def test_parse_two_column_pdf_reads_columns_separately() -> None:
    pdf_bytes = _build_two_column_pdf()
    parsed = parse_pdf_bytes(pdf_bytes, content_type="application/pdf")
    assert parsed.page_count == 1
    assert parsed.layout_mode == "two_column"
    texts = [line.text for line in parsed.lines]
    # Left column "Education" content must come before Right column "Experience"
    assert texts.index("B.S. Computer Science") < texts.index("Experience")
    # Section assignment should correctly label right column experience line
    exp_line = next(line for line in parsed.lines if "Built REST APIs" in line.text)
    assert exp_line.section == "experience"


def test_reject_invalid_mime_and_signature() -> None:
    with pytest.raises(PdfParseError) as exc_mime:
        parse_pdf_bytes(b"%PDF-1.4 fake", content_type="text/plain")
    assert exc_mime.value.code == "PDF_INVALID_MIME"

    with pytest.raises(PdfParseError) as exc_sig:
        parse_pdf_bytes(b"NOT_A_PDF_FILE", content_type="application/pdf")
    assert exc_sig.value.code == "PDF_INVALID_SIGNATURE"


def test_reject_corrupt_pdf() -> None:
    with pytest.raises(PdfParseError) as exc:
        parse_pdf_bytes(b"%PDF-1.4\ncorrupt garbage bytes", content_type="application/pdf")
    assert exc.value.code == "PDF_CORRUPT"
    assert "manual" in exc.value.message.lower()


def test_reject_image_only_pdf() -> None:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    # Draw graphics only, zero selectable text
    c.rect(100, 500, 300, 200, stroke=1, fill=1)
    c.showPage()
    c.save()
    with pytest.raises(PdfParseError) as exc:
        parse_pdf_bytes(buf.getvalue(), content_type="application/pdf")
    assert exc.value.code == "PDF_IMAGE_ONLY"
    assert "manual" in exc.value.message.lower()


def test_reject_too_many_pages() -> None:
    pdf_bytes = _build_single_column_pdf(["Experience line with plenty of text here."], pages=11)
    with pytest.raises(PdfParseError) as exc:
        parse_pdf_bytes(pdf_bytes, content_type="application/pdf")
    assert exc.value.code == "PDF_TOO_MANY_PAGES"


def test_reject_oversized_pdf() -> None:
    oversized = b"%PDF-1.4" + (b"0" * (4 * 1024 * 1024 + 10))
    with pytest.raises(PdfParseError) as exc:
        parse_pdf_bytes(oversized, content_type="application/pdf")
    assert exc.value.code == "PDF_TOO_LARGE"
