/** What a key does to an open card. */
export type CardKey = "skip" | "submit" | "next" | "previous" | "enter-card" | number | null;

/** Where the focus is while a card is open. */
export type CardFocus = "row" | "own-answer" | "nowhere" | "empty-message" | "elsewhere";

/**
 * A card can appear at any moment, also while the user is busy with something else. So a key only
 * counts for it if the focus is on one of its rows, in its own field, or nowhere.
 */
export function cardKey(key: string, focus: CardFocus): CardKey {
  if (focus === "elsewhere") return null;
  const isArrow = key === "ArrowDown" || key === "ArrowUp";
  if (focus === "empty-message") return isArrow ? "enter-card" : null;
  if (key === "Escape") return "skip";
  if (isArrow) return key === "ArrowDown" ? "next" : "previous";
  // Its form sends the answer.
  if (focus === "own-answer") return null;
  if (key === "Enter") return "submit";
  return /^[1-9]$/.test(key) ? Number(key) - 1 : null;
}
