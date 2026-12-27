import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ProficiencySelector } from "../components/ProficiencySelector";
import { EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { SkillCatalogItem, UserSkillRecord } from "../types/api";

export function MySkillsPage() {
  const [userSkills, setUserSkills] = useState<UserSkillRecord[]>([]);
  const [catalog, setCatalog] = useState<SkillCatalogItem[]>([]);
  const [newSkillId, setNewSkillId] = useState("");
  const [newLevel, setNewLevel] = useState(2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [myRes, catRes] = await Promise.all([
        api.get<{ data: UserSkillRecord[] }>("/me/skills?limit=100"),
        api.get<{ data: SkillCatalogItem[] }>("/skills?limit=100"),
      ]);
      setUserSkills(myRes.data.data);
      setCatalog(catRes.data.data);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to load skills."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const skillNameById = new Map(catalog.map((s) => [s.id, s.name]));
  const ownedIds = new Set(userSkills.map((s) => s.skillId));
  const availableToAdd = catalog.filter((s) => !ownedIds.has(s.id));

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!newSkillId) return;
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.post<{ skill: UserSkillRecord }>("/me/skills", {
        skillId: newSkillId,
        level: newLevel,
        provisional: false,
      });
      setUserSkills((prev) =>
        [...prev, data.skill].sort((a, b) => a.skillId.localeCompare(b.skillId)),
      );
      setNewSkillId("");
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not add skill."));
    } finally {
      setSaving(false);
    }
  }

  async function handleLevelChange(recordId: string, level: number) {
    setError(null);
    try {
      const { data } = await api.patch<{ skill: UserSkillRecord }>(`/me/skills/${recordId}`, {
        level,
        provisional: false,
      });
      setUserSkills((prev) => prev.map((s) => (s._id === recordId ? data.skill : s)));
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not update proficiency level."));
    }
  }

  async function handleDelete(recordId: string) {
    setError(null);
    try {
      await api.delete(`/me/skills/${recordId}`);
      setUserSkills((prev) => prev.filter((s) => s._id !== recordId));
    } catch (err) {
      setError(extractApiErrorMessage(err, "Could not delete skill."));
    }
  }

  if (loading) return <LoadingState label="Loading your confirmed skills…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Skills</h1>
          <p className="mt-1 text-sm text-slate-600">
            Confirmed skills feed your gap analysis. Provisional skills default to level 1 until
            you rate them.
          </p>
        </div>
        <Link
          to="/analyses"
          className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
        >
          Run Gap Analysis →
        </Link>
      </div>

      {error && <ErrorState message={error} />}

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="min-w-[220px] flex-1">
          <label htmlFor="add-skill-select" className="block text-xs font-medium text-slate-700">
            Add skill manually
          </label>
          <select
            id="add-skill-select"
            value={newSkillId}
            onChange={(e) => setNewSkillId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Select a canonical skill…</option>
            {availableToAdd.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.category})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="add-skill-level" className="block text-xs font-medium text-slate-700">
            Proficiency
          </label>
          <div className="mt-1">
            <ProficiencySelector
              id="add-skill-level"
              compact
              value={newLevel}
              onChange={setNewLevel}
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={!newSkillId || saving}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add skill
        </button>
      </form>

      {userSkills.length === 0 ? (
        <EmptyState
          title="No confirmed skills yet"
          description="Upload a resume PDF or add skills manually above to run your first gap analysis."
          action={
            <Link
              to="/resume/upload"
              className="inline-block rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
            >
              Upload Resume PDF
            </Link>
          }
        />
      ) : (
        <div className="grid gap-3">
          {userSkills.map((sk) => {
            const maxEv =
              sk.evidence.length > 0 ? Math.max(...sk.evidence.map((e) => e.factor)) : 0.4;
            return (
              <article
                key={sk._id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      {skillNameById.get(sk.skillId) ?? sk.skillId}
                    </h2>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 capitalize">
                      {sk.source}
                    </span>
                    {sk.provisional && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                        Provisional — please rate
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    evidence factor e = {maxEv.toFixed(1)}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <label htmlFor={`rate-${sk._id}`} className="sr-only">
                    Proficiency level for {skillNameById.get(sk.skillId) ?? sk.skillId}
                  </label>
                  <ProficiencySelector
                    id={`rate-${sk._id}`}
                    compact
                    value={sk.level}
                    onChange={(lvl) => void handleLevelChange(sk._id, lvl)}
                  />
                  <button
                    type="button"
                    onClick={() => void handleDelete(sk._id)}
                    aria-label={`Remove ${skillNameById.get(sk.skillId) ?? sk.skillId}`}
                    className="cursor-pointer rounded-lg p-2 text-slate-500 transition hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
