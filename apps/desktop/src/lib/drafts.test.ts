import { describe, expect, it } from "vitest";
import type { SessionSnapshot } from "../types";
import { type DeskState, EMPTY_DESK, reduceDesk } from "./desk";
import { draftsToKeep, loadDrafts, newDraftKey, saveDrafts } from "./drafts";

const snapshot = (sessionId: string, turnsCompleted = 0) =>
  ({ sessionId, revision: 1, workspace: "/p/shop", turnsCompleted, running: false }) as SessionSnapshot;
const image = { mimeType: "image/png", data: "x".repeat(100) } as never;

function open(state: DeskState, id: string, turns = 0): DeskState {
  const opened = { snapshot: snapshot(id, turns), messages: [] } as never;
  return reduceDesk(state, { type: "opened", opened, show: true });
}
const write = (state: DeskState, sessionId: string, text: string, images = [] as never[]) =>
  reduceDesk(state, { type: "draft", sessionId, draft: { text, images } });

describe("messages that were not sent", () => {
  it("are there again in their session, and in a new one of the project", () => {
    let state = open(open(EMPTY_DESK, "used", 2), "new");
    state = write(write(write(state, "used", "go on"), "new", "first words"), "other", "  ");
    const kept = draftsToKeep(state);
    expect(Object.keys(kept).sort()).toEqual([newDraftKey("/p/shop"), "used"]);

    const next = open({ ...EMPTY_DESK, drafts: kept }, "newer");
    expect(next.drafts.newer.text).toBe("first words");
    expect(draftsToKeep(next)).toEqual(kept);
    // Only once, and never in place of something else.
    expect(open(next, "third").drafts.third).toBeUndefined();
    const busy = write({ ...EMPTY_DESK, drafts: kept }, "own", "mine");
    expect(open(busy, "own").drafts.own.text).toBe("mine");
    expect(open({ ...EMPTY_DESK, drafts: kept }, "used", 2).drafts.used.text).toBe("go on");
  });

  it("are saved without their pictures if there is no room", () => {
    let saved = "";
    const small = {
      setItem: (_: string, text: string) => {
        if (text.length > 100) throw new Error("full");
        saved = text;
      },
    };
    saveDrafts({ a: { text: "look", images: [image] }, b: { text: "", images: [image] } }, small);
    expect(loadDrafts({ getItem: () => saved })).toEqual({ a: { text: "look", images: [] } });
    expect(loadDrafts({ getItem: () => "no json" })).toEqual({});
    expect(loadDrafts({ getItem: () => '{"a":null}' })).toEqual({ a: { text: "", images: [] } });
  });
});
