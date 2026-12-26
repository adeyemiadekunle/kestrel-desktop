/**
 * Brand palette constants matching `tokens.css` (Kestrel slate-sky + warm terracotta).
 */
export const KESTREL_PALETTE = {
  light: {
    sky: "#cfe0ea",
    bg: "#f4f8fa",
    surface: "#ffffff",
    ink: "#1c2731",
    muted: "#4f6170",
    border: "#c6d4dd",
    accent: "#9a4119",
    good: "#2f6b2a",
    warn: "#9a6700",
    bad: "#ab2f22",
  },
  dark: {
    sky: "#26394a",
    bg: "#121c25",
    surface: "#17222c",
    ink: "#0e161d",
    muted: "#a3b5c2",
    border: "#2c3e4c",
    accent: "#f2a06c",
    good: "#97c987",
    warn: "#f0c36d",
    bad: "#f39586",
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
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function formatUsd(usd: number): string {
  if (usd <= 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
