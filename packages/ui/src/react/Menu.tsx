import { clsx } from "clsx";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeMenu } from "../core/menu.js";
import { CheckIcon } from "./icons.js";

export interface MenuItem {
  value: string;
  label: string;
}

export interface MenuProps {
  id: string;
  label: string;
  items: MenuItem[];
  /** Where the arrows are. -1 for nowhere. */
  at: number;
  /** The one that is in use, which gets a check mark. */
  value: string;
  /** What it belongs to. */
  anchor: React.RefObject<HTMLElement | null>;
  onPoint: (at: number) => void;
  onChoose: (item: MenuItem) => void;
  onClose: () => void;
}

/**
 * The list of a `Select` or a `SuggestField`, which keep the focus. It lies above all that scrolls
 * around it, below its anchor or above it, wherever there is room.
 */
export function Menu({ id, label, items, at, value, anchor, onPoint, onChoose, onClose }: MenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties>({ position: "fixed", visibility: "hidden" });
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    if (!anchor.current) return;
    const box = anchor.current.getBoundingClientRect();
    const where = placeMenu(box, items.length, window.innerWidth, window.innerHeight);
    setPlace({ position: "fixed", inset: "auto", ...where });
  }, [anchor, items.length]);
  useEffect(() => {
    // It would stay where it is while its anchor moves away.
    const onScroll = (e: Event) => {
      if (anchor.current && (e.target as Node).contains(anchor.current)) close.current();
    };
    const onResize = () => close.current();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [anchor]);
  useEffect(() => {
    // Only the list may scroll for it, as the menu closes when what is around it does.
    const box = list.current;
    const row = box?.children[at];
    if (!box || !row) return;
    const { top, bottom } = row.getBoundingClientRect();
    const edge = box.getBoundingClientRect();
    if (top < edge.top) box.scrollTop -= edge.top - top;
    else if (bottom > edge.bottom) box.scrollTop += bottom - edge.bottom;
  }, [at, place]);

  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      className="k-popover k-menu k-scroll"
      style={place}
      // The anchor keeps the focus.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((item, index) => (
        <div
          key={item.value}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === at}
          className={clsx("k-row", item.value === value && "k-row-used")}
          onMouseMove={() => index !== at && onPoint(index)}
          onClick={() => onChoose(item)}
        >
          <span className="k-row-name">{item.label}</span>
          {item.value === value && <CheckIcon />}
        </div>
      ))}
    </div>
  );
}
