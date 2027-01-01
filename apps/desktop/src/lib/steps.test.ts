import { describe, expect, it } from "vitest";
import type { ChatItem } from "./desk";
import {
  answeredQuestions,
  countEdit,
  latestPlan,
  partsOf,
  summarize,
  turnFileChanges,
  type Work,
} from "./steps";

let id = 0;
const step = (name: string, args: Record<string, unknown> = {}, status: "ok" | "error" | "running" = "ok") =>
  ({ id: ++id, kind: "step", callId: `c${id}`, name, args, status, output: "" }) as const;
const thought = (text: string, open = false) => ({ id: ++id, kind: "thinking", text, open }) as const;
const said = (text: string) => ({ id: ++id, kind: "text", text, open: false }) as const;
const edit = (path: string, old_string: string, new_string: string) =>
  step("edit_file", { path, old_string, new_string });

describe("the steps of a reply", () => {
  it("are put together until Kestrel says something", () => {
    const items: ChatItem[] = [thought("Hm"), step("read_file"), said("Found it."), thought(" "), step("bash")];
    const parts = partsOf(items);
    expect(parts.map((part) => (part.kind === "work" ? part.items.length : part.kind))).toEqual([2, "text", 1]);
    // The one that it starts with names it, so that it stays open while more is added.
    expect(parts[0].id).toBe(items[0].id);
  });

  it("are summed up in the order in which they came", () => {
    const work: Work[] = [
      thought("Hm"),
      step("grep_search", { pattern: "x" }),
      step("read_file", { path: "/p/a.js" }),
      step("read_file", { path: "a.js" }),
      step("read_file", { path: "b.js" }),
      edit("src/cart.js", "a\nb\nc", "a\nB\nC\nc"),
      step("bash", { command: "npm test" }, "error"),
      step("bash", { command: "npm test" }),
      step("mcp__github__list_issues"),
      step("mcp__github__get_issue"),
      step("task_plan"),
    ];
    expect(summarize(work, "/p")).toEqual({
      text: "Searched the code, read 2 files, edited cart.js, ran 2 commands, used github, planned the work",
      changed: { added: 2, removed: 1 },
      failed: 1,
    });
  });

  it("only say how many lines changed if all of them do", () => {
    const wrote = step("write_file", { path: "new.js", content: "1\n2" });
    expect(summarize([edit("a.js", "1", "2"), wrote])).toEqual({ text: "Edited 2 files", changed: undefined, failed: 0 });
    const patch = "--- a/x.js\n+++ b/x.js\n@@ -1 +1,2 @@\n-a\n+b\n+c\n--- a/y.js\n+++ b/y.js\n@@ -1 +0,0 @@\n-a";
    expect(summarize([step("apply_patch", { patch })])).toMatchObject({
      text: "Edited 2 files",
      changed: { added: 2, removed: 2 },
    });
  });

  it("leave out what is not done, or changed nothing", () => {
    expect(summarize([step("bash", {}, "running")]).text).toBe("");
    expect(summarize([step("edit_file", { path: "a.js" }, "error")])).toEqual({ text: "A step", failed: 1 });
    expect(summarize([thought("Hm", true)]).text).toBe("");
    expect(summarize([thought("Hm")]).text).toBe("Thought about it");
    const helper = { id: ++id, kind: "helper", helperId: 1, role: "reviewer", steps: [], done: false } as const;
    expect(summarize([helper as unknown as Work]).text).toBe("Asked a helper");
  });

  it("count the lines of an edit without those that stay", () => {
    expect(countEdit("a\nb", "a\nx\nb")).toEqual({ added: 1, removed: 0 });
    expect(countEdit("a\na", "a")).toEqual({ added: 0, removed: 1 });
    expect(countEdit("", "a\nb")).toEqual({ added: 2, removed: 0 });
    expect(countEdit("a", "a")).toEqual({ added: 0, removed: 0 });
  });

  it("extracts latest plan steps from task_plan and exit_plan_mode", () => {
    const planStep = step("exit_plan_mode", {
      title: "Add auth",
      plan: "Details",
      steps: [
        { title: "Add middleware", status: "done" },
        { title: "Add tests", status: "in_progress" },
      ],
    });
    expect(latestPlan([planStep])).toEqual([
      { title: "Add middleware", status: "done" },
      { title: "Add tests", status: "in_progress" },
    ]);
  });

  it("aggregates edited files per turn across edit_file and write_file", () => {
    const items: ChatItem[] = [
      edit("src/app.py", "x = 1", "x = 2\ny = 3"),
      step("write_file", { path: "cmd/main.go", content: "package main\nfunc main() {}" }),
    ];
    expect(turnFileChanges(items)).toEqual([
      { path: "src/app.py", added: 2, removed: 1 },
      { path: "cmd/main.go", added: 2, removed: 0 },
    ]);
  });

  it("count a file as changed only once the edit is made", () => {
    const args = { path: "a.js", old_string: "1", new_string: "2" };
    // While Kestrel still asks, and after the user said no.
    for (const status of ["running", "error"] as const) {
      expect(turnFileChanges([step("edit_file", args, status)])).toEqual([]);
    }
    expect(turnFileChanges([step("edit_file", args)])).toEqual([{ path: "a.js", added: 1, removed: 1 }]);
  });

  it("extracts answered single and multi-question Q&A pairs from ask_user steps", () => {
    const single: ChatItem = {
      id: ++id,
      kind: "step",
      callId: "q1",
      name: "ask_user",
      args: { question: "Host binding?" },
      status: "ok",
      output: "Question: Host binding?\nThe user answered: Bind to 127.0.0.1 locally",
    };
    const multi: ChatItem = {
      id: ++id,
      kind: "step",
      callId: "q2",
      name: "ask_user",
      args: {},
      status: "ok",
      output:
        "1. Question: Database?\n   The user answered: PostgreSQL\n2. Question: Cache?\n   The user gave no answer.",
    };
    expect(answeredQuestions([single, multi])).toEqual([
      { question: "Host binding?", answer: "Bind to 127.0.0.1 locally" },
      { question: "Database?", answer: "PostgreSQL" },
      { question: "Cache?", answer: null },
    ]);
  });
});
