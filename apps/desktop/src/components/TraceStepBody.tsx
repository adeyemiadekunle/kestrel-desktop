import React, { useMemo } from "react";
import { highlightCode, langFromPath } from "../lib/highlight";
import { parsePlanSteps } from "../lib/steps";
import { AnsiOutput } from "./AnsiOutput";
import { CodeBlock } from "./CodeBlock";
import { MarkdownView } from "./MarkdownView";
import { PlanChecklist } from "./PlanCard";

export interface TraceStepBodyProps {
  name: string;
  args: Record<string, unknown>;
  output: string;
  status: "running" | "ok" | "error";
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}

const SHELL_TOOLS = new Set(["bash", "task_start", "task_output", "check_edits"]);
const FILE_TOOLS = new Set(["read_file", "write_file"]);
const MARKDOWN_OUTPUT_TOOLS = new Set(["plan", "task_plan", "subagent", "subagents_parallel"]);

/**
 * Reusable smart Input / Output renderer for tool execution traces.
 * Used across ChatView steps and Backgrounds sub-agent trace details.
 */
export function TraceStepBody({ name, args, output, status, onOpenFile }: TraceStepBodyProps) {
  const path = typeof args.path === "string" ? args.path : undefined;
  const lang = langFromPath(path);
  const [before, after] = [args.old_string, args.new_string];
  const isEdit = typeof before === "string" && typeof after === "string" && status !== "error";

  const planSteps = useMemo(() => (name === "task_plan" ? parsePlanSteps(args) : []), [name, args]);
  if (planSteps.length > 0) {
    return (
      <div className="mt-1.5 rounded-k-md border border-k-border bg-k-code px-3.5 py-2.5">
        <PlanChecklist steps={planSteps} />
      </div>
    );
  }

  const inputBlock = useMemo(() => {
    if (typeof args.command === "string") {
      return { code: args.command, lang: "bash", label: "Command" };
    }
    if (typeof args.content === "string") {
      return { code: args.content, lang: lang || "text", label: "Input" };
    }
    if (typeof args.patch === "string") {
      return { code: args.patch, lang: "diff", label: "Patch" };
    }
    if (typeof args.prompt === "string") {
      return { code: args.prompt, lang: "markdown", label: "Input" };
    }
    if (Object.keys(args).length > 1) {
      return { code: JSON.stringify(args, null, 2), lang: "json", label: "Input" };
    }
    return null;
  }, [args, lang]);

  if (isEdit) {
    return <HighlightedEdit before={before} after={after} lang={lang} />;
  }

  const trimmedOut = output.trim();
  const isJsonOutput =
    !FILE_TOOLS.has(name) &&
    !SHELL_TOOLS.has(name) &&
    ((trimmedOut.startsWith("{") && trimmedOut.endsWith("}")) ||
      (trimmedOut.startsWith("[") && trimmedOut.endsWith("]")));

  return (
    <div className="mt-1.5 flex flex-col gap-2">
      {inputBlock &&
        (inputBlock.lang === "markdown" ? (
          <div className="rounded-k-md border border-k-border bg-k-code px-3 py-2 text-k-ui">
            <MarkdownView text={inputBlock.code} onOpenFile={onOpenFile} />
          </div>
        ) : (
          <CodeBlock code={inputBlock.code} lang={inputBlock.lang} label={inputBlock.label} />
        ))}

      {output &&
        (FILE_TOOLS.has(name) ? (
          <CodeBlock
            code={output}
            lang={lang}
            label={path?.split(/[\\/]/).pop() || undefined}
            showLineNumbers
            allowMarkdownPreview={lang === "markdown"}
          />
        ) : SHELL_TOOLS.has(name) ? (
          <div className="overflow-hidden rounded-k-md border border-k-border bg-k-code">
            <pre
              tabIndex={0}
              className="can-select k-scroll m-0 max-h-80 overflow-auto px-3 py-2 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap wrap-anywhere"
            >
              <AnsiOutput text={output} stream={status === "error" ? "stderr" : "stdout"} />
            </pre>
          </div>
        ) : MARKDOWN_OUTPUT_TOOLS.has(name) ? (
          <div className="k-scroll can-select max-h-80 overflow-auto rounded-k-md border border-k-border bg-k-code px-3.5 py-2.5">
            <MarkdownView text={output} onOpenFile={onOpenFile} />
          </div>
        ) : isJsonOutput ? (
          <CodeBlock code={formatJson(trimmedOut)} lang="json" label="Output" />
        ) : (
          <CodeBlock code={output} lang={name === "apply_patch" ? "diff" : undefined} />
        ))}
    </div>
  );
}

function formatJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function HighlightedEdit({
  before,
  after,
  lang,
}: {
  before: string;
  after: string;
  lang?: string;
}) {
  const renderLines = (text: string, kind: "add" | "del", sign: string) => {
    if (text === "") return null;
    return text.split("\n").map((line, index) => (
      <div key={`${kind}${index}`} className={`k-diff-line k-diff-line-${kind} grid-cols-1! pl-2`}>
        <span
          className="k-diff-text"
          data-sign={sign}
          dangerouslySetInnerHTML={{ __html: highlightCode(line, lang) }}
        />
      </div>
    ));
  };
  return (
    <div
      className="k-diff-lines k-scroll mt-1.5 max-h-80 overflow-y-auto rounded-k-md border border-k-border"
      tabIndex={0}
    >
      {renderLines(before, "del", "−")}
      {renderLines(after, "add", "+")}
    </div>
  );
}
