import { FilePath } from "@kestrel-code/ui/react";
import { FileDiff, FileText, Globe, type LucideIcon, Search, SquareTerminal } from "lucide-react";
import React, { useEffect, useState } from "react";
import { addressOf, type Content, hostOf, isLocal, pageAt } from "../lib/panel";

export interface NewTabProps {
  /** Pages that commands in the background say they serve. */
  served: string[];
  onLookupFiles: (query: string) => Promise<string[]>;
  onOpen: (what: Content) => void;
}

interface Choice {
  label: string;
  icon: LucideIcon;
  what: Content;
}

const VIEWS: Choice[] = [
  { label: "Changes", icon: FileDiff, what: { kind: "changes" } },
  { label: "Tasks", icon: SquareTerminal, what: { kind: "tasks" } },
];

export function NewTab({ served, onLookupFiles, onOpen }: NewTabProps) {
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
            autoFocus
            role="combobox"
            aria-label="Find a file or enter an address"
            aria-expanded={choices.length > 0}
            aria-controls="new-tab-choices"
            aria-activedescendant={choices.length > 0 ? `new-tab-${at}` : undefined}
            placeholder="Find a file or enter an address"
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
        <div
          id="new-tab-choices"
          role="listbox"
          aria-label="What to open"
          className="k-scroll min-h-0 flex-1 overflow-y-auto p-2"
        >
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
      ) : (
        <p className="p-[16px] text-k-muted">Nothing found.</p>
      )}
    </div>
  );
}
