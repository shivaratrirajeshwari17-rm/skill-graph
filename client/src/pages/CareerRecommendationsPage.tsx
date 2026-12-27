import { ArrowRight, Compass, Info } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";

interface CareerRec {
  roleId: string;
  roleTitle: string;
  fitScore: number;
  matchScore: number;
  semanticSimilarity: number;
  interestOverlap: number;
  components: { match: number; semantic: number; interest: number };
  band: string;
  topStrengths: string[];
  topGaps: string[];
}

interface CareerRecResponse {
  sufficientData: boolean;
  message: string | null;
  disclaimer: string;
  recommendations: CareerRec[];
  datasetVersion: string;
}

export function CareerRecommendationsPage() {
  const [data, setData] = useState<CareerRecResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<CareerRecResponse>("/recommendations/careers")
      .then((res) => setData(res.data))
      .catch((err) =>
        setError(extractApiErrorMessage(err, "Failed to compute career recommendations.")),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Ranking career fit…" />;
  if (error) return <ErrorState message={error} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Career Recommendations</h1>
        <p className="mt-1 text-sm text-slate-600">
          Content-based fit score combining skill match (70%), semantic profile similarity (20%),
          and interest overlap (10%).
        </p>
      </div>

      <p className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
        <span>{data.disclaimer}</span>
      </p>

      {!data.sufficientData ? (
        <EmptyState
          title="Need at least 3 confirmed skills"
          description={data.message ?? "Add or confirm more skills before ranking career fit."}
          action={
            <Link
              to="/skills"
              className="inline-block rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
            >
              Go to My Skills
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {data.recommendations.map((rec, idx) => (
            <article
              key={rec.roleId}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-900 font-mono text-xs font-bold text-white">
                      {idx + 1}
                    </span>
                    <h2 className="text-lg font-semibold text-slate-900">{rec.roleTitle}</h2>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {rec.band}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Raw match: {rec.matchScore.toFixed(1)}/100 · Semantic:{" "}
                    {(rec.semanticSimilarity * 100).toFixed(0)}% · Interest overlap:{" "}
                    {(rec.interestOverlap * 100).toFixed(0)}%
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-2xl font-bold text-blue-900">
                    {(rec.fitScore * 100).toFixed(1)}
                  </p>
                  <p className="text-xs text-slate-500">Fit score / 100</p>
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {[
                  { label: "Match (70%)", val: rec.components.match, max: 0.7, cls: "bg-blue-800" },
                  {
                    label: "Semantic (20%)",
                    val: rec.components.semantic,
                    max: 0.2,
                    cls: "bg-indigo-600",
                  },
                  {
                    label: "Interest (10%)",
                    val: rec.components.interest,
                    max: 0.1,
                    cls: "bg-amber-600",
                  },
                ].map((comp) => (
                  <div key={comp.label} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="flex justify-between text-xs text-slate-700">
                      <span>{comp.label}</span>
                      <span className="font-mono font-semibold">+{comp.val.toFixed(3)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full ${comp.cls}`}
                        style={{ width: `${Math.min(100, (comp.val / comp.max) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <p className="font-semibold text-emerald-800">Top strengths</p>
                  <p className="mt-1 text-slate-700">
                    {rec.topStrengths.length > 0 ? rec.topStrengths.join(", ") : "None meeting target yet"}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-red-700">Top priority gaps</p>
                  <p className="mt-1 text-slate-700">
                    {rec.topGaps.length > 0 ? rec.topGaps.join(", ") : "All listed requirements met"}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                <Link
                  to={`/analyses?roleId=${rec.roleId}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:underline"
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  Run Gap Analysis
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
