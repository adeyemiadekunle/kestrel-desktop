import React from "react";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";

export type ApprovalChoice = "allow_once" | "always_session" | "always_save" | "deny";

export interface ApprovalCardProps {
  actionSummary: string;
  onDecide: (choice: ApprovalChoice) => void;
}

export function ApprovalCard({ actionSummary, onDecide }: ApprovalCardProps) {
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
        <Badge tone="accent">Approval required</Badge>
      </div>
      <div
        style={{
          fontFamily: "var(--k-font-mono)",
          fontSize: 12.5,
          background: "var(--k-code-bg)",
          padding: "8px 10px",
          borderRadius: "var(--k-radius-sm)",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
        }}
      >
        {actionSummary}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" size="sm" onClick={() => onDecide("allow_once")}>
          Allow once
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onDecide("always_session")}>
          Always for session
        </Button>
        <Button variant="danger" size="sm" onClick={() => onDecide("deny")}>
          Deny
        </Button>
      </div>
    </div>
  );
}
