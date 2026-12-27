import { useEffect, useState } from "react";
import { ErrorState, LoadingState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";

interface AdminDatasetResponse {
  datasetVersion: string;
  counts: {
    skills: number;
    roles: number;
    resources: number;
    disabledResources: number;
    projects: number;
    users: number;
  };
  resources: Array<{
    id: string;
    title: string;
    provider: string;
    url: string;
    type: string;
    cost: string;
    disabled: boolean;
    lastVerified: string;
  }>;
  users: Array<{ _id: string; name: string; email: string; role: string; active: boolean }>;
}

interface FeedbackRow {
  _id: string;
  skillId: string;
  type: string;
  action: string;
  section: string | null;
  rule: string | null;
  createdAt: string;
}

export function AdminPage() {
  const [dataset, setDataset] = useState<AdminDatasetResponse | null>(null);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [dsRes, fbRes] = await Promise.all([
        api.get<AdminDatasetResponse>("/admin/dataset"),
        api.get<{ data: FeedbackRow[] }>("/admin/feedback?limit=50"),
      ]);
      setDataset(dsRes.data);
      setFeedback(fbRes.data.data);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Admin access required or failed to load."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function toggleResource(id: string, disabled: boolean) {
    try {
      await api.patch(`/admin/resources/${id}`, { disabled });
      await loadAll();
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to update resource."));
    }
  }

  async function toggleUser(id: string, active: boolean) {
    try {
      await api.patch(`/admin/users/${id}`, { active });
      await loadAll();
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to update user."));
    }
  }

  if (loading) return <LoadingState label="Loading admin console…" />;
  if (error || !dataset) return <ErrorState message={error ?? "Unable to load admin console."} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Admin Console</h1>
        <p className="mt-1 text-sm text-slate-600">
          Dataset version <span className="font-mono font-semibold">{dataset.datasetVersion}</span>.
          Admin accounts have no access to resume content or raw snippets.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {Object.entries(dataset.counts).map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500 capitalize">{k}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900">{v}</p>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Resources (disable broken links)</h2>
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Title</th>
                <th className="px-4 py-2">Verified</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dataset.resources.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2 font-medium text-slate-900">{r.title}</td>
                  <td className="px-4 py-2 font-mono">{r.lastVerified}</td>
                  <td className="px-4 py-2">{r.disabled ? "Disabled" : "Active"}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => void toggleResource(r.id, !r.disabled)}
                      className="cursor-pointer rounded border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50"
                    >
                      {r.disabled ? "Re-enable" : "Disable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Extraction Feedback (snippet-free)
          </h2>
        </div>
        <div className="max-h-64 overflow-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Skill</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Section</th>
                <th className="px-4 py-2">Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {feedback.map((f) => (
                <tr key={f._id}>
                  <td className="px-4 py-2 font-mono">{f.skillId}</td>
                  <td className="px-4 py-2">{f.type}</td>
                  <td className="px-4 py-2">{f.action}</td>
                  <td className="px-4 py-2">{f.section ?? "—"}</td>
                  <td className="px-4 py-2 font-mono">{f.rule ?? "—"}</td>
                </tr>
              ))}
              {feedback.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No extraction feedback recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Users</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Email</th>
                <th className="px-4 py-2">Role</th>
                <th className="px-4 py-2">Active</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dataset.users.map((u) => (
                <tr key={u._id}>
                  <td className="px-4 py-2 font-medium">{u.name}</td>
                  <td className="px-4 py-2">{u.email}</td>
                  <td className="px-4 py-2">{u.role}</td>
                  <td className="px-4 py-2">{u.active ? "Yes" : "No"}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => void toggleUser(u._id, !u.active)}
                      className="cursor-pointer rounded border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50"
                    >
                      {u.active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
