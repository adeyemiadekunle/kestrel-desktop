import { clsx } from "clsx";
import React, { useMemo, useState } from "react";
import { type DiffFile, type DiffLine, parseUnifiedDiff } from "../core/diff.js";
import { Badge } from "./Badge.js";
import { IconButton } from "./Button.js";
import { ChevronIcon, OpenIcon } from "./icons.js";

export interface DiffViewProps {
  diff: string;
  emptyLabel?: string;
  /** Adds a button to each file that is there, for opening it. */
  onOpen?: (path: string) => void;
}

/** Longer files start closed, and show a part at a time. */
const LONG = 400;

export function DiffView({ diff, emptyLabel = "No file changes.", onOpen }: DiffViewProps) {
  const { files } = useMemo(() => parseUnifiedDiff(diff), [diff]);
  if (files.length === 0) return <p className="k-diff-empty">{emptyLabel}</p>;
  return (
    <div className="k-diff">
      {files.map((file, index) => (
        <FileChanges key={`${file.path}:${index}`} file={file} onOpen={onOpen} />
      ))}
    </div>
  );
}

function FileChanges({ file, onOpen }: { file: DiffFile } & Pick<DiffViewProps, "onOpen">) {
  const [open, setOpen] = useState(file.lines.length <= LONG);
  const [shown, setShown] = useState(LONG);
  const at = file.path.lastIndexOf("/") + 1;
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
          <span className="k-file-path">
            {file.path.slice(at)}
            {at > 0 && <span className="k-file-folder"> {file.path.slice(0, at - 1)}</span>}
          </span>
          {file.status !== "changed" && (
            <Badge tone={file.status === "deleted" ? "bad" : "slate"}>{file.status}</Badge>
          )}
          {file.additions > 0 && <span className="k-count-add">+{file.additions}</span>}
          {file.deletions > 0 && <span className="k-count-del">−{file.deletions}</span>}
        </button>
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
