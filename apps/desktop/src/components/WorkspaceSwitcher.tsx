import { CloseIcon, IconButton } from "@kestrel-code/ui/react";
import {
  Check,
  ChevronsUpDown,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Search,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import type { DeskState } from "../lib/desk";
import { folderName } from "../lib/names";
import { ownPath, systemOf } from "../lib/places";
import { usePopover } from "../lib/usePopover";
import type { WorkspaceSummary } from "../types";

export interface Project {
  path: string;
  /** Missing until its folder was read, or if it is gone. */
  summary: WorkspaceSummary | null;
}

export function projectName({ path, summary }: Project): string {
  return summary?.name ?? folderName(path);
}

function parentDir(full: string): string {
  const clean = ownPath(full).replace(/\\/g, "/").replace(/\/+$/, "");
  const slash = clean.lastIndexOf("/");
  if (slash <= 0) return "";
  const parent = clean.slice(0, slash);
  const parts = parent.split("/").filter(Boolean);
  if (parts.length <= 2) return parent;
  return `…/${parts.slice(-2).join("/")}`;
}

/** Says which Linux a project is in, if it is not simply on this computer. */
export function System({ path }: { path?: string }) {
  const system = systemOf(path);
  if (!system) return null;
  return (
    <span className="max-w-[45%] shrink-0 truncate rounded-full bg-k-surface-hover px-1.5 text-[10px] font-medium text-k-muted">
      {system}
    </span>
  );
}

export interface WorkspaceSwitcherProps {
  projects: Project[];
  active: Project | null;
  desk: DeskState;
  waiting: Set<string>;
  linkedFolderCount?: number;
  onOpenFolder: () => void;
  onSelectProject: (path: string) => void;
  onForgetProject: (path: string) => void;
  onOpenFolders?: () => void;
}

/**
 * Reusable workspace/project switcher mounted at the top of the sidebar.
 * Switching or opening a workspace automatically connects a new session to that folder
 * (with its workspace + global shared memory), and provides direct access to Shared Memory
 * and Linked Folders.
 */
export function WorkspaceSwitcher({
  projects,
  active,
  desk,
  waiting,
  linkedFolderCount = 0,
  onOpenFolder,
  onSelectProject,
  onForgetProject,
  onOpenFolders,
}: WorkspaceSwitcherProps) {
  const menu = usePopover<HTMLDivElement>();
  const [filter, setFilter] = useState("");

  const waitsIn = (path: string) =>
    [...waiting].some((id) => desk.sessions[id]?.snapshot.workspace === path);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => projectName(p).toLowerCase().includes(q) || p.path.toLowerCase().includes(q),
    );
  }, [projects, filter]);

  if (projects.length === 0) return null;

  const elsewhere = projects.some((project) => project !== active && waitsIn(project.path));

  return (
    <div ref={menu.ref} className="relative px-3">
      <button
        type="button"
        className="k-row border border-transparent bg-k-surface/55! pr-[9px] hover:border-k-border hover:bg-k-surface!"
        {...menu.button}
        title={active?.path}
      >
        <Folder size={15} className="shrink-0 text-k-slate" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-k-read font-semibold">
              {active ? projectName(active) : "Choose workspace"}
            </span>
            <System path={active?.path} />
            {linkedFolderCount > 0 && (
              <span className="shrink-0 rounded-full bg-k-surface-hover px-1.5 text-[10px] font-medium text-k-muted">
                +{linkedFolderCount}
              </span>
            )}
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
        <div
          className="k-popover inset-x-3 top-full mt-1.5"
          role="menu"
          onKeyDown={(e) => {
            if ((e.target as HTMLElement)?.tagName === "INPUT") {
              if (e.key === "Escape") {
                setFilter("");
                menu.close();
              }
              return;
            }
            menu.move(e);
          }}
        >
          {projects.length >= 4 && (
            <div className="relative px-1 pt-0.5 pb-1.5">
              <Search
                size={12}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-k-subtle"
              />
              <input
                type="search"
                aria-label="Filter workspaces"
                placeholder="Filter workspaces"
                className="k-field k-field-quiet min-h-[28px]! py-1! pl-7! text-k-small!"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          )}

          <div className="k-scroll max-h-64 overflow-y-auto">
            {filtered.map((project) => {
              const isCurrent = project === active;
              const parent = parentDir(project.path);
              const branch = project.summary?.branch;
              return (
                <div key={project.path} className="group relative flex items-center">
                  <button
                    type="button"
                    role="menuitem"
                    className="k-row pr-8!"
                    data-active={isCurrent ? "true" : undefined}
                    title={project.path}
                    onClick={() => {
                      setFilter("");
                      menu.close();
                      onSelectProject(project.path);
                    }}
                  >
                    <Folder
                      size={14}
                      className={`shrink-0 ${isCurrent ? "text-k-slate" : "text-k-subtle"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-medium text-k-text">
                        <span className="truncate">{projectName(project)}</span>
                        <System path={project.path} />
                      </span>
                      {(branch || parent) && (
                        <span className="flex items-center gap-1 truncate text-[11px] font-normal text-k-muted">
                          {branch && (
                            <>
                              <GitBranch size={10} className="shrink-0 text-k-subtle" />
                              <span className="shrink-0">{branch}</span>
                            </>
                          )}
                          {branch && parent && <span className="text-k-subtle">·</span>}
                          {parent && <span className="min-w-0 truncate">{parent}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                  <span className="pointer-events-none absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center transition-opacity group-hover:opacity-0">
                    {waitsIn(project.path) ? (
                      <span className="k-dot" role="img" aria-label="Waits for your answer" />
                    ) : (
                      isCurrent && <Check size={14} className="text-k-slate" />
                    )}
                  </span>
                  <IconButton
                    label={`Remove ${projectName(project)}`}
                    className="absolute! top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (projects.length <= 1) menu.close();
                      onForgetProject(project.path);
                    }}
                  >
                    <CloseIcon />
                  </IconButton>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-2.5 py-2 text-k-small text-k-muted">No matching workspace</p>
            )}
          </div>

          <hr className="my-1 border-k-border" />

          <button
            type="button"
            role="menuitem"
            className="k-row"
            onClick={() => {
              setFilter("");
              menu.close();
              onOpenFolder();
            }}
          >
            <FolderOpen size={14} className="shrink-0 text-k-muted" />
            Open folder
          </button>

          {active && onOpenFolders && (
            <button
              type="button"
              role="menuitem"
              className="k-row"
              onClick={() => {
                setFilter("");
                menu.close();
                onOpenFolders();
              }}
            >
              <FolderPlus size={14} className="shrink-0 text-k-muted" />
              <span className="flex-1 truncate">Linked folders</span>
              {linkedFolderCount > 0 && (
                <span className="text-k-small text-k-muted tabular-nums">{linkedFolderCount}</span>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
