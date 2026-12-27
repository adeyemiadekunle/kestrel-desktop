import { expect, it } from "vitest";
import { complete, rank, startTyping, typingAt } from "./suggest";

it("knows what is being typed at the caret", () => {
  expect(typingAt("/rev", 4)).toMatchObject({ kind: "command", query: "rev" });
  expect(typingAt("/review now", 11)).toBeNull();
  expect(typingAt("look at @src/ma please", 15)).toEqual({ kind: "file", query: "src/ma", start: 8, end: 15 });
  expect(typingAt("(@a", 3)).toMatchObject({ kind: "file", query: "a" });
  expect(typingAt("me@example.com", 14)).toBeNull();
  expect(typingAt("a /b", 4)).toBeNull();
});

it("completes in the middle of the text", () => {
  const text = "look at @ma please";
  const [next, caret] = complete(text, typingAt(text, 11)!, "src/main.rs");
  expect(next).toBe("look at @src/main.rs please");
  expect(next.slice(caret)).toBe("please");
  expect(complete("/r", typingAt("/r", 2)!, "review")).toEqual(["/review ", 8]);
});

it("starts a file or a command where suggestions come up for it", () => {
  for (const [text, caret] of [["", 0], ["look at", 7], ["look at  now", 8]] as const) {
    const [next, at] = startTyping(text, caret, "file");
    expect(typingAt(next, at)).toMatchObject({ kind: "file", query: "" });
  }
  expect(startTyping("look at", 7, "file")).toEqual(["look at @", 9]);
  expect(typingAt(...startTyping("", 0, "command"))).toMatchObject({ kind: "command" });
});

it("puts names that start with the query first", () => {
  const list = [["fix", "review and fix"], ["pr-review", ""], ["review", ""], ["other", ""]];
  expect(rank(list, "Review", (x) => x).map((x) => x[0])).toEqual(["review", "pr-review", "fix"]);
  expect(rank(list, " ", (x) => x)).toHaveLength(4);
});
