import React, { useId } from "react";
import type { SelectOption } from "./Select.js";

export interface SegmentedProps {
  /** What is chosen here. Read aloud. */
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
}

/** A choice between a few things that can all be seen. */
export function Segmented({ label, value, options, onChange }: SegmentedProps) {
  const name = useId();
  return (
    <span className="k-segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </span>
  );
}
