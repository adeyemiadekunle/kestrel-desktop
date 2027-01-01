import { isMac } from "./names";

/**
 * The keys that open the terminal. The same with Control on a Mac: macOS itself takes ⌘` to go to
 * the next window of an app.
 */
export const TERMINAL_KEYS = isMac ? "⌃`" : "Ctrl+`";

type Keys = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Which shortcut of the app was pressed, such as `k` for ⌘K or Ctrl+K. */
export function shortcutOf(e: Keys, onMac = isMac): string | null {
  if (e.altKey || e.shiftKey) return null;
  // On some keyboards, another sign is on the key beside the 1.
  if (e.key === "`" || (e.ctrlKey && e.code === "Backquote")) {
    return e.ctrlKey && !e.metaKey ? "`" : null;
  }
  return (onMac ? e.metaKey : e.ctrlKey) ? e.key.toLowerCase() : null;
}
