import { Button, FilePath, LineCount } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight, FileDiff, FileText, Undo2 } from "lucide-react";
import React, { useMemo, useState } from "react";
import type { TurnFileChange } from "../lib/steps";

export interface TurnChangesCardProps {
  files: TurnFileChange[];
  onOpenFile: (path: string) => void;
  onOpenDiff: () => void;
  canUndo?: boolean;
  undoDisabled?: boolean;
  onUndo?: () => void;
}

/**
 * Compact collapsible edited-files checkpoint card rendered below a turn's reply.
 * Lists every file modified in that turn with clickable FileView links, Diff jump, and Undo.
 */
export function TurnChangesCard({
  files,
  onOpenFile,
  onOpenDiff,
  canUndo = false,
  undoDisabled = false,
  onUndo,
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
    <div className="overflow-hidden rounded-k-md border border-k-border bg-k-surface-subtle/50">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-k-sm px-1 py-0.5 text-left text-k-ui text-k-muted hover:text-k-text"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? (
            <ChevronDown size={13} className="shrink-0 text-k-subtle" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-k-subtle" />
          )}
          <FileDiff size={13} className="shrink-0 text-k-slate" />
          <span className="truncate font-medium text-k-text">
            {files.length} {files.length === 1 ? "file" : "files"} edited
          </span>
          {(totals.added > 0 || totals.removed > 0) && (
            <LineCount added={totals.added} removed={totals.removed} />
          )}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onOpenDiff}>
            Diff
          </Button>
          {canUndo && onUndo && (
            <Button variant="ghost" size="sm" disabled={undoDisabled} onClick={onUndo}>
              <Undo2 size={12} />
              Undo
            </Button>
          )}
        </div>
      </div>
      {open && (
        <ul className="border-t border-k-border px-1.5 py-1" aria-label="Edited files">
          {files.map((file) => (
            <li key={file.path}>
              <button
                type="button"
                className="k-row py-1!"
                title={file.path}
                onClick={() => onOpenFile(file.path)}
              >
                <FileText size={13} className="shrink-0 text-k-muted" />
                <FilePath path={file.path} />
                {(file.added > 0 || file.removed > 0) && (
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    <LineCount added={file.added} removed={file.removed} />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
