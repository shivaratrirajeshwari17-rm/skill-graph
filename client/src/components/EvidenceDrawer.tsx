import { X } from "lucide-react";
import { useEffect } from "react";
import type { ResumeCandidate } from "../types/api";
import { ExtractionTypeBadge } from "./UiPrimitives";

export function EvidenceDrawer({
  candidate,
  onClose,
}: {
  candidate: ResumeCandidate | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!candidate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [candidate, onClose]);

  if (!candidate) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-drawer-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="evidence-drawer-title" className="text-lg font-semibold text-slate-900">
              {candidate.name}
            </h2>
            <p className="text-xs text-slate-600">Extraction evidence &amp; provenance</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence drawer"
            className="cursor-pointer rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          <div className="flex items-center gap-2">
            <ExtractionTypeBadge type={candidate.type} />
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 capitalize">
              Section: {candidate.section}
            </span>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Resume snippet
            </h3>
            <blockquote className="mt-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3 font-sans text-sm text-slate-800">
              &ldquo;{candidate.evidenceSnippet}&rdquo;
            </blockquote>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div>
              <dt className="text-slate-500">Rule / method</dt>
              <dd className="mt-0.5 font-mono text-slate-900 break-all">{candidate.rule}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Mention confidence</dt>
              <dd className="mt-0.5 font-mono text-slate-900">
                {(candidate.detectionConfidence * 100).toFixed(0)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Character offsets</dt>
              <dd className="mt-0.5 font-mono text-slate-900">
                {candidate.charStart}–{candidate.charEnd}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Suggested evidence factor</dt>
              <dd className="mt-0.5 font-mono text-slate-900">
                {candidate.suggestedEvidenceFactor.toFixed(1)}
              </dd>
            </div>
            {candidate.similarity !== null && (
              <div className="col-span-2">
                <dt className="text-slate-500">Cosine similarity (all-MiniLM-L6-v2)</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {candidate.similarity.toFixed(4)}
                </dd>
              </div>
            )}
          </dl>

          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Detection confidence means &ldquo;this skill appears mentioned&rdquo;, not proof of
            proficiency or job readiness. Accepted skills start at level 1 (provisional) until you
            rate them.
          </p>
        </div>
      </aside>
    </div>
  );
}
