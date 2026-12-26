import type { ThemeMode } from "@kestrel-code/ui/core";
import { Badge, Button, KestrelMark, ThemeToggle } from "@kestrel-code/ui/react";
import { clsx } from "clsx";
import { FolderOpen, GitBranch, KeyRound, MessageSquarePlus, Search } from "lucide-react";
import React, { useMemo, useState } from "react";
import type { WorkspaceSummary } from "../types";

export interface SidebarProps {
  workspaces: WorkspaceSummary[];
  activeWorkspacePath: string | null;
  activeSessionId: string | null;
  running: boolean;
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onOpenFolder: () => void;
  onSelectWorkspace: (path: string) => void;
  onNewSession: () => void;
  onResumeSession: (sessionId: string) => void;
  onOpenAuth: () => void;
}

export function Sidebar({
  workspaces,
  activeWorkspacePath,
  activeSessionId,
  running,
  theme,
  onThemeChange,
  onOpenFolder,
  onSelectWorkspace,
  onNewSession,
  onResumeSession,
  onOpenAuth,
}: SidebarProps) {
  const [filter, setFilter] = useState("");
  const activeWs = workspaces.find((w) => w.path === activeWorkspacePath) ?? null;

  const filteredSessions = useMemo(() => {
    if (!activeWs) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return activeWs.sessions;
    return activeWs.sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || s.id.toLowerCase().includes(q),
    );
  }, [activeWs, filter]);

  return (
    <aside className="flex flex-col h-full w-[260px] shrink-0 select-none bg-k-surface border-r border-k-border">
      {/* Top macOS titlebar padding + brand */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between px-3.5 pt-9 pb-3 border-b border-k-border"
      >
        <div className="flex items-center gap-2 font-semibold text-[15px] tracking-tight">
          <KestrelMark size={20} working={running} className="text-k-accent" />
          <span>Kestrel</span>
        </div>
        <Button variant="ghost" size="sm" onClick={onOpenFolder} title="Open project folder">
          <FolderOpen size={14} />
          <span>Open</span>
        </Button>
      </div>

      {/* Workspaces list */}
      <div className="px-2.5 py-2 border-b border-k-border">
        <div className="px-1.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-k-subtle">
          Workspaces
        </div>
        {workspaces.length === 0 ? (
          <div className="px-1.5 py-2 text-xs text-k-muted">
            Open a repository folder to begin.
          </div>
        ) : (
          <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto k-scroll">
            {workspaces.map((ws) => {
              const selected = ws.path === activeWorkspacePath;
              return (
                <button
                  key={ws.path}
                  type="button"
                  onClick={() => onSelectWorkspace(ws.path)}
                  className={clsx(
                    "flex items-center justify-between gap-2 px-2 py-1.5 rounded-k-sm text-left text-xs transition-colors",
                    selected
                      ? "bg-k-accent-soft text-k-accent font-semibold"
                      : "bg-transparent text-k-text font-normal hover:bg-k-surface-hover",
                  )}
                >
                  <span className="truncate">{ws.name}</span>
                  {ws.branch && (
                    <Badge tone={selected ? "accent" : "neutral"} className="shrink-0 max-w-[96px]">
                      <GitBranch size={10} />
                      <span className="truncate">{ws.branch}</span>
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Sessions */}
      <div className="flex-1 min-h-0 flex flex-col px-2.5 py-2 gap-2">
        <div className="flex items-center justify-between px-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-k-subtle">
            Sessions
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={onNewSession}
            disabled={!activeWs}
            title="Start new session"
          >
            <MessageSquarePlus size={13} />
            <span>New</span>
          </Button>
        </div>

        {activeWs && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-k-sm bg-k-surface-subtle border border-k-border">
            <Search size={12} className="text-k-subtle shrink-0" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter sessions…"
              className="w-full bg-transparent border-0 outline-none text-xs text-k-text placeholder:text-k-subtle"
            />
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto k-scroll flex flex-col gap-0.5">
          {filteredSessions.map((sess) => {
            const selected = sess.id === activeSessionId;
            return (
              <button
                key={sess.id}
                type="button"
                onClick={() => onResumeSession(sess.id)}
                className={clsx(
                  "flex flex-col gap-0.5 px-2 py-1.5 rounded-k-sm text-left transition-colors",
                  selected
                    ? "bg-k-surface-hover"
                    : "bg-transparent hover:bg-k-surface-subtle",
                )}
              >
                <span className="text-xs font-medium truncate text-k-text">
                  {sess.title || sess.id}
                </span>
                <span className="text-[11px] truncate text-k-subtle">
                  {sess.turns} turn{sess.turns === 1 ? "" : "s"} · {sess.model}
                </span>
              </button>
            );
          })}
          {activeWs && filteredSessions.length === 0 && (
            <div className="px-2 py-3 text-xs text-k-subtle">No saved sessions yet.</div>
          )}
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex items-center justify-between px-2.5 py-2 border-t border-k-border">
        <Button variant="ghost" size="sm" onClick={onOpenAuth}>
          <KeyRound size={13} />
          <span>API Keys</span>
        </Button>
        <ThemeToggle mode={theme} onChange={onThemeChange} />
      </div>
    </aside>
  );
}
