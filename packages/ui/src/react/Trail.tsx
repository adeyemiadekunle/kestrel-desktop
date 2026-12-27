import React, { useState } from "react";
import { ChevronIcon } from "./icons.js";
import { KestrelMark } from "./KestrelMark.js";

/** The line that steps hang on, in the order in which they happened. */
export function Trail({ children }: { children: React.ReactNode }) {
  return <div className="k-trail">{children}</div>;
}

export interface StepGroupProps {
  /** What the steps were, in a few words. */
  title: React.ReactNode;
  /** What came of them, such as how many lines changed. */
  note?: React.ReactNode;
  /** The steps, which are shown once it is open. */
  children: React.ReactNode;
  defaultOpen?: boolean;
}

/** Several steps as one line, which opens to the trail. */
export function StepGroup({ title, note, children, defaultOpen = false }: StepGroupProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="k-step">
      <button type="button" className="k-step-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="k-step-title">{title}</span>
        {note}
        <ChevronIcon open={open} />
      </button>
      {open && <Trail>{children}</Trail>}
    </div>
  );
}

export interface LineCountProps {
  added: number;
  removed: number;
}

/** How many lines are new, and how many are gone. */
export function LineCount({ added, removed }: LineCountProps) {
  return (
    <>
      {added > 0 && <span className="k-count-add">+{added}</span>}
      {removed > 0 && <span className="k-count-del">−{removed}</span>}
    </>
  );
}

/** What Kestrel does right now. The bird hovers next to it. */
export function Working({ children }: { children: React.ReactNode }) {
  return (
    <div className="k-working">
      <KestrelMark size={18} working />
      {children}
    </div>
  );
}
