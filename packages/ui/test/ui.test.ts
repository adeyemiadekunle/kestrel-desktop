import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatTokenCount,
  formatUsd,
  kestrelBirdSvg,
  nextThemeMode,
  parseUnifiedDiff,
} from "../src/core/index.js";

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
