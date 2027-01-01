import { describe, expect, it } from "vitest";
import {
  endOf,
  reduceTerminals,
  reduceTerminalTabs,
  shortCwd,
  terminalOf,
  terminalTabsOf,
  type TerminalsState,
  type TerminalTabsState,
} from "./terminal";

describe("terminal reducer", () => {
  it("tracks started commands, streamed chunks, history, and exit codes", () => {
    let state: TerminalsState = {};
    state = reduceTerminals(state, {
      type: "started",
      terminalId: "/proj",
      runId: 1,
      command: "git status",
      cwd: "/proj",
      immediateExit: false,
    });
    state = reduceTerminals(state, {
      type: "output",
      event: { terminalId: "/proj", runId: 1, stream: "stdout", text: "On branch main\n" },
    });
    state = reduceTerminals(state, {
      type: "exit",
      event: { terminalId: "/proj", runId: 1, exitCode: 0, cwd: "/proj", stopped: false },
    });

    const term = terminalOf(state, "/proj");
    expect(term.activeRunId).toBeNull();
    expect(term.history).toEqual(["git status"]);
    expect(term.entries).toHaveLength(1);
    expect(term.entries[0].chunks).toEqual([{ stream: "stdout", text: "On branch main\n" }]);
    expect(term.entries[0].exitCode).toBe(0);
  });

  it("handles exit arriving before invoke resolves (e.g. cd)", () => {
    let state: TerminalsState = {};
    state = reduceTerminals(state, {
      type: "exit",
      event: { terminalId: "/proj", runId: 2, exitCode: 0, cwd: "/proj/src", stopped: false },
    });
    state = reduceTerminals(state, {
      type: "started",
      terminalId: "/proj",
      runId: 2,
      command: "cd src",
      cwd: "/proj/src",
      immediateExit: true,
    });

    const term = terminalOf(state, "/proj");
    expect(term.cwd).toBe("/proj/src");
    expect(term.activeRunId).toBeNull();
    expect(term.entries[0].command).toBe("cd src");
    expect(term.entries[0].running).toBe(false);
  });

  it("stays in the folder where a command ended, also if that is known first", () => {
    const started = {
      type: "started" as const,
      terminalId: "/proj",
      runId: 3,
      command: "cd src && ls",
      cwd: "/proj",
      immediateExit: false,
    };
    const exit = {
      type: "exit" as const,
      event: { terminalId: "/proj", runId: 3, exitCode: 0, cwd: "/proj/src", stopped: false },
    };
    for (const order of [[started, exit], [exit, started]]) {
      const term = terminalOf(order.reduce(reduceTerminals, {} as TerminalsState), "/proj");
      expect([term.cwd, term.entries[0].cwd, term.activeRunId]).toEqual(["/proj/src", "/proj", null]);
    }
  });

  it("says how a command ended, unless it went well", () => {
    const end = (exitCode: number | null, stopped = false, running = false) =>
      endOf({ runId: 1, command: "x", cwd: "/", chunks: [], running, exitCode, stopped });
    expect(end(0)).toBeNull();
    expect(end(null, false, true)).toBeNull();
    expect(end(127)).toBe("Exit code 127");
    expect(end(null, true)).toBe("Stopped");
    expect(end(null)).toBe("Ended early");
  });

  it("clears finished entries while keeping running commands", () => {
    let state: TerminalsState = {};
    state = reduceTerminals(state, {
      type: "started",
      terminalId: "/proj",
      runId: 1,
      command: "echo hi",
      cwd: "/proj",
      immediateExit: true,
    });
    state = reduceTerminals(state, {
      type: "started",
      terminalId: "/proj",
      runId: 2,
      command: "npm run dev",
      cwd: "/proj",
      immediateExit: false,
    });
    state = reduceTerminals(state, { type: "clear", terminalId: "/proj" });
    const term = terminalOf(state, "/proj");
    expect(term.entries.map((e) => e.runId)).toEqual([2]);
  });

  it("formats working directories relative to workspace", () => {
    expect(shortCwd("/home/user/proj", "/home/user/proj")).toBe(".");
    expect(shortCwd("/home/user/proj", "/home/user/proj/src/ui")).toBe("src/ui");
    expect(shortCwd("C:\\work\\app", "C:\\work\\app\\packages\\ui")).toBe("packages/ui");
    expect(shortCwd("/home/user/proj", "/tmp")).toBe("/tmp");
  });

  it("manages multiple terminal tabs per workspace without closing the last tab", () => {
    let tabs: TerminalTabsState = {};
    expect(terminalTabsOf(tabs, "/proj").tabs).toEqual([{ id: "/proj", label: "bash 1" }]);

    tabs = reduceTerminalTabs(tabs, { type: "add", workspace: "/proj" });
    expect(terminalTabsOf(tabs, "/proj").tabs).toEqual([
      { id: "/proj", label: "bash 1" },
      { id: "/proj::term-2", label: "bash 2" },
    ]);
    expect(terminalTabsOf(tabs, "/proj").activeId).toBe("/proj::term-2");

    tabs = reduceTerminalTabs(tabs, { type: "select", workspace: "/proj", id: "/proj" });
    expect(terminalTabsOf(tabs, "/proj").activeId).toBe("/proj");

    tabs = reduceTerminalTabs(tabs, { type: "close", workspace: "/proj", id: "/proj" });
    expect(terminalTabsOf(tabs, "/proj").tabs).toEqual([{ id: "/proj::term-2", label: "bash 2" }]);
    expect(terminalTabsOf(tabs, "/proj").activeId).toBe("/proj::term-2");

    // Closing the final remaining tab is a no-op.
    tabs = reduceTerminalTabs(tabs, { type: "close", workspace: "/proj", id: "/proj::term-2" });
    expect(terminalTabsOf(tabs, "/proj").tabs).toHaveLength(1);
  });
});
