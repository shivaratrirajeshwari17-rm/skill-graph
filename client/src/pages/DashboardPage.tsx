import { AlertTriangle, BarChart3, FileUp, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorState, LoadingState } from "../components/UiPrimitives";
import { useAuth } from "../context/AuthContext";
import { api, extractApiErrorMessage } from "../lib/api";
import type { AnalysisRecord, ProfileData, UserSkillRecord } from "../types/api";

export function DashboardPage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [skills, setSkills] = useState<UserSkillRecord[]>([]);
  const [latestAnalysis, setLatestAnalysis] = useState<AnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ profile: ProfileData }>("/profile"),
      api.get<{ data: UserSkillRecord[] }>("/me/skills?limit=100"),
      api.get<{ data: AnalysisRecord[] }>("/analyses?limit=1"),
    ])
      .then(([pRes, sRes, aRes]) => {
        setProfile(pRes.data.profile);
        setSkills(sRes.data.data);
        setLatestAnalysis(aRes.data.data[0] ?? null);
      })
      .catch((err) => setError(extractApiErrorMessage(err, "Could not load dashboard.")))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading your workspace…" />;
  if (error) return <ErrorState message={error} />;

  const provisionalCount = skills.filter((s) => s.provisional).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Welcome back, {user?.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Target role:{" "}
          <span className="font-medium text-slate-900">
            {profile?.targetRoleId ?? "Not selected yet"}
          </span>{" "}
          · Weekly study estimate: <span className="font-mono">{profile?.weeklyHours ?? 8}h</span>
        </p>
      </div>

      {provisionalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              You have <strong>{provisionalCount}</strong> provisional skill(s) defaulted to level
              1. Rate them for an accurate gap score.
            </p>
          </div>
          <Link
            to="/skills"
            className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
          >
            Rate skills
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Confirmed skills
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">{skills.length}</p>
          <Link to="/skills" className="mt-3 inline-block text-xs font-medium text-blue-800 hover:underline">
            Manage my skills →
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Latest match score
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {latestAnalysis ? `${latestAnalysis.scores.matchScore.toFixed(1)}` : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {latestAnalysis ? `${latestAnalysis.roleTitle} · ${latestAnalysis.band}` : "Run your first analysis"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Evidence score
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {latestAnalysis ? latestAnalysis.scores.evidenceScore.toFixed(3) : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-600">0.4 self-declared → 0.9 completed project</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Link
          to="/resume/upload"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300"
        >
          <FileUp className="h-6 w-6 text-blue-800" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-blue-900">
            Upload Resume PDF
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Parse in memory and review explicit, inferred, and suggested skills.
          </p>
        </Link>

        <Link
          to="/skills"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300"
        >
          <Wrench className="h-6 w-6 text-blue-800" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-blue-900">
            My Skills &amp; Ratings
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Add skills manually, update levels 0–4, and clear provisional flags.
          </p>
        </Link>

        <Link
          to={latestAnalysis ? `/analyses/${latestAnalysis._id}` : "/analyses"}
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300"
        >
          <BarChart3 className="h-6 w-6 text-blue-800" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-blue-900">
            Gap Analysis
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Run reproducible scoring against your target role and inspect priorities.
          </p>
        </Link>
      </div>
    </div>
  );
}
