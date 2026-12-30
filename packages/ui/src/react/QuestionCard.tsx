import React from "react";
import { Badge } from "./Badge.js";
import { ChoicePromptCard } from "./ChoicePromptCard.js";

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
  const { body, step } = splitStepPrefix(text, explicitStep);
  const parsed = options.map((option) => ({ raw: option, ...splitOption(option) }));

  const meta =
    server || (step && step.total > 1) ? (
      <>
        {server && <Badge tone="slate">{server}</Badge>}
        {step && step.total > 1 && (
          <Badge>
            {step.current} / {step.total}
          </Badge>
        )}
      </>
    ) : undefined;

  return (
    <ChoicePromptCard
      ariaLabel="A question for you"
      title={renderText ? renderText(body) : body}
      meta={meta}
      detail={url}
      options={parsed.map((item) => ({
        id: item.label,
        label: item.label,
        badge: item.recommended ? "Recommended" : undefined,
      }))}
      customRow={
        url
          ? undefined
          : {
              placeholder: options.length > 0 ? "Other" : "Type your answer",
              ariaLabel: "Your own answer",
              allowEmpty: false,
            }
      }
      onSelectOption={(label, index) => {
        if (url && index === 0) onOpenPage?.(url);
        onAnswer(label);
      }}
      onSubmitCustom={(answer) => {
        if (answer) onAnswer(answer);
      }}
      onSkip={url ? undefined : () => onAnswer(null)}
      disabled={disabled}
    />
  );
}
