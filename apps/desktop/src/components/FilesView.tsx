import { FilePath, IconButton } from "@kestrel-code/ui/react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { errorText } from "../lib/names";
import { api } from "../lib/tauri";
import type { DirEntry } from "../types";

export interface FilesViewProps {
  workspace: string;
  /** Changes whenever files in the workspace may have been added or removed. */
  version: string;
  onOpenFile: (path: string) => void;
  onLookupFiles: (query: string) => Promise<string[]>;
}

/** The open folders of each project, so that they stay open while another tab is shown. */
const openFolders = new Map<string, ReadonlySet<string>>();

/** Needs the workspace as its `key`. */
export function FilesView({ workspace, version, onOpenFile, onLookupFiles }: FilesViewProps) {
  const [typed, setTyped] = useState("");
  const [searchResults, setSearchResults] = useState<string[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [entriesByDir, setEntriesByDir] = useState<Record<string, DirEntry[]>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => openFolders.get(workspace) ?? new Set([""]),
  );
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const query = typed.trim();

  useEffect(() => {
    openFolders.set(workspace, expanded);
  }, [workspace, expanded]);

  const loadDir = useCallback(
    async (dir: string) => {
      setLoadingDirs((prev) => new Set(prev).add(dir));
      try {
        const list = await api.listDirectory(workspace, dir);
        setEntriesByDir((prev) => ({ ...prev, [dir]: list }));
        if (dir === "") setError(null);
      } catch (err) {
        if (dir === "") setError(errorText(err));
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dir);
          return next;
        });
      }
    },
    [workspace],
  );

  // Load root and refresh any expanded directories when workspace, version, or manual refresh changes.
  useEffect(() => {
    let cancelled = false;
    const dirs = [...expanded];
    for (const dir of dirs) {
      api.listDirectory(workspace, dir).then(
        (list) => {
          if (cancelled) return;
          setEntriesByDir((prev) => ({ ...prev, [dir]: list }));
          if (dir === "") setError(null);
        },
        (err) => {
          if (cancelled) return;
          if (dir === "") setError(errorText(err));
        },
      );
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, version, refreshTick]);

  // Debounced fuzzy search when user types in the filter box.
  useEffect(() => {
    if (!query) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      onLookupFiles(query).then(
        (found) => {
          if (cancelled) return;
          setSearchResults(found);
          setIsSearching(false);
        },
        () => {
          if (!cancelled) setIsSearching(false);
        },
      );
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, onLookupFiles]);

  const toggleDir = (path: string) => {
    const isCurrentlyOpen = expanded.has(path);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (isCurrentlyOpen) next.delete(path);
      else next.add(path);
      return next;
    });
    if (!isCurrentlyOpen && !entriesByDir[path]) {
      void loadDir(path);
    }
  };

  const rootEntries = entriesByDir[""];

  return (
    <div className="flex h-full flex-col">
      <div className="k-pane-head gap-1.5 px-2!">
        <div className="relative min-w-0 flex-1">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-k-subtle"
          />
          <input
            type="text"
            aria-label="Filter files"
            placeholder="Filter"
            className="k-field k-field-quiet min-h-[28px]! py-[3px]! pr-7! pl-7!"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          {typed && (
            <button
              type="button"
              aria-label="Clear file filter"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-k-subtle hover:text-k-text"
              onClick={() => setTyped("")}
            >
              <X size={13} />
            </button>
          )}
        </div>
        <IconButton
          label="Refresh files"
          onClick={() => setRefreshTick((n) => n + 1)}
        >
          <RefreshCw size={13} />
        </IconButton>
      </div>

      {query ? (
        <div
          role="list"
          aria-label="Matching files"
          className="k-scroll min-h-0 flex-1 overflow-y-auto p-1.5"
        >
          {isSearching && searchResults.length === 0 ? (
            <p className="p-3 text-k-ui text-k-muted">Searching…</p>
          ) : searchResults.length === 0 ? (
            <p className="p-3 text-k-ui text-k-muted">No matching files.</p>
          ) : (
            searchResults.map((path) => (
              <button
                key={path}
                type="button"
                className="k-row"
                title={path}
                onClick={() => onOpenFile(path)}
              >
                <FileText size={14} className="shrink-0 text-k-muted" />
                <FilePath path={path} />
              </button>
            ))
          )}
        </div>
      ) : error ? (
        <div className="p-4">
          <div role="alert" className="k-notice k-notice-bad">
            <p className="can-select">{error}</p>
          </div>
        </div>
      ) : !rootEntries ? (
        <p className="p-4 text-k-ui text-k-muted">Loading files…</p>
      ) : rootEntries.length === 0 ? (
        <p className="p-4 text-k-ui text-k-muted">This folder is empty.</p>
      ) : (
        <div
          role="tree"
          aria-label="Project files"
          className="k-scroll min-h-0 flex-1 overflow-y-auto p-1.5"
        >
          <TreeBranch
            entries={rootEntries}
            depth={0}
            expanded={expanded}
            entriesByDir={entriesByDir}
            loadingDirs={loadingDirs}
            onToggleDir={toggleDir}
            onOpenFile={onOpenFile}
          />
        </div>
      )}
    </div>
  );
}

interface TreeBranchProps {
  entries: DirEntry[];
  depth: number;
  expanded: ReadonlySet<string>;
  entriesByDir: Record<string, DirEntry[]>;
  loadingDirs: Set<string>;
  onToggleDir: (path: string) => void;
  onOpenFile: (path: string) => void;
}

function TreeBranch({
  entries,
  depth,
  expanded,
  entriesByDir,
  loadingDirs,
  onToggleDir,
  onOpenFile,
}: TreeBranchProps) {
  return (
    <>
      {entries.map((entry) => {
        const isOpen = entry.isDir && expanded.has(entry.path);
        const children = isOpen ? entriesByDir[entry.path] : undefined;
        const isLoading = isOpen && loadingDirs.has(entry.path) && !children;
        const padLeft = depth * 14 + 8;

        if (entry.isDir) {
          return (
            <div key={entry.path} role="treeitem" aria-expanded={isOpen}>
              <button
                type="button"
                className="k-row py-[5px]!"
                style={{ paddingLeft: padLeft }}
                title={entry.path}
                onClick={() => onToggleDir(entry.path)}
              >
                {isOpen ? (
                  <ChevronDown size={13} className="shrink-0 text-k-subtle" />
                ) : (
                  <ChevronRight size={13} className="shrink-0 text-k-subtle" />
                )}
                {isOpen ? (
                  <FolderOpen size={14} className="shrink-0 text-k-accent" />
                ) : (
                  <Folder size={14} className="shrink-0 text-k-muted" />
                )}
                <span className="truncate">{entry.name}</span>
              </button>
              {isOpen && (
                <div role="group">
                  {isLoading ? (
                    <p
                      className="py-1 text-k-small text-k-subtle"
                      style={{ paddingLeft: padLeft + 22 }}
                    >
                      Loading…
                    </p>
                  ) : children && children.length > 0 ? (
                    <TreeBranch
                      entries={children}
                      depth={depth + 1}
                      expanded={expanded}
                      entriesByDir={entriesByDir}
                      loadingDirs={loadingDirs}
                      onToggleDir={onToggleDir}
                      onOpenFile={onOpenFile}
                    />
                  ) : children ? (
                    <p
                      className="py-1 text-k-small text-k-subtle"
                      style={{ paddingLeft: padLeft + 22 }}
                    >
                      Empty folder
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          );
        }

        return (
          <button
            key={entry.path}
            type="button"
            role="treeitem"
            className="k-row py-[5px]!"
            style={{ paddingLeft: padLeft + 17 }}
            title={entry.path}
            onClick={() => onOpenFile(entry.path)}
          >
            <FileText size={14} className="shrink-0 text-k-muted" />
            <span className="truncate">{entry.name}</span>
          </button>
        );
      })}
    </>
  );
}
