import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KESTREL_PALETTE } from "../src/core/index.js";

const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const values = (block: string) =>
  Object.fromEntries([...block.matchAll(/--k-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
const [first, bySystem, byChoice] = css
  .split(/:root(?=[ [:])/)
  .slice(1)
  .map(values);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** Which text is used on which surface. */
const TEXT: Array<[string, string[]]> = [
  ["text", ["sky", "bg", "surface", "surface-subtle", "surface-hover", "raised", "popover", "code-bg", "slate-soft"]],
  ["text-muted", ["sky", "surface", "surface-subtle", "surface-hover", "popover", "code-bg"]],
  ["text-subtle", ["surface", "surface-subtle", "popover", "code-bg"]],
  ["accent", ["surface", "surface-subtle", "accent-soft"]],
  ["accent-ink", ["accent", "accent-hover"]],
  ["slate", ["surface", "surface-subtle", "slate-soft"]],
  ["signal-ink", ["signal-soft", "surface"]],
  ["good", ["surface", "good-soft"]],
  ["warn", ["surface", "warn-soft"]],
  ["bad", ["surface", "bad-soft", "code-bg"]],
  ["diff-add-text", ["diff-add-bg"]],
  ["diff-del-text", ["diff-del-bg"]],
];

describe.each([
  ["light", first],
  ["dark", byChoice],
])("%s colours", (name, tokens) => {
  it("can be read", () => {
    const poor = TEXT.flatMap(([text, surfaces]) =>
      surfaces
        .map((surface) => [text, surface, contrast(tokens[text], tokens[surface])] as const)
        .filter(([, , ratio]) => ratio < 4.5)
        .map(([, surface, ratio]) => `${text} on ${surface}: ${ratio.toFixed(2)}`),
    );
    expect(poor).toEqual([]);
    // The edge of a field has to be seen as well.
    expect(contrast(tokens["border-strong"], tokens.surface)).toBeGreaterThanOrEqual(3);
    // So has a switch, and its white knob.
    expect(contrast(tokens.on, tokens.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.on, "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens["border-strong"], "#ffffff")).toBeGreaterThanOrEqual(3);
  });

  it("are the same in TypeScript", () => {
    for (const [key, value] of Object.entries(KESTREL_PALETTE[name as "light" | "dark"])) {
      expect(tokens[key === "muted" ? "text-muted" : key], key).toBe(value);
    }
  });
});

it("has one dark theme, whoever chose it", () => {
  expect(Object.keys(bySystem).length).toBeGreaterThan(25);
  expect(bySystem).toEqual(byChoice);
});
