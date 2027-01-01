import React, { useEffect, useMemo, useRef, useState } from "react";
import { displayLang, highlightCode, normalizeLang, parseNumberedOutput } from "../lib/highlight";
import { CopyButton, MarkdownView } from "./MarkdownView";

export interface CodeBlockProps {
  code: string;
  lang?: string;
  /** Optional header label (e.g. "Input", "Output", or filename). */
  label?: string;
  /** Show line numbers; also auto-detects `1 | code` numbered output from read_file. */
  showLineNumbers?: boolean;
  /** Optional 1-based line range to highlight and scroll into view. */
  highlightLines?: { start: number; end?: number };
  /** Allow switching between rendered Markdown and highlighted source for Markdown content. */
  allowMarkdownPreview?: boolean;
  defaultMarkdownPreview?: boolean;
  /** Fill parent height (used in FileView) instead of capping at max-h-80. */
  fill?: boolean;
}

/**
 * Reusable syntax-highlighted code surface with optional line-number gutter, line-range
 * highlighting + scroll-into-view, Copy button, and Markdown preview toggle.
 */
export function CodeBlock({
  code,
  lang,
  label,
  showLineNumbers = false,
  highlightLines,
  allowMarkdownPreview = false,
  defaultMarkdownPreview = false,
  fill = false,
}: CodeBlockProps) {
  const norm = normalizeLang(lang);
  const isMarkdown = norm === "markdown";
  const [preview, setPreview] = useState(isMarkdown && allowMarkdownPreview && defaultMarkdownPreview);
  const scrollRef = useRef<HTMLDivElement>(null);

  const numbered = useMemo(() => parseNumberedOutput(code), [code]);
  const plainCode = useMemo(
    () => (numbered ? numbered.map((r) => r.text).join("\n") : code),
    [numbered, code],
  );

  // Per-line highlighted HTML when line highlighting is active, else fast whole-block highlight.
  const rows = useMemo(() => {
    if (!highlightLines) return null;
    const rawLines = plainCode.replace(/\n$/, "").split("\n");
    return rawLines.map((text, idx) => ({
      num: numbered?.[idx]?.line ? Number.parseInt(numbered[idx].line, 10) : idx + 1,
      html: highlightCode(text, norm) || "&nbsp;",
    }));
  }, [highlightLines, plainCode, numbered, norm]);

  useEffect(() => {
    if (!highlightLines || preview) return;
    const target = scrollRef.current?.querySelector<HTMLElement>(
      `[data-line="${highlightLines.start}"]`,
    );
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlightLines?.start, highlightLines?.end, preview, plainCode]);

  const lineNumbers = useMemo(() => {
    if (rows) return null;
    if (numbered) return numbered.map((r) => r.line).join("\n");
    if (!showLineNumbers) return null;
    const count = plainCode.replace(/\n$/, "").split("\n").length;
    return Array.from({ length: count }, (_, i) => i + 1).join("\n");
  }, [rows, numbered, showLineNumbers, plainCode]);

  const highlighted = useMemo(
    () => (rows ? null : { __html: highlightCode(plainCode, norm) }),
    [rows, plainCode, norm],
  );

  const title = label || displayLang(norm);
  const rangeStart = highlightLines?.start;
  const rangeEnd = highlightLines?.end ?? highlightLines?.start;

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-k-md border border-k-border bg-k-code ${fill ? "min-h-0 flex-1 rounded-none border-0" : ""}`}
    >
      {(title || (isMarkdown && allowMarkdownPreview)) && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-k-border bg-k-surface-subtle/60 px-3 py-1 text-[11px] text-k-muted">
          <span className="truncate font-medium">{title || "Code"}</span>
          <div className="flex items-center gap-1">
            {isMarkdown && allowMarkdownPreview && (
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-[11px] text-k-muted hover:bg-k-surface-hover hover:text-k-text"
                onClick={() => setPreview((v) => !v)}
              >
                {preview ? "Source" : "Preview"}
              </button>
            )}
            <CopyButton text={plainCode} className="h-6! min-h-0! px-1.5! text-[11px]!" />
          </div>
        </div>
      )}
      {preview ? (
        <div className={`k-scroll can-select overflow-auto px-4 py-3 ${fill ? "min-h-0 flex-1" : "max-h-80"}`}>
          <MarkdownView text={plainCode} />
        </div>
      ) : rows ? (
        <div
          ref={scrollRef}
          tabIndex={0}
          className={`k-scroll overflow-auto py-2 font-mono text-[12px] leading-[1.55] ${fill ? "min-h-0 flex-1" : "max-h-80"}`}
        >
          <div className="min-w-max">
            {rows.map((row) => {
              const isHighlighted =
                rangeStart !== undefined &&
                rangeEnd !== undefined &&
                row.num >= rangeStart &&
                row.num <= rangeEnd;
              return (
                <div
                  key={row.num}
                  data-line={row.num}
                  className={`flex ${isHighlighted ? "bg-k-accent/15 shadow-[inset_2px_0_0_var(--k-accent)]" : ""}`}
                >
                  <span
                    aria-hidden
                    className={`sticky left-0 w-10 shrink-0 pr-3 pl-3 text-right select-none ${isHighlighted ? "bg-k-code text-k-accent font-semibold" : "bg-k-code text-k-subtle"}`}
                  >
                    {row.num}
                  </span>
                  <span
                    className="can-select whitespace-pre pr-4"
                    dangerouslySetInnerHTML={{ __html: row.html }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          tabIndex={0}
          className={`k-scroll flex overflow-auto py-2 font-mono text-[12px] leading-[1.55] ${fill ? "min-h-0 flex-1" : "max-h-80"}`}
        >
          {lineNumbers !== null && (
            <pre
              aria-hidden
              className="sticky left-0 m-0 shrink-0 self-start bg-k-code pr-3 pl-3 text-right text-k-subtle select-none"
            >
              {lineNumbers}
            </pre>
          )}
          <pre
            className={`can-select m-0 pr-4 ${lineNumbers === null ? "pl-3" : ""}`}
            dangerouslySetInnerHTML={highlighted ?? undefined}
          />
        </div>
      )}
    </div>
  );
}
