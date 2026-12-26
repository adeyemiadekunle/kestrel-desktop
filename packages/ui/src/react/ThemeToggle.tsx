import React from "react";
import type { ThemeMode } from "../core/theme.js";
import { Select } from "./Select.js";

export interface ThemeToggleProps {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

const OPTIONS = [
  { value: "system", label: "Same as system" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ThemeToggle({ mode, onChange }: ThemeToggleProps) {
  return (
    <Select
      label="Theme"
      value={mode}
      options={OPTIONS}
      onChange={(value) => onChange(value as ThemeMode)}
    />
  );
}
