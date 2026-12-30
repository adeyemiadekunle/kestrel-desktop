import { formatDuration } from "@kestrel-code/ui/core";
import { Button, IconButton, Working } from "@kestrel-code/ui/react";
import { ArrowDown, Check, Copy, Undo2 } from "lucide-react";
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChatItem, SessionView } from "../lib/desk";
import { isAboutKeys, isUsageLimit } from "../lib/names";
import { answeredQuestions, latestPlan, partsOf, turnFileChanges } from "../lib/steps";
import type { PromptImage } from "../types";
import { AnsweredQuestionsCard } from "./AnsweredQuestionsCard";
import { MarkdownView } from "./MarkdownView";
import { StepTitle, TraceTimeline } from "./TraceView";
import { TurnChangesCard } from "./TurnChangesCard";

export type Own = Extract<ChatItem, { kind: "user" }>;
/** Something the user said, or everything that Kestrel did until the user said more. */
type Run = { id: number; own?: Own; work: ChatItem[] };

function groupRuns(items: ChatItem[], running: boolean): Run[] {
  const runs: Run[] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (item.kind === "user") runs.push({ id: item.id, own: item, work: [] });
    else if (last && !last.own) last.work.push(item);
    else runs.push({ id: item.id, work: [item] });
  }
  // The bird needs a place.
  if (running && (runs.length === 0 || runs.at(-1)?.own)) runs.push({ id: 0, work: [] });
  return runs;
}

export interface ChatViewProps {
  view: SessionView;
  onOpenKeys: () => void;
  onContinue: () => void;
  onGoBack: (item: Own) => void;
  onOpenHelper?: (helperId: number) => void;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
  onOpenDiff?: () => void;
  canUndo?: boolean;
  onUndo?: () => void;
}

export function ChatView({
  view,
  onOpenKeys,
  onContinue,
  onGoBack,
  onOpenHelper,
  onOpenFile,
  onOpenDiff,
  canUndo = false,
  onUndo,
}: ChatViewProps) {
  const { items, status, since } = view;
  const { running, stopping, workspace } = view.snapshot;
  const runs = useMemo(() => groupRuns(items, running), [items, running]);
  const { ref, isAway, toEnd } = useStickyEnd(items, running);
  const last = items.at(-1);
  const step = last?.kind === "step" && last.status === "running" ? last : null;
  const working = running && (
    <Working>
      <span className="min-w-0 truncate">
        {stopping ? (
          "Stopping"
        ) : step ? (
          <StepTitle name={step.name} args={step.args} status={step.status} root={workspace} />
        ) : (
          status || "Working"
        )}
        <Elapsed since={since} />
      </span>
    </Working>
  );

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={ref}
        className="k-scroll h-full overflow-y-auto px-6 pt-6 pb-6 [scrollbar-gutter:stable_both-edges]"
      >
        <div className="can-select mx-auto flex max-w-[740px] flex-col gap-6">
          {runs.map((run, index) => {
            if (run.own) {
              return <Said key={run.id} item={run.own} onGoBack={running ? undefined : onGoBack} />;
            }
            const runAnswers = answeredQuestions(run.work);
            const streamItems = run.work.filter(
              (item) => !(item.kind === "step" && item.name === "ask_user" && item.status === "ok"),
            );
            const rawParts = partsOf(streamItems);
            // If a trailing work block only updates `task_plan` (no other tools/thoughts), fold its
            // updated plan steps onto the last real work block so the stream stays clean.
            const trailingPlanOnly =
              rawParts.length >= 2 &&
              rawParts.at(-1)?.kind === "work" &&
              (rawParts.at(-1) as Extract<(typeof rawParts)[number], { kind: "work" }>).items.every(
                (i) => i.kind === "step" && (i.name === "task_plan" || i.name === "exit_plan_mode"),
              );
            const runParts = trailingPlanOnly ? rawParts.slice(0, -1) : rawParts;
            const trailingPlan = trailingPlanOnly
              ? latestPlan(
                  (rawParts.at(-1) as Extract<(typeof rawParts)[number], { kind: "work" }>).items,
                )
              : [];
            const lastWorkIndex = runParts.findLastIndex((part) => part.kind === "work");
            const edited = turnFileChanges(run.work, workspace);
            const isLastRun = index === runs.length - 1;
            const turnText = run.work
              .filter((item): item is Extract<ChatItem, { kind: "text" }> => item.kind === "text")
              .map((item) => item.text.trim())
              .filter(Boolean)
              .join("\n\n");
            const turnDurationMs = run.work.reduce(
              (sum, item) => sum + (item.kind === "step" && item.durationMs ? item.durationMs : 0),
              0,
            );
            const isTurnComplete = !(isLastRun && running) && (Boolean(turnText) || edited.length > 0);
            return (
              <div key={run.id} className="reply">
                {runParts.map((part, partIdx) => {
                  if (part.kind === "work") {
                    const partPlan =
                      partIdx === lastWorkIndex && trailingPlan.length > 0
                        ? trailingPlan
                        : latestPlan(part.items);
                    return (
                      <TraceTimeline
                        key={part.id}
                        items={part.items}
                        root={workspace}
                        planSteps={partPlan}
                        onOpenHelper={onOpenHelper}
                        onOpenFile={onOpenFile}
                      />
                    );
                  }
                  return (
                    <Entry
                      key={part.id}
                      item={part}
                      running={part.kind === "error" ? running : false}
                      onOpenKeys={onOpenKeys}
                      onContinue={onContinue}
                      onOpenFile={onOpenFile}
                    />
                  );
                })}
                {runAnswers.length > 0 && (
                  <AnsweredQuestionsCard items={runAnswers} onOpenFile={onOpenFile} />
                )}
                {edited.length > 0 && onOpenFile && onOpenDiff && (
                  <TurnChangesCard
                    files={edited}
                    onOpenFile={(path) => onOpenFile(path)}
                    onOpenDiff={onOpenDiff}
                  />
                )}
                {isLastRun && working}
                {isTurnComplete && (
                  <TurnFooter
                    copyText={turnText}
                    durationMs={turnDurationMs}
                    canUndo={isLastRun && canUndo && Boolean(onUndo)}
                    onUndo={onUndo}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {isAway && (
        <IconButton
          label="Scroll to latest"
          className="absolute! bottom-3 left-1/2 -translate-x-1/2 rounded-full! border border-k-border bg-k-surface-hover! text-k-text! shadow-k-md hover:bg-k-surface!"
          onClick={toEnd}
        >
          <ArrowDown size={14} />
        </IconButton>
      )}
    </div>
  );
}

/** How long the turn takes, once that is worth to know. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return since > 0 && now - since > 3000 ? ` for ${formatDuration(now - since)}` : null;
}

/** Follows what is new, unless the user has scrolled up to read. */
function useStickyEnd(items: ChatItem[], running: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const follows = useRef(true);
  const [isAway, setIsAway] = useState(false);

  const toEnd = () => {
    follows.current = true;
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  };
  // What the user says themself, they want to see.
  const lastOwn = items.findLast((item) => item.kind === "user" && item.steer !== "seen")?.id;
  useLayoutEffect(toEnd, [lastOwn]);
  useLayoutEffect(() => {
    if (follows.current) toEnd();
  }, [items, running]);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const look = () => {
      const isAtEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      follows.current = isAtEnd;
      setIsAway(!isAtEnd);
    };
    box.addEventListener("scroll", look, { passive: true });
    // The box gets lower when the composer grows, or a question comes up.
    const size = new ResizeObserver(() => {
      if (follows.current) toEnd();
    });
    size.observe(box);
    return () => {
      box.removeEventListener("scroll", look);
      size.disconnect();
    };
  }, []);
  return { ref, isAway, toEnd };
}

export function Images({ images }: { images: PromptImage[] }) {
  if (images.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {images.map((image, index) => (
        <img
          key={index}
          src={`data:${image.mediaType};base64,${image.dataBase64}`}
          alt={`Image ${index + 1} of this message`}
          className="max-h-40 rounded-k-sm"
        />
      ))}
    </div>
  );
}

interface SaidProps {
  item: Own;
  /** Missing while Kestrel works. */
  onGoBack?: (item: Own) => void;
}

const Said = memo(function Said({ item, onGoBack }: SaidProps) {
  return (
    <section aria-label="You" className="group flex items-start justify-end gap-1 pl-12">
      {onGoBack && !item.steer && (
        <IconButton
          label="Go back to before this message"
          className="mt-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => onGoBack(item)}
        >
          <Undo2 size={14} />
        </IconButton>
      )}
      <div className="flex min-w-0 flex-col gap-2 rounded-k-lg border border-k-border bg-k-surface-subtle/85 px-4 py-2.5">
        <Images images={item.images} />
        {item.text && (
          <p className="text-k-read leading-[1.55] text-k-text whitespace-pre-wrap wrap-anywhere">
            {item.text}
          </p>
        )}
        {item.steer === "waiting" && (
          <p className="text-k-small text-k-muted">Kestrel sees this at its next step.</p>
        )}
      </div>
    </section>
  );
});

interface EntryProps {
  item: ChatItem;
  running: boolean;
  onOpenKeys: () => void;
  onContinue: () => void;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}

const Entry = memo(function Entry({
  item,
  running,
  onOpenKeys,
  onContinue,
  onOpenFile,
}: EntryProps) {
  switch (item.kind) {
    case "text":
      return <Reply text={item.text} open={item.open} onOpenFile={onOpenFile} />;
    case "note":
      return <p className="text-k-ui text-k-muted whitespace-pre-wrap">{item.text}</p>;
    case "error": {
      const aboutKeys = isAboutKeys(item.text);
      const usageLimit = !aboutKeys && isUsageLimit(item.text);
      return (
        <div role="alert" className="k-notice k-notice-bad">
          <p className="whitespace-pre-wrap">{item.text}</p>
          {aboutKeys && (
            <Button size="sm" onClick={onOpenKeys}>
              Open models
            </Button>
          )}
          {usageLimit && (
            <Button size="sm" variant="primary" disabled={running} onClick={onContinue}>
              Continue
            </Button>
          )}
        </div>
      );
    }
    default:
      return null;
  }
});

/** Copies, and says so for a moment. */
function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return [copied, (text) => void navigator.clipboard.writeText(text).then(() => setCopied(true))];
}

const Reply = memo(function Reply({
  text,
  open,
  onOpenFile,
}: {
  text: string;
  open: boolean;
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}) {
  return <MarkdownView text={text} streaming={open} onOpenFile={onOpenFile} />;
});

/** Single compact icon-only footer at the end of each completed assistant turn. */
function TurnFooter({
  copyText,
  durationMs,
  canUndo,
  onUndo,
}: {
  copyText: string;
  durationMs: number;
  canUndo: boolean;
  onUndo?: () => void;
}) {
  const [copied, copy] = useCopied();
  if (!copyText && !canUndo && durationMs <= 0) return null;

  return (
    <div className="flex items-center gap-1 pt-0.5 text-k-subtle">
      {copyText && (
        <IconButton label={copied ? "Copied" : "Copy reply"} onClick={() => copy(copyText)}>
          {copied ? <Check size={13} className="text-k-good" /> : <Copy size={13} />}
        </IconButton>
      )}
      {canUndo && onUndo && (
        <IconButton label="Undo changes from this turn" onClick={onUndo}>
          <Undo2 size={13} />
        </IconButton>
      )}
      {durationMs > 0 && (
        <span className="pl-1 text-k-small tabular-nums">{formatDuration(durationMs)}</span>
      )}
    </div>
  );
}
