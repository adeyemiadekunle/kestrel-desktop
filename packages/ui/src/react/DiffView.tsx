import { clsx } from "clsx";
import React, { useMemo } from "react";
import { parseUnifiedDiff } from "../core/diff.js";

export interface DiffViewProps {
  diff: string;
  emptyLabel?: string;
}

export function DiffView({ diff, emptyLabel = "No file changes." }: DiffViewProps) {
  const summary = useMemo(() => parseUnifiedDiff(diff), [diff]);

  if (summary.files.length === 0) {
    return (
      <div style={{ color: "var(--k-text-subtle)", fontSize: 12.5, padding: "8px 2px" }}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {summary.files.map((file) => (
        <div key={file.path} className="k-diff">
          <div className="k-diff-file-header">
            <span>{file.path}</span>
            <span style={{ display: "inline-flex", gap: 8, fontSize: 11 }}>
              <span style={{ color: "var(--k-good)" }}>+{file.additions}</span>
              <span style={{ color: "var(--k-bad)" }}>-{file.deletions}</span>
            </span>
          </div>
          <div className="k-scroll" style={{ maxHeight: 360, overflow: "auto" }}>
            {file.lines.map((line, idx) =>
              line.kind === "hunk" ? (
                <div key={idx} className="k-diff-line-hunk">
                  {line.text}
                </div>
              ) : (
                <div
                  key={idx}
                  className={clsx(
                    "k-diff-line",
                    line.kind === "add" && "k-diff-line-add",
                    line.kind === "del" && "k-diff-line-del",
                  )}
                >
                  <span className="k-diff-ln">{line.oldLine ?? ""}</span>
                  <span className="k-diff-ln">{line.newLine ?? ""}</span>
                  <span>{line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</span>
                  <span>{line.text}</span>
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
