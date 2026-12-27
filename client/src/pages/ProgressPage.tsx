import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";

interface ProgressSummary {
  scoreTimeline: Array<{
    analysisId: string;
    date: string;
    roleTitle: string;
    matchScore: number;
    evidenceScore: number;
    band: string;
    datasetVersion: string;
    scoringVersion: string;
    versionChanged: boolean;
  }>;
  categoryRadar: Array<{ category: string; requiredAvg: number; currentAvg: number }>;
  gapCounts: { strength: number; weak: number; missing: number };
  evidenceDistribution: Array<{ label: string; count: number }>;
  roadmapProgress: {
    hasActiveRoadmap: boolean;
    totalItems: number;
    completedItems: number;
    completionPct: number;
    totalEstimatedHours: number;
    completedEstimatedHours: number;
    note: string;
  };
  confirmedSkillCount: number;
  provisionalSkillCount: number;
}

export function ProgressPage() {
  const [summary, setSummary] = useState<ProgressSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ProgressSummary>("/progress/summary")
      .then((res) => setSummary(res.data))
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load progress analytics.")))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading analytics…" />;
  if (error || !summary) return <ErrorState message={error ?? "Unable to load summary."} />;

  const gapChartData = [
    { name: "Strength", count: summary.gapCounts.strength },
    { name: "Weak", count: summary.gapCounts.weak },
    { name: "Missing", count: summary.gapCounts.missing },
  ];

  const versionChanges = summary.scoreTimeline.filter((s) => s.versionChanged);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Progress &amp; Analytics</h1>
        <p className="mt-1 text-sm text-slate-600">{summary.roadmapProgress.note}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Confirmed skills</p>
          <p className="mt-1 font-mono text-2xl font-bold">{summary.confirmedSkillCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Provisional (unrated)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700">
            {summary.provisionalSkillCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Roadmap completion (separate)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-blue-900">
            {summary.roadmapProgress.completionPct}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Est. hours completed</p>
          <p className="mt-1 font-mono text-2xl font-bold">
            {summary.roadmapProgress.completedEstimatedHours} /{" "}
            {summary.roadmapProgress.totalEstimatedHours}h
          </p>
        </div>
      </div>

      {versionChanges.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Note: {versionChanges.length} snapshot(s) reflect a dataset or scoring version change —
          score deltas there may come from taxonomy updates rather than user progress.
        </p>
      )}

      {summary.scoreTimeline.length === 0 ? (
        <EmptyState
          title="No analytics snapshots yet"
          description="Run at least one gap analysis to populate score history, category radar, and gap charts."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <figcaption className="text-sm font-semibold text-slate-900">
              Match Score Over Time
            </figcaption>
            <div className="mt-3 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={summary.scoreTimeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => new Date(v).toLocaleDateString()}
                    fontSize={11}
                  />
                  <YAxis domain={[0, 100]} fontSize={11} />
                  <Tooltip />
                  <Line type="monotone" dataKey="matchScore" stroke="#1e40af" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="sr-only">
              Line chart listing {summary.scoreTimeline.length} saved match scores ranging from{" "}
              {Math.min(...summary.scoreTimeline.map((s) => s.matchScore))} to{" "}
              {Math.max(...summary.scoreTimeline.map((s) => s.matchScore))}.
            </p>
          </figure>

          <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <figcaption className="text-sm font-semibold text-slate-900">
              Required vs Current Level by Category
            </figcaption>
            <div className="mt-3 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={summary.categoryRadar}>
                  <PolarGrid stroke="#cbd5e1" />
                  <PolarAngleAxis dataKey="category" fontSize={11} />
                  <PolarRadiusAxis domain={[0, 4]} fontSize={10} />
                  <Radar
                    name="Required"
                    dataKey="requiredAvg"
                    stroke="#1e40af"
                    fill="#3b82f6"
                    fillOpacity={0.2}
                  />
                  <Radar
                    name="Current"
                    dataKey="currentAvg"
                    stroke="#059669"
                    fill="#10b981"
                    fillOpacity={0.35}
                  />
                  <Legend />
                  <Tooltip />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <p className="sr-only">
              Radar chart comparing average required level against current user level across{" "}
              {summary.categoryRadar.length} categories.
            </p>
          </figure>

          <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <figcaption className="text-sm font-semibold text-slate-900">
              Gap Counts by Class
            </figcaption>
            <div className="mt-3 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={gapChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#1e40af" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="sr-only">
              Strength: {summary.gapCounts.strength}, Weak: {summary.gapCounts.weak}, Missing:{" "}
              {summary.gapCounts.missing}.
            </p>
          </figure>

          <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <figcaption className="text-sm font-semibold text-slate-900">
              Evidence Factor Distribution
            </figcaption>
            <div className="mt-3 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.evidenceDistribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" fontSize={10} />
                  <YAxis allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#d97706" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="sr-only">
              Distribution of confirmed skills across self-declared, resume skills,
              experience/project, and platform project evidence factors.
            </p>
          </figure>
        </div>
      )}
    </div>
  );
}
