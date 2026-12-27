import { AlertCircle, CheckCircle2, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";

interface RoadmapResource {
  id: string;
  title: string;
  provider: string;
  url: string;
  type: string;
  estimatedHours: number;
}

interface RoadmapItem {
  itemId: string;
  skillId: string;
  skillName: string;
  currentLevel: number;
  targetLevel: number;
  priority: number;
  isPrerequisiteOnly: boolean;
  estimatedHours: number;
  partIndex: number;
  totalParts: number;
  practiceTask: string;
  checklist: string[];
  resources: RoadmapResource[];
  completed: boolean;
  checkedChecklist?: number[];
  repositoryUrl?: string | null;
}

interface RoadmapRecord {
  _id: string;
  roleId: string;
  weeklyHours: number;
  milestones: Array<{ week: number; totalEstimatedHours: number; items: RoadmapItem[] }>;
  history: unknown[];
}

export function RoadmapPage() {
  const [roadmap, setRoadmap] = useState<RoadmapRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [reassessBanner, setReassessBanner] = useState<string | null>(null);
  const [repoDrafts, setRepoDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ roadmap: RoadmapRecord | null }>("/roadmaps/active")
      .then((res) => setRoadmap(res.data.roadmap))
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load roadmap.")))
      .finally(() => setLoading(false));
  }, []);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    setReassessBanner(null);
    try {
      const { data } = await api.post<{ roadmap: RoadmapRecord }>("/roadmaps", {});
      setRoadmap(data.roadmap);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not generate roadmap. Run a gap analysis first."));
    } finally {
      setGenerating(false);
    }
  }

  async function updateItem(
    itemId: string,
    patch: { completed?: boolean; checkedChecklist?: number[]; repositoryUrl?: string | null },
  ) {
    if (!roadmap) return;
    setError(null);
    try {
      const { data } = await api.patch<{
        roadmap: RoadmapRecord;
        reassessPrompt: boolean;
        reassessMessage: string | null;
      }>(`/roadmaps/${roadmap._id}/items/${itemId}`, patch);
      setRoadmap(data.roadmap);
      if (data.reassessPrompt && data.reassessMessage) {
        setReassessBanner(data.reassessMessage);
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not update roadmap item."));
    }
  }

  if (loading) return <LoadingState label="Loading learning roadmap…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Learning Roadmap</h1>
          <p className="mt-1 text-sm text-slate-600">
            Topologically ordered so prerequisites always come first. All durations are estimates.
          </p>
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={handleGenerate}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {generating ? "Generating…" : roadmap ? "Regenerate Unfinished" : "Generate Roadmap"}
        </button>
      </div>

      {error && <ErrorState message={error} />}

      {reassessBanner && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>{reassessBanner}</p>
          </div>
          <Link
            to="/skills"
            className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
          >
            Reassess in My Skills
          </Link>
        </div>
      )}

      {!roadmap ? (
        <EmptyState
          title="No active roadmap yet"
          description="Run a gap analysis for your target role, then click Generate Roadmap to pack prerequisites and gaps into weekly milestones."
          action={
            <Link
              to="/analyses"
              className="inline-block rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Go to Gap Analysis
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          <p className="text-xs text-slate-600">
            Role: <span className="font-mono font-semibold">{roadmap.roleId}</span> · Weekly pace
            estimate: <span className="font-mono">{roadmap.weeklyHours}h/week</span> · Previous
            snapshots in history: <span className="font-mono">{roadmap.history?.length ?? 0}</span>
          </p>

          {roadmap.milestones.map((ms) => (
            <section
              key={ms.week}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">Week {ms.week}</h2>
                <span className="font-mono text-xs text-slate-600">
                  ~{ms.totalEstimatedHours.toFixed(1)} hrs (estimate)
                </span>
              </div>

              <div className="mt-4 space-y-4">
                {ms.items.map((item) => {
                  const checked = item.checkedChecklist ?? [];
                  return (
                    <article
                      key={item.itemId}
                      className={`rounded-xl border p-4 ${
                        item.completed ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">
                              {item.skillName}
                              {item.totalParts > 1 && (
                                <span className="ml-1.5 font-mono text-xs font-normal text-slate-500">
                                  (Part {item.partIndex}/{item.totalParts})
                                </span>
                              )}
                            </h3>
                            <span className="font-mono text-xs text-slate-600">
                              L{item.currentLevel} → L{item.targetLevel}
                            </span>
                            {item.isPrerequisiteOnly && (
                              <span className="rounded bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-900">
                                Prerequisite
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{item.practiceTask}</p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-xs text-slate-500">
                            ~{item.estimatedHours}h
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void updateItem(item.itemId, { completed: !item.completed })
                            }
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                              item.completed
                                ? "bg-emerald-700 text-white"
                                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.completed ? "Completed" : "Mark complete"}
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-4 sm:grid-cols-2">
                        <div>
                          <p className="text-xs font-semibold text-slate-700">Checklist</p>
                          <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                            {item.checklist.map((step, idx) => {
                              const isDone = checked.includes(idx);
                              return (
                                <li key={step}>
                                  <label className="flex cursor-pointer items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={isDone}
                                      onChange={() => {
                                        const next = isDone
                                          ? checked.filter((i) => i !== idx)
                                          : [...checked, idx];
                                        void updateItem(item.itemId, { checkedChecklist: next });
                                      }}
                                      className="h-3.5 w-3.5 accent-blue-800"
                                    />
                                    <span className={isDone ? "line-through text-slate-400" : ""}>
                                      {step}
                                    </span>
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        </div>

                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700">Verified resources</p>
                          {item.resources.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No verified resource matched this level range.
                            </p>
                          ) : (
                            <ul className="space-y-1 text-xs">
                              {item.resources.map((r) => (
                                <li key={r.id}>
                                  <a
                                    href={r.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-blue-800 hover:underline"
                                  >
                                    {r.title}
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                  <span className="ml-1 text-slate-500">
                                    ({r.type}, ~{r.estimatedHours}h)
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="flex gap-1.5 pt-1">
                            <input
                              type="url"
                              placeholder="https://github.com/you/project"
                              value={repoDrafts[item.itemId] ?? item.repositoryUrl ?? ""}
                              onChange={(e) =>
                                setRepoDrafts((prev) => ({
                                  ...prev,
                                  [item.itemId]: e.target.value,
                                }))
                              }
                              aria-label={`Repository link for ${item.skillName}`}
                              className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = (repoDrafts[item.itemId] ?? "").trim();
                                if (val) {
                                  void updateItem(item.itemId, { repositoryUrl: val });
                                }
                              }}
                              className="cursor-pointer rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Save URL
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
