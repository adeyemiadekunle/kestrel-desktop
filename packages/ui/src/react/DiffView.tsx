import { clsx } from "clsx";
import React, { useMemo, useState } from "react";
import { type DiffFile, type DiffLine, parseUnifiedDiff } from "../core/diff.js";
import { Badge } from "./Badge.js";
import { IconButton } from "./Button.js";
import { ChevronIcon, OpenIcon, UndoIcon } from "./icons.js";
import { FilePath } from "./FilePath.js";
import { LineCount } from "./Trail.js";

export interface DiffViewProps {
  diff: string;
  emptyLabel?: string;
  /** Adds a button to each file that is there, for opening it. */
  onOpen?: (path: string) => void;
  /** Adds a per-file revert button to each file header. */
  onUndoFile?: (path: string) => void;
  /** Disables per-file revert while a turn is running. */
  undoDisabled?: boolean;
  /** Shown at the end of the line that sums up the changes. */
  actions?: React.ReactNode;
}

/** Longer files start closed, and show a part at a time. */
const LONG = 400;

export function DiffView({
  diff,
  emptyLabel = "No file changes.",
  onOpen,
  onUndoFile,
  undoDisabled = false,
  actions,
}: DiffViewProps) {
  const { files, totalAdditions, totalDeletions } = useMemo(() => parseUnifiedDiff(diff), [diff]);
  if (files.length === 0) return <p className="k-diff-empty">{emptyLabel}</p>;
  return (
    <div className="k-diff">
      <div className="k-pane-head">
        <span>{files.length === 1 ? "1 file" : `${files.length} files`}</span>
        <LineCount added={totalAdditions} removed={totalDeletions} />
        <span className="k-pane-actions">{actions}</span>
      </div>
      {files.map((file, index) => (
        <FileChanges
          key={`${file.path}:${index}`}
          file={file}
          onOpen={onOpen}
          onUndoFile={onUndoFile}
          undoDisabled={undoDisabled}
        />
      ))}
    </div>
  );
}

function FileChanges({
  file,
  onOpen,
  onUndoFile,
  undoDisabled,
}: { file: DiffFile } & Pick<DiffViewProps, "onOpen" | "onUndoFile" | "undoDisabled">) {
  const [open, setOpen] = useState(file.lines.length <= LONG);
  const [shown, setShown] = useState(LONG);
  const left = file.lines.length - shown;
  return (
    <section className="k-file">
      <div className="k-file-bar">
        <button
          type="button"
          className="k-file-head"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          title={file.oldPath ? `${file.oldPath}, now ${file.path}` : file.path}
        >
          <ChevronIcon open={open} />
          <FilePath path={file.path} />
          {file.status !== "changed" && (
            <Badge tone={file.status === "deleted" ? "bad" : "slate"}>{file.status}</Badge>
          )}
          <LineCount added={file.additions} removed={file.deletions} />
        </button>
        {onUndoFile && (
          <IconButton
            label={`Revert ${file.path}`}
            disabled={undoDisabled}
            onClick={() => onUndoFile(file.path)}
          >
            <UndoIcon />
          </IconButton>
        )}
        {onOpen && file.status !== "deleted" && (
          <IconButton label={`Open ${file.path}`} onClick={() => onOpen(file.path)}>
            <OpenIcon />
          </IconButton>
        )}
      </div>
      {open && (
        <div className="k-diff-lines">
          {file.lines.length === 0 && (
            <div className="k-diff-line-note">
              {file.binary
                ? "Not a text file, so its changes cannot be shown."
                : "Its content is the same."}
            </div>
          )}
          {file.lines.slice(0, shown).map((line, index) => (
            <Line key={index} line={line} first={index === 0} />
          ))}
          {left > 0 && (
            <div className="k-diff-more">
              <button type="button" className="k-link" onClick={() => setShown(shown + LONG * 4)}>
                Show {Math.min(left, LONG * 4)} more lines
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Line({ line, first }: { line: DiffLine; first: boolean }) {
  // The numbers of the lines say where it goes on.
  if (line.kind === "hunk") return first ? null : <div className="k-diff-gap" />;
  if (line.kind === "note") return <div className="k-diff-line-note">{line.text}</div>;
  const sign = { add: "+", del: "−", ctx: " " }[line.kind];
  return (
    <div className={clsx("k-diff-line", `k-diff-line-${line.kind}`)}>
      <span className="k-diff-ln">{line.newLine ?? line.oldLine}</span>
      <span className="k-diff-text" data-sign={sign}>
        {line.text}
      </span>
    </div>
  );
}
