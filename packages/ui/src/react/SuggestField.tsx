import { clsx } from "clsx";
import React, { useId, useRef, useState } from "react";
import { Menu } from "./Menu.js";

export interface SuggestFieldProps {
  label: string;
  value: string;
  suggestions: string[];
  placeholder?: string;
  onChange: (value: string) => void;
  /** The user is done with it: on Enter, when they go elsewhere, or with a suggestion. */
  onDone: (value: string) => void;
  className?: string;
}

/** A field for any text, with a menu of those that are known. */
export function SuggestField(props: SuggestFieldProps) {
  const { label, value, suggestions, placeholder, onChange, onDone, className } = props;
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [hasTyped, setHasTyped] = useState(false);
  const [at, setAt] = useState(-1);
  // All of them, until the user types.
  const typed = hasTyped ? value.trim().toLowerCase() : "";
  const items = suggestions
    .filter((suggestion) => suggestion.toLowerCase().includes(typed))
    .map((suggestion) => ({ value: suggestion, label: suggestion }));
  const isShown = isOpen && items.length > 0;
  const open = () => {
    setIsOpen(true);
    setAt(suggestions.indexOf(value));
  };
  const close = () => {
    setIsOpen(false);
    setHasTyped(false);
    setAt(-1);
  };
  const choose = (text: string) => {
    close();
    onChange(text);
    onDone(text);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by) {
      e.preventDefault();
      if (!isShown) open();
      else setAt(Math.min(items.length - 1, Math.max(0, at + by)));
    } else if (e.key === "Escape" && isShown) {
      // Not for what is around it.
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Enter") {
      choose(isShown && items[at] ? items[at].value : value);
    }
  };
  return (
    <span ref={box} className={clsx("k-select", className)}>
      <input
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={isShown}
        aria-controls={isShown ? id : undefined}
        aria-activedescendant={isShown && items[at] ? `${id}-${at}` : undefined}
        className="k-field"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onClick={() => !isShown && open()}
        onChange={(e) => {
          onChange(e.target.value);
          setHasTyped(true);
          setIsOpen(true);
          setAt(-1);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          close();
          onDone(value);
        }}
      />
      {isShown && (
        <Menu
          id={id}
          label={label}
          items={items}
          at={at}
          value={value}
          anchor={box}
          onPoint={setAt}
          onChoose={(item) => choose(item.value)}
          onClose={close}
        />
      )}
    </span>
  );
}
