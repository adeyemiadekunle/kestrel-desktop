import { Button, IconButton, Select } from "@kestrel-code/ui/react";
import { Globe, Square, Terminal as TerminalIcon, Trash2 } from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../lib/names";
import { hostOf, localPages } from "../lib/panel";
import { api } from "../lib/tauri";
import { shortCwd, type TerminalAction, type TerminalEntry, type WorkspaceTerminal } from "../lib/terminal";
import type { TerminalShell } from "../types";
import { AnsiOutput } from "./AnsiOutput";

export interface TerminalViewProps {
  workspace: string;
  terminal: WorkspaceTerminal;
  onDispatch: (action: TerminalAction) => void;
  onOpenPage: (url: string) => void;
}

export function TerminalView({ workspace, terminal, onDispatch, onOpenPage }: TerminalViewProps) {
  const [shells, setShells] = useState<TerminalShell[]>([]);
  const [shellId, setShellId] = useState<string>("");
  const [input, setInput] = useState("");
  const [historyIdx, setHistoryIdx] = useState<number | null>(null);
  const [savedDraft, setSavedDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const follows = useRef(true);

  const isRunning = terminal.activeRunId !== null;
  const cwdLabel = shortCwd(workspace, terminal.cwd);

  useEffect(() => {
    let cancelled = false;
    api.terminalShells().then(
      (list) => {
        if (cancelled) return;
        setShells(list);
        if (list.length > 0) setShellId((prev) => prev || list[0].id);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, [workspace]);

  // Keep scrolled to the bottom as output streams in unless the user scrolled up.
  useLayoutEffect(() => {
    const box = outputRef.current;
    if (box && follows.current) {
      box.scrollTop = box.scrollHeight;
    }
  }, [terminal.entries]);

  const runCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setError(null);
    if (cmd === "clear" || cmd === "cls") {
      onDispatch({ type: "clear", terminalId: workspace });
      setInput("");
      setHistoryIdx(null);
      return;
    }
    setInput("");
    setHistoryIdx(null);
    follows.current = true;
    try {
      const res = await api.terminalRun(
        workspace,
        workspace,
        terminal.cwd,
        cmd,
        shellId || null,
      );
      onDispatch({
        type: "started",
        terminalId: workspace,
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
      await api.terminalInput(workspace, `${raw}\n`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const stop = async () => {
    try {
      await api.terminalKill(workspace);
    } catch (err) {
      setError(errorText(err));
    }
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
      onDispatch({ type: "clear", terminalId: workspace });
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
      <div className="k-pane-head gap-2 px-3!">
        <div className="flex min-w-0 flex-1 items-center gap-1.5" title={terminal.cwd}>
          <TerminalIcon size={13} className="shrink-0 text-k-muted" />
          <span className="truncate font-mono text-k-small text-k-muted">{cwdLabel}</span>
          {isRunning && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-k-accent"
              title="Command running"
            />
          )}
        </div>
        {shells.length > 1 && (
          <Select
            label="Shell"
            size="sm"
            variant="ghost"
            value={shellId}
            options={shells.map((s) => ({ value: s.id, label: s.label }))}
            onChange={setShellId}
          />
        )}
        {isRunning && (
          <Button size="sm" variant="secondary" onClick={() => void stop()} title="Stop (Ctrl+C)">
            <Square size={10} fill="currentColor" />
            Stop
          </Button>
        )}
        <IconButton
          label="Clear terminal (Ctrl+L)"
          disabled={terminal.entries.length === 0}
          onClick={() => onDispatch({ type: "clear", terminalId: workspace })}
        >
          <Trash2 size={13} />
        </IconButton>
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

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0 flex-1 break-all">
          <span className="text-k-subtle">{dirLabel} </span>
          <span className="text-k-accent">$</span>{" "}
          <span className="font-semibold text-k-text">{entry.command}</span>
        </div>
        <span
          className={`shrink-0 text-[11px] tabular-nums ${
            entry.running
              ? "text-k-accent"
              : entry.stopped
                ? "text-k-warn"
                : entry.exitCode === 0 || entry.exitCode === null
                  ? "text-k-subtle"
                  : "text-k-bad"
          }`}
        >
          {entry.running
            ? "running"
            : entry.stopped
              ? "stopped"
              : entry.exitCode !== null && entry.exitCode !== 0
                ? `exit ${entry.exitCode}`
                : ""}
        </span>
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
    </div>
  );
}
