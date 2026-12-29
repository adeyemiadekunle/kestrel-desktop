import { Button, IconButton, KestrelLogo, KestrelMark } from "@kestrel-code/ui/react";
import {
  ArrowDownToLine,
  ChevronsUpDown,
  FolderOpen,
  FolderX,
  GitBranch,
  Search,
  Settings,
  SquarePaddingLeft,
  SquarePen,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { type DeskState, waitingSessions } from "../lib/desk";
import { folderName, isMac, MOD, modelName } from "../lib/names";
import { sessionGroups } from "../lib/sessions";
import type { UpdaterController } from "../lib/updater";
import { usePopover } from "../lib/usePopover";
import { MenuButton, type MenuPlace, type MenuSession } from "./SessionMenu";
import type { FoundInSession, WorkspaceSummary } from "../types";

export interface Project {
  path: string;
  /** Missing until its folder was read, or if it is gone. */
  summary: WorkspaceSummary | null;
}

export function projectName({ path, summary }: Project): string {
  return summary?.name ?? folderName(path);
}

export interface SidebarButtonProps {
  isOpen: boolean;
  /** Someone else than the open session waits, which nothing shows while the sidebar is hidden. */
  isWaiting: boolean;
  onToggle: () => void;
}

/** At the end of the sidebar, or where the sidebar was. */
export function SidebarButton({ isOpen, isWaiting, onToggle }: SidebarButtonProps) {
  const action = `${isOpen ? "Hide" : "Show"} sidebar (${MOD}B)`;
  const place = isOpen ? "left-[209px]" : isMac ? "left-[84px]" : "left-[12px]";
  return (
    <div className={`absolute top-[9px] z-10 ${place}`}>
      <IconButton label={action} onClick={onToggle}>
        <SquarePaddingLeft size={16} />
      </IconButton>
      {!isOpen && isWaiting && (
        <span
          className="k-dot pointer-events-none absolute top-0 right-0"
          role="img"
          aria-label="Another session waits for your answer"
        />
      )}
    </div>
  );
}

export interface SidebarProps {
  projects: Project[];
  active: Project | null;
  desk: DeskState;
  onOpenFolder: () => void;
  onSelectProject: (path: string) => void;
  onForgetProject: (path: string) => void;
  onNewSession: () => void;
  onNewWorktreeSession?: () => void;
  onOpenSession: (sessionId: string) => void;
  /** Finds sessions by what was said in them. */
  onSearch: (words: string) => Promise<FoundInSession[]>;
  /** The session whose menu is open. */
  menuFor: string | null;
  onMenu: (session: MenuSession, place: MenuPlace | null) => void;
  onOpenSettings: () => void;
  updater: UpdaterController;
  isAnySessionRunning: boolean;
}

export function Sidebar(props: SidebarProps) {
  const {
    active,
    desk,
    menuFor,
    onMenu,
    onNewSession,
    onNewWorktreeSession,
    onOpenSession,
    onSearch,
    onOpenSettings,
    updater,
    isAnySessionRunning,
  } = props;
  const [query, setQuery] = useState("");
  const saved = active?.summary?.sessions;
  const path = active?.path ?? "";
  const groups = useMemo(() => sessionGroups(saved ?? [], desk, path, query), [saved, desk, path, query]);
  const waiting = waitingSessions(desk);
  const concurrentHere = Object.values(desk.sessions).filter(
    (s) => s.snapshot.workspace === path && s.snapshot.running,
  ).length;

  const [found, setFound] = useState<FoundInSession[]>([]);
  useEffect(() => {
    setFound([]);
    // A letter or two are in every session.
    if (query.trim().length < 3) return;
    let isLate = false;
    const timer = window.setTimeout(() => {
      onSearch(query).then(
        (list) => !isLate && setFound(list),
        () => {},
      );
    }, 250);
    return () => {
      isLate = true;
      window.clearTimeout(timer);
    };
  }, [query, onSearch]);
  const byTitle = new Set(groups.flatMap((group) => group.rows.map((row) => row.id)));
  const bySaid = found.filter((session) => !byTitle.has(session.id));
  const titles = new Map(saved?.map((session) => [session.id, session.title]));

  return (
    <nav aria-label="Projects and sessions" className="flex w-[248px] shrink-0 flex-col">
      {/* The button that hides it is here, and on a Mac those of the window. */}
      <div
        data-tauri-drag-region
        className={`flex h-[44px] shrink-0 items-center ${isMac ? "pl-[90px]" : "pl-[18px]"}`}
      >
        <KestrelLogo className="pointer-events-none" />
      </div>
      <ProjectMenu {...props} waiting={waiting} />
      {active && (
        <div className="flex gap-1.5 px-3 pt-3 pb-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={13}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-k-subtle"
            />
            <input
              id="find-session"
              type="search"
              aria-label="Find a session"
              placeholder="Find a session"
              className="k-field k-field-quiet min-w-0 border-k-border/70! bg-k-surface/75 pl-7! focus-visible:bg-k-surface"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <IconButton label={`New session (${MOD}N)`} size="md" onClick={onNewSession}>
            <SquarePen size={16} />
          </IconButton>
          {active.summary?.branch && onNewWorktreeSession && (
            <IconButton label="New session in isolated worktree" size="md" onClick={onNewWorktreeSession}>
              <GitBranch size={16} />
            </IconButton>
          )}
        </div>
      )}
      {active && concurrentHere >= 2 && (
        <div className="mx-3 mb-2 flex flex-col gap-1.5 rounded-k-md border border-k-border bg-k-surface/80 px-2.5 py-2 text-k-small text-k-muted shadow-k-sm">
          <p>
            {concurrentHere} sessions are running in this folder. Use an isolated worktree to avoid conflicting edits.
          </p>
          {active.summary?.branch && onNewWorktreeSession && (
            <Button size="sm" variant="secondary" className="self-start" onClick={onNewWorktreeSession}>
              <GitBranch size={12} />
              New worktree
            </Button>
          )}
        </div>
      )}
      <div className="k-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h3 className="px-[9px] pt-3.5 pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              {group.label}
            </h3>
            {group.rows.map((row) => {
              const isRunning = desk.sessions[row.id]?.snapshot.running;
              const hasMenu = menuFor === row.id;
              return (
                <div
                  key={row.id}
                  className="group relative"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onMenu(row, { x: e.clientX, y: e.clientY });
                  }}
                >
                  <button
                    type="button"
                    className="k-row"
                    aria-current={row.id === desk.activeId}
                    data-active={hasMenu}
                    title={`${row.title}\n${modelName(row.model)}`}
                    onClick={() => onOpenSession(row.id)}
                  >
                    <span className={`min-w-0 flex-1 truncate group-focus-within:pr-6 group-hover:pr-6 ${hasMenu ? "pr-6" : ""}`}>
                      {row.title}
                    </span>
                    {waiting.has(row.id) ? (
                      <span className="k-dot" role="img" aria-label="Waits for your answer" />
                    ) : (
                      isRunning && (
                        <span role="img" aria-label="Works" className="flex text-k-accent">
                          <KestrelMark size={14} working />
                        </span>
                      )
                    )}
                  </button>
                  <MenuButton
                    isOpen={hasMenu}
                    onOpen={(place) => onMenu(row, place)}
                    className={`absolute! top-1/2 right-1 -translate-y-1/2 ${hasMenu ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"}`}
                  />
                </div>
              );
            })}
          </section>
        ))}
        {bySaid.length > 0 && (
          <section aria-label="Said in the session">
            <h3 className="px-[9px] pt-3.5 pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">
              Said in the session
            </h3>
            {bySaid.map((session) => (
              <button
                key={session.id}
                type="button"
                className="k-row"
                aria-current={session.id === desk.activeId}
                title={session.excerpt}
                onClick={() => onOpenSession(session.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{titles.get(session.id) || "Untitled session"}</span>
                  <span className="block truncate text-k-small font-normal text-k-muted">
                    {session.excerpt}
                  </span>
                </span>
              </button>
            ))}
          </section>
        )}
        {active && groups.length === 0 && bySaid.length === 0 && query && (
          <p className="px-2 pt-3 text-k-ui text-k-muted">No session has “{query}” in it.</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-k-border/70 px-3 py-2.5">
        <Button variant="ghost" size="sm" className="-ml-[2px]" title={`Settings (${MOD},)`} onClick={onOpenSettings}>
          <Settings size={14} />
          Settings
        </Button>
        {(updater.state.status === "available" ||
          updater.state.status === "downloading" ||
          updater.state.status === "installing" ||
          updater.state.status === "error") && (
          <Button
            variant={updater.state.status === "error" ? "ghost" : "primary"}
            size="sm"
            disabled={
              updater.state.status === "downloading" ||
              updater.state.status === "installing"
            }
            title={
              updater.state.status === "error"
                ? `Update check failed: ${updater.state.error ?? "unknown error"}`
                : updater.state.version
                  ? `Review Kestrel Desktop v${updater.state.version} update in Settings`
                  : "Review update in Settings"
            }
            onClick={onOpenSettings}
          >
            <ArrowDownToLine size={13} />
            {updater.state.status === "downloading"
              ? updater.state.progress !== null
                ? `${updater.state.progress}%`
                : "Updating"
              : updater.state.status === "installing"
                ? "Restarting"
                : updater.state.status === "error"
                  ? "Update failed"
                  : updater.state.version
                    ? `v${updater.state.version}`
                    : "Update"}
          </Button>
        )}
      </div>
    </nav>
  );
}

function ProjectMenu({
  projects,
  active,
  desk,
  waiting,
  onOpenFolder,
  onSelectProject,
  onForgetProject,
}: Omit<SidebarProps, "onSearch" | "onOpenSettings" | "menuFor" | "onMenu"> & { waiting: Set<string> }) {
  const menu = usePopover<HTMLDivElement>();
  const waitsIn = (path: string) =>
    [...waiting].some((id) => desk.sessions[id]?.snapshot.workspace === path);
  if (projects.length === 0) return null;
  const elsewhere = projects.some((project) => project !== active && waitsIn(project.path));
  return (
    <div ref={menu.ref} className="relative px-3">
      <button type="button" className="k-row pr-[9px]" {...menu.button} title={active?.path}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-k-read font-semibold">
            {active ? projectName(active) : "Choose a project"}
          </span>
          {active?.summary?.branch && (
            <span className="flex items-center gap-1 truncate text-k-small text-k-muted">
              <GitBranch size={11} className="shrink-0 text-k-subtle" />
              <span className="truncate">{active.summary.branch}</span>
            </span>
          )}
        </span>
        {elsewhere && (
          <span className="k-dot" role="img" aria-label="Another project waits for your answer" />
        )}
        <ChevronsUpDown size={14} className="shrink-0 text-k-muted" />
      </button>
      {menu.isOpen && (
        <div className="k-popover inset-x-3 top-full mt-1" role="menu" onKeyDown={menu.move}>
          <div className="k-scroll max-h-72 overflow-y-auto">
            {projects.map((project) => (
              <button
                key={project.path}
                type="button"
                role="menuitem"
                className="k-row"
                aria-current={project === active}
                title={project.path}
                onClick={() => {
                  menu.close();
                  onSelectProject(project.path);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{projectName(project)}</span>
                {waitsIn(project.path) && (
                  <span className="k-dot" role="img" aria-label="Waits for your answer" />
                )}
              </button>
            ))}
          </div>
          <hr className="my-1 border-k-border" />
          <button
            type="button"
            role="menuitem"
            className="k-row"
            onClick={() => {
              menu.close();
              onOpenFolder();
            }}
          >
            <FolderOpen size={14} />
            Open another folder
          </button>
          {active && (
            <button
              type="button"
              role="menuitem"
              className="k-row"
              onClick={() => {
                menu.close();
                onForgetProject(active.path);
              }}
            >
              <FolderX size={14} />
              <span className="truncate">Take {projectName(active)} off this list</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
