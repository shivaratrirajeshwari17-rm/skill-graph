import { AlertCircle, CheckCircle2, Info, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

export function ExtractionTypeBadge({ type }: { type: "explicit" | "suggested" | "inferred" }) {
  const styles = {
    explicit: "bg-emerald-50 text-emerald-800 border-emerald-200",
    inferred: "bg-amber-50 text-amber-800 border-amber-200",
    suggested: "bg-blue-50 text-blue-800 border-blue-200",
  }[type];
  const labels = {
    explicit: "Explicit",
    inferred: "Inferred",
    suggested: "Suggested",
  }[type];
  const Icon = type === "explicit" ? CheckCircle2 : type === "inferred" ? Info : Sparkles;

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {labels}
    </span>
  );
}

export function GapClassBadge({
  gapClass,
  isTransferOnly,
}: {
  gapClass: "strength" | "weak" | "missing";
  isTransferOnly?: boolean;
}) {
  if (isTransferOnly) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        Related experience
      </span>
    );
  }
  const map = {
    strength: {
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
      label: "Strength",
      Icon: CheckCircle2,
    },
    weak: {
      cls: "bg-amber-50 text-amber-800 border-amber-200",
      label: "Weak",
      Icon: AlertCircle,
    },
    missing: {
      cls: "bg-red-50 text-red-800 border-red-200",
      label: "Missing",
      Icon: AlertCircle,
    },
  }[gapClass];
  const Icon = map.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${map.cls}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {map.label}
    </span>
  );
}

export function WeightBadge({ weight }: { weight: 1 | 2 | 3 }) {
  const map = {
    3: { cls: "bg-blue-900 text-white", label: "Core (3)" },
    2: { cls: "bg-blue-100 text-blue-900", label: "Supporting (2)" },
    1: { cls: "bg-slate-100 text-slate-700", label: "Optional (1)" },
  }[weight];
  return (
    <span className={`inline-flex whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${map.cls}`}>
      {map.label}
    </span>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-14 text-slate-600"
      role="status"
      aria-live="polite"
    >
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-blue-800" />
      <p className="mt-3 text-sm">{label}</p>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-900"
      role="alert"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-sm font-medium">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 cursor-pointer rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 transition hover:bg-red-100"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
