import { clsx } from "clsx";
import React from "react";
import type { ButtonSize } from "./Button.js";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  /** What is chosen here. Shown on hover, and read aloud. */
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  size?: ButtonSize;
  variant?: "ghost" | "secondary";
  disabled?: boolean;
  className?: string;
}

export function Select({
  label,
  value,
  options,
  onChange,
  size = "sm",
  variant = "ghost",
  disabled,
  className,
}: SelectProps) {
  return (
    <span className={clsx("k-select", className)}>
      <select
        aria-label={label}
        title={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={clsx("k-btn", `k-btn-${variant}`, `k-btn-${size}`)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}
