import { formatUsd } from "@kestrel-code/ui/core";
import { Button, DiffView, IconButton, KestrelMark } from "@kestrel-code/ui/react";
import {
  ChevronRight,
  FileDiff,
  Globe,
  Layers,
  Square,
  Undo2,
} from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type HelperItem, type HelperRow, helperTrees, type SessionView } from "../lib/desk";
import { modelName, taskNote, taskState } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import type { BackgroundTask, InspectorSnapshot } from "../types";
import { AnsiOutput } from "./AnsiOutput";
import { MarkdownView } from "./MarkdownView";
import { Tail, TimeTail, useNow } from "./Tail";
import { StepTitle, TraceList } from "./TraceView";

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
        <div className="text-k-subtle">
          <FileDiff size={22} strokeWidth={1.5} />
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
  onOpenFile?: (path: string) => void;
  /** The folder of the project, which paths leave out. */
  root?: string;
}

/** Sub-agent processes (with input and output) and background shell commands. */
export function Backgrounds({
  tasks,
  helpers,
  selected,
  onSelect,
  onStopTask,
  onOpenPage,
  onOpenFile,
  root,
}: BackgroundsProps) {
  const [showsFinished, setShowsFinished] = useState(false);

  if (tasks.length === 0 && helpers.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="text-k-subtle">
          <Layers size={22} strokeWidth={1.5} />
        </div>
        <p className="mt-3 max-w-[28ch] text-k-ui text-k-muted">
          Nothing runs in the background. Sub-agents and long commands appear here.
        </p>
      </div>
    );
  }

  // One that is done stays below the one that started it for as long as that one works.
  const trees = helperTrees(helpers);
  const isActive = (tree: HelperRow[]) => tree.some(({ helper }) => !helper.done);
  const running = tasks.filter((task) => task.state === "running");
  const ended = tasks.filter((task) => task.state !== "running");
  const activeHelpers = trees.filter(isActive).flat();
  const endedHelpers = trees.filter((tree) => !isActive(tree)).flat();
  const active = activeHelpers.filter(({ helper }) => !helper.done).length + running.length;
  const finished = endedHelpers.length + ended.length;
  const failed =
    endedHelpers.filter(({ helper }) => helper.failed).length +
    ended.filter((task) => task.state === "ended" && task.exitCode).length;
  const isOpen = (task: BackgroundTask) => selected?.kind === "task" && selected.id === task.id;
  const isHelperOpen = (helper: HelperItem) =>
    selected?.kind === "helper" && selected.id === helper.helperId;
  const isFinishedOpen =
    ended.some(isOpen) || endedHelpers.some(({ helper }) => isHelperOpen(helper));
  // With nothing else to see, or one of them asked for, they are not hidden.
  const isFinishedShown = showsFinished || active === 0 || isFinishedOpen;

  const helperRow = ({ helper, depth }: HelperRow) => (
    <HelperLine
      key={`helper:${helper.helperId}`}
      helper={helper}
      depth={depth}
      root={root}
      isOpen={isHelperOpen(helper)}
      onToggle={() =>
        onSelect(isHelperOpen(helper) ? null : { kind: "helper", id: helper.helperId })
      }
      onOpenFile={onOpenFile}
    />
  );
  const taskRow = (task: BackgroundTask) => (
    <TaskLine
      key={`task:${task.id}`}
      task={task}
      isOpen={isOpen(task)}
      onToggle={() => onSelect(isOpen(task) ? null : { kind: "task", id: task.id })}
      onStop={() => onStopTask(task.id)}
      onOpenPage={onOpenPage}
    />
  );

  return (
    <div className="k-scroll flex h-full flex-col gap-6 overflow-y-auto p-3">
      {active > 0 && (
        <section aria-label="Running">
          <div className="flex min-h-7 items-center justify-between pb-1.5">
            <h2 className="k-group-head pb-0!">Running {active}</h2>
            {running.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => running.forEach((task) => onStopTask(task.id))}
              >
                Stop all commands
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-2">
            {activeHelpers.map(helperRow)}
            {running.map(taskRow)}
          </ul>
        </section>
      )}
      {finished > 0 && (
        <section aria-label="Finished">
          <h2>
            <button
              type="button"
              className="k-group-head cursor-pointer rounded-k-sm hover:text-k-text"
              aria-expanded={isFinishedShown}
              disabled={active === 0}
              onClick={() => {
                if (isFinishedShown && isFinishedOpen) onSelect(null);
                setShowsFinished(!isFinishedShown);
              }}
            >
              Finished {finished}
              {failed > 0 && <span className="pl-1.5 text-k-bad">{failed} failed</span>}
              {active > 0 && <Chevron isOpen={isFinishedShown} />}
            </button>
          </h2>
          {isFinishedShown && (
            <ul className="flex flex-col gap-0.5">
              {endedHelpers.map(helperRow)}
              {ended.map(taskRow)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/** At the end of what opens in its place. */
function Chevron({ isOpen }: { isOpen: boolean }) {
  return (
    <ChevronRight
      size={14}
      aria-hidden="true"
      className={`shrink-0 text-k-subtle transition-transform motion-reduce:transition-none ${isOpen ? "rotate-90" : ""}`}
    />
  );
}

/** What was opened from somewhere else, such as the conversation, comes into view. */
function useInView(isOpen: boolean) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isOpen) ref.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);
  return ref;
}

interface HelperLineProps {
  helper: HelperItem;
  depth: number;
  root?: string;
  isOpen: boolean;
  onToggle: () => void;
  onOpenFile?: (path: string) => void;
}

/** A sub-agent. The bird is with it, and beats its wings while the sub-agent works. */
function HelperLine({ helper, depth, root, isOpen, onToggle, onOpenFile }: HelperLineProps) {
  const isRunning = !helper.done;
  const ref = useInView(isOpen);
  const count = helper.traces.length || helper.steps.length;
  const steps = `${count} ${count === 1 ? "step" : "steps"}`;
  const now = isRunning ? helper.traces.findLast((trace) => trace.status === "running") : undefined;
  const bird = isRunning ? "text-k-accent" : helper.failed ? "text-k-bad" : "text-k-subtle";
  const details = [
    helper.model && modelName(helper.model),
    helper.costUsd ? formatUsd(helper.costUsd) : "",
  ].filter(Boolean);
  return (
    <li
      className="background"
      data-running={isRunning || undefined}
      data-open={isOpen || undefined}
      style={depth > 0 ? { marginLeft: `${depth * 20}px` } : undefined}
    >
      <div className="flex items-center">
        <button
          ref={ref}
          type="button"
          className="background-head"
          aria-expanded={isOpen}
          title={isOpen ? undefined : helper.input || helper.role}
          onClick={onToggle}
        >
          <KestrelMark size={16} working={isRunning} className={bird} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate">
                {depth > 0 && <span className="sr-only">Nested sub-agent: </span>}
                {helper.role || "Sub-agent"}
              </span>
              <Chevron isOpen={isOpen} />
            </span>
            {!isOpen && (now || helper.input) && (
              <span className="mt-0.5 block truncate text-k-small text-k-muted">
                {now ? <StepTitle name={now.name} args={now.args} status="running" root={root} /> : helper.input?.replaceAll("`", "")}
              </span>
            )}
          </span>
          <span
            className={`shrink-0 text-k-small tabular-nums ${helper.failed ? "text-k-bad" : "text-k-muted"}`}
          >
            {isRunning ? (count > 0 ? steps : "Starting") : helper.failed ? "Failed" : "Done"}
          </span>
        </button>
      </div>
      {isRunning && (
        <div className="pl-[26px]">
          <Tail
            bars={helper.traces.filter((trace) => trace.status !== "running").length}
            title="One bar for each step"
          />
        </div>
      )}
      {isOpen && (
        <div className="can-select flex flex-col gap-3 pr-3.5 pb-4 pl-10">
          {helper.input && (
            <div className="text-k-muted">
              <MarkdownView text={helper.input} />
            </div>
          )}
          {helper.thinking.trim() && (
            <Fold label="Thinking">
              <div className="text-k-muted">
                <MarkdownView text={helper.thinking.trim()} streaming={isRunning} />
              </div>
            </Fold>
          )}
          {count > 0 && (
            <Fold label={steps}>
              {helper.traces.length > 0 ? (
                <TraceList
                  traces={helper.traces}
                  root={root}
                  onOpenFile={onOpenFile && ((path) => onOpenFile(path))}
                />
              ) : (
                <p className="text-k-muted whitespace-pre-wrap">{helper.steps.join("\n")}</p>
              )}
            </Fold>
          )}
          {helper.output.trim() && (
            <div className="border-t border-k-border pt-3">
              <MarkdownView text={helper.output.trim()} streaming={isRunning} />
            </div>
          )}
          {details.length > 0 && (
            <p className="text-k-small text-k-muted">{details.join(", ")}</p>
          )}
        </div>
      )}
    </li>
  );
}

/** More of the same thing, which is there for whoever wants to know. */
function Fold({ label, children }: { label: string; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1 rounded-k-sm text-k-muted hover:text-k-text"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {label}
        <Chevron isOpen={isOpen} />
      </button>
      {isOpen && <div className="pt-1.5">{children}</div>}
    </div>
  );
}

interface TaskLineProps {
  task: BackgroundTask;
  isOpen: boolean;
  onToggle: () => void;
  onStop: () => void;
  onOpenPage: (url: string) => void;
}

/** A command in the background. It opens in its place, with all that it wrote. */
function TaskLine({ task, isOpen, onToggle, onStop, onOpenPage }: TaskLineProps) {
  const isRunning = task.state === "running";
  const now = useNow(isRunning);
  const ref = useInView(isOpen);
  const name = task.label ?? task.command;
  const served = isRunning && isOpen ? localPages(task.output) : [];
  return (
    <li className="background" data-running={isRunning || undefined} data-open={isOpen || undefined}>
      <div className="flex items-center">
        <button
          ref={ref}
          type="button"
          className="background-head"
          aria-expanded={isOpen}
          title={task.command}
          onClick={onToggle}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className={`truncate ${task.label ? "" : "font-mono text-[0.92em]"}`}>{name}</span>
            <Chevron isOpen={isOpen} />
          </span>
          <span
            className={`shrink-0 text-k-small tabular-nums ${task.exitCode ? "text-k-bad" : "text-k-muted"}`}
          >
            {isOpen && !isRunning ? taskState(task, now) : taskNote(task, now)}
          </span>
        </button>
        {isRunning && (
          <IconButton label={`Stop ${name}`} className="mr-2" onClick={onStop}>
            <Square size={12} fill="currentColor" />
          </IconButton>
        )}
      </div>
      {isRunning && <TimeTail ms={now - task.startedAt * 1000} />}
      {isOpen && (
        <div className="px-3.5 pb-3.5">
          <p className="can-select font-mono text-[12px] leading-[1.6] text-k-muted whitespace-pre-wrap wrap-anywhere">
            <span aria-hidden="true" className="text-k-subtle select-none">$ </span>
            {task.command}
          </p>
          {served.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2.5">
              {served.map((url) => (
                <Button key={url} size="sm" onClick={() => onOpenPage(url)}>
                  <Globe size={13} />
                  Open {hostOf(url)}
                </Button>
              ))}
            </div>
          )}
          <div className="mt-3 border-t border-k-border pt-3">
            {task.output ? (
              <Output text={task.output} />
            ) : (
              <p className="text-k-small text-k-muted">
                {isRunning ? "It has not written anything yet." : "No output."}
              </p>
            )}
          </div>
        </div>
      )}
    </li>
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
      className="can-select k-scroll max-h-[min(420px,52vh)] overflow-y-auto font-mono text-[12px] leading-[1.6] whitespace-pre-wrap wrap-anywhere"
      onScroll={(e) => {
        const box = e.currentTarget;
        follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 20;
      }}
    >
      <AnsiOutput text={text} />
    </pre>
  );
}
