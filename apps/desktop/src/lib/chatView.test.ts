import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatView } from "../components/ChatView";
import type { SessionSnapshot } from "../types";
import type { ChatItem, SessionView } from "./desk";

const NO_CREDIT = "Not enough credit at openrouter for this request.";

function show(items: ChatItem[], running = false): string {
  const snapshot = { running, stopping: false, workspace: "/p/shop" } as SessionSnapshot;
  const view = { snapshot, items, status: "", activity: "", stepSince: 0, since: 0, waited: 0 } as SessionView;
  const nothing = () => {};
  return renderToStaticMarkup(
    createElement(ChatView, { view, onOpenKeys: nothing, onContinue: nothing, onGoBack: nothing }),
  );
}
const continues = (html: string) => html.split("Continue</button>").length - 1;

describe("the chat", () => {
  const asked: ChatItem = { id: 1, kind: "user", text: "go", images: [], at: 1000 };
  const failed: ChatItem = { id: 2, kind: "error", text: NO_CREDIT, at: 2000, until: 2000 };
  const again: ChatItem = { id: 3, kind: "user", text: "Go on.", images: [], at: 5000 };

  it("offers to continue after a limit, until the conversation went on", () => {
    expect(continues(show([asked, failed]))).toBe(1);
    // A note, such as that a command ended, is not the conversation.
    expect(continues(show([asked, failed, { id: 9, kind: "note", text: "A command ended." }]))).toBe(1);

    const working = show([asked, failed, again], true);
    expect([continues(working), working.includes(NO_CREDIT)]).toEqual([0, true]);
    const done: ChatItem = { id: 4, kind: "text", text: "Done.", open: false, at: 9000, until: 12_000 };
    expect(continues(show([asked, failed, again, done]))).toBe(0);
    // Only the last limit counts.
    expect(continues(show([asked, failed, again, { ...failed, id: 4 }]))).toBe(1);
  });

  it("says how long a turn took, and not only its commands", () => {
    const step = { kind: "step", callId: "1", name: "bash", args: { command: "ls" }, output: "" } as const;
    const html = show([
      asked,
      { ...step, id: 2, status: "ok", durationMs: 387, at: 4000 },
      { id: 3, kind: "text", text: "Done.", open: false, at: 9000, until: 13_000 },
    ]);
    expect(html).toContain("Worked for 8 s");
    expect(html).toContain(">12 s</span>");
    expect(html).not.toContain("387 ms");
  });
});
