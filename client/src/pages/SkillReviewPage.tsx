import { Check, Eye, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { EvidenceDrawer } from "../components/EvidenceDrawer";
import { ProficiencySelector } from "../components/ProficiencySelector";
import {
  EmptyState,
  ErrorState,
  ExtractionTypeBadge,
  LoadingState,
} from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { ResumeCandidate, ResumeRecord } from "../types/api";

interface LocalDecision {
  action: "accept" | "reject";
  level?: number;
}

export function SkillReviewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [decisions, setDecisions] = useState<Record<string, LocalDecision>>({});
  const [filter, setFilter] = useState<"all" | "explicit" | "inferred" | "suggested">("all");
  const [drawerCandidate, setDrawerCandidate] = useState<ResumeCandidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<{ resume: ResumeRecord }>(`/resumes/${id}`)
      .then((res) => {
        setResume(res.data.resume);
        const initial: Record<string, LocalDecision> = {};
        for (const c of res.data.resume.candidates) {
          // Default explicit to accept; inferred & suggested require deliberate confirmation
          initial[c.skillId] = {
            action: c.decision === "rejected" ? "reject" : c.type === "explicit" ? "accept" : "reject",
          };
        }
        setDecisions(initial);
      })
      .catch((err) => setError(extractApiErrorMessage(err, "Could not load parsed resume.")))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleConfirm() {
    if (!resume) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = resume.candidates.map((c) => {
        const d = decisions[c.skillId] ?? { action: "reject" as const };
        return {
          skillId: c.skillId,
          action: d.action,
          ...(d.action === "accept" && d.level !== undefined ? { level: d.level } : {}),
        };
      });
      await api.post(`/resumes/${resume._id}/confirm`, { decisions: payload });
      navigate("/skills");
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to confirm reviewed skills."));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <LoadingState label="Loading extracted skills…" />;
  if (error && !resume) return <ErrorState message={error} />;
  if (!resume) return <EmptyState title="Resume not found" description="Try uploading a PDF again." />;

  const visible =
    filter === "all" ? resume.candidates : resume.candidates.filter((c) => c.type === filter);
  const acceptedCount = Object.values(decisions).filter((d) => d.action === "accept").length;
  const rejectedCount = resume.candidates.length - acceptedCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Review Extracted Skills</h1>
          <p className="mt-1 text-sm text-slate-600">
            {resume.pageCount} page(s) · layout:{" "}
            <span className="font-mono">{resume.layoutMode}</span> · sections:{" "}
            {resume.sectionsFound.join(", ")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-slate-600">
            Accept: <strong className="text-emerald-800">{acceptedCount}</strong> · Reject:{" "}
            <strong className="text-red-700">{rejectedCount}</strong>
          </span>
          <button
            type="button"
            disabled={submitting || resume.candidates.length === 0}
            onClick={handleConfirm}
            className="cursor-pointer rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-50"
          >
            {submitting ? "Saving…" : "Confirm Reviewed Skills"}
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} />}

      <p className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-950">
        <strong>Explicit</strong> matches are pre-selected for review. <strong>Inferred</strong>{" "}
        and <strong>Suggested</strong> skills default to rejected and never count toward your score
        unless you accept them. Unrated accepted skills start at level 1 (provisional).
      </p>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter candidates by extraction type">
        {(["all", "explicit", "inferred", "suggested"] as const).map((tab) => {
          const count =
            tab === "all"
              ? resume.candidates.length
              : resume.candidates.filter((c) => c.type === tab).length;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              aria-pressed={filter === tab}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                filter === tab
                  ? "bg-blue-800 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab} ({count})
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No candidates in this category"
          description="Switch filters above or add skills manually on My Skills."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((cand) => {
            const dec = decisions[cand.skillId] ?? { action: "reject" as const };
            const isAccepted = dec.action === "accept";
            return (
              <article
                key={cand.skillId}
                className={`rounded-xl border bg-white p-4 shadow-sm transition ${
                  isAccepted ? "border-emerald-200" : "border-slate-200 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900">{cand.name}</h2>
                      <ExtractionTypeBadge type={cand.type} />
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600 capitalize">
                        {cand.section}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        mention conf: {(cand.detectionConfidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-xs text-slate-600">
                      &ldquo;{cand.evidenceSnippet}&rdquo;
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawerCandidate(cand)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Evidence
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDecisions((prev) => ({
                          ...prev,
                          [cand.skillId]: { ...dec, action: "accept" },
                        }))
                      }
                      aria-pressed={isAccepted}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        isAccepted
                          ? "bg-emerald-700 text-white"
                          : "border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Accept
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDecisions((prev) => ({
                          ...prev,
                          [cand.skillId]: { action: "reject" },
                        }))
                      }
                      aria-pressed={!isAccepted}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        !isAccepted
                          ? "bg-red-600 text-white"
                          : "border border-slate-300 bg-white text-slate-700 hover:bg-red-50"
                      }`}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </button>
                  </div>
                </div>

                {isAccepted && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
                    <label
                      htmlFor={`lvl-${cand.skillId}`}
                      className="text-xs font-medium text-slate-700"
                    >
                      Optional proficiency rating (otherwise provisional level 1):
                    </label>
                    <ProficiencySelector
                      id={`lvl-${cand.skillId}`}
                      compact
                      value={dec.level ?? 1}
                      onChange={(level) =>
                        setDecisions((prev) => ({
                          ...prev,
                          [cand.skillId]: { action: "accept", level },
                        }))
                      }
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <EvidenceDrawer candidate={drawerCandidate} onClose={() => setDrawerCandidate(null)} />
    </div>
  );
}
