import { describe, expect, it } from "vitest";
import type { ApprovalRequest, SessionSnapshot } from "../types";
import {
  type ChatItem,
  type DeskAction,
  type DeskState,
  describeStep,
  EMPTY_DESK,
  type HelperItem,
  helperTrees,
  reduceDesk,
  resend,
  runningStep,
  waitingSessions,
  waitsIn,
  workingSince,
} from "./desk";
import { groupRuns, partsOf, timeBetween, workTimes } from "./steps";

let revision = 0;
const snapshot = (sessionId: string, more: Partial<SessionSnapshot> = {}): SessionSnapshot => ({
  sessionId,
  revision: ++revision,
  workspace: "/p/shop",
  title: null,
  model: "openai/gpt",
  needsModel: false,
  nextModel: null,
  permissionMode: "interactive",
  thinkingLevel: null,
  thinkingLevels: [],
  contextWindow: 1000,
  usedTokens: 0,
  compactAt: 800,
  totalCostUsd: 0,
  turnsCompleted: 0,
  running: false,
  stopping: false,
  queue: [],
  mcpProblems: [],
  notes: [],
  folders: [],
  untrustedSettings: [],
  ...more,
});
const opened = (id: string, more: Partial<SessionSnapshot> = {}): DeskAction => ({
  type: "opened",
  opened: { snapshot: snapshot(id, more), messages: [] },
  show: true,
});
const event = (type: string, more: object = {}, sessionId = "a"): DeskAction => ({
  type: "harness",
  sessionId,
  event: { type, ...more },
});
const approval = (requestId: number, sessionId: string): ApprovalRequest => ({
  requestId,
  sessionId,
  actionSummary: "run command `ls`",
  alwaysLabel: "this exact command",
  saveLabel: null,
});
const run = (...actions: DeskAction[]): DeskState => actions.reduce(reduceDesk, EMPTY_DESK);
const items = (state: DeskState, id = "a") => state.sessions[id].items;
const short = (list: ChatItem[]) =>
  list.map((item) => (item.kind === "step" ? `${item.name}:${item.status}` : "text" in item ? `${item.kind}:${item.text}` : item.kind));

describe("sessions", () => {
  it("leave the list once they are archived, deleted or moved", () => {
    const state = run(opened("b"), opened("a"), { type: "gone", sessionId: "b" });
    expect([Object.keys(state.sessions), state.activeId]).toEqual([["a"], "a"]);
    expect(reduceDesk(state, { type: "gone", sessionId: "a" }).activeId).toBeNull();
  });
  it("stay in view while another one works, ends or fails", () => {
    const state = run(
      opened("a"),
      opened("b"),
      { type: "snapshot", snapshot: snapshot("a", { running: true }) },
      event("text_delta", { text: "hi" }),
      { type: "snapshot", snapshot: snapshot("a", { running: false }) },
      { type: "turnError", sessionId: "a", error: "no network" },
    );
    expect(state.activeId).toBe("b");
    expect(items(state, "b")).toEqual([]);
    expect(short(items(state))).toEqual(["text:hi", "error:no network"]);
  });

  it("are not set back by an answer that is older than an event", () => {
    const late = snapshot("a", { running: true });
    const state = run(opened("a"), { type: "snapshot", snapshot: snapshot("a", { running: false, title: "x" }) }, { type: "snapshot", snapshot: late });
    expect(state.sessions.a.snapshot).toMatchObject({ running: false, title: "x" });
  });

  it("show what was said, and keep what came in as events when they are opened again", () => {
    const messages = [
      { id: "1", role: "user" as const, text: "Fix it", thinking: null, tools: [], images: [] },
      {
        id: "2",
        role: "assistant" as const,
        text: "On it",
        thinking: "Hm",
        tools: [{ id: "t", name: "bash", arguments: { command: "ls" }, outputText: "a", status: "ok" as const }],
        images: [],
      },
    ];
    const open = (): DeskAction => ({ type: "opened", opened: { snapshot: snapshot("a"), messages }, show: true });
    const state = run(open(), { type: "note", sessionId: "a", text: "n" }, open());
    expect(short(items(state))).toEqual(["user:Fix it", "thinking:Hm", "text:On it", "bash:ok", "note:n"]);
  });

  it("load the rest once a turn is over whose start was missed", () => {
    const said = { id: "1", role: "user" as const, text: "old", thinking: null, tools: [], images: [] };
    let state = run(
      { type: "snapshot", snapshot: snapshot("a", { running: true }) },
      event("text_delta", { text: "half" }),
      { type: "opened", opened: { snapshot: snapshot("a", { running: true }), messages: [said] }, show: true },
      event("text_delta", { text: " more" }),
    );
    expect(short(items(state))).toEqual(["user:old", "text:half more"]);
    expect(state.sessions.a.partial).toBe(true);
    state = reduceDesk(state, { type: "snapshot", snapshot: snapshot("a") });
    state = reduceDesk(state, {
      type: "opened",
      opened: { snapshot: snapshot("a"), messages: [said, { ...said, text: "new" }] },
      show: false,
    });
    expect(short(items(state))).toEqual(["user:old", "user:new"]);
    expect(state.sessions.a.partial).toBe(false);
  });
});

describe("questions to the user", () => {
  it("belong to their session, and go one by one", () => {
    let state = run(opened("a"), opened("b"), {
      type: "asked",
      approvals: [approval(1, "a"), approval(2, "b")],
      questions: [],
    });
    // The list at the start and an event can bring the same one.
    state = reduceDesk(state, { type: "asked", approvals: [approval(2, "b")], questions: [] });
    expect(state.approvals.map((ask) => ask.requestId)).toEqual([1, 2]);
    expect([...waitingSessions(state)]).toEqual(["a", "b"]);
    state = reduceDesk(state, { type: "answered", requestId: 1 });
    expect([...waitingSessions(state)]).toEqual(["b"]);
  });

  it("is shown at its project, also from a worktree", () => {
    const away = { workspace: "/trees/shop-1", historyRoot: "/p/shop" };
    const state = run(opened("a", away), { type: "asked", approvals: [approval(1, "a")], questions: [] });
    expect(waitsIn(state, "/p/shop")).toBe(true);
    expect(waitsIn(state, "/p/other")).toBe(false);
  });
});

describe("messages to a running turn", () => {
  const sent: DeskAction = { type: "delivered", sessionId: "a", text: "also b", delivery: "steered" };

  it("move to where the model saw them", () => {
    const state = run(opened("a"), sent, event("text_delta", { text: "x" }), event("steered", { text: "also b" }));
    expect(items(state)).toMatchObject([{ kind: "text" }, { kind: "user", steer: "seen" }]);
  });

  it("show once, even if the model was faster than the answer", () => {
    const state = run(opened("a"), event("steered", { text: "also b" }), sent);
    expect(items(state)).toHaveLength(1);
  });

  it("go back to the composer if the turn ended first", () => {
    const image = { mediaType: "image/png", dataBase64: "AA" };
    const state = run(opened("a"), { type: "draft", sessionId: "a", draft: { text: "half a line", images: [] } }, sent, {
      type: "returned",
      sessionId: "a",
      messages: [{ text: "also b", images: [] }, { text: "then c", images: [image] }],
    });
    expect(items(state)).toEqual([]);
    expect(state.drafts.a).toEqual({ text: "also b\n\nthen c\n\nhalf a line", images: [image] });
  });
});

describe("a turn", () => {
  it("shows text and steps in their order", () => {
    const state = run(
      opened("a"),
      { type: "started", sessionId: "a", text: "go", images: [], at: 1 },
      event("thinking_delta", { text: "Hm" }),
      event("text_delta", { text: "I " }),
      event("text_delta", { text: "look." }),
      event("tool_call_requested", { id: "1", name: "read_file", arguments: { path: "a" } }),
      event("tool_call_completed", { id: "1", is_error: false, preview: "text", duration_ms: 5 }),
      // Some models give every call the same id.
      event("tool_call_requested", { id: "1", name: "bash", arguments: { command: "x" } }),
      event("tool_call_completed", { id: "1", is_error: true, preview: "no" }),
      event("text_delta", { text: "Done." }),
      event("turn_finished", { outcome: "finished" }),
    );
    expect(short(items(state))).toEqual(["user:go", "thinking:Hm", "text:I look.", "read_file:ok", "bash:error", "text:Done."]);
    expect(items(state).some((item) => "open" in item && item.open)).toBe(false);
    expect(state.sessions.a.steps).toBe(2);
    expect(new Set(items(state).map((item) => item.id)).size).toBe(6);
  });

  it("shows all that a tool returned, and not only the start", () => {
    const long = "line\n".repeat(200);
    const done = { is_error: false, preview: long.slice(0, 180), output: long };
    const state = run(
      opened("a"),
      event("tool_call_requested", { id: "1", name: "bash", arguments: { command: "x" } }),
      event("tool_call_completed", { id: "1", ...done }),
      event("subagent", { id: 1, event: { type: "tool_call_requested", id: "2", name: "bash" } }),
      event("subagent", { id: 1, event: { type: "tool_call_completed", id: "2", ...done } }),
    );
    expect(items(state)).toMatchObject([{ output: long }, { traces: [{ output: long }] }]);
  });

  it("names the command that runs, and counts only its own time", () => {
    const at = (time: number, type: string, more: object): DeskAction =>
      ({ ...event(type, more), at: time }) as DeskAction;
    const asks = (id: string, command: string) =>
      event("tool_call_requested", { id, name: "bash", arguments: { command } });
    const runs = (time: number) => at(time, "status", { activity: "running_tool", detail: "x" });
    const now = (state: DeskState) => runningStep(state.sessions.a)?.args.command;
    const start = [opened("a", { running: true }), asks("1", "first"), asks("2", "second"), runs(100)];
    const state = run(...start);
    expect([now(state), state.sessions.a.stepSince]).toEqual(["first", 100]);

    const next = run(...start, event("tool_call_completed", { id: "1", is_error: false }), runs(200));
    expect([now(next), next.sessions.a.stepSince]).toEqual(["second", 200]);

    // A command that needs an approval starts with the answer.
    const answered = run(
      ...start,
      { type: "asked", approvals: [approval(1, "a")], questions: [] },
      { type: "answered", requestId: 1, at: 900 },
    );
    expect([now(answered), answered.sessions.a.stepSince]).toEqual(["first", 900]);

    const preparing = { activity: "preparing_sandbox", detail: "Preparing" };
    const waits = run(...start, event("status", preparing));
    expect([now(waits), waits.sessions.a.status]).toEqual([undefined, "Preparing"]);
    expect(now(run(...start, event("status", preparing), runs(300)))).toBe("first");
  });

  it("says “Working” until the model answers, and not the name of the model", () => {
    const waiting = event("status", { activity: "waiting", detail: "Waiting for some-model" });
    const status = (...actions: DeskAction[]) =>
      run(opened("a", { running: true }), ...actions).sessions.a.status;
    expect(status(waiting)).toBe("Working");
    expect(status(waiting, event("status", { activity: "thinking", detail: "Thinking" }))).toBe("Thinking");
    const again = event("retry_scheduled", { wait_ms: 5000, reason: "busy" });
    expect(status(waiting, again)).toBe("Trying again in 5 s: busy");
    expect(status(waiting, again, waiting)).toBe("Working");
  });

  it("counts from the start of what it names, and else from that of the turn", () => {
    const status = (time: number, activity: string, detail: string) =>
      ({ ...event("status", { activity, detail }), at: time }) as DeskAction;
    const since = (...actions: DeskAction[]) => workingSince(run(...start, ...actions).sessions.a);
    const start: DeskAction[] = [
      opened("a", { running: true }),
      { type: "started", sessionId: "a", text: "go", images: [], at: 100 },
    ];
    expect(since()).toBe(100);
    expect(since(status(200, "answering", ""))).toBe(100);

    const asks = event("tool_call_requested", { id: "1", name: "subagent" });
    const preparing = (time: number) => status(time, "preparing_sandbox", "Preparing");
    expect(since(asks, status(200, "running_tool", "x"), preparing(900))).toBe(900);
    // The same said again is no new start.
    expect(since(asks, preparing(900), preparing(950))).toBe(900);

    // A note below the step, such as that a command ended, changes nothing.
    const works = [asks, status(800, "running_tool", "A subagent is working")];
    const ended: DeskAction = { type: "note", sessionId: "a", text: "A command ended." };
    expect([since(...works), since(...works, ended)]).toEqual([800, 800]);
    expect(since(...works, ended, status(990, "thinking", ""))).toBe(100);
  });

  describe("takes as long as", () => {
    const at = (time: number, action: DeskAction) => ({ ...action, at: time }) as DeskAction;
    const go: DeskAction[] = [
      opened("a", { running: true }),
      { type: "started", sessionId: "a", text: "go", images: [], at: 1000 },
    ];
    const ls = at(4000, event("tool_call_requested", { id: "1", name: "bash" }));
    const done = (time: number) =>
      at(time, event("tool_call_completed", { id: "1", name: "bash", duration_ms: 387 }));
    const says = (time: number) => at(time, event("text_delta", { text: "Done." }));
    const over = (time: number) => at(time, event("turn_finished", { outcome: "completed" }));
    const times = (state: DeskState) => {
      const runs = groupRuns(items(state), false).filter((run) => run.work.length > 0);
      return runs.map((run) => [
        timeBetween(run.from, run.to),
        ...workTimes(partsOf(run.work), run).values(),
      ]);
    };

    it("the model was thinking, and not only its commands", () => {
      expect(times(run(...go, ls, done(4387), says(9000), over(12_000)))).toEqual([[11_000, 8000]]);
      // Each block has the time until Kestrel said something.
      const again = at(10_000, event("tool_call_requested", { id: "2", name: "bash" }));
      const state = run(...go, ls, done(4387), says(9000), again, over(12_000));
      expect(times(state)).toEqual([[11_000, 8000, 2000]]);
    });

    it("Kestrel worked, without the time in which it waited for the user", () => {
      const asks = (time: number, id: number) =>
        at(time, { type: "asked", approvals: [approval(id, "a")], questions: [] });
      const answers = (time: number, requestId: number): DeskAction => ({ type: "answered", requestId, at: time });
      const waits = [...go, ls, asks(5000, 1), asks(6000, 2), answers(50_000, 1), answers(65_000, 2)];
      expect(times(run(...waits, done(65_387), says(66_000), over(67_000)))).toEqual([[6000, 5000]]);
      expect(workingSince(run(...waits, done(65_387)).sessions.a)).toBe(61_000);
      // The next turn does not count it again.
      const next = at(70_000, { type: "started", sessionId: "a", text: "more", images: [], at: 70_000 });
      const both = run(...waits, over(67_000), next, says(71_000), over(72_000));
      expect(times(both).at(-1)).toEqual([2000]);
    });

    it("it took to fail, and no longer if something else fails later", () => {
      const fails = (time: number): DeskAction => ({ type: "turnError", sessionId: "a", error: "No.", at: time });
      expect(times(run(...go, ls, fails(6000), fails(900_000)))).toEqual([[5000, 5000]]);
    });

    it("nothing that is known, for a turn that still runs or was saved", () => {
      expect(times(run(...go, ls, done(4387)))).toEqual([[undefined]]);
      const said = { role: "user" as const, thinking: null, tools: [], images: [] };
      const messages = [{ ...said, id: "1", text: "old" }];
      const saved: DeskAction = {
        type: "opened",
        opened: { snapshot: snapshot("a", { running: true }), messages },
        show: true,
      };
      expect(times(run(saved, ls, done(4387), says(9000), over(12_000)))).toEqual([[undefined]]);
    });

    it("the part before and after a message to it", () => {
      const steered = at(6000, event("steered", { text: "faster" }));
      expect(times(run(...go, ls, done(4387), steered, says(8000), over(9000)))).toEqual([[5000, 5000], [3000]]);
    });
  });

  it("drops only the reply that starts again", () => {
    const state = run(
      opened("a"),
      event("text_delta", { text: "First." }),
      event("tool_call_requested", { id: "1", name: "bash" }),
      event("thinking_delta", { text: "Hm" }),
      event("text_delta", { text: "Brok" }),
      event("reply_discarded"),
      event("text_delta", { text: "Again" }),
    );
    expect(short(items(state))).toEqual(["text:First.", "bash:running", "text:Again"]);
  });

  it("says why it ended, and leaves nothing running", () => {
    const start = [opened("a", { running: true }), event("tool_call_requested", { id: "1", name: "bash" })];
    const stopped = run(...start, event("turn_stopped"), event("turn_finished", { outcome: "stopped" }));
    expect(short(items(stopped))).toEqual(["bash:error", "note:You stopped Kestrel."]);
    const limit = run(...start, event("turn_finished", { outcome: "step_limit" }));
    expect(short(items(limit))[1]).toContain("limit of steps");
    const gone = run(...start, { type: "snapshot", snapshot: snapshot("a") });
    expect(short(items(gone))).toEqual(["bash:error"]);
  });

  describe("sub-agents that start others", () => {
    const helper = (id: number, role: string, inner: object, more: object = {}) =>
      event("subagent", { id, role, event: inner, ...more });
    const asks = (id: string, role: string, prompt: string) => ({
      type: "tool_call_requested",
      id,
      name: "subagent",
      arguments: { role, prompt },
    });
    const answers = (id: string, preview: string) => ({
      type: "tool_call_completed",
      id,
      name: "subagent",
      preview,
      is_error: false,
    });
    const about = (state: DeskState) =>
      items(state).flatMap((item) =>
        item.kind === "helper" ? [[item.role, item.parent, item.input, item.output]] : [],
      );
    const { type: _, ...first } = asks("c1", "reviewer", "Review it");
    const { type: __, ...last } = answers("c1", "It is fine");
    // Up to 0.13, Kestrel does not say which one started another.
    it.each([{}, { parent: 1 }])("keeps their tasks and reports apart", (more) => {
      const state = run(
        opened("a", { running: true }),
        event("tool_call_requested", first),
        helper(1, "reviewer", { type: "step_started", model: "m" }),
        // Providers can use the same ids again.
        helper(1, "reviewer", asks("c1", "finder", "Find it")),
        helper(2, "finder", { type: "step_started", model: "m" }, more),
        helper(2, "finder", { type: "turn_finished", outcome: "finished" }, more),
        helper(1, "reviewer", answers("c1", "Found it")),
        helper(1, "reviewer", { type: "turn_finished", outcome: "finished" }),
        event("tool_call_completed", last),
      );
      expect(about(state)).toEqual([
        ["reviewer", undefined, "Review it", "It is fine"],
        ["finder", 1, "Find it", "Found it"],
      ]);
    });

    it("tells those apart that run at the same time in the same role", () => {
      const tasks = ["one", "two"].map((prompt) => ({ role: "finder", prompt }));
      const reports = ["1", "2"].map((output) => ({ role: "finder", ok: true, output }));
      const state = run(
        opened("a", { running: true }),
        event("tool_call_requested", { id: "p", name: "subagents_parallel", arguments: { tasks } }),
        helper(7, "finder", { type: "step_started" }),
        helper(8, "finder", { type: "step_started" }),
        event("tool_call_completed", {
          id: "p",
          name: "subagents_parallel",
          preview: JSON.stringify(reports),
          is_error: false,
        }),
      );
      expect(about(state)).toEqual([
        ["finder", undefined, "one", "1"],
        ["finder", undefined, "two", "2"],
      ]);
    });

    it("are shown below the one that started them", () => {
      const of = (helperId: number, parent?: number) =>
        ({ helperId, parent, kind: "helper", id: helperId }) as HelperItem;
      const trees = helperTrees([of(1), of(2), of(3, 1), of(4, 3), of(5, 99)]);
      const shown = trees.map((tree) => tree.map(({ helper, depth }) => [helper.helperId, depth]));
      expect(shown).toEqual([[[1, 0], [3, 1], [4, 2]], [[2, 0]], [[5, 0]]]);
    });
  });

  it("groups what helpers do", () => {
    const helper = (id: number, inner: object) => event("subagent", { id, role: "reviewer", event: inner });
    const state = run(
      opened("a"),
      helper(1, { type: "tool_call_requested", name: "read_file", arguments: { path: "a.rs" } }),
      helper(2, { type: "status", detail: "x" }),
      helper(1, { type: "turn_finished" }),
    );
    expect(items(state)).toMatchObject([
      { kind: "helper", steps: ["Reading a.rs"], done: true },
      { kind: "helper", steps: [], done: false },
    ]);
  });
});

it("shows a failure once, and three at most", () => {
  const fail = (text: string): DeskAction => ({ type: "failed", text });
  const state = run(fail("1"), fail("2"), fail("2"), fail("3"), fail("4"));
  expect(state.failures.map((failure) => failure.text)).toEqual(["2", "3", "4"]);
});

it("says in words what a step does", () => {
  const words = (name: string, args: object, status: "running" | "ok" = "ok") => {
    const { verb, target } = describeStep(name, args as Record<string, unknown>, status, "/p/shop");
    return `${verb} ${target}`.trim();
  };
  expect(words("read_file", { path: "/p/shop/src/a.rs" })).toBe("Read src/a.rs");
  expect(words("list_dir", { path: "." })).toBe("Looked into the project folder");
  expect(words("bash", { command: "npm test\nnpm run lint" }, "running")).toBe("Running npm test");
  expect(words("mcp__github__list_issues", {})).toBe("Used list_issues of github");
  expect(words("something_new", {})).toBe("Used something_new");
});

describe("going back", () => {
  it("shows the shorter conversation and gives the message back", () => {
    const image = { mediaType: "image/png", dataBase64: "aa" };
    const say = (text: string): DeskAction => ({
      type: "started",
      sessionId: "a",
      text,
      images: [],
      at: 1,
    });
    let state = [opened("a"), say("one"), say("two")].reduce(reduceDesk, EMPTY_DESK);
    state = reduceDesk(state, { type: "draft", sessionId: "a", draft: { text: "mine", images: [] } });
    state = reduceDesk(state, {
      type: "wentBack",
      opened: {
        snapshot: snapshot("a", { turnsCompleted: 1 }),
        messages: [{ id: "1", role: "user", text: "one", images: [], thinking: null, tools: [] }],
      },
      message: { text: "two", images: [image] },
      note: "Put back: a.txt.",
    });
    const texts = state.sessions.a.items.map((item) => "text" in item && item.text);
    expect(texts).toEqual(["one", "Put back: a.txt."]);
    // What the user was writing is still there.
    expect(state.drafts.a).toEqual({ text: "two\n\nmine", images: [image] });
    expect(state.sessions.a.snapshot.turnsCompleted).toBe(1);
  });
});

describe("concurrent draft updates and event replay", () => {
  it("merges async image attachments without overwriting text typed in the meantime", () => {
    const img1 = { mediaType: "image/png", dataBase64: "AAA" };
    const img2 = { mediaType: "image/jpeg", dataBase64: "BBB" };
    let state = run(
      opened("a"),
      { type: "draft", sessionId: "a", draft: { text: "hello", images: [img1] } },
      // User keeps typing before async image decoding resolves
      { type: "draft", sessionId: "a", draft: { text: "hello world", images: [img1] } },
      // Async attach dispatches functional draftUpdate instead of stale draft object
      {
        type: "draftUpdate",
        sessionId: "a",
        update: (prev) => ({ ...prev, images: [...prev.images, img2] }),
      },
    );
    expect(state.drafts.a).toEqual({ text: "hello world", images: [img1, img2] });
  });

  it("handles interleaved streaming, approvals, and answers across sibling sessions", () => {
    const state = run(
      opened("a"),
      opened("b"),
      { type: "started", sessionId: "a", text: "build", images: [], at: 10 },
      { type: "started", sessionId: "b", text: "test", images: [], at: 11 },
      event("tool_call_requested", { id: "c1", name: "bash", arguments: { command: "npm test" } }, "a"),
      { type: "asked", approvals: [approval(42, "a")], questions: [] },
      event("text_delta", { text: "checking..." }, "b"),
      { type: "answered", requestId: 42 },
      event("tool_call_completed", { id: "c1", is_error: true, preview: "Denied: use pnpm" }, "a"),
      event("text_delta", { text: "Switching to pnpm." }, "a"),
      event("turn_finished", { outcome: "finished" }, "a"),
    );
    expect(state.approvals).toEqual([]);
    expect(short(items(state, "a"))).toEqual([
      "user:build",
      "bash:error",
      "text:Switching to pnpm.",
    ]);
    expect(short(items(state, "b"))).toEqual(["user:test", "text:checking..."]);
  });
});

describe("sending a changed message again", () => {
  const image = { mediaType: "image/png", dataBase64: "AA==" } as never;
  const run = async (canGoBack: boolean, delivery?: "started") => {
    let state = { ...EMPTY_DESK, drafts: { a: { text: "written since", images: [] } } } as DeskState;
    const sent: string[] = [];
    const send = async () => {
      sent.push("sent");
      return delivery;
    };
    const steps = { goBack: async () => canGoBack, send };
    const actions: DeskAction[] = [];
    await resend("a", { text: "better", images: [image] }, steps, (action) => {
      actions.push(action);
      state = reduceDesk(state, action);
    });
    return { actions, sent, draft: state.drafts.a };
  };

  it("puts the text and images back if it fails", async () => {
    for (const canGoBack of [true, false]) {
      const { sent, draft } = await run(canGoBack);
      expect(sent).toHaveLength(canGoBack ? 1 : 0);
      expect(draft).toEqual({ text: "better\n\nwritten since", images: [image] });
    }
  });

  it("leaves what is written alone if it works", async () => {
    const { actions, draft } = await run(true, "started");
    expect(actions.map(({ type }) => type)).toEqual(["delivered"]);
    expect(draft.text).toBe("written since");
  });
});
