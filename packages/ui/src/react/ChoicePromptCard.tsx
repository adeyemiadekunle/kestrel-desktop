import React, { useEffect, useRef, useState } from "react";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";

export interface ChoicePromptOption {
  id: string;
  label: React.ReactNode;
  badge?: string;
}

export interface ChoicePromptCustomRow {
  /** Optional bold prefix rendered before the inline text input (e.g. "No"). */
  prefix?: string;
  placeholder: string;
  ariaLabel: string;
  /** When false, submitting the custom row requires non-empty input (default: true). */
  allowEmpty?: boolean;
}

export interface ChoicePromptCardProps {
  ariaLabel: string;
  title: React.ReactNode;
  /** Optional metadata badges rendered alongside the title (e.g. step count, risk). */
  meta?: React.ReactNode;
  /** Optional code/command/URL block shown below the title. */
  detail?: string;
  options: ChoicePromptOption[];
  /** Optional numbered custom-input row appended after `options` (e.g. "Other" or "No (...)"). */
  customRow?: ChoicePromptCustomRow;
  /** Called when the user submits a preset option by id. */
  onSelectOption: (id: string, index: number) => void;
  /** Called when the user submits the custom row (with trimmed input text). */
  onSubmitCustom?: (text: string) => void;
  /** Optional Skip action shown next to Submit. */
  onSkip?: () => void;
  submitLabel?: string;
  disabled?: boolean;
}

/**
 * Unified reusable interactive choice card used by both `QuestionCard` and `ApprovalCard`.
 * Supports keyboard navigation (↑/↓, 1–9, Enter to submit, Esc to skip) and an integrated
 * numbered custom-answer row with right-aligned Skip + Submit controls.
 */
export function ChoicePromptCard({
  ariaLabel,
  title,
  meta,
  detail,
  options,
  customRow,
  onSelectOption,
  onSubmitCustom,
  onSkip,
  submitLabel = "Submit",
  disabled,
}: ChoicePromptCardProps) {
  const customIndex = customRow ? options.length : -1;
  const totalRows = options.length + (customRow ? 1 : 0);
  const [selected, setSelected] = useState(0);
  const [customText, setCustomText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const isCustomSelected = customRow !== undefined && selected === customIndex;
  const canSubmit =
    !disabled &&
    totalRows > 0 &&
    (!isCustomSelected || Boolean(customRow?.allowEmpty) || customText.trim().length > 0);

  const submitCurrent = () => {
    if (!canSubmit) return;
    if (isCustomSelected) {
      onSubmitCustom?.(customText.trim());
    } else if (selected >= 0 && selected < options.length) {
      onSelectOption(options[selected].id, selected);
    }
  };

  useEffect(() => {
    if (disabled || totalRows === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target !== null &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      if (e.key === "Escape" && onSkip) {
        e.preventDefault();
        onSkip();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = (selected + 1) % totalRows;
        setSelected(next);
        if (next === customIndex) inputRef.current?.focus();
        else if (isTyping) inputRef.current?.blur();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = (selected - 1 + totalRows) % totalRows;
        setSelected(next);
        if (next === customIndex) inputRef.current?.focus();
        else if (isTyping) inputRef.current?.blur();
        return;
      }
      if (isTyping) return;

      if (e.key === "Enter") {
        e.preventDefault();
        submitCurrent();
        return;
      }
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= Math.min(totalRows, 9)) {
        e.preventDefault();
        const idx = num - 1;
        setSelected(idx);
        if (idx === customIndex) {
          inputRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const footerActions = (
    <div className="k-ask-foot">
      {onSkip && (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={onSkip}>
          Skip
        </Button>
      )}
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="k-ask-submit"
        disabled={!canSubmit}
        onClick={submitCurrent}
      >
        {submitLabel}
        <span aria-hidden="true" className="k-ask-enter">
          ↵
        </span>
      </Button>
    </div>
  );

  return (
    <section className="k-ask" aria-label={ariaLabel}>
      <div className="k-ask-head">
        <span className="k-dot" />
        <div className="k-ask-title-text">{title}</div>
        {meta && <div className="k-ask-meta">{meta}</div>}
      </div>

      {detail && (
        <pre className="k-ask-what k-scroll" tabIndex={0}>
          {detail}
        </pre>
      )}

      <div className="k-ask-list" role="listbox" aria-label={ariaLabel}>
        {options.map((opt, index) => {
          const isSelected = selected === index;
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              data-selected={isSelected ? "true" : undefined}
              className="k-ask-row"
              disabled={disabled}
              onClick={() => setSelected(index)}
              onDoubleClick={() => {
                if (!disabled) onSelectOption(opt.id, index);
              }}
            >
              <span aria-hidden="true" className="k-ask-key">
                {index + 1}
              </span>
              <span className="k-ask-row-label">{opt.label}</span>
              {opt.badge && <Badge tone="slate">{opt.badge}</Badge>}
            </button>
          );
        })}

        {customRow && (
          <form
            className="k-ask-row k-ask-row-custom"
            data-selected={isCustomSelected ? "true" : undefined}
            onClick={() => {
              setSelected(customIndex);
              inputRef.current?.focus();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              setSelected(customIndex);
              if (!disabled && (customRow.allowEmpty || customText.trim().length > 0)) {
                onSubmitCustom?.(customText.trim());
              }
            }}
          >
            <span aria-hidden="true" className="k-ask-key">
              {customIndex + 1}
            </span>
            {customRow.prefix && <span className="k-ask-prefix">{customRow.prefix}</span>}
            <input
              ref={inputRef}
              type="text"
              className="k-ask-input"
              aria-label={customRow.ariaLabel}
              placeholder={customRow.placeholder}
              value={customText}
              disabled={disabled}
              onFocus={() => setSelected(customIndex)}
              onChange={(e) => {
                setSelected(customIndex);
                setCustomText(e.target.value);
              }}
            />
            <div
              className="k-ask-inline-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {footerActions}
            </div>
          </form>
        )}
      </div>

      {!customRow && <div className="k-ask-bar-foot">{footerActions}</div>}
    </section>
  );
}
