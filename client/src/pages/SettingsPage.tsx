import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorState } from "../components/UiPrimitives";
import { useAuth } from "../context/AuthContext";
import { api, extractApiErrorMessage } from "../lib/api";

export function SettingsPage() {
  const { clearLocalSession } = useAuth();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleExport() {
    setError(null);
    try {
      const { data } = await api.get("/account/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "skillgraph-export.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to export data."));
    }
  }

  async function handleDelete() {
    if (confirmDelete !== "DELETE") return;
    setBusy(true);
    setError(null);
    try {
      await api.delete("/account");
      clearLocalSession();
      navigate("/");
    } catch (err) {
      setError(extractApiErrorMessage(err, "Failed to delete account."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings &amp; Privacy</h1>
        <p className="mt-1 text-sm text-slate-600">
          Export a complete JSON copy of your stored data or permanently delete your account.
        </p>
      </div>

      {error && <ErrorState message={error} />}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Export your data</h2>
        <p className="mt-1 text-sm text-slate-600">
          Downloads your profile, confirmed skills, parsed resume metadata, analyses, roadmaps, and
          progress history. Raw PDFs are never stored.
        </p>
        <button
          type="button"
          onClick={handleExport}
          className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Download JSON export
        </button>
      </section>

      <section className="rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-red-800">Delete account</h2>
        <p className="mt-1 text-sm text-slate-600">
          Permanently removes your user record, profile, skills, resume records, analyses, tokens,
          and progress events. This cannot be undone.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="delete-confirm" className="block text-xs font-medium text-slate-700">
              Type DELETE to confirm
            </label>
            <input
              id="delete-confirm"
              type="text"
              value={confirmDelete}
              onChange={(e) => setConfirmDelete(e.target.value)}
              className="mt-1 rounded-lg border border-red-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            disabled={confirmDelete !== "DELETE" || busy}
            onClick={handleDelete}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        </div>
      </section>
    </div>
  );
}
