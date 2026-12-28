import React, { useState } from "react";
import { Button } from "./Button.js";

export type ApprovalChoice = "allow_once" | "always_session" | "always_save" | "deny";

export interface ApprovalCardProps {
  /** What Kestrel wants to do, such as "run command `npm test`". */
  actionSummary: string;
  onDecide: (choice: ApprovalChoice, note?: string) => void;
  /** What stays allowed for the rest of the session, such as "this exact command". */
  alwaysLabel?: string;
  /** What can stay allowed for good. Without this, it is not offered. */
  saveLabel?: string | null;
  disabled?: boolean;
}

export function ApprovalCard({
  actionSummary,
  onDecide,
  alwaysLabel = "this",
  saveLabel,
  disabled,
}: ApprovalCardProps) {
  const [note, setNote] = useState("");
  const submitNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = note.trim();
    if (!trimmed) return;
    onDecide("deny", trimmed);
  };
  return (
    <section className="k-ask" aria-label="Kestrel asks for your approval">
      <h3 className="k-ask-title">
        <span className="k-dot" />
        May Kestrel do this?
      </h3>
      <pre className="k-ask-what k-scroll" tabIndex={0}>
        {actionSummary}
      </pre>
      <div className="k-ask-actions">
        <Button variant="primary" disabled={disabled} onClick={() => onDecide("allow_once")}>
          Allow once
        </Button>
        <Button disabled={disabled} onClick={() => onDecide("deny")}>
          Deny
        </Button>
      </div>
      <form className="k-ask-note" onSubmit={submitNote}>
        <input
          className="k-field"
          type="text"
          disabled={disabled}
          aria-label="Say no and tell Kestrel what to do instead"
          placeholder="Or say no and what to do instead…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button type="submit" size="sm" disabled={disabled || note.trim() === ""}>
          Deny &amp; tell
        </Button>
      </form>
      <div className="k-ask-actions k-ask-more">
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => onDecide("always_session")}
          title="Until this session is closed"
        >
          Allow {alwaysLabel} in this session
        </Button>
        {saveLabel && (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onDecide("always_save")}
          >
            Always allow {saveLabel}
          </Button>
        )}
      </div>
    </section>
  );
}
