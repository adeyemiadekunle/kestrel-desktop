import { describe, expect, it } from "vitest";
import { displayLang, highlightCode, langFromPath, parseNumberedOutput } from "./highlight";

describe("highlight", () => {
  it("detects languages from file paths", () => {
    expect(langFromPath("package.json")).toBe("json");
    expect(langFromPath("src/components/App.tsx")).toBe("tsx");
    expect(langFromPath("src-tauri/src/main.rs")).toBe("rust");
    expect(langFromPath("README.md")).toBe("markdown");
    expect(displayLang("tsx")).toBe("TSX");
  });

  it("highlights JSON keys, strings, booleans, and numbers safely", () => {
    const out = highlightCode('{"name": "kunemi", "private": true, "n": 42}', "json");
    expect(out).toContain('<span class="k-tok-prop">&quot;name&quot;</span>');
    expect(out).toContain('<span class="k-tok-str">&quot;kunemi&quot;</span>');
    expect(out).toContain('<span class="k-tok-kw">true</span>');
    expect(out).toContain('<span class="k-tok-num">42</span>');
  });

  it("escapes HTML inside code before highlighting", () => {
    const out = highlightCode('const x = "<script>alert(1)</script>";', "ts");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain('<span class="k-tok-kw">const</span>');
  });

  it("parses line-numbered tool output into rows", () => {
    const rows = parseNumberedOutput('  1 | {\n  2 |   "name": "kunemi"\n  3 | }\n');
    expect(rows).toEqual([
      { line: "1", text: "{" },
      { line: "2", text: '  "name": "kunemi"' },
      { line: "3", text: "}" },
    ]);
    expect(parseNumberedOutput("plain output without numbers")).toBeNull();
  });
});
