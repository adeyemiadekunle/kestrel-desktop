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
      <p className="can-select shrink-0 truncate px-4 py-2 text-k-small text-k-muted" title={path}>
        {path}
      </p>
      {file && <Content file={file} path={path} />}
    </div>
  );
}

function Content({ file, path }: { file: ShownFile | string; path: string }) {
  if (typeof file === "string") return <p className="px-4">{file}</p>;
  switch (file.kind) {
    case "text":
      return <Text text={file.text} />;
    case "image":
      return (
        <div className="k-scroll min-h-0 flex-1 overflow-auto px-4 pb-4">
          <img src={`data:${file.mediaType};base64,${file.dataBase64}`} alt={path} />
        </div>
      );
    case "tooLarge":
      return <p className="px-4 text-k-muted">This file is too large to show here.</p>;
    case "binary":
      return <p className="px-4 text-k-muted">This is not a text file.</p>;
  }
}

/** As two pieces of text, so that long files stay quick. */
function Text({ text }: { text: string }) {
  const numbers = useMemo(() => {
    const count = text.replace(/\n$/, "").split("\n").length;
    return Array.from({ length: count }, (_, at) => at + 1).join("\n");
  }, [text]);
  if (!text) return <p className="px-4 text-k-muted">This file is empty.</p>;
  return (
    <div
      tabIndex={0}
      className="k-scroll flex min-h-0 flex-1 overflow-auto pb-4 font-mono text-[12px] leading-[1.55]"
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
