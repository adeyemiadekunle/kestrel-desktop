import { clsx } from "clsx";
import React from "react";

export interface ContextMeterProps {
  usedTokens: number;
  limitTokens: number;
  /** Where older messages are summarized. Marked on the bar. */
  compactAt?: number;
}

function toneOf(percent: number) {
  return percent >= 90 ? "bad" : percent >= 75 ? "warn" : null;
}

/** The same as a ring, for where there is no space for more. Its owner says what it means. */
export function ContextRing({ usedTokens, limitTokens }: Pick<ContextMeterProps, "usedTokens" | "limitTokens">) {
  const percent = Math.min(100, (usedTokens / Math.max(limitTokens, 1)) * 100);
  const tone = toneOf(percent);
  return (
    <svg className={clsx("k-ring", tone && `k-ring-${tone}`)} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="5.5" />
      <circle cx="7" cy="7" r="5.5" pathLength="100" strokeDasharray={`${percent} 100`} />
    </svg>
  );
}

/** The bar alone. What is around it says how much that is. */
export function ContextMeter({ usedTokens, limitTokens, compactAt }: ContextMeterProps) {
  const limit = Math.max(limitTokens, 1);
  const percent = Math.min(100, Math.round((usedTokens / limit) * 100));
  const mark = compactAt && compactAt < limit ? (compactAt / limit) * 100 : null;
  const tone = toneOf(percent);
  return (
    <div
      className="k-meter-track"
      role="meter"
      aria-label="Context in use"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${percent}%`}
    >
      <div className={clsx("k-meter-fill", tone && `k-meter-fill-${tone}`)} style={{ width: `${percent}%` }} />
      {mark !== null && <div className="k-meter-mark" style={{ left: `${mark}%` }} />}
    </div>
  );
}
