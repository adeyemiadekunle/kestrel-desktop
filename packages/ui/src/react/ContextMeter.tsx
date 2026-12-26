import { clsx } from "clsx";
import React from "react";
import { formatTokenCount, formatUsd } from "../core/brand.js";

export interface ContextMeterProps {
  usedTokens: number;
  limitTokens: number;
  costUsd?: number;
  /** Where older messages are summarized. Marked on the bar. */
  compactAt?: number;
}

export function ContextMeter({ usedTokens, limitTokens, costUsd, compactAt }: ContextMeterProps) {
  const limit = Math.max(limitTokens, 1);
  const percent = Math.min(100, Math.round((usedTokens / limit) * 100));
  const mark = compactAt && compactAt < limit ? (compactAt / limit) * 100 : null;
  const tone = percent >= 90 ? "k-meter-fill-bad" : percent >= 75 && "k-meter-fill-warn";
  return (
    <div className="k-meter">
      <div className="k-between">
        <span>
          {formatTokenCount(usedTokens)} of {formatTokenCount(limit)} tokens
        </span>
        {costUsd !== undefined && <span>{formatUsd(costUsd)}</span>}
      </div>
      <div
        className="k-meter-track"
        role="meter"
        aria-label="Context in use"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${percent}%`}
      >
        <div className={clsx("k-meter-fill", tone)} style={{ width: `${percent}%` }} />
        {mark !== null && <div className="k-meter-mark" style={{ left: `${mark}%` }} />}
      </div>
    </div>
  );
}
