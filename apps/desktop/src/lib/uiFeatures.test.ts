import { describe, expect, it } from "vitest";
import { filterPaletteItems } from "../components/CommandPalette";

describe("Desktop UI feature helpers", () => {
  it("filters command palette entries across label, hint, and group", () => {
    const items = [
      { id: "1", group: "Actions", label: "Show Terminal", hint: "bash" },
      { id: "2", group: "Sessions", label: "Fix ACP streaming", hint: "claude-sonnet" },
      { id: "3", group: "Workspaces", label: "kestrel-desktop", hint: "/work/kestrel-desktop" },
    ];
    expect(filterPaletteItems(items, "")).toHaveLength(3);
    expect(filterPaletteItems(items, "term").map((i) => i.id)).toEqual(["1"]);
    expect(filterPaletteItems(items, "acp claude").map((i) => i.id)).toEqual(["2"]);
    expect(filterPaletteItems(items, "workspace desktop").map((i) => i.id)).toEqual(["3"]);
    expect(filterPaletteItems(items, "nonexistent")).toEqual([]);
  });
});
