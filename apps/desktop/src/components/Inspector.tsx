import { Button, DiffView, IconButton } from "@kestrel-code/ui/react";
import { ArrowLeft, FileDiff, Globe, Square, SquareTerminal, Undo2 } from "lucide-react";
import React, { useLayoutEffect, useRef } from "react";
import type { SessionView } from "../lib/desk";
import { taskNote, taskState } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import type { BackgroundTask, InspectorSnapshot } from "../types";

export interface InspectorProps {
  view: SessionView;
  data: InspectorSnapshot | null;
  tasks: BackgroundTask[];
  onUndo: () => void;
  onStopTask: (id: string) => void;
}

export function Changes({
  view,
  data,
  onUndo,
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
      <DiffView diff={data.diff} onOpen={onOpenFile} emptyLabel="No changes yet." actions={undo} />
    </div>
  );
}

export interface TasksProps extends Pick<InspectorProps, "tasks" | "onStopTask"> {
  /** The one that is open, if any. */
  taskId: string | null;
  onTask: (id: string | null) => void;
  onOpenPage: (url: string) => void;
}

/** The commands in the background, or one of them with all that it runs and writes. */
export function Tasks({ tasks, taskId, onTask, onStopTask, onOpenPage }: TasksProps) {
  const task = tasks.find(({ id }) => id === taskId);
  // Where the focus belongs once the list is back.
  const left = useRef<string | null>(null);
  if (task) {
    return (
      <Task
        key={task.id}
        task={task}
        onBack={() => {
          left.current = task.id;
          onTask(null);
        }}
        onStop={() => onStopTask(task.id)}
        onOpenPage={onOpenPage}
      />
    );
  }
  if (tasks.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-k-border bg-k-surface-subtle text-k-subtle">
          <SquareTerminal size={18} />
        </div>
        <p className="max-w-[28ch] text-k-ui text-k-muted">Nothing runs in the background.</p>
      </div>
    );
  }
  const groups = [
    { name: "Running", tasks: tasks.filter((task) => task.state === "running") },
    { name: "Finished", tasks: tasks.filter((task) => task.state !== "running") },
  ].filter((group) => group.tasks.length > 0);
  return (
    <div className="k-scroll flex h-full flex-col gap-5 overflow-y-auto px-[8px] py-[14px]">
      {groups.map((group) => (
        <section key={group.name} aria-label={group.name}>
          <h2 className="px-[9px] pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
            {group.name}
          </h2>
          <ul>
            {group.tasks.map((task) => {
              const isRunning = task.state === "running";
              const name = task.label ?? task.command;
              return (
                <li key={task.id} className="group relative">
                  <button
                    type="button"
                    className="k-row"
                    autoFocus={task.id === left.current}
                    title={task.command}
                    onClick={() => onTask(task.id)}
                  >
                    <span className={`min-w-0 flex-1 truncate ${task.label ? "" : "font-mono text-k-small"}`}>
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

interface TaskProps {
  task: BackgroundTask;
  onBack: () => void;
  onStop: () => void;
  onOpenPage: (url: string) => void;
}

function Task({ task, onBack, onStop, onOpenPage }: TaskProps) {
  const isRunning = task.state === "running";
  const served = isRunning ? localPages(task.output) : [];
  return (
    <div className="flex h-full flex-col">
      <div className="k-pane-head px-2!">
        <IconButton label="All background commands" autoFocus onClick={onBack}>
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
      <pre
        aria-label="Script"
        tabIndex={0}
        className="can-select k-scroll max-h-[40%] shrink-0 overflow-y-auto border-b border-k-border bg-k-code px-[16px] py-3 text-k-small whitespace-pre-wrap wrap-anywhere"
      >
        {task.command}
      </pre>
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
        <p className="px-[16px] py-3 text-k-muted">{isRunning ? "No output yet." : "It wrote nothing."}</p>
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
      className="can-select k-scroll min-h-0 flex-1 overflow-y-auto px-[16px] py-3 text-k-small whitespace-pre-wrap wrap-anywhere"
      onScroll={(e) => {
        const box = e.currentTarget;
        follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 20;
      }}
    >
      {text}
    </pre>
  );
}
