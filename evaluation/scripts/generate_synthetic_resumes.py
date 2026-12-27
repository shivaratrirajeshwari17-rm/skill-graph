"""Generate 36 synthetic PDF resumes (18 dev, 18 test) with varied 1- and 2-column layouts.

All resumes use obviously synthetic names/content (no real PII).
Draft ground-truth labels are marked DRAFT_AWAITING_USER_REVIEW per Section 16.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
RESUMES_DIR = ROOT / "resumes"

LayoutKind = Literal["single_classic", "single_compact", "two_col_even", "two_col_sidebar"]


@dataclass
class ResumeSpec:
    id: str
    split: Literal["dev", "test"]
    role_focus: str
    layout: LayoutKind
    name: str
    sections: list[tuple[str, str, list[str]]]  # (heading_text, canonical_section, lines)
    explicit_expected: list[str] = field(default_factory=list)
    inferred_expected: list[str] = field(default_factory=list)
    suggested_expected: list[str] = field(default_factory=list)
    trap_skills_excluded: list[str] = field(default_factory=list)


def _wrap_line(text: str, max_chars: int) -> list[str]:
    words = text.split()
    out: list[str] = []
    curr = ""
    for word in words:
        cand = f"{curr} {word}".strip()
        if len(cand) <= max_chars:
            curr = cand
        else:
            if curr:
                out.append(curr)
            curr = word
    if curr:
        out.append(curr)
    return out


def _render_pdf(spec: ResumeSpec, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(out_path), pagesize=letter)
    width, height = letter

    if spec.layout in {"single_classic", "single_compact"}:
        font_size = 10 if spec.layout == "single_classic" else 9
        line_gap = 15 if spec.layout == "single_classic" else 13
        max_chars = 88 if spec.layout == "single_classic" else 96
        y = height - 48
        c.setFont("Helvetica-Bold", 14)
        c.drawString(52, y, spec.name)
        y -= 24

        for heading, _canon, lines in spec.sections:
            if y < 60:
                c.showPage()
                y = height - 52
            c.setFont("Helvetica-Bold", font_size + 1)
            c.drawString(52, y, heading)
            y -= line_gap
            c.setFont("Helvetica", font_size)
            for line in lines:
                for wrapped in _wrap_line(line, max_chars):
                    if y < 52:
                        c.showPage()
                        c.setFont("Helvetica", font_size)
                        y = height - 52
                    c.drawString(60, y, wrapped)
                    y -= line_gap
            y -= 8
    else:
        # Two-column layout: full-width header + split columns below height * 0.12
        split_x = width * 0.50 if spec.layout == "two_col_even" else width * 0.36
        left_x = 38
        right_x = split_x + 18
        left_max_chars = 36 if spec.layout == "two_col_even" else 25
        right_max_chars = 38 if spec.layout == "two_col_even" else 52

        c.setFont("Helvetica-Bold", 14)
        c.drawString(38, height - 46, spec.name)
        c.setFont("Helvetica", 9)
        c.drawString(38, height - 62, f"Target Focus: {spec.role_focus}")

        # Split sections between left and right columns
        left_secs = [s for s in spec.sections if s[1] in {"summary", "skills", "education", "certifications"}]
        right_secs = [s for s in spec.sections if s[1] in {"experience", "projects", "other"}]
        if not left_secs or not right_secs:
            mid_idx = max(1, len(spec.sections) // 2)
            left_secs = spec.sections[:mid_idx]
            right_secs = spec.sections[mid_idx:]

        col_top = height - 110
        for col_x, max_ch, col_secs in (
            (left_x, left_max_chars, left_secs),
            (right_x, right_max_chars, right_secs),
        ):
            y = col_top
            for heading, _canon, lines in col_secs:
                c.setFont("Helvetica-Bold", 10)
                c.drawString(col_x, y, heading)
                y -= 15
                c.setFont("Helvetica", 8.5)
                for line in lines:
                    for wrapped in _wrap_line(line, max_ch):
                        if y < 48:
                            break
                        c.drawString(col_x, y, wrapped)
                        y -= 12.5
                y -= 10

    c.showPage()
    c.save()


def build_specs() -> list[ResumeSpec]:
    return [
        # ==================== DEV SPLIT (18) ====================
        ResumeSpec(
            id="res-dev-01",
            split="dev",
            role_focus="Backend Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 01",
            sections=[
                ("Professional Summary", "summary", ["Backend developer focused on typed APIs and reliable storage."]),
                ("Technical Skills", "skills", ["Python, FastAPI, PostgreSQL, Docker, Git, Redis"]),
                ("Work Experience", "experience", ["Built RESTful APIs with FastAPI and JWT authentication.", "Wrote automated integration tests using pytest."]),
                ("Education", "education", ["B.S. Computer Science"]),
            ],
            explicit_expected=["python", "fastapi", "postgresql", "docker", "git", "caching", "rest-apis", "authentication", "automated-testing"],
            inferred_expected=["sql", "linux"],
        ),
        ResumeSpec(
            id="res-dev-02",
            split="dev",
            role_focus="Frontend Engineer",
            layout="two_col_even",
            name="Synth Candidate Dev 02",
            sections=[
                ("Skills", "skills", ["HTML5, CSS3, ES6, TS", "ReactJS, Tailwind, Git"]),
                ("Education", "education", ["B.Tech Information Technology"]),
                ("Experience", "experience", ["Created responsive UI layouts with semantic HTML and a11y compliance.", "Tested user flows using Playwright and Vitest."]),
            ],
            explicit_expected=["html", "css", "javascript", "typescript", "react", "tailwind-css", "git", "responsive-design", "web-accessibility", "frontend-testing"],
            inferred_expected=["automated-testing"],
        ),
        ResumeSpec(
            id="res-dev-03",
            split="dev",
            role_focus="AI/ML Engineer",
            layout="single_compact",
            name="Synth Candidate Dev 03",
            sections=[
                ("Profile", "summary", ["Machine learning engineer specializing in NLP and evaluation."]),
                ("Tech Stack", "skills", ["Python, NumPy, Pandas, sklearn, PyTorch, Git"]),
                ("Personal Projects", "projects", ["Built text classification pipelines with spaCy and HuggingFace encoders.", "Measured precision recall F1 with cross-validation."]),
                ("Certifications", "certifications", ["Applied Statistical Modeling Certificate"]),
            ],
            explicit_expected=["python", "numpy", "pandas", "scikit-learn", "pytorch", "git", "nlp", "transformers-embeddings", "model-evaluation"],
            inferred_expected=["machine-learning", "deep-learning"],
        ),
        ResumeSpec(
            id="res-dev-04",
            split="dev",
            role_focus="Backend Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Dev 04",
            sections=[
                ("Skills & Tools", "skills", ["Node.js, Express, MongoDB, Docker, GitHub Actions"]),
                ("Education", "education", ["M.S. Software Engineering"]),
                ("Employment", "experience", ["Implemented RBAC and OAuth2 login flows for customer APIs.", "Built middleware pipelines with OWASP security checks."]),
                ("Projects", "projects", ["Containerized microservices with structured logging and health probes."]),
            ],
            explicit_expected=["nodejs", "express", "mongodb", "docker", "ci-cd", "authentication", "web-security", "observability"],
            inferred_expected=["javascript", "linux", "git"],
        ),
        ResumeSpec(
            id="res-dev-05",
            split="dev",
            role_focus="Frontend Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 05",
            sections=[
                ("Summary", "summary", ["UI engineer experienced with modern JavaScript frameworks. Want to learn Next.js next year."]),
                ("Skills", "skills", ["Vue3, JavaScript, TypeScript, HTML, CSS, Pinia"]),
                ("Experience", "experience", ["Optimized bundle splitting and Core Web Vitals for SPA dashboards.", "Consumed paginated HTTP APIs with typed error handling."]),
            ],
            explicit_expected=["vue", "javascript", "typescript", "html", "css", "state-management", "web-performance", "rest-apis"],
            trap_skills_excluded=["nextjs", "java"],
        ),
        ResumeSpec(
            id="res-dev-06",
            split="dev",
            role_focus="Backend Engineer",
            layout="single_compact",
            name="Synth Candidate Dev 06",
            sections=[
                ("Summary", "summary", ["Java backend engineer. No experience with Docker or GraphQL."]),
                ("Technical Skills", "skills", ["Java, Spring Boot, MySQL, SQL, Git, Linux"]),
                ("Experience", "experience", ["Built enterprise REST API services in Java SE and Spring Boot.", "Tuned MySQL relational schemas and composite indexes."]),
            ],
            explicit_expected=["java", "spring-boot", "mysql", "sql", "git", "linux", "rest-apis"],
            trap_skills_excluded=["docker", "graphql", "javascript"],
        ),
        ResumeSpec(
            id="res-dev-07",
            split="dev",
            role_focus="Backend Engineer",
            layout="two_col_even",
            name="Synth Candidate Dev 07",
            sections=[
                ("Skills", "skills", ["Go (Golang), PostgreSQL, Docker, Linux, Git"]),
                ("Education", "education", ["B.S. Computer Engineering"]),
                ("Experience", "experience", ["Built concurrent backend microservices in Go and gRPC.", "Let's go live checks and R&D planning coordination."]),
                ("Projects", "projects", ["Designed scalable caching queues and rate limiting architecture."]),
            ],
            explicit_expected=["go", "postgresql", "docker", "linux", "git"],
            inferred_expected=["sql"],
            trap_skills_excluded=["r"],
        ),
        ResumeSpec(
            id="res-dev-08",
            split="dev",
            role_focus="AI/ML Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 08",
            sections=[
                ("Summary", "summary", ["Data scientist transitioning toward ML deployment. Eager to learn TensorFlow."]),
                ("Skills", "skills", ["Python, RStudio, R programming, SQL, Pandas, Statistics"]),
                ("Projects", "projects", ["Performed feature engineering and missing value imputation on tabular datasets.", "Built cross-validated baselines with scikit-learn pipelines."]),
            ],
            explicit_expected=["python", "r", "sql", "pandas", "statistics", "data-preprocessing", "scikit-learn"],
            inferred_expected=["machine-learning"],
            trap_skills_excluded=["tensorflow"],
        ),
        ResumeSpec(
            id="res-dev-09",
            split="dev",
            role_focus="AI/ML Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Dev 09",
            sections=[
                ("Skills", "skills", ["Python, TensorFlow, Keras, NumPy, Linear Algebra, Docker"]),
                ("Certifications", "certifications", ["Deep Learning Foundations Certificate"]),
                ("Experience", "experience", ["Trained neural networks for sequence modeling using TensorFlow.", "Packaged trained models behind typed FastAPI inference endpoints."]),
            ],
            explicit_expected=["python", "tensorflow", "numpy", "linear-algebra", "docker", "deep-learning", "fastapi"],
            inferred_expected=["machine-learning", "linux", "rest-apis"],
        ),
        ResumeSpec(
            id="res-dev-10",
            split="dev",
            role_focus="Frontend Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 10",
            sections=[
                ("Objective", "summary", ["Seeking frontend engineering role building accessible component libraries."]),
                ("Core Competencies", "skills", ["Angular, TypeScript, HTML, CSS, Git, Redux"]),
                ("Projects", "projects", ["Built an interactive SPA portal with keyboard navigation and ARIA labels.", "Wrote end-to-end tests using Cypress and unit tests with Jest."]),
            ],
            explicit_expected=["angular", "typescript", "html", "css", "git", "state-management", "web-accessibility", "frontend-testing"],
            inferred_expected=["javascript", "automated-testing"],
        ),
        ResumeSpec(
            id="res-dev-11",
            split="dev",
            role_focus="Backend Engineer",
            layout="single_compact",
            name="Synth Candidate Dev 11",
            sections=[
                ("Skills", "skills", ["Python, SQL, GraphQL, PostgreSQL, Bash, Git"]),
                ("Experience", "experience", ["Authored typed GraphQL schemas over relational PostgreSQL tables.", "Improved API latency with in-memory key-value TTL caching."]),
                ("Projects", "projects", ["Automated build and lint checks with continuous integration workflows."]),
            ],
            explicit_expected=["python", "sql", "graphql", "postgresql", "linux", "git", "ci-cd"],
            suggested_expected=["caching"],
        ),
        ResumeSpec(
            id="res-dev-12",
            split="dev",
            role_focus="AI/ML Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 12",
            sections=[
                ("Summary", "summary", ["Applied NLP engineer working on semantic retrieval systems."]),
                ("Skills", "skills", ["Python, PyTorch, Docker, FastAPI, Git"]),
                ("Experience", "experience", ["Developed dense vector similarity retrieval pipelines over technical text corpora.", "Monitored model serving versions, drift, and inference latency metrics."]),
            ],
            explicit_expected=["python", "pytorch", "docker", "fastapi", "git"],
            inferred_expected=["deep-learning", "machine-learning", "linux", "rest-apis"],
            suggested_expected=["transformers-embeddings", "mlops-basics"],
        ),
        ResumeSpec(
            id="res-dev-13",
            split="dev",
            role_focus="Systems/Backend",
            layout="two_col_even",
            name="Synth Candidate Dev 13",
            sections=[
                ("Skills", "skills", ["C/C++, Python, Linux, SQL, Git, Docker"]),
                ("Education", "education", ["B.S. Electrical and Computer Engineering"]),
                ("Experience", "experience", ["Developed embedded firmware in ANSI C and POSIX shell scripts.", "Managed Vitamin C compliance testing documentation — unrelated to programming."]),
            ],
            explicit_expected=["c", "python", "linux", "sql", "git", "docker"],
        ),
        ResumeSpec(
            id="res-dev-14",
            split="dev",
            role_focus="Backend Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 14",
            sections=[
                ("Skills", "skills", ["JavaScript, Node, ExpressJS, Mongo, Redis, Git"]),
                ("Experience", "experience", ["Built scalable backend APIs with request ID tracing and JSON structured logging.", "Defended endpoints against XSS, CSRF, and injection vulnerabilities."]),
            ],
            explicit_expected=["javascript", "nodejs", "express", "mongodb", "caching", "git", "observability", "web-security"],
        ),
        ResumeSpec(
            id="res-dev-15",
            split="dev",
            role_focus="Frontend Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Dev 15",
            sections=[
                ("Skills", "skills", ["React, Next.js, TypeScript, Tailwind CSS, Git"]),
                ("Education", "education", ["B.Des & Minor in CS"]),
                ("Projects", "projects", ["Built mobile-first layouts adapting smoothly across phone, tablet, and desktop breakpoints.", "Wrote component tests with React Testing Library."]),
            ],
            explicit_expected=["react", "nextjs", "typescript", "tailwind-css", "git", "frontend-testing"],
            inferred_expected=["javascript", "html", "css", "automated-testing"],
            suggested_expected=["responsive-design"],
        ),
        ResumeSpec(
            id="res-dev-16",
            split="dev",
            role_focus="AI/ML Engineer",
            layout="single_compact",
            name="Synth Candidate Dev 16",
            sections=[
                ("Summary", "summary", ["ML practitioner focused on reproducible experimentation. Never used MongoDB."]),
                ("Skills", "skills", ["Python, Pandas, NumPy, scikit-learn, MLOps, Git"]),
                ("Experience", "experience", ["Evaluated held-out splits using confusion matrices, calibration curves, and error analysis.", "Applied hash maps, graph traversal, and dynamic programming for fast indexing."]),
            ],
            explicit_expected=["python", "pandas", "numpy", "scikit-learn", "mlops-basics", "git", "model-evaluation"],
            inferred_expected=["machine-learning", "docker"],
            suggested_expected=["data-structures-algorithms"],
            trap_skills_excluded=["mongodb"],
        ),
        ResumeSpec(
            id="res-dev-17",
            split="dev",
            role_focus="Backend Engineer",
            layout="single_classic",
            name="Synth Candidate Dev 17",
            sections=[
                ("Skills", "skills", ["Python, PostgreSQL, Docker, CI/CD, Git"]),
                ("Experience", "experience", ["Designed distributed microservices with load balancing, message queues, and retry policies.", "Automated unit testing and pull request validation pipelines."]),
            ],
            explicit_expected=["python", "postgresql", "docker", "ci-cd", "git", "automated-testing"],
            inferred_expected=["sql", "linux"],
            suggested_expected=["system-design"],
        ),
        ResumeSpec(
            id="res-dev-18",
            split="dev",
            role_focus="Frontend Engineer",
            layout="two_col_even",
            name="Synth Candidate Dev 18",
            sections=[
                ("Skills", "skills", ["HTML, CSS, JavaScript, React, Zustand, Git"]),
                ("Education", "education", ["B.S. Computer Science"]),
                ("Experience", "experience", ["Improved screen reader support, keyboard focus order, and color contrast ratios.", "Integrated frontend forms with REST API endpoints."]),
            ],
            explicit_expected=["html", "css", "javascript", "react", "state-management", "git", "rest-apis"],
            suggested_expected=["web-accessibility"],
        ),
        # ==================== TEST SPLIT (18) ====================
        ResumeSpec(
            id="res-test-01",
            split="test",
            role_focus="Backend Engineer",
            layout="single_classic",
            name="Synth Candidate Test 01",
            sections=[
                ("Professional Summary", "summary", ["API engineer focused on secure, well-tested Node.js services."]),
                ("Technical Skills", "skills", ["TypeScript, Node.js, Express.js, PostgreSQL, Redis, Docker, Git"]),
                ("Work Experience", "experience", ["Implemented JWT auth, RBAC guards, and CSRF protection on REST APIs.", "Built integration test suites with Vitest."]),
                ("Education", "education", ["B.S. Computer Science"]),
            ],
            explicit_expected=["typescript", "nodejs", "express", "postgresql", "caching", "docker", "git", "authentication", "web-security", "rest-apis", "automated-testing"],
            inferred_expected=["javascript", "sql", "linux"],
        ),
        ResumeSpec(
            id="res-test-02",
            split="test",
            role_focus="Frontend Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Test 02",
            sections=[
                ("Skills", "skills", ["React, TypeScript, Tailwind, HTML5, CSS3, Git"]),
                ("Education", "education", ["B.Tech Computer Science"]),
                ("Experience", "experience", ["Built mobile-first design systems and passed WCAG accessibility audits.", "Added Playwright E2E checks inside GitHub Actions."]),
            ],
            explicit_expected=["react", "typescript", "tailwind-css", "html", "css", "git", "responsive-design", "web-accessibility", "frontend-testing", "ci-cd"],
            inferred_expected=["javascript", "automated-testing"],
        ),
        ResumeSpec(
            id="res-test-03",
            split="test",
            role_focus="AI/ML Engineer",
            layout="two_col_even",
            name="Synth Candidate Test 03",
            sections=[
                ("Skills", "skills", ["Python, NumPy, Pandas, sklearn, PyTorch, Docker, FastAPI"]),
                ("Certifications", "certifications", ["Machine Learning Engineering Certificate"]),
                ("Experience", "experience", ["Trained neural classifiers and evaluated precision recall F1 on held-out sets.", "Performed feature engineering and leak-free cross-validation."]),
            ],
            explicit_expected=["python", "numpy", "pandas", "scikit-learn", "pytorch", "docker", "fastapi", "model-evaluation", "data-preprocessing"],
            inferred_expected=["machine-learning", "deep-learning", "linux", "rest-apis"],
        ),
        ResumeSpec(
            id="res-test-04",
            split="test",
            role_focus="Backend Engineer",
            layout="single_compact",
            name="Synth Candidate Test 04",
            sections=[
                ("Summary", "summary", ["Backend developer. No background in React or Angular; focused on server systems."]),
                ("Skills", "skills", ["Java, Spring Boot, MySQL, Linux, Git, Docker"]),
                ("Experience", "experience", ["Built scalable Java REST APIs backed by relational MySQL clusters.", "Added Prometheus metrics and structured logging."]),
            ],
            explicit_expected=["java", "spring-boot", "mysql", "linux", "git", "docker", "rest-apis", "observability"],
            inferred_expected=["sql"],
            trap_skills_excluded=["react", "angular", "javascript"],
        ),
        ResumeSpec(
            id="res-test-05",
            split="test",
            role_focus="Frontend Engineer",
            layout="single_classic",
            name="Synth Candidate Test 05",
            sections=[
                ("Summary", "summary", ["Frontend engineer specializing in Vue and performance tuning."]),
                ("Skills", "skills", ["Vue.js, JavaScript, HTML, CSS, Pinia, Git"]),
                ("Projects", "projects", ["Audited Lighthouse metrics and reduced initial JS bundle sizes by lazy-loading routes.", "Wrote unit tests for client state stores."]),
            ],
            explicit_expected=["vue", "javascript", "html", "css", "state-management", "git", "web-performance", "automated-testing"],
        ),
        ResumeSpec(
            id="res-test-06",
            split="test",
            role_focus="Backend Engineer",
            layout="two_col_even",
            name="Synth Candidate Test 06",
            sections=[
                ("Skills", "skills", ["Golang, PostgreSQL, GraphQL, Docker, Git, CI/CD"]),
                ("Education", "education", ["B.S. Software Engineering"]),
                ("Experience", "experience", ["Authored Go backend services exposing typed GraphQL endpoints.", "Want to learn PyTorch and TensorFlow for personal projects."]),
            ],
            explicit_expected=["go", "postgresql", "graphql", "docker", "git", "ci-cd"],
            inferred_expected=["sql", "linux"],
            trap_skills_excluded=["pytorch", "tensorflow"],
        ),
        ResumeSpec(
            id="res-test-07",
            split="test",
            role_focus="AI/ML Engineer",
            layout="single_classic",
            name="Synth Candidate Test 07",
            sections=[
                ("Summary", "summary", ["Research-oriented ML engineer working with statistical models."]),
                ("Skills", "skills", ["Python, R, Tidyverse, SQL, Statistics, Linear Algebra"]),
                ("Experience", "experience", ["Ran hypothesis testing, regression diagnostics, and Bayesian sampling studies.", "Used RStudio and Python notebooks for exploratory tabular data analysis."]),
            ],
            explicit_expected=["python", "r", "sql", "statistics", "linear-algebra"],
        ),
        ResumeSpec(
            id="res-test-08",
            split="test",
            role_focus="AI/ML Engineer",
            layout="single_compact",
            name="Synth Candidate Test 08",
            sections=[
                ("Skills", "skills", ["Python, spaCy, Sentence Transformers, FastAPI, Docker, Git"]),
                ("Projects", "projects", ["Extracted structured skill mentions using rule matching and semantic search embeddings.", "Published reproducible ablation reports measuring precision and recall."]),
            ],
            explicit_expected=["python", "nlp", "transformers-embeddings", "fastapi", "docker", "git"],
            inferred_expected=["linux", "rest-apis"],
        ),
        ResumeSpec(
            id="res-test-09",
            split="test",
            role_focus="Backend Engineer",
            layout="single_classic",
            name="Synth Candidate Test 09",
            sections=[
                ("Skills", "skills", ["Python, FastAPI, MongoDB, Redis, Linux, Git"]),
                ("Experience", "experience", ["Designed high-availability backend architectures with caching, queues, and failover.", "Protected APIs with OAuth2 authentication and strict input validation."]),
            ],
            explicit_expected=["python", "fastapi", "mongodb", "caching", "linux", "git", "authentication"],
            inferred_expected=["rest-apis"],
            suggested_expected=["system-design"],
        ),
        ResumeSpec(
            id="res-test-10",
            split="test",
            role_focus="Frontend Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Test 10",
            sections=[
                ("Skills", "skills", ["Angular, TypeScript, CSS, HTML, Redux, Git"]),
                ("Education", "education", ["B.S. Computer Science"]),
                ("Experience", "experience", ["Delivered accessible enterprise forms compliant with keyboard navigation and screen readers.", "Added Cypress regression suites."]),
            ],
            explicit_expected=["angular", "typescript", "css", "html", "state-management", "git", "frontend-testing"],
            inferred_expected=["javascript", "automated-testing"],
            suggested_expected=["web-accessibility"],
        ),
        ResumeSpec(
            id="res-test-11",
            split="test",
            role_focus="AI/ML Engineer",
            layout="single_classic",
            name="Synth Candidate Test 11",
            sections=[
                ("Skills", "skills", ["Python, TensorFlow, Keras, Pandas, NumPy, SQL, Git"]),
                ("Projects", "projects", ["Built deep learning image classifiers and tracked model training runs and serving artifacts.", "Avoided leakage using strict train validation test splits."]),
            ],
            explicit_expected=["python", "tensorflow", "pandas", "numpy", "sql", "git", "deep-learning"],
            inferred_expected=["machine-learning"],
            suggested_expected=["mlops-basics"],
        ),
        ResumeSpec(
            id="res-test-12",
            split="test",
            role_focus="Systems/Backend",
            layout="single_compact",
            name="Synth Candidate Test 12",
            sections=[
                ("Skills", "skills", ["C programming, Linux, Bash, Python, Git, SQL"]),
                ("Experience", "experience", ["Wrote low-level memory-safe parsers and kernel utilities in ANSI C.", "Collaborated with H.R. team on engineering onboarding; go to orientation sessions."]),
            ],
            explicit_expected=["c", "linux", "python", "git", "sql"],
            trap_skills_excluded=["r", "go"],
        ),
        ResumeSpec(
            id="res-test-13",
            split="test",
            role_focus="Frontend Engineer",
            layout="single_classic",
            name="Synth Candidate Test 13",
            sections=[
                ("Summary", "summary", ["Full-stack leaning UI developer. Not familiar with Vue or Angular."]),
                ("Skills", "skills", ["Next.js, React, TypeScript, Tailwind CSS, REST API, Git"]),
                ("Experience", "experience", ["Built server-rendered web apps with fast page load speed and caching.", "Tested components with React Testing Library."]),
            ],
            explicit_expected=["nextjs", "react", "typescript", "tailwind-css", "rest-apis", "git", "frontend-testing"],
            inferred_expected=["javascript", "html", "css", "automated-testing"],
            trap_skills_excluded=["vue", "angular", "java"],
        ),
        ResumeSpec(
            id="res-test-14",
            split="test",
            role_focus="Backend Engineer",
            layout="two_col_even",
            name="Synth Candidate Test 14",
            sections=[
                ("Skills", "skills", ["Node.js, Express, PostgreSQL, Mongoose, Docker, Git"]),
                ("Education", "education", ["B.Tech Software Systems"]),
                ("Experience", "experience", ["Hardened web apps against SQL injection, XSS, and CSRF attacks.", "Implemented OpenTelemetry tracing and health probe endpoints."]),
            ],
            explicit_expected=["nodejs", "express", "postgresql", "mongodb", "docker", "git", "web-security", "observability"],
            inferred_expected=["javascript", "sql", "linux"],
        ),
        ResumeSpec(
            id="res-test-15",
            split="test",
            role_focus="AI/ML Engineer",
            layout="single_classic",
            name="Synth Candidate Test 15",
            sections=[
                ("Skills", "skills", ["Python, Machine Learning, Statistics, NumPy, Pandas, Git"]),
                ("Projects", "projects", ["Cleaned messy tabular datasets by encoding categories, scaling numeric columns, and handling missing values.", "Solved optimization problems using trees, graphs, and hash tables."]),
            ],
            explicit_expected=["python", "machine-learning", "statistics", "numpy", "pandas", "git"],
            suggested_expected=["data-preprocessing", "data-structures-algorithms"],
        ),
        ResumeSpec(
            id="res-test-16",
            split="test",
            role_focus="Backend Engineer",
            layout="single_compact",
            name="Synth Candidate Test 16",
            sections=[
                ("Skills", "skills", ["Python, FastAPI, SQL, Docker, GitHub Actions, pytest"]),
                ("Experience", "experience", ["Never used Spring Boot or Java in production.", "Built containerized backend services deployed via automated CI/CD workflows."]),
            ],
            explicit_expected=["python", "fastapi", "sql", "docker", "ci-cd", "automated-testing"],
            inferred_expected=["rest-apis", "linux", "git"],
            trap_skills_excluded=["spring-boot", "java"],
        ),
        ResumeSpec(
            id="res-test-17",
            split="test",
            role_focus="Frontend Engineer",
            layout="single_classic",
            name="Synth Candidate Test 17",
            sections=[
                ("Skills", "skills", ["HTML, CSS, JavaScript, React, Zustand, Git"]),
                ("Projects", "projects", ["Built fluid grid interfaces adapting seamlessly to mobile, tablet, and desktop screens.", "Integrated client views with typed RESTful HTTP endpoints."]),
            ],
            explicit_expected=["html", "css", "javascript", "react", "state-management", "git", "rest-apis"],
            suggested_expected=["responsive-design"],
        ),
        ResumeSpec(
            id="res-test-18",
            split="test",
            role_focus="AI/ML Engineer",
            layout="two_col_sidebar",
            name="Synth Candidate Test 18",
            sections=[
                ("Skills", "skills", ["Python, PyTorch, Linear Algebra, Statistics, Docker, Git"]),
                ("Education", "education", ["M.S. Data Science"]),
                ("Experience", "experience", ["Developed semantic search and dense embedding encoders for document ranking.", "Evaluated models with held-out metrics, ablation studies, and error analysis."]),
                ("Projects", "projects", ["Served packaged CPU inference weights via REST APIs."]),
            ],
            explicit_expected=["python", "pytorch", "linear-algebra", "statistics", "docker", "git", "transformers-embeddings", "model-evaluation", "rest-apis"],
            inferred_expected=["deep-learning", "machine-learning", "linux", "nlp"],
        ),
    ]


def main() -> None:
    specs = build_specs()
    manifest_records: list[dict] = []

    for spec in specs:
        rel_pdf = Path(spec.split) / f"{spec.id}.pdf"
        _render_pdf(spec, RESUMES_DIR / rel_pdf)
        manifest_records.append(
            {
                "id": spec.id,
                "split": spec.split,
                "roleFocus": spec.role_focus,
                "layout": spec.layout,
                "pdfPath": rel_pdf.as_posix(),
                "labelStatus": "DRAFT_AWAITING_USER_REVIEW",
                "expectedSections": sorted({canon for _h, canon, _l in spec.sections}),
                "explicitExpected": spec.explicit_expected,
                "inferredExpected": spec.inferred_expected,
                "suggestedExpected": spec.suggested_expected,
                "trapSkillsExcluded": spec.trap_skills_excluded,
            }
        )

    manifest_path = RESUMES_DIR / "manifest.json"
    manifest_path.write_text(
        json.dumps(
            {
                "version": "1.0.0",
                "totalResumes": len(manifest_records),
                "devCount": sum(1 for r in manifest_records if r["split"] == "dev"),
                "testCount": sum(1 for r in manifest_records if r["split"] == "test"),
                "labelStatus": "DRAFT_AWAITING_USER_REVIEW",
                "note": (
                    "Synthetic resumes with varied 1-column and 2-column layouts. "
                    "Ground-truth labels are drafts awaiting user review and sign-off."
                ),
                "resumes": manifest_records,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Generated {len(manifest_records)} synthetic resumes and {manifest_path}")


if __name__ == "__main__":
    main()
