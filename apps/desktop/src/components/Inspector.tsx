import { formatTokenCount, formatUsd } from "@kestrel-code/ui/core";
import { Button, ContextMeter, DiffView, IconButton } from "@kestrel-code/ui/react";
import { ArrowLeft, ChevronRight, Globe, Undo2 } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SessionView } from "../lib/desk";
import { errorText, modelName, taskState } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import type { BackgroundTask, InspectorSnapshot, UsageReport } from "../types";

export interface InspectorProps {
  view: SessionView;
  data: InspectorSnapshot | null;
  tasks: BackgroundTask[];
  onUndo: () => void;
  onStopTask: (id: string) => void;
  onCompact: () => void;
  onLoadUsage: () => Promise<UsageReport>;
}

export function Changes({
  view,
  data,
  onUndo,
  onOpenFile,
}: InspectorProps & { onOpenFile: (path: string) => void }) {
  if (!data) return null;
  const { running, turnsCompleted } = view.snapshot;
  return (
    <div className="flex flex-col gap-4">
      {data.diffNote && <p className="text-k-muted">{data.diffNote}</p>}
      <div className="can-select">
        <DiffView
          diff={data.diff}
          onOpen={onOpenFile}
          emptyLabel="No changes. What Kestrel edits here shows up as soon as it does."
        />
      </div>
      {turnsCompleted > 0 && (
        <Button
          size="sm"
          className="self-start"
          disabled={running}
          onClick={onUndo}
          title="Puts the files back that the last turn changed"
        >
          <Undo2 size={13} />
          Undo the last turn
        </Button>
      )}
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
    return <p className="p-4 text-k-muted">Nothing runs in the background.</p>;
  }
  return (
    <ul className="k-scroll h-full overflow-y-auto p-2">
      {tasks.map((task) => (
        <li key={task.id}>
          <button
            type="button"
            className="k-row"
            autoFocus={task.id === left.current}
            onClick={() => onTask(task.id)}
          >
            <span className="min-w-0 flex-1">
              <span className={`block truncate ${task.label ? "" : "font-mono text-k-small"}`}>
                {task.label ?? task.command}
              </span>
              <span className="block text-k-small text-k-muted">{taskState(task)}</span>
            </span>
            <ChevronRight size={14} className="shrink-0 text-k-muted" />
          </button>
        </li>
      ))}
    </ul>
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
    <div className="flex h-full flex-col gap-3 p-4 pt-2">
      <div className="flex items-center gap-2">
        <IconButton label="All background commands" autoFocus className="-ml-2" onClick={onBack}>
          <ArrowLeft size={15} />
        </IconButton>
        <div className="min-w-0 flex-1">
          {task.label && <h2 className="truncate font-semibold">{task.label}</h2>}
          <p className="text-k-small text-k-muted">{taskState(task)}</p>
        </div>
        {isRunning && (
          <Button size="sm" aria-label={`Stop ${task.label ?? task.command}`} onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
      <pre
        aria-label="Script"
        tabIndex={0}
        className="can-select k-scroll max-h-[40%] shrink-0 overflow-y-auto rounded-k-md bg-k-code p-3 text-k-small whitespace-pre-wrap wrap-anywhere"
      >
        {task.command}
      </pre>
      {served.length > 0 && (
        <div className="flex flex-wrap gap-2">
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
        <p className="text-k-muted">{isRunning ? "No output yet." : "It wrote nothing."}</p>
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
      className="can-select k-scroll min-h-0 flex-1 overflow-y-auto text-k-small whitespace-pre-wrap wrap-anywhere"
      onScroll={(e) => {
        const box = e.currentTarget;
        follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 20;
      }}
    >
      {text}
    </pre>
  );
}

export function Context({ view, data, onCompact, onLoadUsage }: InspectorProps) {
  const { snapshot } = view;
  const [usage, setUsage] = useState<UsageReport | string | null>(null);
  useEffect(() => {
    if (snapshot.running) return;
    let isLate = false;
    onLoadUsage().then(
      (report) => !isLate && setUsage(report),
      (error) => !isLate && setUsage(errorText(error)),
    );
    return () => {
      isLate = true;
    };
  }, [snapshot.running, snapshot.sessionId, onLoadUsage]);

  const parts = (data?.contextParts ?? []).filter((part) => part.tokens > 0);
  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-4">
        <ContextMeter
          usedTokens={snapshot.usedTokens}
          limitTokens={snapshot.contextWindow}
          compactAt={snapshot.compactAt}
        />
        <dl className="flex flex-col gap-1.5">
          {parts.map((part) => (
            <div key={part.name} className="k-between">
              <dt className="text-k-muted first-letter:uppercase">{part.name}</dt>
              <dd>{formatTokenCount(part.tokens)}</dd>
            </div>
          ))}
        </dl>
        <p className="text-k-small text-k-muted">
          At {formatTokenCount(snapshot.compactAt)} tokens Kestrel summarizes older messages by
          itself. You can also do it before you start on something else.
        </p>
        <Button
          size="sm"
          className="self-start"
          disabled={snapshot.running || snapshot.turnsCompleted === 0}
          onClick={onCompact}
        >
          Summarize now
        </Button>
      </section>
      <section className="flex flex-col gap-1.5">
        <h2 className="font-semibold">What it costs</h2>
        <div className="k-between">
          <span className="text-k-muted">This session</span>
          <span>{formatUsd(snapshot.totalCostUsd)}</span>
        </div>
        {typeof usage === "string" && <p className="text-k-muted">{usage}</p>}
        {usage && typeof usage === "object" && (
          <>
            <div className="k-between">
              <span className="text-k-muted">All projects, last {usage.days} days</span>
              <span>{formatUsd(usage.total.cost_usd ?? 0)}</span>
            </div>
            {usage.by_model.slice(0, 6).map((row) => (
              <div key={row.name} className="k-between pl-4 text-k-small text-k-muted">
                <span className="truncate" title={row.name}>
                  {modelName(row.name)}
                </span>
                <span>{formatUsd(row.cost_usd ?? 0)}</span>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
