import React, { useState } from "react";
import { ChevronIcon, ThoughtIcon } from "./icons.js";

export interface ThinkingBlockProps {
  text: string;
  streaming?: boolean;
  defaultOpen?: boolean;
}

/** What the model thought before it went on. Closed, as it is long and rarely needed. */
export function ThinkingBlock({ text, streaming = false, defaultOpen = false }: ThinkingBlockProps) {
  const [open, setOpen] = useState(defaultOpen);
  if (!text.trim()) return null;
  return (
    <div className="k-step">
      <button
        type="button"
        className="k-step-head"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span className="k-step-icon">
          <ThoughtIcon />
        </span>
        <span className="k-step-title">{streaming ? "Thinking" : "Thought about it"}</span>
        <ChevronIcon open={open} />
      </button>
      {open && (
        <div className="k-step-body k-step-thought k-scroll" tabIndex={0}>
          {text.trim()}
        </div>
      )}
    </div>
  );
}
