import { describe, expect, it } from "vitest";
import type { ChatItem } from "./desk";
import { allCommands, lastPlan, lastReply, ownCommand } from "./ownCommands";

const text = (id: number, text: string): ChatItem => ({ id, kind: "text", text, open: false });

describe("commands of the app", () => {
  it("knows them from messages and from other commands", () => {
    expect(ownCommand("/diff")).toEqual({ name: "diff", argument: "" });
    expect(ownCommand(" /compact keep the API\nand tests ")).toEqual({
      name: "compact",
      argument: "keep the API\nand tests",
    });
    expect(ownCommand("/sessions")?.name).toBe("resume");
    for (const other of ["/review", "/toString", "/etc/hosts is wrong", "diff", "/", "/diffs"]) {
      expect(ownCommand(other)).toBeNull();
    }
  });

  it("lists each name once, with those that start work first", () => {
    const one = (name: string) => ({ name, description: `About ${name}`, source: "project" });
    const all = allCommands({ commands: [one("review"), one("diff")], skills: [one("review"), one("testing")] });
    const names = all.map((command) => command.name);
    expect(names.slice(0, 3)).toEqual(["review", "testing", "diff"]);
    expect(new Set(names).size).toBe(names.length);
    expect(all.filter((command) => command.isSkill).map((command) => command.name)).toEqual(["testing"]);
    expect(all[2].description).toBe("Show what has changed");
    expect(allCommands(null).length).toBe(names.length - 2);
  });

  it("finds the last reply and its last code", () => {
    const items = [text(1, "Old"), text(2, "Run:\n```sh\nmake\n```\nthen\n```\nmake test\nmake lint\n```\n")];
    expect(lastReply(items, false)).toContain("Run:");
    expect(lastReply(items, true)).toBe("make test\nmake lint");
    expect(lastReply([text(1, "No code")], true)).toBeNull();
    expect(lastReply([], false)).toBeNull();
  });

  it("shows the plan as it was last", () => {
    const plan = (id: number, ...steps: unknown[]): ChatItem => ({
      id,
      kind: "step",
      callId: String(id),
      name: "task_plan",
      args: { steps },
      status: "ok",
      output: "",
    });
    const items = [
      plan(1, { title: "Old", status: "pending" }),
      plan(2, { title: "Read", status: "done" }, { title: "Fix", status: "in_progress" }, { title: "Test", status: "pending" }),
    ];
    expect(lastPlan(items)).toBe("✓ Read\n→ Fix\n○ Test");
    expect(lastPlan([])).toBeNull();
  });
});
