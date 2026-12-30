import { Button, IconButton, LineCount } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight, FileDiff, FileText, Undo2 } from "lucide-react";
import React, { useMemo, useState } from "react";
import { langFromPath } from "../lib/highlight";
import type { TurnFileChange } from "../lib/steps";

export interface TurnChangesCardProps {
  files: TurnFileChange[];
  onOpenFile: (path: string) => void;
  onOpenDiff: () => void;
  canUndo?: boolean;
  onUndoFile?: (path: string) => void;
}

const LANG_BADGE: Record<string, { text: string; tone: string }> = {
  ts: { text: "TS", tone: "text-[#58a6ff]" },
  tsx: { text: "TSX", tone: "text-[#61dafb]" },
  js: { text: "JS", tone: "text-[#f2bf4b]" },
  jsx: { text: "JSX", tone: "text-[#61dafb]" },
  rust: { text: "RS", tone: "text-[#f3955d]" },
  python: { text: "PY", tone: "text-[#6ab0f3]" },
  go: { text: "GO", tone: "text-[#5dc9e2]" },
  java: { text: "JV", tone: "text-[#f3955d]" },
  kotlin: { text: "KT", tone: "text-[#b392f0]" },
  csharp: { text: "C#", tone: "text-[#8bd197]" },
  c: { text: "C", tone: "text-[#8fc1e3]" },
  cpp: { text: "C++", tone: "text-[#8fc1e3]" },
  php: { text: "PHP", tone: "text-[#b392f0]" },
  ruby: { text: "RB", tone: "text-[#f49589]" },
  swift: { text: "SW", tone: "text-[#f3955d]" },
  dart: { text: "DT", tone: "text-[#58a6ff]" },
  css: { text: "CSS", tone: "text-[#79c0ff]" },
  html: { text: "HTM", tone: "text-[#f3955d]" },
  json: { text: "{}", tone: "text-[#f2bf4b]" },
  yaml: { text: "YML", tone: "text-[#f49589]" },
  toml: { text: "TML", tone: "text-[#9eb2c2]" },
  markdown: { text: "MD", tone: "text-[#8fc1e3]" },
  sql: { text: "SQL", tone: "text-[#8bd197]" },
  bash: { text: "SH", tone: "text-[#8bd197]" },
  dockerfile: { text: "DK", tone: "text-[#58a6ff]" },
  hcl: { text: "TF", tone: "text-[#b392f0]" },
  vue: { text: "VUE", tone: "text-[#8bd197]" },
  svelte: { text: "SV", tone: "text-[#f3955d]" },
};

function FileTypeMark({ path }: { path: string }) {
  const lang = langFromPath(path);
  const badge = LANG_BADGE[lang];
  if (!badge) {
    return <FileText size={13} className="w-5 shrink-0 text-k-muted" />;
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-flex w-5 shrink-0 items-center justify-center font-mono text-[10px] font-bold tracking-tight ${badge.tone}`}
    >
      {badge.text}
    </span>
  );
}

function splitPath(raw: string): { name: string; dir: string } {
  const clean = raw.replace(/\\/g, "/");
  const slash = clean.lastIndexOf("/");
  if (slash < 0) return { name: clean, dir: "" };
  return { name: clean.slice(slash + 1), dir: clean.slice(0, slash) };
}

/**
 * Collapsible changed-files summary card rendered below a turn's reply.
 * Shows changed file count + diff totals with a `Review` action and expandable clickable file rows.
 */
export function TurnChangesCard({
  files,
  onOpenFile,
  onOpenDiff,
  canUndo = false,
  onUndoFile,
}: TurnChangesCardProps) {
  const [open, setOpen] = useState(false);
  const totals = useMemo(
    () =>
      files.reduce(
        (acc, f) => ({ added: acc.added + f.added, removed: acc.removed + f.removed }),
        { added: 0, removed: 0 },
      ),
    [files],
  );

  if (files.length === 0) return null;

  return (
    <div className="overflow-hidden rounded-k-lg border border-k-border bg-k-surface-subtle/45">
      <div className="flex items-center gap-2 px-3.5 py-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-k-ui text-k-muted hover:text-k-text"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="truncate text-k-text">
            {files.length} {files.length === 1 ? "file" : "files"} changed
          </span>
          {(totals.added > 0 || totals.removed > 0) && (
            <LineCount added={totals.added} removed={totals.removed} />
          )}
          {open ? (
            <ChevronDown size={13} className="shrink-0 text-k-subtle" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-k-subtle" />
          )}
        </button>
        <div className="flex shrink-0 items-center">
          <Button
            variant="secondary"
            size="sm"
            className="rounded-full! px-3!"
            onClick={onOpenDiff}
          >
            <FileDiff size={13} />
            Review
          </Button>
        </div>
      </div>

      {open && (
        <ul className="flex flex-col px-1.5 pb-2" aria-label="Changed files">
          {files.map((file) => {
            const { name, dir } = splitPath(file.path);
            return (
              <li key={file.path} className="group flex items-center gap-0.5">
                <button
                  type="button"
                  className="k-row min-h-[30px]! min-w-0 flex-1 gap-2! px-2! py-1!"
                  title={file.path}
                  onClick={() => onOpenFile(file.path)}
                >
                  <FileTypeMark path={file.path} />
                  <span className="shrink-0 font-medium text-k-text">{name}</span>
                  {dir && <span className="min-w-0 flex-1 truncate text-k-small text-k-muted">{dir}</span>}
                  {(file.added > 0 || file.removed > 0) && (
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[12px]">
                      <LineCount added={file.added} removed={file.removed} />
                    </span>
                  )}
                </button>
                {canUndo && onUndoFile && (
                  <IconButton
                    label={`Revert ${name}`}
                    className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                    onClick={() => onUndoFile(file.path)}
                  >
                    <Undo2 size={12} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
