import React from "react";
import { nextThemeMode, type ThemeMode } from "../core/theme.js";
import { Button } from "./Button.js";

export interface ThemeToggleProps {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

const LABELS: Record<ThemeMode, string> = {
  system: "Theme: Auto",
  dark: "Theme: Dark",
  light: "Theme: Light",
};

export function ThemeToggle({ mode, onChange }: ThemeToggleProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => onChange(nextThemeMode(mode))}
      title="Cycle theme (Auto / Dark / Light)"
    >
      {LABELS[mode]}
    </Button>
  );
}
