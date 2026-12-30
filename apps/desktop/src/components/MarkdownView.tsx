import { Button } from "@kestrel-code/ui/react";
import { Check, Copy } from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { displayLang, highlightCode } from "../lib/highlight";
import { renderSafeMarkdown } from "../lib/markdown";

export interface MarkdownViewProps {
  text: string;
  /** While streaming, skip attaching copy buttons until complete. */
  streaming?: boolean;
  className?: string;
}

/**
 * Reusable safe Markdown renderer with syntax-highlighted fenced code blocks, language headers,
 * and Copy buttons. Shared across ChatView replies, Thinking blocks, Markdown previews, and
 * Backgrounds sub-agent outputs.
 */
export function MarkdownView({ text, streaming = false, className = "" }: MarkdownViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: renderSafeMarkdown(text) }), [text]);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    for (const pre of Array.from(root.querySelectorAll("pre"))) {
      const code = pre.querySelector("code");
      if (!code) continue;
      const raw = code.textContent ?? "";
      const lang = code.getAttribute("data-lang") ?? "";
      if (lang) {
        code.innerHTML = highlightCode(raw, lang);
      }

      if (pre.parentElement?.classList.contains("k-code-block")) continue;
      const wrap = document.createElement("div");
      wrap.className = "k-code-block";

      const head = document.createElement("div");
      head.className = "k-code-head";

      const badge = document.createElement("span");
      badge.className = "k-code-lang";
      badge.textContent = displayLang(lang) || "Code";
      head.append(badge);

      if (!streaming) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "k-code-copy-btn";
        btn.textContent = "Copy";
        btn.onclick = () => {
          void navigator.clipboard.writeText(raw).then(() => {
            btn.textContent = "Copied";
            window.setTimeout(() => {
              btn.textContent = "Copy";
            }, 1500);
          });
        };
        head.append(btn);
      }

      pre.parentNode?.insertBefore(wrap, pre);
      wrap.append(head, pre);
    }
  }, [html, streaming]);

  return <div ref={ref} className={`k-prose ${className}`.trim()} dangerouslySetInnerHTML={html} />;
}

/** Small reusable copy button hook for plain-text or code surfaces. */
export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}
