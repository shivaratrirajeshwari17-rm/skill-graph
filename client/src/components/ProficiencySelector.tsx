import { PROFICIENCY_LEVELS } from "../types/api";

export function ProficiencySelector({
  id,
  value,
  onChange,
  compact = false,
}: {
  id: string;
  value: number;
  onChange: (nextLevel: number) => void;
  compact?: boolean;
}) {
  const current = PROFICIENCY_LEVELS.find((l) => l.level === value) ?? PROFICIENCY_LEVELS[0];
  return (
    <div className="flex flex-col gap-1">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`cursor-pointer rounded-lg border border-slate-300 bg-white text-sm text-slate-900 transition hover:border-blue-700 ${
          compact ? "px-2.5 py-1.5" : "px-3 py-2"
        }`}
      >
        {PROFICIENCY_LEVELS.map((opt) => (
          <option key={opt.level} value={opt.level}>
            {opt.level} — {opt.label}
          </option>
        ))}
      </select>
      {!compact && <p className="text-xs text-slate-600">{current.description}</p>}
    </div>
  );
}
