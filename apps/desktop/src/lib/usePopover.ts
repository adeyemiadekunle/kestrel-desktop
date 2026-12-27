import type React from "react";
import { useEffect, useRef, useState } from "react";

/** Moves the focus in a menu with the arrows. Returns whether the key was for that. */
export function moveInMenu(menu: HTMLElement | null, e: React.KeyboardEvent): boolean {
  const entries = [...(menu?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? [])];
  const at = entries.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[e.key];
  if (to === undefined || entries.length === 0) return false;
  e.preventDefault();
  entries[(to + entries.length) % entries.length]?.focus();
  return true;
}

/** A menu below a button: closes with Esc and with a click elsewhere, and the arrows move in it. */
export function usePopover<T extends HTMLElement>() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<T>(null);
  const close = () => {
    setIsOpen(false);
    ref.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
  };
  useEffect(() => {
    if (!isOpen) return;
    ref.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
    const elsewhere = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", elsewhere);
    return () => document.removeEventListener("mousedown", elsewhere);
  }, [isOpen]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    moveInMenu(ref.current, e);
  };
  const button = {
    "aria-haspopup": "menu" as const,
    "aria-expanded": isOpen,
    onClick: () => setIsOpen((open) => !open),
  };
  return { ref, isOpen, open: () => setIsOpen(true), close, move, button };
}
