import React, { useEffect, useState } from "react";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";

export interface QuestionCardProps {
  text: string;
  options: string[];
  /** The MCP server that asks. Without it, it is Kestrel. */
  server?: string;
  /** A page that the question is about, such as one to sign in on. */
  url?: string;
  /** Optional step progress for multi-question sequences (e.g. 1 of 3). */
  step?: { current: number; total: number };
  /** Opens that page. It happens with the first option. */
  onOpenPage?: (url: string) => void;
  onAnswer: (answer: string | null) => void;
  /** Optional rich renderer (e.g. MarkdownView) for the question body. */
  renderText?: (text: string) => React.ReactNode;
  disabled?: boolean;
}

const RECOMMENDED_PREFIX = /^\(recommended\)\s*/i;
const STEP_PREFIX = /^\[(\d+)\/(\d+)\]\s*/;

function splitOption(option: string): { label: string; recommended: boolean } {
  if (RECOMMENDED_PREFIX.test(option)) {
    return { label: option.replace(RECOMMENDED_PREFIX, ""), recommended: true };
  }
  return { label: option, recommended: false };
}

function splitStepPrefix(
  raw: string,
  explicit?: { current: number; total: number },
): { body: string; step?: { current: number; total: number } } {
  const m = raw.match(STEP_PREFIX);
  if (!m) return { body: raw, step: explicit };
  const current = Number.parseInt(m[1], 10);
  const total = Number.parseInt(m[2], 10);
  if (current >= 1 && total >= current) {
    return {
      body: raw.slice(m[0].length),
      step: explicit ?? { current, total },
    };
  }
  return { body: raw, step: explicit };
}

export function QuestionCard({
  text,
  options,
  server,
  url,
  step: explicitStep,
  onOpenPage,
  onAnswer,
  renderText,
  disabled,
}: QuestionCardProps) {
  const [own, setOwn] = useState("");
  const { body, step } = splitStepPrefix(text, explicitStep);
  const choose = (option: string, index: number) => {
    if (url && index === 0) onOpenPage?.(url);
    onAnswer(splitOption(option).label);
  };

  // Number keys (1–9) pick options quickly when the user is not typing in an input.
  useEffect(() => {
    if (disabled || options.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape" && !url) {
        e.preventDefault();
        onAnswer(null);
        return;
      }
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= Math.min(options.length, 9)) {
        e.preventDefault();
        choose(options[num - 1], num - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const hasOwn = own.trim().length > 0;

  return (
    <section className="k-ask" aria-label="A question for you">
      <div className="k-ask-head">
        <h3 className="k-ask-title">
          <span className="k-dot" />
          {server ? `The MCP server ${server} asks` : "Kestrel asks"}
          {step && step.total > 1 && (
            <Badge>
              {step.current} / {step.total}
            </Badge>
          )}
        </h3>
        {!url && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onAnswer(null)}>
            Skip
          </Button>
        )}
      </div>
      {renderText ? (
        <div className="k-ask-text">{renderText(body)}</div>
      ) : (
        <p className="k-ask-text">{body}</p>
      )}
      {url && <pre className="k-ask-what">{url}</pre>}
      {options.length > 0 && (
        <div className="k-ask-options">
          {options.map((option, index) => {
            const { label, recommended } = splitOption(option);
            return (
              <button
                key={option}
                type="button"
                className="k-ask-option"
                disabled={disabled}
                onClick={() => choose(option, index)}
              >
                <span aria-hidden="true" className="k-ask-key">
                  {index + 1}
                </span>
                <span className="k-ask-option-label">{label}</span>
                {recommended && <Badge tone="slate">Recommended</Badge>}
              </button>
            );
          })}
        </div>
      )}
      {!url && (
        <form
          className="k-ask-other"
          onSubmit={(e) => {
            e.preventDefault();
            if (own.trim()) onAnswer(own.trim());
          }}
        >
          <input
            className="k-ask-other-input"
            aria-label="Your own answer"
            placeholder={options.length > 0 ? "Other" : "Answer"}
            value={own}
            disabled={disabled}
            onChange={(e) => setOwn(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant={hasOwn ? "primary" : "ghost"}
            disabled={disabled || !hasOwn}
          >
            Answer
          </Button>
        </form>
      )}
    </section>
  );
}
