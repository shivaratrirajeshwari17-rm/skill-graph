import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ErrorState, LoadingState, WeightBadge } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { RoleCatalogItem } from "../types/api";

export function RoleExplorerPage() {
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ data: RoleCatalogItem[] }>("/roles?limit=50")
      .then((res) => setRoles(res.data.data))
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load roles.")))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading role catalog…" />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Role Explorer</h1>
        <p className="mt-1 text-sm text-slate-600">
          Inspect required skill levels, weights, and rationales for each target role.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {roles.map((role) => {
          const coreCount =
            role.skills.filter((s) => s.weight === 3).length +
            role.anyOfGroups.filter((g) => g.weight === 3).length;
          return (
            <article
              key={role.id}
              className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-lg font-semibold text-slate-900">{role.title}</h2>
              <p className="mt-2 flex-1 text-sm text-slate-600">{role.description}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {role.interestTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
                <span>
                  {role.skills.length + role.anyOfGroups.length} requirements · {coreCount} core
                </span>
                <Link
                  to={`/roles/${role.id}`}
                  className="inline-flex items-center gap-1 font-semibold text-blue-800 hover:underline"
                >
                  Details
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function RoleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [role, setRole] = useState<RoleCatalogItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<{ role: RoleCatalogItem }>(`/roles/${id}`)
      .then((res) => setRole(res.data.role))
      .catch((err) => setError(extractApiErrorMessage(err, "Failed to load role.")))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState label="Loading role details…" />;
  if (error || !role) return <ErrorState message={error ?? "Role not found."} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/roles" className="text-xs font-medium text-blue-800 hover:underline">
            ← Back to Role Explorer
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">{role.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">{role.description}</p>
        </div>
        <Link
          to={`/analyses?roleId=${role.id}`}
          className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
        >
          Analyze my gap
        </Link>
      </div>

      {role.anyOfGroups.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            &ldquo;Any One Of&rdquo; Requirement Groups
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {role.anyOfGroups.map((group) => (
              <div key={group.id} className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{group.label}</h3>
                  <WeightBadge weight={group.weight} />
                </div>
                <p className="mt-1 text-xs text-slate-600">{group.rationale}</p>
                <p className="mt-2 font-mono text-xs text-slate-800">
                  Required level: {group.requiredLevel}/4 · Options:{" "}
                  {group.options.map((o) => o.skillId).join(" | ")}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Required Skills</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-5 py-3">Skill</th>
                <th className="px-4 py-3">Weight</th>
                <th className="px-4 py-3">Required Level</th>
                <th className="px-4 py-3">Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {role.skills.map((s) => (
                <tr key={s.skillId}>
                  <td className="px-5 py-3 font-medium text-slate-900">{s.skillId}</td>
                  <td className="px-4 py-3">
                    <WeightBadge weight={s.weight} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{s.requiredLevel} / 4</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{s.rationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
