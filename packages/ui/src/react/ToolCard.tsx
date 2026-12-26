import React, { useState } from "react";
import { Badge } from "./Badge.js";

export interface ToolCardProps {
  name: string;
  status: "running" | "ok" | "error";
  durationMs?: number;
  argumentsText?: string;
  outputText?: string;
  defaultOpen?: boolean;
}

export function ToolCard({
  name,
  status,
  durationMs,
  argumentsText,
  outputText,
  defaultOpen = false,
}: ToolCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const tone = status === "error" ? "bad" : status === "running" ? "accent" : "good";
  const label = status === "running" ? "running" : status === "error" ? "error" : "done";

  return (
    <div className="k-tool-card">
      <button
        type="button"
        className="k-tool-header"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span style={{ opacity: 0.65 }}>{open ? "▾" : "▸"}</span>
        <span style={{ fontWeight: 600 }}>{name}</span>
        <Badge tone={tone}>{label}</Badge>
        {durationMs !== undefined && (
          <span style={{ marginLeft: "auto", color: "var(--k-text-subtle)", fontSize: 11 }}>
            {durationMs}ms
          </span>
        )}
      </button>
      {open && (argumentsText || outputText) && (
        <div className="k-tool-body k-scroll">
          {argumentsText && (
            <div style={{ marginBottom: outputText ? 8 : 0, color: "var(--k-text-muted)" }}>
              {argumentsText}
            </div>
          )}
          {outputText && <div>{outputText}</div>}
        </div>
      )}
    </div>
  );
}
