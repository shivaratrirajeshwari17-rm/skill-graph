import { useEffect, useState, type FormEvent } from "react";
import { ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { ProfileData, RoleCatalogItem } from "../types/api";

export function ProfilePage() {
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [weeklyHours, setWeeklyHours] = useState(8);
  const [targetRoleId, setTargetRoleId] = useState<string>("");
  const [interestsText, setInterestsText] = useState("");
  const [costPref, setCostPref] = useState<"any" | "free" | "paid">("free");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ profile: ProfileData }>("/profile"),
      api.get<{ data: RoleCatalogItem[] }>("/roles?limit=50"),
    ])
      .then(([pRes, rRes]) => {
        const p = pRes.data.profile;
        setWeeklyHours(p.weeklyHours ?? 8);
        setTargetRoleId(p.targetRoleId ?? "");
        setInterestsText((p.interests ?? []).join(", "));
        setCostPref(p.preferences?.cost ?? "free");
        setRoles(rRes.data.data);
      })
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load profile.")))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      await api.put("/profile", {
        weeklyHours,
        targetRoleId: targetRoleId || null,
        interests: interestsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        preferences: {
          cost: costPref,
          formats: ["documentation", "guide", "interactive", "course", "book"],
        },
      });
      setSavedMsg("Profile saved.");
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to save profile."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label="Loading profile…" />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Personal details such as name and email are excluded from all recommendation models.
        </p>
      </div>

      {error && <ErrorState message={error} />}
      {savedMsg && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">
          {savedMsg}
        </p>
      )}

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div>
          <label htmlFor="prof-role" className="block text-sm font-medium text-slate-800">
            Target role
          </label>
          <select
            id="prof-role"
            value={targetRoleId}
            onChange={(e) => setTargetRoleId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">None selected</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-hours" className="block text-sm font-medium text-slate-800">
              Weekly study hours
            </label>
            <input
              id="prof-hours"
              type="number"
              min={1}
              max={80}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="prof-cost" className="block text-sm font-medium text-slate-800">
              Resource cost preference
            </label>
            <select
              id="prof-cost"
              value={costPref}
              onChange={(e) => setCostPref(e.target.value as "any" | "free" | "paid")}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="free">Free only</option>
              <option value="any">Free or paid</option>
              <option value="paid">Paid preferred</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="prof-interests" className="block text-sm font-medium text-slate-800">
            Interests (comma-separated tags)
          </label>
          <input
            id="prof-interests"
            type="text"
            value={interestsText}
            onChange={(e) => setInterestsText(e.target.value)}
            placeholder="apis, databases, web, nlp"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="cursor-pointer rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </form>
    </div>
  );
}
