import React from "react";
import type { ThemeMode } from "../core/theme.js";
import { Select, type SelectProps } from "./Select.js";

export interface ThemeToggleProps extends Pick<SelectProps, "size" | "variant"> {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

const OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ThemeToggle({ mode, onChange, ...look }: ThemeToggleProps) {
  return (
    <Select
      {...look}
      label="Theme"
      value={mode}
      options={OPTIONS}
      onChange={(value) => onChange(value as ThemeMode)}
    />
  );
}
