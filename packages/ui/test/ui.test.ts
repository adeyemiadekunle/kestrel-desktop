import { describe, expect, it } from "vitest";
import {
  formatTokenCount,
  formatUsd,
  kestrelBirdSvg,
  nextThemeMode,
  parseUnifiedDiff,
} from "../src/core/index.js";

describe("@kestrel-code/ui core", () => {
  it("parses unified diffs with line numbers and stats", () => {
    const raw = [
      "diff --git a/src/lib.rs b/src/lib.rs",
      "index 1111111..2222222 100644",
      "--- a/src/lib.rs",
      "+++ b/src/lib.rs",
      "@@ -10,3 +10,4 @@",
      " fn hello() {",
      "-    println!(\"old\");",
      "+    println!(\"new\");",
      "+    println!(\"extra\");",
      " }",
    ].join("\n");

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].path).toBe("src/lib.rs");
    expect(parsed.totalAdditions).toBe(2);
    expect(parsed.totalDeletions).toBe(1);
    expect(parsed.files[0].lines.filter((l) => l.kind === "add")[0].newLine).toBe(11);
  });

  it("cycles themes cleanly and formats metrics", () => {
    expect(nextThemeMode("system")).toBe("dark");
    expect(nextThemeMode("dark")).toBe("light");
    expect(nextThemeMode("light")).toBe("system");
    expect(formatTokenCount(1450)).toBe("1.4k");
    expect(formatTokenCount(1_250_000)).toBe("1.25M");
    expect(formatUsd(0.0025)).toBe("$0.0025");
    expect(formatUsd(1.25)).toBe("$1.25");
    expect(kestrelBirdSvg({ working: true })).toContain("k-bird-working");
  });
});
