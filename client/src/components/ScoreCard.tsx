import { ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { AnalysisRecord } from "../types/api";

export function ScoreCard({ analysis }: { analysis: AnalysisRecord }) {
  const [expanded, setExpanded] = useState(false);

  const bandStyles: Record<AnalysisRecord["band"], string> = {
    Foundation: "bg-red-50 text-red-800 border-red-200",
    Developing: "bg-amber-50 text-amber-800 border-amber-200",
    Approaching: "bg-blue-50 text-blue-900 border-blue-200",
    "Meets platform criteria": "bg-emerald-50 text-emerald-800 border-emerald-200",
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-800">
            {analysis.roleTitle}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-4">
            <div>
              <span className="font-mono text-4xl font-bold text-slate-900">
                {analysis.scores.matchScore.toFixed(2)}
              </span>
              <span className="ml-1 text-sm text-slate-500">/ 100 match</span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <span className="text-xs text-slate-500">Evidence score</span>
              <p className="font-mono text-sm font-semibold text-slate-900">
                {analysis.scores.evidenceScore.toFixed(3)} / 1.000
              </p>
            </div>
          </div>
        </div>

        <span
          className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
            bandStyles[analysis.band]
          }`}
        >
          Band: {analysis.band}
        </span>
      </div>

      <p className="mt-3 text-sm text-slate-700">{analysis.bandReason}</p>

      <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-700">
        <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
          Strengths: {analysis.countsByClass.strength}
        </span>
        <span className="rounded-md bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
          Weak: {analysis.countsByClass.weak}
        </span>
        <span className="rounded-md bg-red-50 px-2.5 py-1 font-medium text-red-800">
          Missing: {analysis.countsByClass.missing}
        </span>
      </div>

      <div className="mt-5 border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-blue-800 transition hover:text-blue-950"
        >
          How was this calculated?
          {expanded ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {expanded && (
          <div className="mt-3 space-y-3 rounded-xl border border-blue-100 bg-slate-50 p-4 text-xs text-slate-700">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="font-semibold text-slate-900">Match Score Formula</p>
                <p className="mt-1 font-mono text-[11px] text-slate-700">
                  100 × sum(w × coverage) / sum(w)
                </p>
                <p className="mt-1 font-mono text-slate-900">
                  100 × {analysis.scores.weightedCoverage.toFixed(4)} /{" "}
                  {analysis.scores.totalWeight} = {analysis.scores.matchScore.toFixed(2)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="font-semibold text-slate-900">Evidence Score Formula</p>
                <p className="mt-1 font-mono text-[11px] text-slate-700">
                  sum(w × coverage × e) / sum(w × coverage)
                </p>
                <p className="mt-1 font-mono text-slate-900">
                  {analysis.scores.weightedCoverage > 0
                    ? `${analysis.scores.weightedEvidence.toFixed(4)} / ${analysis.scores.weightedCoverage.toFixed(4)} = ${analysis.scores.evidenceScore.toFixed(3)}`
                    : "Denominator is 0 → 0.000"}
                </p>
              </div>
            </div>
            <p>
              Gap priority uses{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">
                w × (1 − coverage) × (1 + 0.1 × dependents)
              </code>
              . Transfer credit from related skills is shown as &ldquo;related experience&rdquo;,
              never as having the skill directly.
            </p>
            <div className="flex flex-wrap gap-2 font-mono text-[11px] text-slate-600">
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5">
                dataset: {analysis.datasetVersion}
              </span>
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5">
                model: {analysis.modelVersion}
              </span>
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5">
                scoring: {analysis.scoringVersion}
              </span>
            </div>
          </div>
        )}
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>{analysis.disclaimer}</span>
      </p>
    </section>
  );
}
