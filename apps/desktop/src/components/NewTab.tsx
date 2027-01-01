import { FilePath } from "@kestrel-code/ui/react";
import {
  FileDiff,
  FileText,
  FolderTree,
  Globe,
  Layers,
  type LucideIcon,
  Search,
  Terminal,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import type { HelperItem } from "../lib/desk";
import { addressOf, type Content, hostOf, isLocal, pageAt } from "../lib/panel";
import { TERMINAL_KEYS } from "../lib/shortcuts";
import type { BackgroundTask } from "../types";

export interface NewTabProps {
  /** Pages that commands in the background say they serve. */
  served: string[];
  helpers: HelperItem[];
  tasks: BackgroundTask[];
  onLookupFiles: (query: string) => Promise<string[]>;
  onOpen: (what: Content) => void;
  /** Whether the user asked for this tab. Otherwise they may be writing a message. */
  takesFocus: boolean;
}

interface Choice {
  label: string;
  icon: LucideIcon;
  what: Content;
  /** At the end of its line: the shortcut, or how much of it there is. */
  note?: string;
}

const VIEWS: Choice[] = [
  { label: "Changes", icon: FileDiff, what: { kind: "changes" } },
  { label: "Files", icon: FolderTree, what: { kind: "files" } },
  { label: "Terminal", icon: Terminal, what: { kind: "terminal" }, note: TERMINAL_KEYS },
  { label: "Backgrounds", icon: Layers, what: { kind: "backgrounds" } },
];

export function NewTab({
  served,
  helpers,
  tasks,
  onLookupFiles,
  onOpen,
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
  const running =
    helpers.filter((helper) => !helper.done).length +
    tasks.filter((task) => task.state === "running").length;
  const all = VIEWS.map((view) =>
    view.what.kind === "backgrounds" && running > 0 ? { ...view, note: `${running} running` } : view,
  );
  const views = all.filter((view) => view.label.toLowerCase().startsWith(query.toLowerCase()));
  // `main.rs` is a file, and could be an address too.
  const isSure = address !== null && (isLocal(address) || /^https?:/i.test(query));
  const choices = !query
    ? [...served.map(page), ...all]
    : [
        ...(address && isSure ? [page(address)] : []),
        ...views,
        ...found,
        ...(address && !isSure ? [page(address)] : []),
      ];
  const at = Math.min(chosen, choices.length - 1);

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
        <div className="k-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
          {/* What was found is a list. The views alone are in the middle, a little above it. */}
          <div
            id="new-tab-choices"
            role="listbox"
            aria-label="What to open"
            className={query ? "" : "mx-auto my-auto w-full max-w-[300px] pb-[12vh]"}
          >
            {choices.map(({ label, icon: Icon, what, note }, index) => (
              <React.Fragment key={`${what.kind} ${label}`}>
                {!query && served.length > 0 && index === 0 && (
                  <p role="presentation" className="k-group-head">
                    Running servers
                  </p>
                )}
                {!query && served.length > 0 && index === served.length && (
                  <p role="presentation" className="k-group-head pt-4!">
                    Views
                  </p>
                )}
                <div
                  id={`new-tab-${index}`}
                  role="option"
                  aria-selected={index === at}
                  className={`k-row ${query ? "" : "min-h-10! gap-3!"}`}
                  onClick={() => onOpen(what)}
                >
                  <Icon size={16} className="shrink-0 text-k-muted" />
                  {what.kind === "file" ? (
                    <FilePath path={what.path} />
                  ) : (
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                  )}
                  {note && <span className="shrink-0 text-k-small text-k-muted">{note}</span>}
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      ) : (
        <p className="p-[16px] text-k-muted">Nothing found.</p>
      )}
    </div>
  );
}
