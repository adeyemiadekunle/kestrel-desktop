/** Where a list starts and ends in the window, as `getBoundingClientRect` gives it. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface MenuPlace {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  minWidth: number;
  maxHeight: number;
}

const GAP = 4;
const HIGHEST = 320;
const ROW = 30;

/** Below what it belongs to, or above it where there is more room, growing towards the middle. */
export function placeMenu(anchor: Edges, count: number, width: number, height: number): MenuPlace {
  const below = height - anchor.bottom - 2 * GAP;
  const above = anchor.top - 2 * GAP;
  const wanted = Math.min(HIGHEST, count * ROW + 10);
  const isAbove = below < wanted && above > below;
  const isRight = (anchor.left + anchor.right) / 2 > width / 2;
  return {
    ...(isAbove ? { bottom: height - anchor.top + GAP } : { top: anchor.bottom + GAP }),
    ...(isRight ? { right: width - anchor.right } : { left: anchor.left }),
    minWidth: anchor.right - anchor.left,
    maxHeight: Math.min(HIGHEST, isAbove ? above : below),
  };
}

/** Where a key leads to from one of these labels, or null if it leads nowhere. */
export function moveByKey(labels: string[], from: number, key: string): number | null {
  const last = labels.length - 1;
  if (last < 0) return null;
  if (key === "ArrowDown") return Math.min(last, from + 1);
  if (key === "ArrowUp") return Math.max(0, from - 1);
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (key.length !== 1) return null;
  // The next one that starts with this letter.
  const letter = key.toLowerCase();
  const after = labels.map((_, step) => (from + 1 + step) % labels.length);
  return after.find((index) => labels[index].toLowerCase().startsWith(letter)) ?? null;
}
