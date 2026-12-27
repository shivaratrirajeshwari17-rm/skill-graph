import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GapTable } from "../components/GapTable";
import { ScoreCard } from "../components/ScoreCard";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { AnalysisRecord, RoleCatalogItem } from "../types/api";

export function AnalysesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState(searchParams.get("roleId") ?? "");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ data: RoleCatalogItem[] }>("/roles?limit=50"),
      api.get<{ data: AnalysisRecord[] }>("/analyses?limit=25"),
    ])
      .then(([rRes, aRes]) => {
        setRoles(rRes.data.data);
        setAnalyses(aRes.data.data);
        if (!selectedRoleId && rRes.data.data.length > 0) {
          setSelectedRoleId(rRes.data.data[0].id);
        }
      })
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load analyses.")))
      .finally(() => setLoading(false));
  }, [selectedRoleId]);

  async function handleRun() {
    if (!selectedRoleId) return;
    setRunning(true);
    setError(null);
    try {
      const { data } = await api.post<{ analysis: AnalysisRecord }>("/analyses", {
        roleId: selectedRoleId,
      });
      navigate(`/analyses/${data.analysis._id}`);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not run analysis."));
    } finally {
      setRunning(false);
    }
  }

  if (loading) return <LoadingState label="Loading analyses…" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Gap Analysis</h1>
        <p className="mt-1 text-sm text-slate-600">
          Run a reproducible analysis comparing your confirmed skills against any role.
        </p>
      </div>

      {error && <ErrorState message={error} />}

      <section className="flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="analysis-role" className="block text-xs font-medium text-slate-700">
            Target role
          </label>
          <select
            id="analysis-role"
            value={selectedRoleId}
            onChange={(e) => setSelectedRoleId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          disabled={running || !selectedRoleId}
          onClick={handleRun}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-50"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          {running ? "Analyzing…" : "Run Analysis"}
        </button>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Saved Snapshots</h2>
        {analyses.length === 0 ? (
          <EmptyState
            title="No analyses yet"
            description="Choose a role above and click Run Analysis to generate your first scored breakdown."
          />
        ) : (
          <div className="grid gap-3">
            {analyses.map((a) => (
              <Link
                key={a._id}
                to={`/analyses/${a._id}`}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm transition hover:border-blue-300"
              >
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{a.roleTitle}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {new Date(a.createdAt).toLocaleString()} · dataset {a.datasetVersion} · scoring{" "}
                    {a.scoringVersion}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold text-slate-900">
                      {a.scores.matchScore.toFixed(1)}
                    </p>
                    <p className="text-xs text-slate-600">{a.band}</p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function AnalysisDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<{ analysis: AnalysisRecord }>(`/analyses/${id}`)
      .then((res) => setAnalysis(res.data.analysis))
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load analysis.")))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState label="Loading gap analysis…" />;
  if (error || !analysis) return <ErrorState message={error ?? "Analysis not found."} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/analyses" className="text-xs font-medium text-blue-800 hover:underline">
          ← Back to all analyses
        </Link>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <Link
            to={`/analyses/${analysis._id}/resources`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50"
          >
            View resources
          </Link>
          <Link
            to={`/analyses/${analysis._id}/projects`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50"
          >
            View projects
          </Link>
          <Link
            to="/roadmap"
            className="rounded-lg bg-blue-800 px-3 py-1.5 font-semibold text-white hover:bg-blue-900"
          >
            Open Roadmap
          </Link>
        </div>
      </div>

      <ScoreCard analysis={analysis} />
      <GapTable items={analysis.items} />
    </div>
  );
}
