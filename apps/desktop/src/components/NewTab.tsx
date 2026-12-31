import { FilePath } from "@kestrel-code/ui/react";
import {
  CheckCircle2,
  FileDiff,
  FileText,
  FolderTree,
  Globe,
  Layers,
  Loader2,
  type LucideIcon,
  Search,
  SquareTerminal,
  Terminal,
  XCircle,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import type { HelperItem } from "../lib/desk";
import { addressOf, type Content, hostOf, isLocal, pageAt } from "../lib/panel";
import type { BackgroundTask } from "../types";
import type { SelectedBackground } from "./Inspector";

export interface NewTabProps {
  /** Pages that commands in the background say they serve. */
  served: string[];
  helpers: HelperItem[];
  tasks: BackgroundTask[];
  onLookupFiles: (query: string) => Promise<string[]>;
  onOpen: (what: Content) => void;
  onOpenBackground: (selected: SelectedBackground) => void;
  /** Whether the user asked for this tab. Otherwise they may be writing a message. */
  takesFocus: boolean;
}

interface Choice {
  label: string;
  icon: LucideIcon;
  what: Content;
}

const VIEWS: Choice[] = [
  { label: "Changes", icon: FileDiff, what: { kind: "changes" } },
  { label: "Files", icon: FolderTree, what: { kind: "files" } },
  { label: "Terminal", icon: Terminal, what: { kind: "terminal" } },
  { label: "Backgrounds", icon: Layers, what: { kind: "backgrounds" } },
];

export function NewTab({
  served,
  helpers,
  tasks,
  onLookupFiles,
  onOpen,
  onOpenBackground,
  takesFocus,
}: NewTabProps) {
  const [typed, setTyped] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [chosen, setChosen] = useState(0);
  const query = typed.trim();
  useEffect(() => {
    setChosen(0);
    if (!query) return setFiles([]);
    let isLate = false;
    const timer = window.setTimeout(() => {
      onLookupFiles(query).then(
        (found) => !isLate && setFiles(found),
        () => {},
      );
    }, 80);
    return () => {
      isLate = true;
      window.clearTimeout(timer);
    };
  }, [query, onLookupFiles]);

  const page = (url: string): Choice => ({ label: hostOf(url), icon: Globe, what: pageAt(url) });
  const address = addressOf(query);
  const found = files.map((path): Choice => ({
    label: path,
    icon: FileText,
    what: { kind: "file", path },
  }));
  const views = VIEWS.filter((view) => view.label.toLowerCase().startsWith(query.toLowerCase()));
  // `main.rs` is a file, and could be an address too.
  const isSure = address !== null && (isLocal(address) || /^https?:/i.test(query));
  const choices = !query
    ? [...served.map(page), ...VIEWS]
    : [
        ...(address && isSure ? [page(address)] : []),
        ...views,
        ...found,
        ...(address && !isSure ? [page(address)] : []),
      ];
  const at = Math.min(chosen, choices.length - 1);

  const orderedHelpers = [
    ...helpers.filter((h) => !h.done),
    ...helpers.filter((h) => h.done),
  ];
  const orderedTasks = [
    ...tasks.filter((t) => t.state === "running"),
    ...tasks.filter((t) => t.state !== "running"),
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="k-pane-head px-2!">
        <div className="relative min-w-0 flex-1">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-k-subtle"
          />
          <input
            autoFocus={takesFocus}
            role="combobox"
            aria-label="Search or enter a URL"
            aria-expanded={choices.length > 0}
            aria-controls="new-tab-choices"
            aria-activedescendant={choices.length > 0 ? `new-tab-${at}` : undefined}
            placeholder="Search or enter a URL"
            className="k-field k-field-quiet min-h-[28px]! py-[3px]! pl-7!"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (by && choices.length > 0) {
                e.preventDefault();
                setChosen((at + by + choices.length) % choices.length);
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing && choices[at]) {
                e.preventDefault();
                onOpen(choices[at].what);
              }
            }}
          />
        </div>
      </div>

      {choices.length > 0 ? (
        <div className="k-scroll min-h-0 flex-1 overflow-y-auto p-2">
          <div id="new-tab-choices" role="listbox" aria-label="What to open">
            {choices.map(({ label, icon: Icon, what }, index) => (
              <React.Fragment key={`${what.kind} ${label}`}>
                {!query && served.length > 0 && index === 0 && (
                  <p
                    role="presentation"
                    className="px-[9px] pt-1 pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase"
                  >
                    Running servers
                  </p>
                )}
                {!query && served.length > 0 && index === served.length && (
                  <p
                    role="presentation"
                    className="px-[9px] pt-3 pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase"
                  >
                    Views
                  </p>
                )}
                <div
                  id={`new-tab-${index}`}
                  role="option"
                  aria-selected={index === at}
                  className="k-row"
                  onClick={() => onOpen(what)}
                >
                  <Icon size={14} className="shrink-0 text-k-muted" />
                  {what.kind === "file" ? (
                    <FilePath path={what.path} />
                  ) : (
                    <span className="truncate">{label}</span>
                  )}
                </div>
              </React.Fragment>
            ))}
          </div>

          {!query && orderedHelpers.length > 0 && (
            <section className="mt-4" aria-label="Subagents">
              <p className="flex items-center gap-2 px-[9px] pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
                <span>Subagents</span>
                <span className="rounded-full bg-k-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-k-muted tabular-nums">
                  {orderedHelpers.length}
                </span>
              </p>
              {orderedHelpers.slice(0, 5).map((helper) => (
                <button
                  key={helper.helperId}
                  type="button"
                  className="k-row"
                  onClick={() => onOpenBackground({ kind: "helper", id: helper.helperId })}
                >
                  {!helper.done ? (
                    <Loader2 size={14} className="shrink-0 animate-spin text-k-accent" />
                  ) : helper.failed ? (
                    <XCircle size={14} className="shrink-0 text-k-bad" />
                  ) : (
                    <CheckCircle2 size={14} className="shrink-0 text-k-muted" />
                  )}
                  <span className="truncate">{helper.role || "Sub-agent"}</span>
                </button>
              ))}
            </section>
          )}

          {!query && orderedTasks.length > 0 && (
            <section className="mt-4" aria-label="Backgrounds">
              <p className="flex items-center gap-2 px-[9px] pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
                <span>Backgrounds</span>
                <span className="rounded-full bg-k-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-k-muted tabular-nums">
                  {orderedTasks.length}
                </span>
              </p>
              {orderedTasks.slice(0, 5).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="k-row"
                  onClick={() => onOpenBackground({ kind: "task", id: task.id })}
                >
                  <SquareTerminal
                    size={14}
                    className={`shrink-0 ${task.state === "running" ? "text-k-accent" : "text-k-muted"}`}
                  />
                  <span className="truncate">{task.label ?? task.command}</span>
                </button>
              ))}
              {orderedTasks.length > 1 && (
                <button
                  type="button"
                  className="px-[9px] pt-1 text-k-small text-k-muted hover:text-k-text"
                  onClick={() => onOpenBackground(null)}
                >
                  See all
                </button>
              )}
            </section>
          )}
        </div>
      ) : (
        <p className="p-[16px] text-k-muted">Nothing found.</p>
      )}
    </div>
  );
}
