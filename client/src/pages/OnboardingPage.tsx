import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { RoleCatalogItem } from "../types/api";

export function OnboardingPage() {
  const navigate = useNavigate();
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [targetRoleId, setTargetRoleId] = useState<string>("");
  const [weeklyHours, setWeeklyHours] = useState(8);
  const [interestsText, setInterestsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ data: RoleCatalogItem[] }>("/roles?limit=50")
      .then((res) => {
        setRoles(res.data.data);
        if (res.data.data.length > 0) {
          setTargetRoleId(res.data.data[0].id);
        }
      })
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load roles.")))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const interests = interestsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await api.put("/profile", {
        targetRoleId: targetRoleId || null,
        weeklyHours,
        interests,
      });
      navigate("/resume/upload");
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not save onboarding preferences."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label="Loading target roles…" />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Set up your target</h1>
        <p className="mt-1 text-sm text-slate-600">
          Choose a target role and study pace. You can change these anytime in Profile.
        </p>
      </div>

      {error && <ErrorState message={error} />}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div>
          <label htmlFor="onboard-role" className="block text-sm font-medium text-slate-800">
            Target role
          </label>
          <select
            id="onboard-role"
            value={targetRoleId}
            onChange={(e) => setTargetRoleId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="onboard-hours" className="block text-sm font-medium text-slate-800">
            Weekly study hours (estimate)
          </label>
          <input
            id="onboard-hours"
            type="number"
            min={1}
            max={80}
            value={weeklyHours}
            onChange={(e) => setWeeklyHours(Number(e.target.value))}
            className="mt-1 w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="onboard-interests" className="block text-sm font-medium text-slate-800">
            Interests (comma-separated)
          </label>
          <input
            id="onboard-interests"
            type="text"
            placeholder="e.g., apis, databases, nlp, accessibility"
            value={interestsText}
            onChange={(e) => setInterestsText(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="cursor-pointer rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Continue to Resume Upload"}
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Skip for now
          </button>
        </div>
      </form>
    </div>
  );
}
