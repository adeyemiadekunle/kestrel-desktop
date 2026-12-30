import { Check, Minus } from "lucide-react";
import React from "react";
import type { AnsweredQuestion } from "../lib/steps";
import { MarkdownView } from "./MarkdownView";

export interface AnsweredQuestionsCardProps {
  items: AnsweredQuestion[];
  onOpenFile?: (path: string, line?: number, endLine?: number) => void;
}

/** Compact inline Q&A summary showing each answered question and the user's chosen answer. */
export function AnsweredQuestionsCard({ items, onOpenFile }: AnsweredQuestionsCardProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="flex flex-col divide-y divide-k-border overflow-hidden rounded-k-md border border-k-border bg-k-surface-subtle/50"
      aria-label="Answered questions"
    >
      {items.map((item, idx) => (
        <div key={`${idx}-${item.question}`} className="flex flex-col gap-1 px-3 py-2">
          <div className="text-k-small text-k-muted">
            <MarkdownView text={item.question} onOpenFile={onOpenFile} />
          </div>
          <div className="flex items-start gap-1.5 text-k-ui">
            {item.answer ? (
              <>
                <Check size={13} className="mt-[3px] shrink-0 text-k-good" />
                <span className="font-medium text-k-text">{item.answer}</span>
              </>
            ) : (
              <>
                <Minus size={13} className="mt-[3px] shrink-0 text-k-subtle" />
                <span className="text-k-subtle">Skipped</span>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
