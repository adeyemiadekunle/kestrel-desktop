import { clsx } from "clsx";
import React from "react";
import { formatTokenCount, formatUsd } from "../core/brand.js";

export interface ContextMeterProps {
  usedTokens: number;
  limitTokens: number;
  costUsd?: number;
}

export function ContextMeter({ usedTokens, limitTokens, costUsd }: ContextMeterProps) {
  const safeLimit = Math.max(limitTokens, 1);
  const pct = Math.min(100, Math.round((usedTokens / safeLimit) * 100));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontSize: 12,
          color: "var(--k-text-muted)",
        }}
      >
        <span>
          {formatTokenCount(usedTokens)} / {formatTokenCount(safeLimit)} ({pct}%)
        </span>
        {costUsd !== undefined && (
          <span style={{ fontFamily: "var(--k-font-mono)", fontSize: 11.5 }}>
            {formatUsd(costUsd)}
          </span>
        )}
      </div>
      <div
        className="k-meter-track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={clsx(
            "k-meter-fill",
            pct >= 85 ? "k-meter-fill-bad" : pct >= 65 && "k-meter-fill-warn",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
