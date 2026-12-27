import { expect, it } from "vitest";
import type { SessionListItem, SessionSnapshot } from "../types";
import { EMPTY_DESK, type SessionView } from "./desk";
import { folderName } from "./names";
import { sessionGroups, titleOf } from "./sessions";

const now = new Date(2026, 11, 26, 9, 0);
const saved = (id: string, hoursAgo: number): SessionListItem => ({
  id,
  title: `Task ${id}`,
  model: "m",
  turns: 1,
  isCopy: false,
  isPinned: false,
  modifiedAt: now.getTime() / 1000 - hoursAgo * 3600,
});
const view = (sessionId: string, title: string | null, items: unknown[] = []) =>
  ({
    snapshot: { sessionId, title, workspace: "/p", model: "m" } as SessionSnapshot,
    items,
  }) as SessionView;

it("groups sessions by age, and adds open ones that are not saved yet", () => {
  const state = {
    ...EMPTY_DESK,
    activeId: "new",
    sessions: {
      a: view("a", "Renamed"),
      new: view("new", null),
      blank: view("blank", null),
      elsewhere: { ...view("elsewhere", "x", [1]), snapshot: { sessionId: "elsewhere", workspace: "/q" } as SessionSnapshot },
    },
  };
  const groups = sessionGroups([saved("b", 10), saved("a", 1), saved("c", 50), saved("d", 900)], state, "/p", "", now);
  expect(groups.map((group) => [group.label, group.rows.map((row) => row.title)])).toEqual([
    ["Today", ["New session", "Renamed"]],
    ["Yesterday", ["Task b"]],
    ["Last 7 days", ["Task c"]],
    ["Older", ["Task d"]],
  ]);
  expect(sessionGroups([saved("a", 1)], state, "/p", "task", now)).toEqual([]);
  const pinned = { ...saved("d", 900), isPinned: true };
  const withPinned = sessionGroups([saved("b", 10), pinned], EMPTY_DESK, "/p", "", now);
  expect(withPinned.map((group) => [group.label, group.rows.length])).toEqual([["Pinned", 1], ["Yesterday", 1]]);
  expect(sessionGroups([saved("a", 1)], state, "/p", "RENAM", now)).toHaveLength(1);
});

it("is named after the first message until the turn is over", () => {
  const items = [{ kind: "notice", text: "hi" }, { kind: "user", text: " Fix\n the  cart " }, { kind: "user", text: "and this" }];
  expect(titleOf(view("a", null))).toBe("New session");
  expect(titleOf(view("a", null, items))).toBe("Fix the cart");
  expect(titleOf(view("a", null, [{ kind: "user", text: "" }]))).toBe("New session");
  expect(titleOf(view("a", null, [{ kind: "user", text: "x".repeat(200) }]))).toHaveLength(80);
  expect(titleOf(view("a", "Cart", items))).toBe("Cart");
  const state = { ...EMPTY_DESK, activeId: "a", sessions: { a: view("a", null, items) } };
  expect(sessionGroups([], state, "/p", "", now)[0].rows[0].title).toBe("Fix the cart");
});

it("names a folder by the end of its path", () => {
  expect(folderName("/Users/ada/code/api/")).toBe("api");
  expect(folderName("C:\\code\\api")).toBe("api");
  expect(folderName("/")).toBe("/");
});
