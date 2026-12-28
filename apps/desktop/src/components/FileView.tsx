import { FilePath } from "@kestrel-code/ui/react";
import React, { useEffect, useMemo, useState } from "react";
import { errorText } from "../lib/names";
import { api } from "../lib/tauri";
import type { ShownFile } from "../types";

export interface FileViewProps {
  workspace: string;
  path: string;
  /** Changes whenever the file may be different. */
  version: string;
}

export function FileView({ workspace, path, version }: FileViewProps) {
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
        <Content file={file} path={path} />
      ) : (
        <p className="p-[16px] text-k-ui text-k-muted">Loading…</p>
      )}
    </div>
  );
}

function Content({ file, path }: { file: ShownFile | string; path: string }) {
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
      return <Text text={file.text} />;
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

/** As two pieces of text, so that long files stay quick. */
function Text({ text }: { text: string }) {
  const numbers = useMemo(() => {
    const count = text.replace(/\n$/, "").split("\n").length;
    return Array.from({ length: count }, (_, at) => at + 1).join("\n");
  }, [text]);
  if (!text) return <p className="p-[16px] text-k-muted">This file is empty.</p>;
  return (
    <div
      tabIndex={0}
      className="k-scroll flex min-h-0 flex-1 overflow-auto py-2 font-mono text-[12px] leading-[1.55]"
    >
      <pre
        aria-hidden
        className="sticky left-0 shrink-0 self-start bg-k-surface pr-3 pl-4 text-right text-k-subtle"
      >
        {numbers}
      </pre>
      <pre className="can-select pr-4">{text}</pre>
    </div>
  );
}
