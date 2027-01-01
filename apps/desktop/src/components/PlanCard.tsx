import { CheckCircle2, ChevronDown, ChevronRight, Circle, ListTodo, Loader2, MinusCircle } from "lucide-react";
import React, { useState } from "react";
import type { PlanStep } from "../lib/steps";

/** Reusable status checklist used both in the docked PlanBar above Composer and inline in traces. */
export function PlanChecklist({ steps }: { steps: PlanStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Plan steps">
      {steps.map((step, i) => (
        <li
          key={`${i}-${step.title}`}
          className={`flex items-start gap-2 text-k-ui leading-[1.45] ${
            step.status === "done" || step.status === "skipped"
              ? "text-k-muted"
              : step.status === "in_progress"
                ? "font-medium text-k-text"
                : "text-k-subtle"
          }`}
        >
          <span className="mt-[2px] shrink-0">
            {step.status === "done" ? (
              <CheckCircle2 size={14} className="text-k-good" />
            ) : step.status === "in_progress" ? (
              <Loader2 size={14} className="animate-spin text-k-accent" />
            ) : step.status === "skipped" ? (
              <MinusCircle size={14} className="text-k-subtle" />
            ) : (
              <Circle size={14} className="text-k-subtle" />
            )}
          </span>
          <span className={step.status === "skipped" ? "line-through" : undefined}>{step.title}</span>
        </li>
      ))}
    </ul>
  );
}

/** Docked collapsible plan bar mounted above the Composer whenever `task_plan` has steps. */
export function PlanBar({ steps }: { steps: PlanStep[] }) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;

  const doneCount = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const active = steps.find((s) => s.status === "in_progress");
  const allDone = doneCount === steps.length;

  return (
    <div className="overflow-hidden rounded-k-md border border-k-border bg-k-surface-subtle/80 shadow-k-sm">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-k-ui hover:bg-k-surface-hover/60"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {active ? (
          <Loader2 size={14} className="shrink-0 animate-spin text-k-accent" />
        ) : allDone ? (
          <CheckCircle2 size={14} className="shrink-0 text-k-good" />
        ) : (
          <ListTodo size={14} className="shrink-0 text-k-muted" />
        )}
        <span className="shrink-0 text-k-small font-medium text-k-muted tabular-nums">
          {doneCount}/{steps.length}
        </span>
        <span className="min-w-0 flex-1 truncate text-k-text">
          {active ? active.title : allDone ? "Plan complete" : steps[0].title}
        </span>
        {open ? (
          <ChevronDown size={14} className="shrink-0 text-k-subtle" />
        ) : (
          <ChevronRight size={14} className="shrink-0 text-k-subtle" />
        )}
      </button>
      {open && (
        <div className="border-t border-k-border px-3.5 py-2.5">
          <PlanChecklist steps={steps} />
        </div>
      )}
    </div>
  );
}
