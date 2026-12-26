/** The main colours of `tokens.css`, for what cannot read CSS, such as a canvas. */
export const KESTREL_PALETTE = {
  light: {
    sky: "#d3e1eb",
    bg: "#f3f7fa",
    surface: "#ffffff",
    ink: "#17232e",
    muted: "#465968",
    border: "#d2dde6",
    accent: "#a3441a",
    slate: "#2c5a7d",
    signal: "#e5a50a",
    good: "#2b6a33",
    warn: "#875a00",
    bad: "#b3261e",
  },
  dark: {
    sky: "#0e1820",
    bg: "#121d26",
    surface: "#16222c",
    ink: "#0b1319",
    muted: "#a9bac6",
    border: "#2b3d4b",
    accent: "#f0996a",
    slate: "#92bfde",
    signal: "#f2bf4b",
    good: "#8fca86",
    warn: "#eabf66",
    bad: "#f59a8c",
  },
} as const;

/**
 * Compact Kestrel bird SVG markup for vanilla DOM / browser demo (`examples/wasm-vite`).
 * Pass `working: true` to animate wing beats using `components.css`.
 */
export function kestrelBirdSvg(options: { size?: number; working?: boolean } = {}): string {
  const size = options.size ?? 18;
  const cls = options.working ? "k-bird k-bird-working" : "k-bird";
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">
  <path class="k-wing-left" d="M1 4l7 3-2 3z" />
  <path class="k-wing-right" d="M15 4l-7 3 2 3z" />
  <path d="M6 7h4l-2 7z" />
</svg>`;
}

export function formatTokenCount(tokens: number): string {
  const short = (value: number) => value.toFixed(value < 10 ? 1 : 0).replace(/\.0$/, "");
  // From here on the thousands would round up to 1000k.
  if (tokens >= 999_500) return `${short(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${short(tokens / 1_000)}k`;
  return String(Math.round(tokens));
}

export function formatUsd(usd: number): string {
  if (!(usd > 0)) return "$0.00";
  if (usd < 0.01) return "under $0.01";
  return `$${usd.toFixed(2)}`;
}

/** How long something took, in words that fit in a line: `340 ms`, `8 s`, `2 min 5 s`. */
export function formatDuration(ms: number): string {
  if (ms < 950) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return rest ? `${Math.floor(seconds / 60)} min ${rest} s` : `${seconds / 60} min`;
}
