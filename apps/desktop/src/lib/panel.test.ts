import { describe, expect, it } from "vitest";
import {
  addressOf,
  type Content,
  EMPTY_PANEL,
  localPages,
  pageAt,
  type PanelAction,
  reducePanel,
  stripOf,
  tabName,
} from "./panel";

const run = (...actions: PanelAction[]) => actions.reduce(reducePanel, EMPTY_PANEL);
const open = (what: Content, instead?: number, place = "/p"): PanelAction => ({
  type: "open",
  place,
  what,
  instead,
});
const file = (path: string): Content => ({ kind: "file", path });
const names = (...actions: PanelAction[]) => {
  const strip = stripOf(run(...actions), "/p");
  return strip.tabs.map((tab) => tabName(tab) + (tab.id === strip.activeId ? "*" : ""));
};

describe("tabs", () => {
  it("open beside the one that is shown, and only once", () => {
    expect(names()).toEqual(["Changes*"]);
    const twice = [open(file("src/a.ts")), open({ kind: "changes" }), open(file("src/a.ts"))];
    expect(names(...twice)).toEqual(["Changes", "a.ts*"]);
    const between = [open({ kind: "tasks" }), open({ kind: "changes" }), open(file("a.ts"))];
    expect(names(...between)).toEqual(["Changes", "a.ts*", "Tasks"]);
  });

  it("take the place of a new tab", () => {
    const asked = open({ kind: "new" });
    expect(names(asked, open(file("a.ts"), 1))).toEqual(["Changes", "a.ts*"]);
    // What is open already is shown, and the new tab goes.
    expect(names(asked, open({ kind: "changes" }, 1))).toEqual(["Changes*"]);
  });

  it("show a neighbour once closed, and start anew after the last", () => {
    const close = (id: number): PanelAction => ({ type: "close", place: "/p", id });
    const both = [open(file("a.ts")), open({ kind: "tasks" })];
    expect(names(...both, close(2))).toEqual(["Changes", "a.ts*"]);
    expect(names(...both, close(-1))).toEqual(["a.ts", "Tasks*"]);
    expect(names(...both, close(-1), close(1), close(2))).toEqual(["Changes*"]);
    expect(names(close(9))).toEqual(["Changes*"]);
  });

  it("can be moved", () => {
    const move = (id: number, to: number): PanelAction => ({ type: "move", place: "/p", id, to });
    const both = [open(file("a.ts")), open({ kind: "tasks" })];
    expect(names(...both, move(-1, 2))).toEqual(["a.ts", "Tasks*", "Changes"]);
    expect(names(...both, move(2, -1))).toEqual(["Tasks*", "Changes", "a.ts"]);
  });

  it("belong to a project, and a page knows its own wherever it is", () => {
    const state = run(
      open(pageAt("http://localhost:3000/"), undefined, "/q"),
      open(file("a.ts")),
      { type: "page", id: 1, change: { title: "Shop", state: "ready" } },
      { type: "page", id: 2, change: { title: "not a page" } },
    );
    expect(stripOf(state, "/q").tabs.map(tabName)).toEqual(["Changes", "Shop"]);
    expect(stripOf(state, "/p").tabs.map(tabName)).toEqual(["Changes", "a.ts"]);
  });
});

describe("addresses", () => {
  it("are completed", () => {
    const typed = {
      "localhost:3000": "http://localhost:3000/",
      "127.0.0.1:8080/a?b": "http://127.0.0.1:8080/a?b",
      "0.0.0.0:5173": "http://localhost:5173/",
      "example.com": "https://example.com/",
      " HTTP://example.com/a ": "http://example.com/a",
      "[::1]:3000": "http://[::1]:3000/",
    };
    for (const [text, url] of Object.entries(typed)) expect(addressOf(text)).toBe(url);
  });

  it("are told from other words", () => {
    for (const text of [
      "",
      "cart",
      "how to sort",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "http://",
    ]) {
      expect(addressOf(text)).toBeNull();
    }
  });

  it("are found in what a server writes", () => {
    const output = [
      "  ➜  Local:   http://localhost:5173/",
      "  ➜  Network: http://192.168.1.4:5173/",
      "Serving on http://0.0.0.0:8000. Docs: https://vite.dev/guide",
      "again http://localhost:5173/",
      "http://localhost.evil.com/",
    ].join("\n");
    expect(localPages(output)).toEqual(["http://localhost:5173/", "http://localhost:8000/"]);
  });
});
