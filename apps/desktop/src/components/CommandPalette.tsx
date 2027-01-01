import {
  Download,
  FileDiff,
  FileText,
  FolderOpen,
  FolderTree,
  GitBranch,
  Layers,
  MessageSquare,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { MOD } from "../lib/names";
import { ownPath, systemOf } from "../lib/places";
import { TERMINAL_KEYS } from "../lib/shortcuts";
import type { SessionListItem } from "../types";
import { type Project, projectName } from "./WorkspaceSwitcher";

export interface PaletteItem {
  id: string;
  group: "Actions" | "Sessions" | "Workspaces" | "Files";
  label: string;
  hint?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export interface CommandPaletteProps {
  hasSession: boolean;
  hasWorkspace: boolean;
  sessions: SessionListItem[];
  activeSessionId: string | null;
  projects: Project[];
  activePath: string | null;
  onLookupFiles: (query: string) => Promise<string[]>;
  onSwitchModel: () => void;
  onNewSession: () => void;
  onNewWorktreeSession: () => void;
  onOpenFolder: () => void;
  onOpenSession: (sessionId: string) => void;
  onSelectProject: (path: string) => void;
  onOpenFile: (path: string) => void;
  onOpenPanel: (kind: "changes" | "files" | "terminal" | "backgrounds") => void;
  onExport?: () => void;
  onCompact?: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

/** Filters palette items by case-insensitive substring match against label, hint, and group. */
export function filterPaletteItems<T extends { label: string; hint?: string; group: string }>(
  items: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const terms = q.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const hay = `${item.label} ${item.hint ?? ""} ${item.group}`.toLowerCase();
    return terms.every((term) => hay.includes(term));
  });
}

export function CommandPalette(props: CommandPaletteProps) {
  const {
    hasSession,
    hasWorkspace,
    sessions,
    activeSessionId,
    projects,
    activePath,
    onLookupFiles,
    onClose,
  } = props;

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!hasWorkspace || q.length < 2) {
      setFiles([]);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(() => {
      onLookupFiles(q).then(
        (list) => !stale && setFiles(list.slice(0, 8)),
        () => !stale && setFiles([]),
      );
    }, 90);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [query, hasWorkspace, onLookupFiles]);

  const baseItems = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];
    const pick = (fn: () => void) => () => {
      onClose();
      fn();
    };

    if (hasSession) {
      list.push({
        id: "act:model",
        group: "Actions",
        label: "Switch model",
        hint: "Change provider or model",
        icon: <Sparkles size={14} />,
        run: pick(props.onSwitchModel),
      });
    }
    if (hasWorkspace) {
      list.push(
        {
          id: "act:new-session",
          group: "Actions",
          label: "New session",
          shortcut: `${MOD}N`,
          icon: <Plus size={14} />,
          run: pick(props.onNewSession),
        },
        {
          id: "act:new-worktree",
          group: "Actions",
          label: "New worktree session",
          hint: "Isolated branch",
          icon: <GitBranch size={14} />,
          run: pick(props.onNewWorktreeSession),
        },
      );
    }
    list.push({
      id: "act:open-folder",
      group: "Actions",
      label: "Open project folder",
      shortcut: `${MOD}O`,
      icon: <FolderOpen size={14} />,
      run: pick(props.onOpenFolder),
    });

    if (hasSession) {
      list.push(
        {
          id: "act:changes",
          group: "Actions",
          label: "Show Changes",
          icon: <FileDiff size={14} />,
          run: pick(() => props.onOpenPanel("changes")),
        },
        {
          id: "act:files",
          group: "Actions",
          label: "Show Files",
          icon: <FolderTree size={14} />,
          run: pick(() => props.onOpenPanel("files")),
        },
        {
          id: "act:terminal",
          group: "Actions",
          label: "Show Terminal",
          shortcut: TERMINAL_KEYS,
          icon: <Terminal size={14} />,
          run: pick(() => props.onOpenPanel("terminal")),
        },
        {
          id: "act:backgrounds",
          group: "Actions",
          label: "Show Backgrounds",
          icon: <Layers size={14} />,
          run: pick(() => props.onOpenPanel("backgrounds")),
        },
      );
      if (props.onExport) {
        list.push({
          id: "act:export",
          group: "Actions",
          label: "Export session to Markdown",
          icon: <Download size={14} />,
          run: pick(props.onExport),
        });
      }
      if (props.onCompact) {
        list.push({
          id: "act:compact",
          group: "Actions",
          label: "Compact session context",
          icon: <SlidersHorizontal size={14} />,
          run: pick(props.onCompact),
        });
      }
    }

    list.push({
      id: "act:settings",
      group: "Actions",
      label: "Open Settings",
      shortcut: `${MOD},`,
      icon: <Settings size={14} />,
      run: pick(props.onOpenSettings),
    });

    for (const s of sessions.slice(0, 10)) {
      if (s.id === activeSessionId) continue;
      list.push({
        id: `sess:${s.id}`,
        group: "Sessions",
        label: s.title || "Untitled session",
        hint: s.model,
        icon: <MessageSquare size={14} />,
        run: pick(() => props.onOpenSession(s.id)),
      });
    }

    for (const p of projects) {
      if (p.path === activePath) continue;
      list.push({
        id: `proj:${p.path}`,
        group: "Workspaces",
        label: projectName(p),
        hint: [systemOf(p.path), ownPath(p.path)].filter(Boolean).join(" · "),
        icon: <FolderOpen size={14} />,
        run: pick(() => props.onSelectProject(p.path)),
      });
    }

    return list;
  }, [
    hasSession,
    hasWorkspace,
    sessions,
    activeSessionId,
    projects,
    activePath,
    props,
    onClose,
  ]);

  const items = useMemo<PaletteItem[]>(() => {
    const filtered = filterPaletteItems(baseItems, query);
    const fileItems: PaletteItem[] = files.map((filePath) => ({
      id: `file:${filePath}`,
      group: "Files",
      label: filePath.split(/[\\/]/).pop() ?? filePath,
      hint: filePath,
      icon: <FileText size={14} />,
      run: () => {
        onClose();
        props.onOpenFile(filePath);
      },
    }));
    return [...filtered, ...fileItems];
  }, [baseItems, query, files, onClose, props]);

  useEffect(() => {
    setSelected(0);
  }, [query, items.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) setSelected((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0) setSelected((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[selected]?.run();
    }
  };

  let lastGroup: string | null = null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div className="flex max-h-[68vh] w-[min(560px,92vw)] flex-col overflow-hidden rounded-k-lg border border-k-border bg-k-surface shadow-k-md">
        <div className="flex items-center gap-2.5 border-b border-k-border px-3.5 py-2.5">
          <Search size={15} className="shrink-0 text-k-subtle" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Jump to session, file, workspace, or action…"
            aria-label="Search commands, sessions, and files"
            className="min-w-0 flex-1 bg-transparent text-k-ui text-k-text placeholder:text-k-subtle outline-none"
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd className="rounded border border-k-border bg-k-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-k-subtle">
            Esc
          </kbd>
        </div>

        <div className="k-scroll flex-1 overflow-y-auto p-1.5" role="listbox">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-k-ui text-k-muted">No matches.</p>
          ) : (
            items.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = idx === selected;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="px-2.5 pt-2 pb-1 text-k-small font-medium text-k-muted first:pt-1">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`flex w-full items-center gap-2.5 rounded-k-sm px-2.5 py-2 text-left text-k-ui transition-colors ${
                      isSelected
                        ? "bg-k-surface-hover text-k-text"
                        : "text-k-muted hover:bg-k-surface-subtle hover:text-k-text"
                    }`}
                    onMouseEnter={() => setSelected(idx)}
                    onClick={item.run}
                  >
                    <span className="shrink-0 text-k-subtle">{item.icon}</span>
                    <span className="truncate font-medium text-k-text">{item.label}</span>
                    {item.hint && (
                      <span className="min-w-0 flex-1 truncate text-k-small text-k-subtle">
                        {item.hint}
                      </span>
                    )}
                    {item.shortcut && (
                      <kbd className="ml-auto shrink-0 rounded border border-k-border bg-k-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-k-subtle">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
