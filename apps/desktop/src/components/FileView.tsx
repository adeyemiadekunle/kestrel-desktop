import { FilePath } from "@kestrel-code/ui/react";
import React, { useEffect, useState } from "react";
import { langFromPath } from "../lib/highlight";
import { errorText } from "../lib/names";
import { api } from "../lib/tauri";
import type { ShownFile } from "../types";
import { CodeBlock } from "./CodeBlock";

export interface FileViewProps {
  workspace: string;
  path: string;
  /** Optional 1-based line (and range end) to highlight and scroll into view. */
  line?: number;
  endLine?: number;
  /** Changes whenever the file may be different. */
  version: string;
}

export function FileView({ workspace, path, line, endLine, version }: FileViewProps) {
  const [file, setFile] = useState<ShownFile | string | null>(null);
  useEffect(() => {
    let isLate = false;
    api.readFile(workspace, path).then(
      (file) => !isLate && setFile(file),
      (error) => !isLate && setFile(errorText(error)),
    );
    return () => {
      isLate = true;
    };
  }, [workspace, path, version]);
  return (
    <div className="flex h-full flex-col">
      <p className="k-pane-head can-select" title={path}>
        <FilePath path={path} />
      </p>
      {file ? (
        <Content file={file} path={path} line={line} endLine={endLine} />
      ) : (
        <p className="p-[16px] text-k-ui text-k-muted">Loading…</p>
      )}
    </div>
  );
}

function Content({
  file,
  path,
  line,
  endLine,
}: {
  file: ShownFile | string;
  path: string;
  line?: number;
  endLine?: number;
}) {
  if (typeof file === "string") {
    return (
      <div className="p-[16px]">
        <div role="alert" className="k-notice k-notice-bad">
          <p className="can-select">{file}</p>
        </div>
      </div>
    );
  }
  switch (file.kind) {
    case "text":
      if (!file.text) return <p className="p-[16px] text-k-muted">Empty file.</p>;
      return (
        <CodeBlock
          code={file.text}
          lang={langFromPath(path)}
          showLineNumbers
          highlightLines={line !== undefined ? { start: line, end: endLine } : undefined}
          allowMarkdownPreview
          fill
        />
      );
    case "image":
      return (
        <div className="k-scroll min-h-0 flex-1 overflow-auto p-[16px]">
          <img
            src={`data:${file.mediaType};base64,${file.dataBase64}`}
            alt={path}
            className="rounded-k-md border border-k-border shadow-k-sm"
          />
        </div>
      );
    case "tooLarge":
      return <p className="p-[16px] text-k-muted">This file is too large to show here.</p>;
    case "binary":
      return <p className="p-[16px] text-k-muted">This is not a text file.</p>;
  }
}
