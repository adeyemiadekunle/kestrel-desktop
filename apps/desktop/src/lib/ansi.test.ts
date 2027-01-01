import { describe, expect, it } from "vitest";
import { parseAnsi } from "./ansi";

describe("parseAnsi", () => {
  it("parses foreground colors, bold, and resets", () => {
    const segs = parseAnsi("\x1b[1;32mPASS\x1b[0m all tests\n");
    expect(segs).toEqual([
      { text: "PASS", color: "var(--k-good)", bold: true },
      { text: " all tests\n" },
    ]);
  });

  it("strips non-SGR CSI and OSC sequences and normalizes CRLF", () => {
    const segs = parseAnsi("\x1b]0;Window Title\x07hello\r\n\x1b[2Kworld");
    expect(segs).toEqual([{ text: "hello\nworld" }]);
  });

  it("supports 24-bit RGB foreground colors", () => {
    const segs = parseAnsi("\x1b[38;2;255;128;0morange\x1b[39m plain");
    expect(segs).toEqual([
      { text: "orange", color: "rgb(255, 128, 0)" },
      { text: " plain" },
    ]);
  });
});
