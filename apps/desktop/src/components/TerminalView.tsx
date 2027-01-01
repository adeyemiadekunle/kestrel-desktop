import { Button, IconButton } from "@kestrel-code/ui/react";
import { Eraser, Globe, Plus, Square, X } from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import { api } from "../lib/tauri";
import {
  endOf,
  shortCwd,
  terminalOf,
  type TerminalAction,
  type TerminalEntry,
  type TerminalsState,
  type TerminalTabsAction,
  type WorkspaceTerminalTabs,
} from "../lib/terminal";
import { AnsiOutput } from "./AnsiOutput";

export interface TerminalViewProps {
  workspace: string;
  terminals: TerminalsState;
  tabs: WorkspaceTerminalTabs;
  onTabs: (action: TerminalTabsAction) => void;
  onDispatch: (action: TerminalAction) => void;
  onOpenPage: (url: string) => void;
}

export function TerminalView({
  workspace,
  terminals,
  tabs,
  onTabs,
  onDispatch,
  onOpenPage,
}: TerminalViewProps) {
  const terminalId = tabs.activeId;
  const terminal = terminalOf(terminals, terminalId);
  const effectiveCwd = terminal.cwd === terminalId ? workspace : terminal.cwd;
  const [input, setInput] = useState("");
  const [historyIdx, setHistoryIdx] = useState<number | null>(null);
  const [savedDraft, setSavedDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const follows = useRef(true);

  const isRunning = terminal.activeRunId !== null;
  const cwdLabel = shortCwd(workspace, effectiveCwd);

  useEffect(() => {
    inputRef.current?.focus();
  }, [workspace, terminalId]);

  // Keep scrolled to the bottom as output streams in unless the user scrolled up.
  useLayoutEffect(() => {
    const box = outputRef.current;
    if (box && follows.current) {
      box.scrollTop = box.scrollHeight;
    }
  }, [terminal.entries, terminalId]);

  const runCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setError(null);
    if (cmd === "clear" || cmd === "cls") {
      onDispatch({ type: "clear", terminalId });
      setInput("");
      setHistoryIdx(null);
      return;
    }
    setInput("");
    setHistoryIdx(null);
    follows.current = true;
    try {
      const res = await api.terminalRun(terminalId, workspace, effectiveCwd, cmd, "bash");
      onDispatch({
        type: "started",
        terminalId,
        runId: res.runId,
        command: cmd,
        cwd: res.cwd,
        immediateExit: res.immediateExit,
      });
    } catch (err) {
      setError(errorText(err));
    }
  };

  const sendStdin = async (raw: string) => {
    setError(null);
    setInput("");
    follows.current = true;
    try {
      await api.terminalInput(terminalId, `${raw}\n`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const stop = async () => {
    try {
      await api.terminalKill(terminalId);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const closeTab = (id: string) => {
    if (terminalOf(terminals, id).activeRunId !== null) {
      void api.terminalKill(id).catch(() => {});
    }
    onDispatch({ type: "clear", terminalId: id });
    onTabs({ type: "close", workspace, id });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning) {
      void sendStdin(input);
    } else {
      void runCommand(input);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && e.key.toLowerCase() === "c") {
      if (isRunning) {
        e.preventDefault();
        void stop();
        return;
      }
      if (input) {
        e.preventDefault();
        setInput("");
        setHistoryIdx(null);
        return;
      }
    }
    if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      onDispatch({ type: "clear", terminalId });
      return;
    }
    if (isRunning) return;

    if (e.key === "ArrowUp" && terminal.history.length > 0) {
      e.preventDefault();
      if (historyIdx === null) {
        setSavedDraft(input);
        const next = terminal.history.length - 1;
        setHistoryIdx(next);
        setInput(terminal.history[next]);
      } else if (historyIdx > 0) {
        const next = historyIdx - 1;
        setHistoryIdx(next);
        setInput(terminal.history[next]);
      }
    } else if (e.key === "ArrowDown" && historyIdx !== null) {
      e.preventDefault();
      if (historyIdx < terminal.history.length - 1) {
        const next = historyIdx + 1;
        setHistoryIdx(next);
        setInput(terminal.history[next]);
      } else {
        setHistoryIdx(null);
        setInput(savedDraft);
      }
    }
  };

  return (
    <div className="flex h-full flex-col bg-k-surface">
      <div className="flex shrink-0 items-center gap-1 border-b border-k-border/70 px-2 py-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.tabs.map((tab) => {
            const active = tab.id === terminalId;
            const busy = terminalOf(terminals, tab.id).activeRunId !== null;
            return (
              <div
                key={tab.id}
                className={`group flex shrink-0 items-center gap-1 rounded-k-sm px-2 py-0.5 text-[12px] ${
                  active
                    ? "bg-k-surface-hover font-medium text-k-text"
                    : "text-k-muted hover:bg-k-surface-subtle hover:text-k-text"
                }`}
              >
                <button
                  type="button"
                  className="flex items-center gap-1.5"
                  onClick={() => onTabs({ type: "select", workspace, id: tab.id })}
                >
                  {busy && <span className="h-1.5 w-1.5 rounded-full bg-k-accent" aria-hidden="true" />}
                  <span>{tab.label}</span>
                </button>
                {tabs.tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.label}`}
                    className="rounded p-0.5 text-k-subtle hover:bg-k-surface hover:text-k-text"
                    onClick={() => closeTab(tab.id)}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
          <IconButton
            label="New terminal"
            className="h-6! w-6!"
            onClick={() => onTabs({ type: "add", workspace })}
          >
            <Plus size={12} />
          </IconButton>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {isRunning && (
            <IconButton label="Stop running command" className="h-6! w-6! text-k-bad!" onClick={() => void stop()}>
              <Square size={11} fill="currentColor" />
            </IconButton>
          )}
          <IconButton
            label="Clear terminal"
            className="h-6! w-6!"
            disabled={terminal.entries.length === 0}
            onClick={() => onDispatch({ type: "clear", terminalId })}
          >
            <Eraser size={12} />
          </IconButton>
        </div>
      </div>
      <div
        ref={outputRef}
        className="k-scroll can-select min-h-0 flex-1 cursor-text overflow-y-auto bg-k-code/35 px-3 py-2.5 font-mono text-[12px] leading-[1.55]"
        onScroll={(e) => {
          const box = e.currentTarget;
          follows.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
        }}
        onClick={() => {
          // Focus the prompt unless the user is selecting output text to copy.
          if (!window.getSelection()?.toString()) {
            inputRef.current?.focus();
          }
        }}
      >
        <div className="flex flex-col gap-2.5">
          {terminal.entries.map((entry) => (
            <EntryBlock
              key={entry.runId}
              workspace={workspace}
              entry={entry}
              onOpenPage={onOpenPage}
            />
          ))}

          {error && <div className="text-k-small text-k-bad">{error}</div>}

          <form onSubmit={onSubmit} className="flex items-center gap-1.5">
            {!isRunning && <span className="shrink-0 text-k-subtle">{cwdLabel}</span>}
            <span aria-hidden="true" className="shrink-0 font-semibold text-k-accent">
              {isRunning ? ">" : "$"}
            </span>
            <input
              ref={inputRef}
              type="text"
              value={input}
              aria-label={isRunning ? "Process input" : "Terminal command"}
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] leading-[1.55] text-k-text caret-k-accent outline-none"
              onChange={(e) => {
                setInput(e.target.value);
                if (historyIdx !== null) setHistoryIdx(null);
              }}
              onKeyDown={onKeyDown}
            />
          </form>
        </div>
      </div>
    </div>
  );
}

function EntryBlock({
  workspace,
  entry,
  onOpenPage,
}: {
  workspace: string;
  entry: TerminalEntry;
  onOpenPage: (url: string) => void;
}) {
  const fullText = useMemo(() => entry.chunks.map((c) => c.text).join(""), [entry.chunks]);
  const served = useMemo(() => (entry.running ? localPages(fullText) : []), [entry.running, fullText]);
  const dirLabel = shortCwd(workspace, entry.cwd);
  const end = endOf(entry);

  return (
    <div className="flex flex-col gap-1">
      <div className="min-w-0 break-all">
        <span className="text-k-subtle">{dirLabel} </span>
        <span className="text-k-accent">$</span>{" "}
        <span className="font-semibold text-k-text">{entry.command}</span>
      </div>
      {served.length > 0 && (
        <div className="flex flex-wrap gap-1.5 py-1 font-sans">
          {served.map((url) => (
            <Button
              key={url}
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onOpenPage(url);
              }}
            >
              <Globe size={12} />
              Open {hostOf(url)}
            </Button>
          ))}
        </div>
      )}
      {entry.chunks.length > 0 && (
        <pre className="m-0 whitespace-pre-wrap wrap-anywhere">
          {entry.chunks.map((chunk, idx) => (
            <AnsiOutput key={idx} stream={chunk.stream} text={chunk.text} />
          ))}
        </pre>
      )}
      {end && <div className={entry.stopped ? "text-k-muted" : "text-k-bad"}>{end}</div>}
    </div>
  );
}
