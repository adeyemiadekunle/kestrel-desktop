import React, { useState } from "react";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";

export interface QuestionCardProps {
  text: string;
  options: string[];
  server?: string;
  onAnswer: (answer: string | null) => void;
}

export function QuestionCard({ text, options, server, onAnswer }: QuestionCardProps) {
  const [custom, setCustom] = useState("");

  return (
    <div
      className="k-card"
      style={{
        padding: 14,
        borderColor: "var(--k-accent)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Badge tone="accent">{server ? `MCP: ${server}` : "Question"}</Badge>
      </div>
      <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{text}</div>
      {options.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {options.map((opt) => (
            <Button key={opt} variant="secondary" size="sm" onClick={() => onAnswer(opt)}>
              {opt}
            </Button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = custom.trim();
          if (trimmed) onAnswer(trimmed);
        }}
        style={{ display: "flex", gap: 8 }}
      >
        <input
          className="k-input"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Or type your own answer…"
          style={{
            flex: 1,
            padding: "6px 10px",
            borderRadius: "var(--k-radius-sm)",
            border: "1px solid var(--k-border)",
            background: "var(--k-surface-subtle)",
            color: "var(--k-text)",
            fontSize: 12.5,
          }}
        />
        <Button type="submit" variant="primary" size="sm" disabled={!custom.trim()}>
          Send
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onAnswer(null)}>
          Skip
        </Button>
      </form>
    </div>
  );
}
