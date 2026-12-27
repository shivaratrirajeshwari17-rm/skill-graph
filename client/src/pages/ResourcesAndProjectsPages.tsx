import { BookOpen, ExternalLink, FolderGit2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";

interface ResourceItem {
  id: string;
  title: string;
  provider: string;
  url: string;
  type: string;
  cost: string;
  fromLevel: number;
  toLevel: number;
  estimatedHours: number;
  lastVerified: string;
  score: number;
  whyChosen: string;
}

interface ResourceGroup {
  skillId: string;
  skillName: string;
  resources: ResourceItem[];
  message: string | null;
}

interface ProjectItem {
  id: string;
  title: string;
  brief: string;
  difficulty: string;
  estimatedHours: number;
  prerequisites: string[];
  gapLabelsAddressed: string[];
  priorityCovered: number;
  priorityPerHour: number;
  deliverables: string[];
  acceptanceChecklist: string[];
}

export function ResourcesPage() {
  const { id } = useParams<{ id: string }>();
  const [groups, setGroups] = useState<ResourceGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        let targetId = id;
        if (!targetId) {
          const list = await api.get<{ data: Array<{ _id: string }> }>("/analyses?limit=1");
          targetId = list.data.data[0]?._id;
        }
        if (!targetId) {
          setGroups([]);
          return;
        }
        const res = await api.get<{ groups: ResourceGroup[] }>(`/analyses/${targetId}/resources`);
        setGroups(res.data.groups);
      } catch (err) {
        setError(extractApiErrorMessage(err, "Failed to load resource recommendations."));
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id]);

  if (loading) return <LoadingState label="Ranking verified resources…" />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Recommended Resources</h1>
        <p className="mt-1 text-sm text-slate-600">
          Up to 3 varied verified resources per gap, ranked by level fit (0.4), semantic match
          (0.3), preferences (0.2), and verification recency (0.1).
        </p>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          title="Run an analysis first"
          description="Generate a gap analysis so SkillGraph can recommend resources matched to your exact level range."
          action={
            <Link
              to="/analyses"
              className="inline-block rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
            >
              Go to Gap Analysis
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section
              key={group.skillId}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <BookOpen className="h-4 w-4 text-blue-800" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">{group.skillName}</h2>
              </div>
              {group.resources.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  {group.message ?? "No matching verified resources found."}
                </p>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  {group.resources.map((r) => (
                    <article
                      key={r.id}
                      className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                        <span className="rounded bg-blue-100 px-2 py-0.5 text-blue-900 capitalize">
                          {r.type}
                        </span>
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-emerald-900 capitalize">
                          {r.cost}
                        </span>
                        <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-slate-700">
                          L{r.fromLevel}→L{r.toLevel}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-slate-900">{r.title}</h3>
                      <p className="text-xs text-slate-600">
                        {r.provider} · ~{r.estimatedHours}h est.
                      </p>
                      <p className="mt-2 flex-1 text-xs text-slate-500">Why chosen: {r.whyChosen}</p>
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:underline"
                      >
                        Open resource
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </article>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectsPage() {
  const { id } = useParams<{ id: string }>();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [blocked, setBlocked] = useState(0);
  const [disclaimer, setDisclaimer] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        let targetId = id;
        if (!targetId) {
          const list = await api.get<{ data: Array<{ _id: string }> }>("/analyses?limit=1");
          targetId = list.data.data[0]?._id;
        }
        if (!targetId) {
          setProjects([]);
          return;
        }
        const res = await api.get<{
          projects: ProjectItem[];
          blockedByPrerequisitesCount: number;
          disclaimer: string;
        }>(`/analyses/${targetId}/projects`);
        setProjects(res.data.projects);
        setBlocked(res.data.blockedByPrerequisitesCount);
        setDisclaimer(res.data.disclaimer);
      } catch (err) {
        setError(extractApiErrorMessage(err, "Failed to load project recommendations."));
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id]);

  if (loading) return <LoadingState label="Selecting highest-impact projects…" />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Practice Projects</h1>
        <p className="mt-1 text-sm text-slate-600">
          Selected via greedy weighted set cover — maximizing gap priority covered per estimated
          hour among projects whose prerequisites you meet.
        </p>
      </div>

      {disclaimer && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          {disclaimer}
          {blocked > 0 && ` (${blocked} project(s) currently hidden until prerequisites are added.)`}
        </p>
      )}

      {projects.length === 0 ? (
        <EmptyState
          title="No unlocked projects match remaining gaps"
          description="Run a gap analysis or add prerequisite skills in My Skills to unlock matching portfolio projects."
          action={
            <Link
              to="/analyses"
              className="inline-block rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
            >
              Go to Gap Analysis
            </Link>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {projects.map((p) => (
            <article
              key={p.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderGit2 className="h-5 w-5 text-blue-800" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-900">{p.title}</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 capitalize">
                  {p.difficulty}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-600">{p.brief}</p>
              <p className="mt-3 font-mono text-xs text-blue-900">
                ~{p.estimatedHours}h est. · priority covered: {p.priorityCovered.toFixed(2)} (
                {p.priorityPerHour.toFixed(2)} / hr)
              </p>

              <div className="mt-3">
                <p className="text-xs font-semibold text-slate-700">Gaps addressed</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {p.gapLabelsAddressed.map((lbl) => (
                    <span
                      key={lbl}
                      className="rounded bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-900"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <p className="text-xs font-semibold text-slate-700">Acceptance checklist</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-600">
                  {p.acceptanceChecklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
