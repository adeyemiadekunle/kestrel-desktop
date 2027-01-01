/**
 * Pure state reducer for per-workspace built-in terminal sessions.
 * Keeping terminal buffers outside the tab component preserves output and running state
 * when switching between Changes, Files, and Terminal tabs.
 */

import type { TerminalExitEvent, TerminalOutputEvent } from "../types";
import { ownPath } from "./places";

export interface TerminalChunk {
  stream: "stdout" | "stderr";
  text: string;
}

export interface TerminalEntry {
  runId: number;
  command: string;
  cwd: string;
  chunks: TerminalChunk[];
  running: boolean;
  exitCode: number | null;
  stopped: boolean;
}

export interface WorkspaceTerminal {
  cwd: string;
  entries: TerminalEntry[];
  history: string[];
  activeRunId: number | null;
}

export type TerminalsState = Record<string, WorkspaceTerminal>;

const MAX_ENTRIES = 100;
const MAX_CHUNKS_TEXT = 200_000;

export function terminalOf(state: TerminalsState, workspace: string): WorkspaceTerminal {
  return (
    state[workspace] ?? {
      cwd: workspace,
      entries: [],
      history: [],
      activeRunId: null,
    }
  );
}

export type TerminalAction =
  | {
      type: "started";
      terminalId: string;
      runId: number;
      command: string;
      cwd: string;
      immediateExit: boolean;
    }
  | { type: "output"; event: TerminalOutputEvent }
  | { type: "exit"; event: TerminalExitEvent }
  | { type: "clear"; terminalId: string };

export function reduceTerminals(state: TerminalsState, action: TerminalAction): TerminalsState {
  switch (action.type) {
    case "started": {
      const current = terminalOf(state, action.terminalId);
      const existing = current.entries.find((e) => e.runId === action.runId);
      let entries: TerminalEntry[];
      if (existing) {
        // Exit/output event may have raced ahead of the invoke resolution (e.g. `cd`).
        entries = current.entries.map((e) =>
          e.runId === action.runId
            ? {
                ...e,
                command: action.command,
                cwd: action.cwd,
              }
            : e,
        );
      } else {
        const entry: TerminalEntry = {
          runId: action.runId,
          command: action.command,
          cwd: action.cwd,
          chunks: [],
          running: !action.immediateExit,
          exitCode: action.immediateExit ? 0 : null,
          stopped: false,
        };
        entries = [...current.entries, entry].slice(-MAX_ENTRIES);
      }
      const lastCmd = current.history[current.history.length - 1];
      const history =
        action.command && action.command !== lastCmd
          ? [...current.history, action.command].slice(-200)
          : current.history;
      const stillRunning = entries.find((e) => e.runId === action.runId)?.running ?? false;
      return {
        ...state,
        [action.terminalId]: {
          // One that is over already has said where it ended.
          cwd: existing && !existing.running ? current.cwd : action.cwd,
          entries,
          history,
          activeRunId: stillRunning ? action.runId : current.activeRunId === action.runId ? null : current.activeRunId,
        },
      };
    }

    case "output": {
      const { terminalId, runId, stream, text } = action.event;
      const current = terminalOf(state, terminalId);
      const hasEntry = current.entries.some((e) => e.runId === runId);
      const baseEntries = hasEntry
        ? current.entries
        : [
            ...current.entries,
            {
              runId,
              command: "",
              cwd: current.cwd,
              chunks: [],
              running: true,
              exitCode: null,
              stopped: false,
            },
          ].slice(-MAX_ENTRIES);

      const entries = baseEntries.map((entry) => {
        if (entry.runId !== runId) return entry;
        const chunks = appendChunk(entry.chunks, stream, text);
        return { ...entry, chunks };
      });
      return {
        ...state,
        [terminalId]: { ...current, entries },
      };
    }

    case "exit": {
      const { terminalId, runId, exitCode, cwd, stopped } = action.event;
      const current = terminalOf(state, terminalId);
      const hasEntry = current.entries.some((e) => e.runId === runId);
      const entries = hasEntry
        ? current.entries.map((entry) =>
            entry.runId === runId
              ? { ...entry, running: false, exitCode, stopped }
              : entry,
          )
        : [
            ...current.entries,
            {
              runId,
              command: "",
              cwd,
              chunks: [],
              running: false,
              exitCode,
              stopped,
            },
          ].slice(-MAX_ENTRIES);
      return {
        ...state,
        [terminalId]: {
          ...current,
          cwd: cwd || current.cwd,
          entries,
          activeRunId: current.activeRunId === runId ? null : current.activeRunId,
        },
      };
    }

    case "clear": {
      const current = terminalOf(state, action.terminalId);
      return {
        ...state,
        [action.terminalId]: {
          ...current,
          entries: current.entries.filter((e) => e.running),
        },
      };
    }
  }
}

/** How a command ended, if that is worth a word. */
export function endOf({ running, stopped, exitCode }: TerminalEntry): string | null {
  if (running) return null;
  if (stopped) return "Stopped";
  // A program that the system ended has no code.
  if (exitCode === null) return "Ended early";
  return exitCode === 0 ? null : `Exit code ${exitCode}`;
}

function appendChunk(
  chunks: TerminalChunk[],
  stream: "stdout" | "stderr",
  text: string,
): TerminalChunk[] {
  if (!text) return chunks;
  const total = chunks.reduce((sum, c) => sum + c.text.length, 0);
  const next = [...chunks];
  const last = next[next.length - 1];
  if (last && last.stream === stream) {
    next[next.length - 1] = { stream, text: last.text + text };
  } else {
    next.push({ stream, text });
  }
  if (total + text.length <= MAX_CHUNKS_TEXT) return next;
  // Trim from the front to keep memory bounded on noisy commands.
  let excess = total + text.length - MAX_CHUNKS_TEXT;
  while (excess > 0 && next.length > 0) {
    if (next[0].text.length <= excess) {
      excess -= next[0].text.length;
      next.shift();
    } else {
      next[0] = { ...next[0], text: next[0].text.slice(excess) };
      excess = 0;
    }
  }
  return next;
}

/** Formats `cwd` relative to `workspace` for compact display in the terminal header. */
export function shortCwd(workspace: string, cwd: string): string {
  const normWs = workspace.replace(/\\/g, "/").replace(/\/+$/, "");
  const normCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  if (normCwd === normWs) return ".";
  if (normCwd.toLowerCase().startsWith(`${normWs.toLowerCase()}/`)) {
    return normCwd.slice(normWs.length + 1);
  }
  return ownPath(cwd);
}

export interface TerminalTab {
  id: string;
  label: string;
}

export interface WorkspaceTerminalTabs {
  tabs: TerminalTab[];
  activeId: string;
  nextIndex: number;
}

export type TerminalTabsState = Record<string, WorkspaceTerminalTabs>;

export function terminalTabsOf(state: TerminalTabsState, workspace: string): WorkspaceTerminalTabs {
  return (
    state[workspace] ?? {
      tabs: [{ id: workspace, label: "bash 1" }],
      activeId: workspace,
      nextIndex: 2,
    }
  );
}

export type TerminalTabsAction =
  | { type: "add"; workspace: string }
  | { type: "select"; workspace: string; id: string }
  | { type: "close"; workspace: string; id: string };

export function reduceTerminalTabs(
  state: TerminalTabsState,
  action: TerminalTabsAction,
): TerminalTabsState {
  const current = terminalTabsOf(state, action.workspace);
  switch (action.type) {
    case "add": {
      const idx = current.nextIndex;
      const id = `${action.workspace}::term-${idx}`;
      const tab: TerminalTab = { id, label: `bash ${idx}` };
      return {
        ...state,
        [action.workspace]: {
          tabs: [...current.tabs, tab],
          activeId: id,
          nextIndex: idx + 1,
        },
      };
    }
    case "select": {
      if (!current.tabs.some((t) => t.id === action.id)) return state;
      return {
        ...state,
        [action.workspace]: { ...current, activeId: action.id },
      };
    }
    case "close": {
      if (current.tabs.length <= 1) return state;
      const at = current.tabs.findIndex((t) => t.id === action.id);
      if (at < 0) return state;
      const tabs = current.tabs.filter((t) => t.id !== action.id);
      const activeId =
        current.activeId === action.id
          ? tabs[Math.max(0, at - 1)].id
          : current.activeId;
      return {
        ...state,
        [action.workspace]: { ...current, tabs, activeId },
      };
    }
  }
}
