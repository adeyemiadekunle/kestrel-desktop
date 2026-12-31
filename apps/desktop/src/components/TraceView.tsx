import { formatDuration } from "@kestrel-code/ui/core";
import { KestrelMark, LineCount, ToolCard, Trail } from "@kestrel-code/ui/react";
import {
  ChevronDown,
  ChevronRight,
  Circle,
  ExternalLink,
  FileText,
  Globe,
  ListTodo,
  Loader2,
  type LucideIcon,
  Pencil,
  Search,
  Sparkles,
  SquareTerminal,
  Users,
  Wrench,
} from "lucide-react";
import React, { memo, useMemo, useState } from "react";
import { describeStep, type HelperItem, type HelperToolTrace, type StepWords } from "../lib/desk";
import { countEdit, type PlanStep, summarize, type Work } from "../lib/steps";
import { MarkdownView } from "./MarkdownView";
import { PlanChecklist } from "./PlanCard";
import { TraceStepBody } from "./TraceStepBody";

const ICONS: Record<StepWords["icon"], LucideIcon> = {
  read: FileText,
  edit: Pencil,
  run: SquareTerminal,
  search: Search,
  web: Globe,
  helper: Users,
  plan: ListTodo,
  other: Wrench,
};

export function stepIconOf(
  name: string,
  args: Record<string, unknown>,
  status: "running" | "ok" | "error",
  root = "",
): LucideIcon {
  return ICONS[describeStep(name, args, status, root).icon];
}

export function StepTitle({
  name,
  args,
  status,
  root = "",
}: {
  name: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  root?: string;
}) {
  const { verb, target, code } = describeStep(name, args, status, root);
  return (
    <>
      {verb} {code ? <code className="font-mono text-[0.92em]">{target}</code> : target}
    </>
  );
}

function hasInput(args: Record<string, unknown>): boolean {
  return (
    typeof args.command === "string" ||
    typeof args.content === "string" ||
    typeof args.patch === "string" ||
    typeof args.prompt === "string" ||
    Object.keys(args).length > 1
  );
}

export interface TraceStepProps {
  name: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  output: string;
  durationMs?: number;
  root?: string;
  /** True when rendered standalone outside a vertical `<Trail>`. */
  isAlone?: boolean;
  defaultOpen?: boolean;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}

/** Reusable single tool execution span used in ChatView and Backgrounds sub-agent traces. */
export const TraceStep = memo(function TraceStep({
  name,
  args,
  status,
  output,
  durationMs,
  root = "",
  isAlone = false,
  defaultOpen = false,
  onOpenFile,
}: TraceStepProps) {
  const Icon = stepIconOf(name, args, status, root);
  const [before, after] = [args.old_string, args.new_string];
  const isEdit = typeof before === "string" && typeof after === "string" && status !== "error";
  const hasBody = Boolean(isEdit || output || hasInput(args) || name === "task_plan");

  return (
    <ToolCard
      name={name}
      icon={isAlone ? null : <Icon size={14} />}
      title={<StepTitle name={name} args={args} status={status} root={root} />}
      note={
        <>
          {isEdit && !args.replace_all && <LineCount {...countEdit(before, after)} />}
          {durationMs !== undefined && durationMs > 0 && status !== "error" && (
            <span className="shrink-0 text-k-small whitespace-nowrap text-k-subtle tabular-nums">
              {formatDuration(durationMs)}
            </span>
          )}
        </>
      }
      status={status}
      outputText={hasBody ? output || " " : undefined}
      defaultOpen={defaultOpen}
    >
      {hasBody ? (
        <TraceStepBody
          name={name}
          args={args}
          output={output}
          status={status}
          onOpenFile={onOpenFile}
        />
      ) : undefined}
    </ToolCard>
  );
});

/** Reusable collapsible Markdown-rendered reasoning span (Antigravity / Claude Code style). */
export function TraceThinking({
  text,
  streaming = false,
  defaultOpen = false,
  standalone = false,
  onOpenFile,
}: {
  text: string;
  streaming?: boolean;
  defaultOpen?: boolean;
  standalone?: boolean;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!text.trim()) return null;
  return (
    <div className={standalone ? "text-k-ui" : "k-step"}>
      <button
        type="button"
        className={
          standalone
            ? "inline-flex items-center gap-1.5 rounded-k-sm px-1 py-0.5 text-k-ui text-k-muted transition-colors hover:text-k-text"
            : "k-step-head"
        }
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {!standalone && (
          <span className="k-step-icon">
            {streaming ? (
              <KestrelMark size={13} working className="text-k-accent" />
            ) : (
              <Sparkles size={13} />
            )}
          </span>
        )}
        {standalone &&
          (streaming ? (
            <KestrelMark size={13} working className="shrink-0 text-k-accent" />
          ) : (
            <Sparkles size={13} className="shrink-0 text-k-subtle" />
          ))}
        <span className={standalone ? undefined : "k-step-title"}>
          {streaming ? "Thinking…" : "Thought"}
        </span>
        {open ? (
          <ChevronDown size={12} className="shrink-0 text-k-subtle" />
        ) : (
          <ChevronRight size={12} className="shrink-0 text-k-subtle" />
        )}
      </button>
      {open && (
        <div
          className={
            standalone
              ? "mt-1.5 border-l-2 border-k-border pl-3 text-k-ui leading-[1.55] text-k-muted"
              : "k-step-body k-step-thought k-scroll"
          }
          tabIndex={0}
        >
          <MarkdownView text={text.trim()} streaming={streaming} onOpenFile={onOpenFile} />
        </div>
      )}
    </div>
  );
}

/** Reusable sub-agent trace span with nested step latency and one-click jump to Backgrounds. */
export function TraceHelper({
  item,
  onOpenHelper,
  onOpenFile,
}: {
  item: HelperItem;
  onOpenHelper?: (helperId: number) => void;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  const count = item.traces.length || item.steps.length;
  const totalMs = useMemo(
    () => item.traces.reduce((sum, t) => sum + (t.durationMs ?? 0), 0),
    [item.traces],
  );
  return (
    <ToolCard
      name={item.role}
      icon={<Users size={14} />}
      title={item.role || "Sub-agent"}
      note={
        <span className="flex items-center gap-2">
          {count > 0 && (
            <span className="text-k-small text-k-subtle tabular-nums">
              {count} {count === 1 ? "step" : "steps"}
            </span>
          )}
          {totalMs > 0 && (
            <span className="text-k-small text-k-subtle tabular-nums">
              {formatDuration(totalMs)}
            </span>
          )}
          {onOpenHelper && (
            <span
              role="button"
              tabIndex={0}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-k-slate hover:bg-k-surface-hover"
              onClick={(e) => {
                e.stopPropagation();
                onOpenHelper(item.helperId);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenHelper(item.helperId);
                }
              }}
            >
              Backgrounds
              <ExternalLink size={10} />
            </span>
          )}
        </span>
      }
      status={item.failed ? "error" : item.done ? "ok" : "running"}
      outputText={item.output || item.steps.join("\n") || undefined}
    >
      <div className="mt-1.5 flex flex-col gap-2 rounded-k-md border border-k-border bg-k-code p-3">
        {item.input && (
          <div className="text-k-small text-k-muted">
            <MarkdownView text={item.input} onOpenFile={onOpenFile} />
          </div>
        )}
        {item.traces.length > 0 && (
          <div className="border-t border-k-border pt-2">
            <TraceList traces={item.traces} onOpenFile={onOpenFile} />
          </div>
        )}
        {item.output && (
          <div className="border-t border-k-border pt-2">
            <MarkdownView text={item.output} streaming={!item.done} onOpenFile={onOpenFile} />
          </div>
        )}
      </div>
    </ToolCard>
  );
}

/** Reusable vertical trace list for a sequence of `HelperToolTrace` spans. */
export function TraceList({
  traces,
  root = "",
  onOpenFile,
}: {
  traces: HelperToolTrace[];
  root?: string;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  return (
    <Trail>
      {traces.map((trace, idx) => (
        <TraceStep
          key={`${trace.callId}-${idx}`}
          name={trace.name}
          args={trace.args}
          status={trace.status}
          output={trace.output}
          durationMs={trace.durationMs}
          root={root}
          onOpenFile={onOpenFile}
        />
      ))}
    </Trail>
  );
}

/**
 * Minimalist execution trace row matching Antigravity/Codex:
 * Collapses thoughts, reads, edits, commands, and subagents behind a single quiet
 * `Worked for Ns >` toggle (paired inline with `◐ N/M steps` whenever the plan updates).
 * Active in-flight tools render in ChatView's single live status line instead of cluttering the stream.
 */
export const TraceTimeline = memo(function TraceTimeline({
  items,
  root,
  planSteps: explicitPlanSteps,
  onOpenHelper,
  onOpenFile,
}: {
  items: Work[];
  root: string;
  planSteps?: PlanStep[];
  onOpenHelper?: (helperId: number) => void;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  const [traceOpen, setTraceOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);

  const completedItems = useMemo(
    () =>
      items.filter(
        (item) =>
          !(item.kind === "step" && item.status === "running") &&
          !(item.kind === "helper" && !item.done) &&
          !(item.kind === "thinking" && item.open) &&
          !(
            item.kind === "step" &&
            (item.name === "task_plan" || item.name === "exit_plan_mode") &&
            item.status !== "error"
          ),
      ),
    [items],
  );

  const planSteps = explicitPlanSteps ?? [];
  const { text, failed } = useMemo(() => summarize(completedItems, root), [completedItems, root]);
  const totalMs = useMemo(
    () =>
      completedItems.reduce(
        (sum, item) => sum + (item.kind === "step" && item.durationMs ? item.durationMs : 0),
        0,
      ),
    [completedItems],
  );

  const hasPlan = planSteps.length > 0;
  const doneSteps = planSteps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const planActive = planSteps.some((s) => s.status === "in_progress");

  const workedLabel = totalMs >= 100 ? `Worked for ${formatDuration(totalMs)}` : "Worked";

  const renderWorkItem = (item: Work) =>
    item.kind === "step" ? (
      <TraceStep
        key={item.id}
        name={item.name}
        args={item.args}
        status={item.status}
        output={item.output}
        durationMs={item.durationMs}
        root={root}
        onOpenFile={onOpenFile}
      />
    ) : item.kind === "thinking" ? (
      <TraceThinking
        key={item.id}
        text={item.text}
        streaming={item.open}
        onOpenFile={onOpenFile}
      />
    ) : (
      <TraceHelper
        key={item.id}
        item={item}
        onOpenHelper={onOpenHelper}
        onOpenFile={onOpenFile}
      />
    );

  const hasCompleted = Boolean(text) && completedItems.length > 0;
  if (!hasCompleted && !hasPlan) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-k-ui text-k-muted">
        {hasCompleted && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-k-sm py-0.5 text-k-ui text-k-muted transition-colors hover:text-k-text"
            aria-expanded={traceOpen}
            title={text}
            onClick={() => setTraceOpen((v) => !v)}
          >
            <span>{workedLabel}</span>
            {failed > 0 && <span className="text-k-small text-k-bad">· {failed} failed</span>}
            {traceOpen ? (
              <ChevronDown size={13} className="text-k-subtle" />
            ) : (
              <ChevronRight size={13} className="text-k-subtle" />
            )}
          </button>
        )}
        {hasPlan && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-k-sm py-0.5 text-k-ui text-k-muted transition-colors hover:text-k-text"
            aria-expanded={planOpen}
            onClick={() => setPlanOpen((v) => !v)}
          >
            {planActive ? (
              <Loader2 size={12} className="animate-spin text-k-accent" />
            ) : (
              <Circle size={12} className="text-k-subtle" />
            )}
            <span className="tabular-nums">
              {doneSteps}/{planSteps.length} steps
            </span>
          </button>
        )}
      </div>

      {planOpen && hasPlan && (
        <div className="rounded-k-lg border border-k-border bg-k-surface-subtle/40 px-4 py-3">
          <PlanChecklist steps={planSteps} />
        </div>
      )}

      {traceOpen && hasCompleted && (
        <Trail>{completedItems.map((item) => renderWorkItem(item))}</Trail>
      )}
    </div>
  );
});
