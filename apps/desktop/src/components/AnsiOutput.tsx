import React, { useMemo } from "react";
import { parseAnsi } from "../lib/ansi";

export interface AnsiOutputProps {
  text: string;
  stream?: "stdout" | "stderr";
  className?: string;
}

/** Reusable ANSI-colored monospace output renderer shared by Terminal, ChatView, and Backgrounds. */
export function AnsiOutput({ text, stream = "stdout", className }: AnsiOutputProps) {
  const segments = useMemo(() => parseAnsi(text), [text]);
  return (
    <span className={className}>
      {segments.map((seg, i) => (
        <span
          key={i}
          className={!seg.color && stream === "stderr" ? "text-k-bad" : undefined}
          style={{
            ...(seg.color ? { color: seg.color } : {}),
            ...(seg.bold ? { fontWeight: 600 } : {}),
            ...(seg.dim ? { opacity: 0.72 } : {}),
          }}
        >
          {seg.text}
        </span>
      ))}
    </span>
  );
}
