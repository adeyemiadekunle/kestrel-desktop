import { clsx } from "clsx";
import React, { useState } from "react";
import { formatDuration } from "../core/brand.js";
import { ChevronIcon, StepIcon } from "./icons.js";

export interface ToolCardProps {
  /** The name of the tool. Shown if there is no `title`. */
  name: string;
  /** What the step does, in words, such as "Read `src/lib.rs`". */
  title?: React.ReactNode;
  /** `null` for a step that stands alone, and not on a trail. */
  icon?: React.ReactNode;
  /** What came of it, such as how many lines changed. */
  note?: React.ReactNode;
  status: "running" | "ok" | "error";
  durationMs?: number;
  argumentsText?: string;
  outputText?: string;
  /** In place of the text, such as a diff. */
  children?: React.ReactNode;
  defaultOpen?: boolean;
}

/** One step on the trail. It opens to show what went in and what came out. */
export function ToolCard({
  name,
  title = name,
  icon = <StepIcon />,
  note,
  status,
  durationMs,
  argumentsText,
  outputText,
  children,
  defaultOpen = false,
}: ToolCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const hasMore = Boolean(argumentsText || outputText || children);
  const head = (
    <>
      {icon && <span className="k-step-icon">{icon}</span>}
      <span className="k-step-title">{title}</span>
      {note}
      {status === "error" ? (
        <span className="k-step-state k-step-state-bad">Failed</span>
      ) : (
        // Quick steps are the rule, so only slow ones say how long they took.
        durationMs !== undefined &&
        durationMs >= 1000 && <span className="k-step-state">{formatDuration(durationMs)}</span>
      )}
    </>
  );
  return (
    <div className={clsx("k-step", `k-step-${status}`)}>
      {hasMore ? (
        <button
          type="button"
          className="k-step-head"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {head}
          <ChevronIcon open={open} />
        </button>
      ) : (
        <div className="k-step-head">{head}</div>
      )}
      {open &&
        (children ?? (
          <div className="k-step-body k-scroll" tabIndex={0}>
            {argumentsText && <div>{argumentsText}</div>}
            {outputText && <div>{outputText}</div>}
          </div>
        ))}
    </div>
  );
}
