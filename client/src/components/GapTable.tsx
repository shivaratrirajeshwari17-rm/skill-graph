import { useMemo, useState } from "react";
import type { GapItemResult } from "../types/api";
import { GapClassBadge, WeightBadge } from "./UiPrimitives";

export function GapTable({ items }: { items: GapItemResult[] }) {
  const [filter, setFilter] = useState<"all" | "missing" | "weak" | "strength">("all");

  const filtered = useMemo(() => {
    const base = filter === "all" ? items : items.filter((item) => item.gapClass === filter);
    return [...base].sort((a, b) => b.priority - a.priority || b.weight - a.weight);
  }, [items, filter]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <h2 className="text-base font-semibold text-slate-900">Skill Gap Breakdown</h2>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter skills by status">
          {(["all", "missing", "weak", "strength"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                filter === key
                  ? "bg-blue-800 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <th className="px-5 py-3">Skill / Group</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Weight</th>
              <th className="px-4 py-3">Level</th>
              <th className="px-4 py-3">Coverage</th>
              <th className="px-4 py-3">Evidence</th>
              <th className="px-4 py-3 text-right">Priority</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((item) => {
              const isTransferOnly = item.coverageSource === "transfer";
              return (
                <tr key={item.id} className="transition hover:bg-slate-50/80">
                  <td className="px-5 py-3.5 align-top">
                    <p className="font-medium text-slate-900">{item.label}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{item.rationale}</p>
                    {isTransferOnly && item.transferFromSkillId && (
                      <p className="mt-1 text-xs font-medium text-indigo-700">
                        {item.displayLabel} (transfer factor {item.transferValue})
                      </p>
                    )}
                    {item.isGroup && item.groupOptions.length > 0 && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        Any one of: {item.groupOptions.join(", ")}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <GapClassBadge gapClass={item.gapClass} isTransferOnly={isTransferOnly} />
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <WeightBadge weight={item.weight} />
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-800">
                    {item.userLevel} / {item.requiredLevel}
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-800">
                    {(item.coverage * 100).toFixed(0)}%
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-800">
                    {item.evidenceFactor.toFixed(2)}
                  </td>
                  <td className="px-4 py-3.5 text-right align-top font-mono text-xs font-semibold text-slate-900">
                    {item.priority > 0 ? item.priority.toFixed(2) : "—"}
                    {item.dependentsCount > 0 && (
                      <span className="block text-[11px] font-normal text-slate-500">
                        unlocks {item.dependentsCount}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-500">
                  No skills match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
