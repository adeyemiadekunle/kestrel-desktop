import { KESTREL_PALETTE, type ThemeMode } from "@kestrel-code/ui/core";
import React, { useId } from "react";

const THEMES: Array<{ mode: ThemeMode; label: string }> = [
  { mode: "system", label: "System" },
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
];

/** The theme, chosen by what the window looks like in it. */
export function ThemeChoice({ mode, onChange }: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-4 pt-1">
      {THEMES.map((theme) => (
        <label key={theme.mode} className="theme-choice">
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={theme.mode === mode}
            onChange={() => onChange(theme.mode)}
          />
          <span className="theme-picture">
            {theme.mode !== "dark" && <Picture of="light" />}
            {theme.mode !== "light" && <Picture of="dark" isHalf={theme.mode === "system"} />}
          </span>
          {theme.label}
        </label>
      ))}
    </div>
  );
}

/** A window of Kestrel: the sessions, a prompt, what was answered, and the box for the next one. */
function Picture({ of, isHalf }: { of: "light" | "dark"; isHalf?: boolean }) {
  const { sky, surface, muted, border, accent } = KESTREL_PALETTE[of];
  return (
    <svg
      viewBox="0 0 144 90"
      aria-hidden="true"
      style={isHalf ? { clipPath: "polygon(100% 0, 100% 100%, 0 100%)" } : undefined}
    >
      <rect width="144" height="90" fill={surface} />
      <rect width="40" height="90" fill={sky} />
      <path d="M40.5 0v90" stroke={border} />
      <path d="M8 9l7 3-2 3zM22 9l-7 3 2 3zM13 12h4l-2 7z" fill={accent} />
      <g fill={muted} opacity="0.5">
        <rect x="8" y="29" width="24" height="3" rx="1.5" />
        <rect x="8" y="38" width="18" height="3" rx="1.5" />
        <rect x="8" y="47" width="22" height="3" rx="1.5" />
        <rect x="52" y="35" width="66" height="3" rx="1.5" />
        <rect x="52" y="43" width="54" height="3" rx="1.5" />
        <rect x="52" y="51" width="60" height="3" rx="1.5" />
      </g>
      <rect x="92" y="13" width="40" height="13" rx="5" fill={border} />
      <rect x="51.5" y="65.5" width="81" height="15" rx="5" fill="none" stroke={border} />
      <rect x="122" y="69" width="7" height="8" rx="2.5" fill={accent} />
    </svg>
  );
}
