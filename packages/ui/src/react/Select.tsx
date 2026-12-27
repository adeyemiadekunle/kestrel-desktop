import { clsx } from "clsx";
import React, { useId, useRef, useState } from "react";
import { moveByKey } from "../core/menu.js";
import type { ButtonSize } from "./Button.js";
import { Menu } from "./Menu.js";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  /** What is chosen here. Shown on hover, and read aloud. */
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  size?: ButtonSize;
  variant?: "ghost" | "secondary";
  disabled?: boolean;
  className?: string;
  ref?: React.Ref<HTMLButtonElement>;
}

/** A choice from a menu. The keys are those of the system's own: arrows, Home, End and letters. */
export function Select({
  label,
  value,
  options,
  onChange,
  size = "sm",
  variant = "ghost",
  disabled,
  className,
  ref,
}: SelectProps) {
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const isOpen = at !== null;
  const current = Math.max(0, options.findIndex((option) => option.value === value));
  const close = () => setAt(null);
  const choose = (option: SelectOption | undefined) => {
    close();
    if (option && option.value !== value) onChange(option.value);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape" && isOpen) {
      // Not for what is around it.
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "Tab") {
      if (isOpen) choose(options[at]);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (isOpen) choose(options[at]);
      else setAt(current);
      return;
    }
    const to = moveByKey(options.map((option) => option.label), at ?? current, e.key);
    if (to === null) return;
    e.preventDefault();
    // The first arrow only opens it.
    setAt(isOpen || e.key.length === 1 ? to : current);
  };
  return (
    <span ref={box} className={clsx("k-select", className)}>
      <button
        ref={ref}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        aria-activedescendant={isOpen ? `${id}-${at}` : undefined}
        aria-label={label}
        title={isOpen ? undefined : label}
        disabled={disabled}
        className={clsx("k-btn", `k-btn-${variant}`, `k-btn-${size}`)}
        onClick={(e) => {
          // Safari does not do that by itself.
          e.currentTarget.focus();
          setAt(isOpen ? null : current);
        }}
        onKeyDown={onKeyDown}
        onBlur={close}
      >
        <span className="k-row-name">{options[current]?.label}</span>
      </button>
      {isOpen && (
        <Menu
          id={id}
          label={label}
          items={options}
          at={at}
          value={options[current]?.value ?? ""}
          anchor={box}
          onPoint={setAt}
          onChoose={choose}
          onClose={close}
        />
      )}
    </span>
  );
}
