import { Badge, Button, DiffView, IconButton } from "@kestrel-code/ui/react";
import {
  ArrowLeft,
  CheckCircle2,
  FileDiff,
  Globe,
  Layers,
  Loader2,
  Square,
  SquareTerminal,
  Undo2,
  Users,
  XCircle,
} from "lucide-react";
import React, { useLayoutEffect, useRef } from "react";
import { type HelperItem, type HelperRow, helperTrees, type SessionView } from "../lib/desk";
import { modelName, taskNote, taskState } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import type { BackgroundTask, InspectorSnapshot } from "../types";
import { AnsiOutput } from "./AnsiOutput";
import { CodeBlock } from "./CodeBlock";
import { MarkdownView } from "./MarkdownView";

export interface InspectorProps {
  view: SessionView;
  data: InspectorSnapshot | null;
  tasks: BackgroundTask[];
  onUndo: () => void;
  onUndoFile?: (path: string) => void;
  onStopTask: (id: string) => void;
}

export function Changes({
  view,
  data,
  onUndo,
  onUndoFile,
  onOpenFile,
}: InspectorProps & { onOpenFile: (path: string) => void }) {
  if (!data) return null;
  const undo = data.canUndo && (
    <Button
      variant="ghost"
      size="sm"
      disabled={view.snapshot.running}
      onClick={onUndo}
      title="Puts the files back that the last turn changed"
    >
      <Undo2 size={13} />
      Undo the last turn
    </Button>
  );
  if (!data.diff.trim()) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-k-border bg-k-surface-subtle text-k-subtle">
          <FileDiff size={18} />
        </div>
        <p className="max-w-[28ch] text-k-ui text-k-muted">{data.diffNote || "No changes yet."}</p>
        {undo}
      </div>
    );
  }
  return (
    <div className="can-select">
      {data.diffNote && <p className="px-[16px] pt-3 text-k-muted">{data.diffNote}</p>}
      <DiffView
        diff={data.diff}
        onOpen={onOpenFile}
        onUndoFile={data.canUndo ? onUndoFile : undefined}
        undoDisabled={view.snapshot.running}
        emptyLabel="No changes yet."
        actions={undo}
      />
    </div>
  );
}

export type SelectedBackground =
  | { kind: "task"; id: string }
  | { kind: "helper"; id: number }
  | null;

export interface BackgroundsProps extends Pick<InspectorProps, "tasks" | "onStopTask"> {
  helpers: HelperItem[];
  selected: SelectedBackground;
  onSelect: (next: SelectedBackground) => void;
  onOpenPage: (url: string) => void;
}

/** Sub-agent processes (with input and output) and background shell commands. */
export function Backgrounds({
  tasks,
  helpers,
  selected,
  onSelect,
  onStopTask,
  onOpenPage,
}: BackgroundsProps) {
  const left = useRef<string | null>(null);

  if (selected?.kind === "task") {
    const task = tasks.find(({ id }) => id === selected.id);
    if (task) {
      return (
        <TaskDetail
          key={task.id}
          task={task}
          onBack={() => {
            left.current = `task:${task.id}`;
            onSelect(null);
          }}
          onStop={() => onStopTask(task.id)}
          onOpenPage={onOpenPage}
        />
      );
    }
  }

  if (selected?.kind === "helper") {
    const helper = helpers.find(({ helperId }) => helperId === selected.id);
    if (helper) {
      return (
        <HelperDetail
          key={helper.helperId}
          helper={helper}
          startedBy={helpers.find(({ helperId }) => helperId === helper.parent)}
          started={helpers.filter(({ parent }) => parent === helper.helperId)}
          onOpen={(id) => onSelect({ kind: "helper", id })}
          onBack={() => {
            left.current = `helper:${helper.helperId}`;
            onSelect(null);
          }}
        />
      );
    }
  }

  if (tasks.length === 0 && helpers.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-k-border bg-k-surface-subtle text-k-subtle">
          <Layers size={18} />
        </div>
      </div>
    );
  }

  type BgEntry =
    | ({ kind: "helper" } & HelperRow)
    | { kind: "task"; task: BackgroundTask };

  // One that is done stays below the one that started it for as long as that one works.
  const trees = helperTrees(helpers);
  const isActive = (tree: HelperRow[]) => tree.some(({ helper }) => !helper.done);
  const rows = (some: HelperRow[][]) =>
    some.flat().map((row): BgEntry => ({ kind: "helper", ...row }));

  const active: BgEntry[] = [
    ...rows(trees.filter(isActive)),
    ...tasks.filter((t) => t.state === "running").map((task): BgEntry => ({ kind: "task", task })),
  ];
  const finished: BgEntry[] = [
    ...rows(trees.filter((tree) => !isActive(tree))),
    ...tasks.filter((t) => t.state !== "running").map((task): BgEntry => ({ kind: "task", task })),
  ];

  const groups = [
    {
      name: "Active",
      items: active,
      count: active.filter((entry) => entry.kind === "task" || !entry.helper.done).length,
    },
    { name: "Finished", items: finished, count: finished.length },
  ].filter((group) => group.items.length > 0);

  return (
    <div className="k-scroll flex h-full flex-col gap-5 overflow-y-auto px-[8px] py-[14px]">
      {groups.map((group) => (
        <section key={group.name} aria-label={group.name}>
          <h2 className="flex items-center gap-2 px-[9px] pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
            <span>{group.name}</span>
            <span className="rounded-full bg-k-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-k-muted tabular-nums">
              {group.count}
            </span>
          </h2>
          <ul>
            {group.items.map((entry) => {
              if (entry.kind === "helper") {
                const { helper, depth } = entry;
                const key = `helper:${helper.helperId}`;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="k-row"
                      autoFocus={key === left.current}
                      style={depth > 0 ? { paddingLeft: `${9 + depth * 20}px` } : undefined}
                      title={helper.input || helper.role}
                      onClick={() => onSelect({ kind: "helper", id: helper.helperId })}
                    >
                      {!helper.done ? (
                        <Loader2 size={14} className="shrink-0 animate-spin text-k-accent" />
                      ) : helper.failed ? (
                        <XCircle size={14} className="shrink-0 text-k-bad" />
                      ) : (
                        <CheckCircle2 size={14} className="shrink-0 text-k-muted" />
                      )}
                      <div className="min-w-0 flex-1 text-left">
                        <div className="truncate font-medium">
                          {depth > 0 && <span className="sr-only">Nested sub-agent: </span>}
                          {helper.role || "Sub-agent"}
                        </div>
                        {helper.input && (
                          <div className="truncate text-k-small text-k-muted">{helper.input}</div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 text-k-small ${
                          helper.failed
                            ? "text-k-bad"
                            : !helper.done
                              ? "text-k-accent"
                              : "text-k-muted"
                        }`}
                      >
                        {!helper.done ? "Active" : helper.failed ? "Failed" : "Done"}
                      </span>
                    </button>
                  </li>
                );
              }

              const { task } = entry;
              const isRunning = task.state === "running";
              const name = task.label ?? task.command;
              const key = `task:${task.id}`;
              return (
                <li key={key} className="group relative">
                  <button
                    type="button"
                    className="k-row"
                    autoFocus={key === left.current}
                    title={task.command}
                    onClick={() => onSelect({ kind: "task", id: task.id })}
                  >
                    <SquareTerminal
                      size={14}
                      className={`shrink-0 ${isRunning ? "text-k-accent" : "text-k-muted"}`}
                    />
                    <span
                      className={`min-w-0 flex-1 truncate ${task.label ? "" : "font-mono text-k-small"}`}
                    >
                      {name}
                    </span>
                    <span
                      className={`shrink-0 text-k-small tabular-nums ${task.exitCode ? "text-k-bad" : "text-k-muted"} ${isRunning ? "group-focus-within:opacity-0 group-hover:opacity-0" : ""}`}
                    >
                      {taskNote(task)}
                    </span>
                  </button>
                  {isRunning && (
                    <IconButton
                      label={`Stop ${name}`}
                      className="absolute! top-1/2 right-1 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                      onClick={() => onStopTask(task.id)}
                    >
                      <Square size={11} fill="currentColor" />
                    </IconButton>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface HelperDetailProps {
  helper: HelperItem;
  startedBy?: HelperItem;
  /** Those that this one started itself. */
  started: HelperItem[];
  onOpen: (helperId: number) => void;
  onBack: () => void;
}

function HelperDetail({ helper, startedBy, started, onOpen, onBack }: HelperDetailProps) {
  const outputText = helper.output.trim() || helper.steps.join("\n").trim();
  return (
    <div className="flex h-full flex-col">
      <div className="k-pane-head px-2!">
        <IconButton label="All backgrounds" autoFocus onClick={onBack}>
          <ArrowLeft size={15} />
        </IconButton>
        <Users size={14} className="shrink-0 text-k-muted" />
        <h2 className="k-file-path">{helper.role || "Sub-agent"}</h2>
        {helper.model && (
          <span className="hidden max-w-[140px] truncate text-k-small text-k-subtle sm:inline">
            {modelName(helper.model)}
          </span>
        )}
        <Badge tone={helper.failed ? "bad" : helper.done ? "good" : "slate"}>
          {helper.failed ? "Failed" : helper.done ? "Done" : "Active"}
        </Badge>
      </div>

      <div className="k-scroll can-select flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3.5">
        {startedBy && (
          <p className="text-k-small text-k-muted">
            Started by{" "}
            <button type="button" className="k-link" onClick={() => onOpen(startedBy.helperId)}>
              {startedBy.role || "Sub-agent"}
            </button>
          </p>
        )}
        {helper.input && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              Input
            </h3>
            <div className="rounded-k-md border border-k-border bg-k-surface-subtle/60 px-3 py-2 text-k-ui">
              <MarkdownView text={helper.input} />
            </div>
          </section>
        )}

        {helper.thinking.trim() && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              Thinking
            </h3>
            <div className="rounded-k-md border border-k-border bg-k-code/50 px-3 py-2 text-k-ui text-k-muted">
              <MarkdownView text={helper.thinking.trim()} streaming={!helper.done} />
            </div>
          </section>
        )}

        {outputText && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              Output
            </h3>
            <div className="rounded-k-md border border-k-border bg-k-surface px-3.5 py-2.5">
              <MarkdownView text={outputText} streaming={!helper.done} />
            </div>
          </section>
        )}

        {started.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              Sub-agents
            </h3>
            <ul>
              {started.map((other) => (
                <li key={other.helperId}>
                  <button
                    type="button"
                    className="k-row"
                    title={other.input || other.role}
                    onClick={() => onOpen(other.helperId)}
                  >
                    <Users size={14} className="shrink-0 text-k-muted" />
                    <span className="min-w-0 flex-1 truncate">{other.role || "Sub-agent"}</span>
                    <span className={`shrink-0 text-k-small ${other.failed ? "text-k-bad" : "text-k-muted"}`}>
                      {!other.done ? "Active" : other.failed ? "Failed" : "Done"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

interface TaskDetailProps {
  task: BackgroundTask;
  onBack: () => void;
  onStop: () => void;
  onOpenPage: (url: string) => void;
}

function TaskDetail({ task, onBack, onStop, onOpenPage }: TaskDetailProps) {
  const isRunning = task.state === "running";
  const served = isRunning ? localPages(task.output) : [];
  return (
    <div className="flex h-full flex-col">
      <div className="k-pane-head px-2!">
        <IconButton label="All backgrounds" autoFocus onClick={onBack}>
          <ArrowLeft size={15} />
        </IconButton>
        <h2 className="k-file-path">{task.label ?? "Command"}</h2>
        <span className={`shrink-0 text-k-small ${task.exitCode ? "text-k-bad" : "text-k-muted"}`}>
          {taskState(task)}
        </span>
        {isRunning && (
          <Button size="sm" aria-label={`Stop ${task.label ?? task.command}`} onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
      <div className="shrink-0 border-b border-k-border p-3">
        <CodeBlock code={task.command} lang="bash" label="Input" />
      </div>
      {served.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-k-border px-[16px] py-2.5">
          {served.map((url) => (
            <Button key={url} size="sm" onClick={() => onOpenPage(url)}>
              <Globe size={13} />
              Open {hostOf(url)}
            </Button>
          ))}
        </div>
      )}
      {task.output ? (
        <Output text={task.output} />
      ) : (
        <p className="px-[16px] py-3 text-k-muted">{isRunning ? "Running…" : "No output."}</p>
      )}
    </div>
  );
}

/** Follows what is new, unless the user has scrolled up to read. */
function Output({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const follows = useRef(true);
  useLayoutEffect(() => {
    if (follows.current) ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [text]);
  return (
    <pre
      ref={ref}
      aria-label="Output"
      tabIndex={0}
      className="can-select k-scroll min-h-0 flex-1 overflow-y-auto px-[16px] py-3 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap wrap-anywhere"
      onScroll={(e) => {
        const box = e.currentTarget;
        follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 20;
      }}
    >
      <AnsiOutput text={text} />
    </pre>
  );
}
