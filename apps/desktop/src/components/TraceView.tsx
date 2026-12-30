import { formatDuration } from "@kestrel-code/ui/core";
import { LineCount, StepGroup, ToolCard, Trail } from "@kestrel-code/ui/react";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  ListTodo,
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
import { countEdit, summarize, type Work } from "../lib/steps";
import { MarkdownView } from "./MarkdownView";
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
            <span className="text-k-small text-k-subtle tabular-nums">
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

/** Reusable collapsible Markdown-rendered reasoning span. */
export function TraceThinking({
  text,
  streaming = false,
  defaultOpen = false,
  onOpenFile,
}: {
  text: string;
  streaming?: boolean;
  defaultOpen?: boolean;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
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
          <Sparkles size={13} />
        </span>
        <span className="k-step-title">{streaming ? "Thinking" : "Thought about it"}</span>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      </button>
      {open && (
        <div className="k-step-body k-step-thought k-scroll" tabIndex={0}>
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

/** Reusable collapsible execution trace timeline for a turn's work items in ChatView. */
export const TraceTimeline = memo(function TraceTimeline({
  items,
  root,
  onOpenHelper,
  onOpenFile,
}: {
  items: Work[];
  root: string;
  onOpenHelper?: (helperId: number) => void;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  const { text, changed, failed } = useMemo(() => summarize(items, root), [items, root]);
  const totalMs = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + (item.kind === "step" && item.durationMs ? item.durationMs : 0),
        0,
      ),
    [items],
  );
  if (!text) return null;
  const [only] = items;
  if (items.length === 1 && only.kind === "step") {
    return (
      <TraceStep
        name={only.name}
        args={only.args}
        status={only.status}
        output={only.output}
        durationMs={only.durationMs}
        root={root}
        isAlone
        onOpenFile={onOpenFile}
      />
    );
  }
  return (
    <StepGroup
      title={text}
      note={
        <>
          {changed && <LineCount {...changed} />}
          {totalMs > 0 && (
            <span className="text-k-small text-k-subtle tabular-nums">
              {formatDuration(totalMs)}
            </span>
          )}
          {failed > 0 && <span className="k-step-state k-step-state-bad">{failed} failed</span>}
        </>
      }
    >
      {items.map((item) =>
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
        ),
      )}
    </StepGroup>
  );
});
