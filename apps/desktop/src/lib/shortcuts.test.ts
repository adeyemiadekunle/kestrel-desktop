import { describe, expect, it } from "vitest";
import { shortcutOf } from "./shortcuts";

const press = (key: string, held: "metaKey" | "ctrlKey" | null, code = "") => {
  const keys = { key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  return held ? { ...keys, [held]: true } : keys;
};

describe("shortcuts", () => {
  it("start with Command on a Mac and with Control elsewhere", () => {
    expect(shortcutOf(press("K", "metaKey"), true)).toBe("k");
    expect(shortcutOf(press("k", "ctrlKey"), false)).toBe("k");
    expect(shortcutOf(press("k", "ctrlKey"), true)).toBeNull();
    expect(shortcutOf(press("k", null), true)).toBeNull();
    expect(shortcutOf({ ...press("k", "metaKey"), shiftKey: true }, true)).toBeNull();
  });

  it("open the terminal with Control everywhere, as macOS takes Command", () => {
    for (const onMac of [true, false]) {
      expect(shortcutOf(press("`", "ctrlKey", "Backquote"), onMac)).toBe("`");
      // A German keyboard has ^ there.
      expect(shortcutOf(press("Dead", "ctrlKey", "Backquote"), onMac)).toBe("`");
      expect(shortcutOf(press("`", "metaKey", "Backquote"), onMac)).toBeNull();
      expect(shortcutOf(press("`", null, "Backquote"), onMac)).toBeNull();
    }
  });
});
