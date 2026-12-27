import { FileUp, ShieldCheck } from "lucide-react";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ErrorState } from "../components/UiPrimitives";
import { api, extractApiErrorMessage } from "../lib/api";
import type { ResumeRecord } from "../types/api";

export function ResumeUploadPage() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectFile(candidate: File | null) {
    setError(null);
    if (!candidate) return;
    if (candidate.type && candidate.type !== "application/pdf") {
      setError("Only PDF files are supported for MVP upload. You can enter skills manually instead.");
      return;
    }
    if (candidate.size > 4 * 1024 * 1024) {
      setError("PDF exceeds the 4 MB maximum file size limit.");
      return;
    }
    setFile(candidate);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    selectFile(e.dataTransfer.files?.[0] ?? null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please select a PDF resume to upload.");
      return;
    }
    if (!consent) {
      setError("Please confirm consent before processing your resume.");
      return;
    }

    setUploading(true);
    setProgress(0);
    setError(null);

    const form = new FormData();
    form.append("file", file);
    form.append("consent", "true");

    try {
      const { data } = await api.post<{ resume: ResumeRecord }>("/resumes", form, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        },
      });
      navigate(`/resume/${data.resume._id}/review`);
    } catch (err) {
      setError(
        extractApiErrorMessage(
          err,
          "Could not process this PDF. Try another text-based PDF or enter skills manually.",
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Upload Resume</h1>
        <p className="mt-1 text-sm text-slate-600">
          PDF only (max 4 MB, 10 pages). Supports single- and two-column text-based layouts.
        </p>
      </div>

      {error && (
        <div className="space-y-3">
          <ErrorState message={error} />
          <p className="text-sm text-slate-700">
            Prefer not to upload?{" "}
            <Link to="/skills" className="font-medium text-blue-800 hover:underline">
              Enter your skills manually →
            </Link>
          </p>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition ${
            dragging ? "border-blue-700 bg-blue-50" : "border-slate-300 bg-slate-50"
          }`}
        >
          <FileUp className="mx-auto h-8 w-8 text-blue-800" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-slate-900">
            {file ? file.name : "Drag and drop your PDF resume here"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {file ? `${(file.size / 1024).toFixed(1)} KB selected` : "or choose a file from your device"}
          </p>
          <input
            ref={inputRef}
            id="resume-file"
            type="file"
            accept="application/pdf,.pdf"
            aria-label="Resume PDF file"
            onChange={(e) => selectFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-4 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
          >
            Browse PDF
          </button>
        </div>

        <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4">
          <div className="flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <p className="font-semibold text-slate-900">What we keep (and what we delete)</p>
              <p className="mt-1 leading-relaxed">
                Your PDF is processed strictly in memory and immediately deleted after parsing. We
                only store extracted skill candidates, short evidence snippets, and parse metadata
                (page count, detected sections). Resume text is never logged.
              </p>
            </div>
          </div>

          <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm text-slate-900">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 accent-blue-800"
            />
            <span>I consent to processing my resume PDF to extract skill candidates.</span>
          </label>
        </div>

        {uploading && (
          <div className="space-y-1.5" role="status" aria-live="polite">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-blue-800 transition-all"
                style={{ width: `${Math.max(progress, 12)}%` }}
              />
            </div>
            <p className="text-xs text-slate-600">
              {progress < 100
                ? `Uploading PDF (${progress}%)…`
                : "Parsing & extracting skills (first run may take 10–15s to warm up NLP models)…"}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={uploading || !file || !consent}
            className="cursor-pointer rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading ? "Processing…" : "Parse & Review Skills"}
          </button>
          <Link to="/skills" className="text-sm font-medium text-slate-600 hover:text-slate-900">
            Skip &amp; add skills manually
          </Link>
        </div>
      </form>
    </div>
  );
}
