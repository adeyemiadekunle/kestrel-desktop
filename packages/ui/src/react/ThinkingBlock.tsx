import React, { useState } from "react";

export interface ThinkingBlockProps {
  text: string;
  streaming?: boolean;
  defaultOpen?: boolean;
}

export function ThinkingBlock({
  text,
  streaming = false,
  defaultOpen = false,
}: ThinkingBlockProps) {
  const [open, setOpen] = useState(defaultOpen);
  if (!text.trim()) return null;

  return (
    <div className="k-tool-card" style={{ borderStyle: "dashed" }}>
      <button
        type="button"
        className="k-tool-header"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span style={{ opacity: 0.65 }}>{open ? "▾" : "▸"}</span>
        <span style={{ color: "var(--k-text-muted)" }}>
          {streaming ? "Thinking…" : "Reasoning"}
        </span>
        <span style={{ marginLeft: "auto", color: "var(--k-text-subtle)", fontSize: 11 }}>
          {text.length.toLocaleString()} chars
        </span>
      </button>
      {open && (
        <div className="k-tool-body k-scroll" style={{ color: "var(--k-text-muted)" }}>
          {text}
        </div>
      )}
    </div>
  );
}
