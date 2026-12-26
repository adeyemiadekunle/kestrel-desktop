import { formatDuration } from "@kestrel-code/ui/core";
import { Button, IconButton, ThinkingBlock, ToolCard, Trail } from "@kestrel-code/ui/react";
import {
  ArrowDown,
  Check,
  Copy,
  FileText,
  Globe,
  ListTodo,
  type LucideIcon,
  Pencil,
  Search,
  SquareTerminal,
  Undo2,
  Users,
  Wrench,
} from "lucide-react";
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ChatItem, describeStep, type SessionView, type StepWords } from "../lib/desk";
import { renderSafeMarkdown } from "../lib/markdown";
import { isAboutKeys } from "../lib/names";
import type { PromptImage } from "../types";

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
  // The bird needs a line to hover at.
  if (running && (runs.length === 0 || runs.at(-1)?.own)) runs.push({ id: 0, work: [] });
  return runs;
}

export interface ChatViewProps {
  view: SessionView;
  onOpenKeys: () => void;
  onGoBack: (item: Own) => void;
}

export function ChatView({ view, onOpenKeys, onGoBack }: ChatViewProps) {
  const { items, status, since } = view;
  const { running, stopping, workspace } = view.snapshot;
  const runs = useMemo(() => groupRuns(items, running), [items, running]);
  const { ref, isAway, toEnd } = useStickyEnd(items, running);
  // A step that runs says itself what it does.
  const last = items.at(-1);
  const isStep = last?.kind === "step" && last.status === "running";
  const doing = stopping ? "Stopping" : isStep ? "Working" : status || "Working";
  const working = running && (
    <span>
      {doing}
      <Elapsed since={since} />
    </span>
  );
  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} className="k-scroll h-full overflow-y-auto px-8 pt-6 pb-8">
        <div className="can-select mx-auto flex max-w-[760px] flex-col gap-6">
          {runs.map((run, index) =>
            run.own ? (
              <Said key={run.id} item={run.own} onGoBack={running ? undefined : onGoBack} />
            ) : (
              <Trail key={run.id} working={index === runs.length - 1 && working}>
                {run.work.map((item) => (
                  <Entry key={item.id} item={item} root={workspace} onOpenKeys={onOpenKeys} />
                ))}
              </Trail>
            ),
          )}
        </div>
      </div>
      {isAway && (
        <Button
          size="sm"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-k-md"
          onClick={toEnd}
        >
          <ArrowDown size={13} />
          Latest
        </Button>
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
          className="mt-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => onGoBack(item)}
        >
          <Undo2 size={14} />
        </IconButton>
      )}
      <div className="flex min-w-0 flex-col gap-2 rounded-k-lg bg-k-slate-soft px-4 py-3">
        <Images images={item.images} />
        {item.text && (
          <p className="text-k-read leading-[1.55] whitespace-pre-wrap wrap-anywhere">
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
  root: string;
  onOpenKeys: () => void;
}

const Entry = memo(function Entry({ item, root, onOpenKeys }: EntryProps) {
  switch (item.kind) {
    case "text":
      return <Reply text={item.text} open={item.open} />;
    case "thinking":
      return <ThinkingBlock text={item.text} streaming={item.open} />;
    case "step":
      return <Step item={item} root={root} />;
    case "helper":
      return (
        <ToolCard
          name={item.role}
          icon={<Users size={14} />}
          title={`${item.done ? "A helper is done" : "A helper works"}: ${item.role}`}
          status={item.done ? "ok" : "running"}
          outputText={item.steps.join("\n")}
        />
      );
    case "note":
      return <p className="text-k-ui text-k-muted whitespace-pre-wrap">{item.text}</p>;
    case "error":
      return (
        <div role="alert" className="k-notice k-notice-bad">
          <p className="whitespace-pre-wrap">{item.text}</p>
          {isAboutKeys(item.text) && (
            <Button size="sm" onClick={onOpenKeys}>
              Open models
            </Button>
          )}
        </div>
      );
    default:
      return null;
  }
});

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

function Step({ item, root }: { item: Extract<ChatItem, { kind: "step" }>; root: string }) {
  const { name, args, status, output, durationMs } = item;
  const { verb, target, code, icon } = describeStep(name, args, status, root);
  const Icon = ICONS[icon];
  const [before, after] = [args.old_string, args.new_string];
  const isEdit = typeof before === "string" && typeof after === "string" && status !== "error";
  return (
    <ToolCard
      name={name}
      icon={<Icon size={14} />}
      title={
        <>
          {verb} {code ? <code>{target}</code> : target}
        </>
      }
      status={status}
      durationMs={durationMs}
      argumentsText={inputOf(item)}
      outputText={output}
    >
      {isEdit ? <Edit before={before} after={after} /> : undefined}
    </ToolCard>
  );
}

/** What went into a step, unless its title says all of it. */
function inputOf({ args }: Extract<ChatItem, { kind: "step" }>): string {
  if (typeof args.command === "string") return args.command;
  if (typeof args.content === "string") return args.content;
  if (typeof args.patch === "string") return args.patch;
  return Object.keys(args).length > 1 ? JSON.stringify(args, null, 2) : "";
}

function Edit({ before, after }: { before: string; after: string }) {
  const lines = (text: string, kind: "add" | "del", sign: string) =>
    text === ""
      ? null
      : text.split("\n").map((line, index) => (
          <div key={`${kind}${index}`} className={`k-diff-line k-diff-line-${kind} grid-cols-1! pl-2`}>
            <span className="k-diff-text" data-sign={sign}>
              {line}
            </span>
          </div>
        ));
  return (
    <div
      className="k-diff-lines k-scroll mt-1 max-h-80 overflow-y-auto rounded-k-md border border-k-border"
      tabIndex={0}
    >
      {lines(before, "del", "−")}
      {lines(after, "add", "+")}
    </div>
  );
}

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

function Reply({ text, open }: { text: string; open: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: renderSafeMarkdown(text) }), [text]);
  const [copied, copy] = useCopied();

  // Each block of code gets a button once it is complete.
  useEffect(() => {
    if (open || !ref.current) return;
    for (const block of ref.current.querySelectorAll("pre")) {
      const code = block.textContent ?? "";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "k-btn k-btn-secondary k-btn-sm code-copy";
      button.textContent = "Copy";
      button.onclick = () =>
        navigator.clipboard.writeText(code).then(() => {
          button.textContent = "Copied";
          window.setTimeout(() => {
            button.textContent = "Copy";
          }, 1500);
        });
      block.append(button);
    }
  }, [html, open]);

  return (
    <div className="group">
      <div ref={ref} className="k-prose" dangerouslySetInnerHTML={html} />
      {!open && (
        <Button
          variant="ghost"
          size="sm"
          className="reply-copy mt-1 -ml-[9px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => copy(text)}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </Button>
      )}
    </div>
  );
}
