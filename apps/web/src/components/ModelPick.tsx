"use client";

import { MODEL_LABELS, MODELS, type ModelName } from "@/lib/models";

/** Which model to run on, with the one on this machine beside Claude's. */
export function ModelPick({
  value,
  onChange,
  disabled,
  className = "tap",
  label = "Model",
}: {
  value: ModelName;
  onChange: (m: ModelName) => void;
  disabled?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <select
      className={className}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as ModelName)}
    >
      {MODELS.map((m) => (
        <option key={m} value={m}>
          {MODEL_LABELS[m]}
        </option>
      ))}
    </select>
  );
}
