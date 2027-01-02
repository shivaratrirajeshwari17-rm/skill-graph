"""Run extraction ablation, dev-set threshold tuning, parsing accuracy, and error analysis.

Outputs:
- evaluation/reports/extraction_eval.json
- evaluation/reports/extraction_eval.md
"""

from __future__ import annotations

import json
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
AI_ROOT = REPO_ROOT / "ai-service"
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.config import ExtractionConfig
from app.core.dataset import load_dataset
from app.extraction.extractor import SkillExtractor, _truncate
from app.parsing.pdf_parser import ParsedResume, detect_section_heading, parse_pdf_bytes

DATA_DIR = REPO_ROOT / "data"
EVAL_DIR = REPO_ROOT / "evaluation"
RESUMES_DIR = EVAL_DIR / "resumes"
REPORTS_DIR = EVAL_DIR / "reports"

THRESHOLDS_TO_SWEEP = [0.35, 0.40, 0.45, 0.50, 0.55, 0.60, 0.65]


@dataclass
class Counts:
    tp: int = 0
    fp: int = 0
    fn: int = 0

    def add(self, predicted: set[str], expected: set[str]) -> None:
        self.tp += len(predicted & expected)
        self.fp += len(predicted - expected)
        self.fn += len(expected - predicted)

    def metrics(self) -> dict[str, float | int]:
        p = self.tp / (self.tp + self.fp) if (self.tp + self.fp) else 0.0
        r = self.tp / (self.tp + self.fn) if (self.tp + self.fn) else 0.0
        f1 = (2 * p * r / (p + r)) if (p + r) else 0.0
        return {
            "tp": self.tp,
            "fp": self.fp,
            "fn": self.fn,
            "precision": round(p, 4),
            "recall": round(r, 4),
            "f1": round(f1, 4),
        }


def _exact_keyword_extract(parsed: ParsedResume, skills: list[Any]) -> set[str]:
    """Baseline: simple case-insensitive word-boundary match on canonical skill.name only."""
    found: set[str] = set()
    patterns = [
        (s.id, re.compile(rf"(?<!\w){re.escape(s.name)}(?!\w)", re.IGNORECASE))
        for s in skills
    ]
    for line in parsed.lines:
        if detect_section_heading(line.text) is not None:
            continue
        for sid, pat in patterns:
            if pat.search(line.text):
                found.add(sid)
    return found


def _precompute_semantic_matrix(
    extractor: SkillExtractor,
    parsed_resumes: dict[str, ParsedResume],
) -> dict[str, list[tuple[Any, np.ndarray]]]:
    """Encode every resume line once with real all-MiniLM-L6-v2 so threshold sweeps stay fast."""
    skill_vecs = extractor._ensure_skill_embeddings()
    cache: dict[str, list[tuple[Any, np.ndarray]]] = {}
    for rid, parsed in parsed_resumes.items():
        # Reuse extractor's own non-negated/substantive lines
        texts = [_truncate(line.text, extractor.config.max_line_embed_chars) for line in parsed.lines]
        if not texts:
            cache[rid] = []
            continue
        vecs = extractor.encoder.encode(texts, normalize_embeddings=True)
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1.0, norms)
        sims = (vecs / norms) @ skill_vecs.T
        cache[rid] = [(parsed.lines[i], sims[i]) for i in range(len(parsed.lines))]
    return cache


def _eval_split(
    records: list[dict[str, Any]],
    parsed_by_id: dict[str, ParsedResume],
    extractor: SkillExtractor,
    dataset: Any,
    threshold: float,
    sim_cache: dict[str, list[tuple[Any, np.ndarray]]] | None = None,
    collect_errors: bool = False,
) -> dict[str, Any]:
    # Ablation stages over all expected skills
    c_exact = Counts()
    c_pm = Counts()
    c_pm_inf = Counts()
    c_full = Counts()

    # Per-result-type counts
    c_explicit_tier = Counts()
    c_inferred_tier = Counts()
    c_suggested_tier = Counts()

    # Trap exclusion tracking
    traps_total = 0
    traps_leaked = 0
    error_examples: list[dict[str, Any]] = []

    skill_ids_order = extractor._skill_ids_order
    orig_cfg = extractor.config
    extractor.config = ExtractionConfig(
        suggested_similarity_threshold=threshold,
        max_suggestions_per_line=orig_cfg.max_suggestions_per_line,
        max_line_embed_chars=orig_cfg.max_line_embed_chars,
        max_snippet_chars=orig_cfg.max_snippet_chars,
    )

    try:
        for rec in records:
            rid = rec["id"]
            parsed = parsed_by_id[rid]
            exp_explicit = set(rec["explicitExpected"])
            exp_inferred = set(rec["inferredExpected"])
            exp_suggested = set(rec["suggestedExpected"])
            exp_all = exp_explicit | exp_inferred | exp_suggested
            traps = set(rec.get("trapSkillsExcluded", []))

            # Stage 1: exact canonical names only
            pred_exact = _exact_keyword_extract(parsed, list(dataset.skills))
            c_exact.add(pred_exact, exp_all)

            # Stage 2 & 3: PhraseMatcher + Inferred (use real extractor without encoding overhead)
            cands_no_sem, _ = extractor.extract(parsed.lines, enable_semantic_suggestions=False)
            pred_explicit = {c.skillId for c in cands_no_sem if c.type == "explicit"}
            pred_inferred = {c.skillId for c in cands_no_sem if c.type == "inferred"}
            c_pm.add(pred_explicit, exp_all)
            c_pm_inf.add(pred_explicit | pred_inferred, exp_all)

            # Stage 4: Full 3-tier with threshold (using precomputed similarity rows if provided)
            pred_suggested: set[str] = set()
            if sim_cache is not None:
                from app.extraction.extractor import is_negated_or_aspirational

                known = pred_explicit | pred_inferred
                for line, scores in sim_cache[rid]:
                    if detect_section_heading(line.text) is not None:
                        continue
                    if is_negated_or_aspirational(line.text) or len(line.text) < 18:
                        continue
                    top_idx = np.argsort(scores)[::-1]
                    added = 0
                    for idx in top_idx:
                        if added >= extractor.config.max_suggestions_per_line:
                            break
                        sim = float(scores[idx])
                        if sim < threshold:
                            break
                        sid = skill_ids_order[int(idx)]
                        if sid in known:
                            continue
                        if dataset.skills_by_id[sid].ambiguous:
                            continue
                        pred_suggested.add(sid)
                        added += 1
            else:
                full_cands, _ = extractor.extract(parsed.lines, enable_semantic_suggestions=True)
                pred_suggested = {c.skillId for c in full_cands if c.type == "suggested"}

            pred_all = pred_explicit | pred_inferred | pred_suggested
            c_full.add(pred_all, exp_all)

            c_explicit_tier.add(pred_explicit, exp_explicit)
            c_inferred_tier.add(pred_inferred, exp_inferred)
            c_suggested_tier.add(pred_suggested, exp_suggested)

            traps_total += len(traps)
            leaked = pred_all & traps
            traps_leaked += len(leaked)

            if collect_errors:
                fps = sorted(pred_all - exp_all)
                fns = sorted(exp_all - pred_all)
                if fps or fns or leaked:
                    error_examples.append(
                        {
                            "id": rid,
                            "layout": rec["layout"],
                            "falsePositives": fps,
                            "falseNegatives": fns,
                            "trapsLeaked": sorted(leaked),
                            "explicitFP": sorted(pred_explicit - exp_explicit),
                            "suggestedFP": sorted(pred_suggested - exp_suggested),
                            "suggestedFN": sorted(exp_suggested - pred_suggested),
                        }
                    )
    finally:
        extractor.config = orig_cfg

    return {
        "ablation": {
            "exact_keywords": c_exact.metrics(),
            "phrasematcher_aliases": c_pm.metrics(),
            "phrasematcher_plus_inferred": c_pm_inf.metrics(),
            "full_three_tier": c_full.metrics(),
        },
        "byTier": {
            "explicit": c_explicit_tier.metrics(),
            "inferred": c_inferred_tier.metrics(),
            "suggested": c_suggested_tier.metrics(),
        },
        "trapExclusion": {
            "trapsTotal": traps_total,
            "trapsLeaked": traps_leaked,
            "exclusionRate": round(
                (traps_total - traps_leaked) / traps_total if traps_total else 1.0,
                4,
            ),
        },
        "errors": error_examples,
    }


def _evaluate_parsing(
    records: list[dict[str, Any]],
    parsed_by_id: dict[str, ParsedResume],
    failures: list[dict[str, str]],
) -> dict[str, Any]:
    section_counts = Counts()
    layout_correct = 0
    layout_total = 0

    for rec in records:
        rid = rec["id"]
        if rid not in parsed_by_id:
            continue
        parsed = parsed_by_id[rid]
        expected_secs = set(rec["expectedSections"])
        found_secs = set(parsed.sections_found)
        section_counts.add(found_secs, expected_secs)

        expected_layout_mode = (
            "single_column" if rec["layout"].startswith("single") else "two_column"
        )
        layout_total += 1
        if parsed.layout_mode == expected_layout_mode:
            layout_correct += 1

    return {
        "totalResumes": len(records),
        "parseFailures": len(failures),
        "failureRate": round(len(failures) / max(len(records), 1), 4),
        "failures": failures,
        "sectionDetection": section_counts.metrics(),
        "layoutAccuracy": round(layout_correct / max(layout_total, 1), 4),
        "layoutCorrect": layout_correct,
        "layoutTotal": layout_total,
    }


def _render_markdown(report: dict[str, Any]) -> str:
    dev_sel = report["selectedThreshold"]
    test_res = report["testResults"]
    dev_res = report["devResultsAtSelectedThreshold"]
    parsing = report["parsing"]

    lines = [
        "# Extraction Evaluation & Threshold Tuning Report",
        "",
        (
            f"> **Label Status:** `{report['labelStatus']}` — Synthetic resumes drafted by engineering; "
            "final ground-truth sign-off by the project owner is required before treating test-set "
            "numbers as reviewed benchmarks."
        ),
        "",
        f"- **Dataset version:** `{report['datasetVersion']}`",
        "- **Model:** `spacy:en_core_web_sm` + `all-MiniLM-L6-v2` (CPU)",
        (
            f"- **Corpus:** {report['corpus']['total']} synthetic PDFs "
            f"({report['corpus']['dev']} dev / {report['corpus']['test']} test)"
        ),
        f"- **Selected similarity threshold (tuned on dev only):** **`{dev_sel}`**",
        f"- **Runtime:** {report['elapsedSeconds']:.2f}s",
        "",
        "## 1. Parsing Metrics (All 36 Resumes)",
        "",
        "| Metric | Measured |",
        "| :--- | :--- |",
        f"| Parse failure rate | {parsing['failureRate']:.2%} ({parsing['parseFailures']}/{parsing['totalResumes']}) |",
        f"| Layout detection accuracy (1-col vs 2-col) | {parsing['layoutAccuracy']:.2%} ({parsing['layoutCorrect']}/{parsing['layoutTotal']}) |",
        f"| Section detection precision | {parsing['sectionDetection']['precision']:.4f} |",
        f"| Section detection recall | {parsing['sectionDetection']['recall']:.4f} |",
        f"| Section detection F1 | {parsing['sectionDetection']['f1']:.4f} |",
        "",
        "## 2. Dev-Split Similarity Threshold Sweep",
        "",
        "| Threshold | Suggested P | Suggested R | Suggested F1 | Full 3-Tier P | Full 3-Tier R | Full 3-Tier F1 |",
        "| :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for row in report["devSweep"]:
        t = row["threshold"]
        sg = row["suggested"]
        ft = row["full_three_tier"]
        marker = " *(selected)*" if t == dev_sel else ""
        lines.append(
            f"| `{t:.2f}`{marker} | {sg['precision']:.4f} | {sg['recall']:.4f} | {sg['f1']:.4f} "
            f"| {ft['precision']:.4f} | {ft['recall']:.4f} | {ft['f1']:.4f} |"
        )

    lines.extend(
        [
            "",
            "## 3. Test-Split Ablation (Evaluated Once at Selected Threshold)",
            "",
            "| Stage | Precision | Recall | F1 | TP | FP | FN |",
            "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
        ]
    )
    for stage_name in [
        "exact_keywords",
        "phrasematcher_aliases",
        "phrasematcher_plus_inferred",
        "full_three_tier",
    ]:
        m = test_res["ablation"][stage_name]
        lines.append(
            f"| `{stage_name}` | {m['precision']:.4f} | {m['recall']:.4f} | {m['f1']:.4f} "
            f"| {m['tp']} | {m['fp']} | {m['fn']} |"
        )

    lines.extend(
        [
            "",
            "## 4. Per-Tier Metrics (Test Split vs Dev Split)",
            "",
            "| Split | Result Type | Precision | Recall | F1 | TP | FP | FN |",
            "| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
        ]
    )
    for split_label, res in [("dev", dev_res), ("test", test_res)]:
        for tier in ["explicit", "inferred", "suggested"]:
            m = res["byTier"][tier]
            lines.append(
                f"| {split_label} | `{tier}` | {m['precision']:.4f} | {m['recall']:.4f} | {m['f1']:.4f} "
                f"| {m['tp']} | {m['fp']} | {m['fn']} |"
            )

    te = test_res["trapExclusion"]
    lines.extend(
        [
            "",
            "## 5. Negation, Aspiration & Ambiguous-Term Trap Exclusion (Test Split)",
            "",
            f"- **Traps tested:** {te['trapsTotal']}",
            f"- **Traps leaked as positive candidates:** {te['trapsLeaked']}",
            f"- **Exclusion rate:** {te['exclusionRate']:.2%}",
            "",
            "## 6. Real Error Examples (Test Split)",
            "",
        ]
    )
    if not test_res["errors"]:
        lines.append("No errors recorded on the test split.")
    else:
        for err in test_res["errors"][:15]:
            parts = []
            if err["falsePositives"]:
                parts.append(f"FP={err['falsePositives']}")
            if err["falseNegatives"]:
                parts.append(f"FN={err['falseNegatives']}")
            if err["trapsLeaked"]:
                parts.append(f"TRAPS_LEAKED={err['trapsLeaked']}")
            lines.append(f"- **`{err['id']}`** ({err['layout']}): " + "; ".join(parts))

    lines.extend(
        [
            "",
            "## 7. Limitations",
            "",
            (
                "- Resumes in this corpus are **synthetic** and clean text-based PDFs; real-world "
                "resumes with multi-page tables, custom icons, or inconsistent fonts will produce "
                "more parsing noise."
            ),
            (
                "- Ground-truth labels are currently **drafts awaiting human review**; adjusting "
                "labels (especially for ambiguous paraphrased lines) may shift reported F1."
            ),
            (
                "- Semantic suggestions use cosine similarity over short lines; raising the threshold "
                "improves precision at the cost of recalling loosely paraphrased competencies."
            ),
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    t0 = time.perf_counter()
    manifest = json.loads((RESUMES_DIR / "manifest.json").read_text(encoding="utf-8"))
    records: list[dict[str, Any]] = manifest["resumes"]
    dev_records = [r for r in records if r["split"] == "dev"]
    test_records = [r for r in records if r["split"] == "test"]

    dataset = load_dataset(DATA_DIR)
    extractor = SkillExtractor(dataset=dataset)

    # Parse all 36 PDFs once
    parsed_by_id: dict[str, ParsedResume] = {}
    failures: list[dict[str, str]] = []
    for rec in records:
        pdf_path = RESUMES_DIR / rec["pdfPath"]
        try:
            parsed_by_id[rec["id"]] = parse_pdf_bytes(
                pdf_path.read_bytes(), content_type="application/pdf"
            )
        except Exception as exc:  # noqa: BLE001
            failures.append({"id": rec["id"], "error": str(exc)})

    parsing_report = _evaluate_parsing(records, parsed_by_id, failures)

    # Precompute real all-MiniLM-L6-v2 similarities once for dev sweep
    dev_parsed = {r["id"]: parsed_by_id[r["id"]] for r in dev_records if r["id"] in parsed_by_id}
    dev_sim_cache = _precompute_semantic_matrix(extractor, dev_parsed)

    dev_sweep: list[dict[str, Any]] = []
    best_threshold = THRESHOLDS_TO_SWEEP[0]
    best_key = (-1.0, -1.0)
    for thr in THRESHOLDS_TO_SWEEP:
        res = _eval_split(
            dev_records,
            parsed_by_id,
            extractor,
            dataset,
            threshold=thr,
            sim_cache=dev_sim_cache,
        )
        sg = res["byTier"]["suggested"]
        ft = res["ablation"]["full_three_tier"]
        dev_sweep.append(
            {
                "threshold": thr,
                "suggested": sg,
                "full_three_tier": ft,
            }
        )
        # Select strictly on dev: maximize full 3-tier F1, tie-break by precision
        key = (ft["f1"], ft["precision"])
        if key > best_key:
            best_key = key
            best_threshold = thr

    dev_at_best = _eval_split(
        dev_records,
        parsed_by_id,
        extractor,
        dataset,
        threshold=best_threshold,
        sim_cache=dev_sim_cache,
        collect_errors=True,
    )

    # Evaluate test split ONCE at the dev-selected threshold using full extractor path
    test_parsed = {r["id"]: parsed_by_id[r["id"]] for r in test_records if r["id"] in parsed_by_id}
    test_sim_cache = _precompute_semantic_matrix(extractor, test_parsed)
    test_results = _eval_split(
        test_records,
        parsed_by_id,
        extractor,
        dataset,
        threshold=best_threshold,
        sim_cache=test_sim_cache,
        collect_errors=True,
    )

    elapsed = round(time.perf_counter() - t0, 2)
    report = {
        "datasetVersion": dataset.dataset_version,
        "labelStatus": manifest["labelStatus"],
        "corpus": {
            "total": len(records),
            "dev": len(dev_records),
            "test": len(test_records),
        },
        "selectedThreshold": best_threshold,
        "parsing": parsing_report,
        "devSweep": dev_sweep,
        "devResultsAtSelectedThreshold": dev_at_best,
        "testResults": test_results,
        "elapsedSeconds": elapsed,
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    json_path = REPORTS_DIR / "extraction_eval.json"
    md_path = REPORTS_DIR / "extraction_eval.md"
    json_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    md_path.write_text(_render_markdown(report), encoding="utf-8")

    print(f"Selected dev threshold: {best_threshold}")
    print(f"Wrote {json_path}")
    print(f"Wrote {md_path}")
    print(
        f"Test full_three_tier: {test_results['ablation']['full_three_tier']}"
    )


if __name__ == "__main__":
    main()
