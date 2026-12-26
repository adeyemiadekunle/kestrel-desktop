import { formatTokenCount, formatUsd } from "@kestrel-code/ui/core";
import { Badge, Button, ContextMeter, DiffView, Tabs } from "@kestrel-code/ui/react";
import { Undo2 } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SessionView } from "../lib/desk";
import { errorText, modelName, taskState } from "../lib/names";
import type { BackgroundTask, InspectorSnapshot, UsageReport } from "../types";

export type InspectorTab = "changes" | "context" | "tools" | "tasks";

export interface InspectorProps {
  view: SessionView;
  data: InspectorSnapshot | null;
  tasks: BackgroundTask[];
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  onUndo: () => void;
  onStopTask: (id: string) => void;
  onCompact: () => void;
  onLoadUsage: () => Promise<UsageReport>;
  onOpenSettings: (section: "integrations" | "skills") => void;
}

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: "changes", label: "Changes" },
  { id: "context", label: "Context" },
  { id: "tools", label: "Tools" },
];

export function Inspector(props: InspectorProps) {
  const { view, data, tasks, onTab } = props;
  const tabs = tasks.length > 0 ? [...TABS, { id: "tasks" as const, label: "Background" }] : TABS;
  const tab = tabs.some(({ id }) => id === props.tab) ? props.tab : "changes";
  return (
    <aside
      aria-label="Changes and context"
      className="side-panel flex w-[380px] shrink-0 flex-col border-l border-k-border bg-k-surface [&>.k-tab-panel]:flex-1 [&>.k-tab-panel]:p-4 [&>.k-tabs-bar]:h-12 [&>.k-tabs-bar]:items-end [&>.k-tabs-bar]:border-b [&>.k-tabs-bar]:border-k-border [&>.k-tabs-bar]:px-4"
    >
      <Tabs label="Changes and context" tabs={tabs} active={tab} onChange={onTab}>
        {tab === "changes" && <Changes {...props} />}
        {tab === "context" && <Context {...props} />}
        {tab === "tasks" && <Tasks {...props} />}
        {tab === "tools" && data && <Tools data={data} notes={view.snapshot.notes} onOpenSettings={props.onOpenSettings} />}
      </Tabs>
    </aside>
  );
}

function Changes({ view, data, onUndo }: InspectorProps) {
  if (!data) return null;
  const { running, turnsCompleted } = view.snapshot;
  return (
    <div className="flex flex-col gap-4">
      {data.diffNote && <p className="text-k-muted">{data.diffNote}</p>}
      <div className="can-select">
        <DiffView
          diff={data.diff}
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

function Tasks({ tasks, onStopTask }: InspectorProps) {
  return (
    <ul className="flex flex-col gap-6">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-col gap-2">
          <div className="flex items-start gap-2">
            <div className="can-select min-w-0 flex-1">
              {task.label && <p className="truncate">{task.label}</p>}
              <code className="line-clamp-2 wrap-anywhere" title={task.command}>
                {task.command}
              </code>
              <p className="text-k-small text-k-muted">{taskState(task)}</p>
            </div>
            {task.state === "running" && (
              <Button
                size="sm"
                aria-label={`Stop ${task.label ?? task.command}`}
                onClick={() => onStopTask(task.id)}
              >
                Stop
              </Button>
            )}
          </div>
          {task.output && <Output text={task.output} />}
        </li>
      ))}
    </ul>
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
      tabIndex={0}
      className="can-select k-scroll max-h-52 overflow-y-auto rounded-k-md border border-k-border p-2 text-k-small whitespace-pre-wrap wrap-anywhere"
      onScroll={(e) => {
        const box = e.currentTarget;
        follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 20;
      }}
    >
      {text}
    </pre>
  );
}

function Context({ view, data, onCompact, onLoadUsage }: InspectorProps) {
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

function Tools({ data, notes, onOpenSettings }: {
  data: InspectorSnapshot;
  notes: string[];
  onOpenSettings: InspectorProps["onOpenSettings"];
}) {
  const problems = [...data.mcpProblems, ...notes];
  return (
    <div className="flex flex-col gap-7">
      {problems.length > 0 && (
        <div className="k-notice k-notice-bad">
          <div className="flex flex-col gap-1">
            {problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </div>
        </div>
      )}
      <Section title="MCP servers" empty="None yet." onManage={() => onOpenSettings("integrations")}>
        {data.mcpServers.map((server) => (
          <Line key={server.name} name={server.name} about={server.target} />
        ))}
      </Section>
      <Section title="Skills" empty="None yet." onManage={() => onOpenSettings("skills")}>
        {data.skills.map((skill) => (
          <Line key={skill.name} name={skill.name} about={skill.description} badge={skill.source} />
        ))}
      </Section>
      <Section title="Plugins" empty="None yet." onManage={() => onOpenSettings("integrations")}>
        {data.plugins.map((plugin) => (
          <Line
            key={plugin.name}
            name={`${plugin.name} ${plugin.version}`}
            about={plugin.description}
            badge={plugin.enabled ? plugin.trust : "off"}
          />
        ))}
      </Section>
    </div>
  );
}

function Section(props: {
  title: string;
  empty: string;
  onManage: () => void;
  children: React.ReactNode[];
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="k-between">
        <h2 className="font-semibold">{props.title}</h2>
        <Button variant="ghost" size="sm" onClick={props.onManage} aria-label={`Change ${props.title}`}>
          Change
        </Button>
      </div>
      {props.children.length > 0 ? (
        <ul className="flex flex-col gap-2.5">{props.children}</ul>
      ) : (
        <p className="text-k-muted">{props.empty}</p>
      )}
    </section>
  );
}

function Line({ name, about, badge }: { name: string; about: string; badge?: string }) {
  return (
    <li className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className="truncate">{name}</p>
        <p className="line-clamp-2 text-k-small text-k-muted" title={about}>
          {about}
        </p>
      </div>
      {badge && <Badge>{badge}</Badge>}
    </li>
  );
}
