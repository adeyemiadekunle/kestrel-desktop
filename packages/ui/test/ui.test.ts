import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatTokenCount,
  formatUsd,
  kestrelBirdSvg,
  nextThemeMode,
  parseUnifiedDiff,
} from "../src/core/index.js";
import { type CardFocus, cardKey } from "../src/core/cardKey.js";
import { moveByKey, placeMenu } from "../src/core/menu.js";

const diff = (...lines: string[]) => parseUnifiedDiff(lines.join("\n"));

describe("parseUnifiedDiff", () => {
  it("numbers lines and counts them", () => {
    const parsed = diff(
      "diff --git a/src/lib.rs b/src/lib.rs",
      "index 1111111..2222222 100644",
      "--- a/src/lib.rs",
      "+++ b/src/lib.rs",
      "@@ -10,3 +10,4 @@ mod tests",
      " fn hello() {",
      '-    println!("old");',
      '+    println!("new");',
      '+    println!("extra");',
      " }",
      "",
    );
    expect(parsed.files).toHaveLength(1);
    const [file] = parsed.files;
    expect(file).toMatchObject({ path: "src/lib.rs", status: "changed", additions: 2, deletions: 1 });
    expect(file.lines.map((l) => [l.kind, l.oldLine, l.newLine])).toEqual([
      ["hunk", undefined, undefined],
      ["ctx", 10, 10],
      ["del", 11, undefined],
      ["add", undefined, 11],
      ["add", undefined, 12],
      ["ctx", 12, 13],
    ]);
  });

  it("does not take changed lines for headers", () => {
    const parsed = diff(
      "diff --git a/q.sql b/q.sql",
      "--- a/q.sql",
      "+++ b/q.sql",
      "@@ -1,2 +1,2 @@",
      "--- drop the old table",
      "+++ a counter",
      " select 1;",
      "diff --git a/b.txt b/b.txt",
      "--- a/b.txt",
      "+++ b/b.txt",
      "@@ -1 +1 @@",
      "-a",
      "+b",
      "\\ No newline at end of file",
    );
    expect(parsed.files.map((f) => f.path)).toEqual(["q.sql", "b.txt"]);
    expect(parsed.files[0].lines[1]).toMatchObject({ kind: "del", text: "-- drop the old table" });
    expect(parsed.files[0].lines[2]).toMatchObject({ kind: "add", text: "++ a counter" });
    expect(parsed.files[1].lines.at(-1)).toEqual({ kind: "note", text: "No newline at end of file" });
    expect([parsed.totalAdditions, parsed.totalDeletions]).toEqual([2, 2]);
  });

  it("knows new, deleted, moved and binary files, and names that Git quotes", () => {
    const parsed = diff(
      "diff --git a/new one.txt b/new one.txt",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/new one.txt\t",
      "@@ -0,0 +1 @@",
      "+hi",
      "diff --git a/old.txt b/old.txt",
      "deleted file mode 100644",
      "--- a/old.txt",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-hi",
      "diff --git a/x y.txt b/z.txt",
      "similarity index 100%",
      "rename from x y.txt",
      "rename to z.txt",
      "diff --git a/logo.png b/logo.png",
      "Binary files a/logo.png and b/logo.png differ",
      'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"',
      "new file mode 100644",
    );
    expect(parsed.files.map((f) => [f.path, f.status, f.binary])).toEqual([
      ["new one.txt", "new", false],
      ["old.txt", "deleted", false],
      ["z.txt", "moved", false],
      ["logo.png", "changed", true],
      ["café.txt", "new", false],
    ]);
    expect(parsed.files[2].oldPath).toBe("x y.txt");
  });

  it("reads diffs that are not from Git, and nothing", () => {
    const parsed = diff("--- a.txt", "+++ a.txt", "@@ -1 +1 @@", "-a", "+b", "--- c.txt", "+++ c.txt");
    expect(parsed.files.map((f) => f.path)).toEqual(["a.txt", "c.txt"]);
    expect(diff("").files).toEqual([]);
    expect(diff("no diff at all").files).toEqual([]);
  });
});

describe("words and numbers", () => {
  it("formats what the interface shows", () => {
    expect([999, 1450, 61_000, 999_900, 1_250_000].map(formatTokenCount)).toEqual([
      "999",
      "1.4k",
      "61k",
      "1M",
      "1.3M",
    ]);
    expect([0, 0.0025, 1.25].map(formatUsd)).toEqual(["$0.00", "under $0.01", "$1.25"]);
    expect([340, 8200, 125_000, 120_000].map(formatDuration)).toEqual([
      "340 ms",
      "8 s",
      "2 min 5 s",
      "2 min",
    ]);
  });

  it("cycles themes, and draws the bird", () => {
    expect(nextThemeMode("system")).toBe("dark");
    expect(nextThemeMode("dark")).toBe("light");
    expect(nextThemeMode("light")).toBe("system");
    expect(kestrelBirdSvg({ working: true })).toContain("k-bird-working");
  });
});

describe("menus", () => {
  it("open below, or above where there is more room", () => {
    const at = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 30 });
    expect(placeMenu(at(10, 100), 4, 1000, 800)).toEqual({
      top: 134,
      left: 10,
      minWidth: 100,
      maxHeight: 320,
    });
    expect(placeMenu(at(880, 750), 4, 1000, 800)).toMatchObject({ bottom: 54, right: 20 });
    // Never higher than the room there is.
    expect(placeMenu(at(10, 60), 40, 1000, 200)).toMatchObject({ top: 94, maxHeight: 102 });
  });

  it("follow arrows, Home, End and letters", () => {
    const labels = ["Auto", "Low", "Medium", "High", "Highest"];
    const move = (from: number, key: string) => moveByKey(labels, from, key);
    expect([move(0, "ArrowDown"), move(4, "ArrowDown"), move(0, "ArrowUp")]).toEqual([1, 4, 0]);
    expect([move(2, "Home"), move(2, "End")]).toEqual([0, 4]);
    expect([move(0, "h"), move(3, "H"), move(4, "h"), move(0, "x")]).toEqual([3, 4, 3, null]);
    expect([move(0, "Shift"), moveByKey([], 0, "End")]).toEqual([null, null]);
  });
});

describe("the keys of an open card", () => {
  const keys = ["Enter", "Escape", "ArrowUp", "ArrowDown", "1"];
  const does = (focus: CardFocus) => keys.map((key) => cardKey(key, focus));

  it("count on its rows, and if nothing has the focus", () => {
    const all = ["submit", "skip", "previous", "next", 0];
    expect(does("row")).toEqual(all);
    expect(does("nowhere")).toEqual(all);
  });

  it("do nothing while another button, dialog or field has the focus", () => {
    expect(does("elsewhere")).toEqual([null, null, null, null, null]);
  });

  it("lead from an empty message box to the card, but answer nothing there", () => {
    expect(does("empty-message")).toEqual([null, null, "enter-card", "enter-card", null]);
  });

  it("leave Enter and digits to the field for an own answer", () => {
    expect(does("own-answer")).toEqual([null, "skip", "previous", "next", null]);
  });
});
