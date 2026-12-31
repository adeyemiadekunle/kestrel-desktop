import { Button, CloseIcon, Dialog, IconButton } from "@kestrel-code/ui/react";
import { Folder, FolderOpen } from "lucide-react";
import React, { useState } from "react";
import { folderName } from "../lib/names";
import { ownPath } from "../lib/places";
import type { SessionSnapshot } from "../types";
import { type Project, projectName } from "./Sidebar";

export function RenameDialog({ title, onRename, onClose }: {
  title: string;
  onRename: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(title);
  return (
    <Dialog title="Rename" onClose={onClose} className="w-[400px]">
      <form
        className="k-dialog-body flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onRename(name.trim());
        }}
      >
        <input
          data-autofocus
          aria-label="Name of this session"
          className="k-field"
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Rename
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteDialog({ title, onDelete, onClose }: {
  title: string;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Delete this session?" onClose={onClose} className="w-[400px]">
      <div className="k-dialog-body flex flex-col gap-4">
        <p className="text-k-muted wrap-anywhere">
          “{title}” will be gone for good. Your files stay as they are.
        </p>
        <div className="flex justify-end gap-2">
          <Button data-autofocus onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function DiscardDialog({ branch, onDiscard, onClose }: {
  branch: string | null;
  onDiscard: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Discard this worktree?" onClose={onClose} className="w-[400px]">
      <div className="k-dialog-body flex flex-col gap-4">
        <p className="text-k-muted wrap-anywhere">
          Its folder{branch ? ` and the branch ${branch}` : " and its branch"} will be gone for good,
          with all changes and commits that you have not merged. Your project stays as it is.
        </p>
        <div className="flex justify-end gap-2">
          <Button data-autofocus onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onDiscard}>
            Discard
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function MoveDialog({ projects, onMove, onChooseFolder, onClose }: {
  /** Those it can move to. */
  projects: Project[];
  onMove: (path: string) => void;
  onChooseFolder: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Move to project" onClose={onClose} className="w-[440px]">
      <div className="k-dialog-body flex flex-col gap-3">
        <p className="text-k-muted">
          The conversation moves, and files stay where they are. You can no longer undo what Kestrel
          changed in them until now.
        </p>
        <div className="k-scroll -mx-3 max-h-72 overflow-y-auto p-1">
          {projects.map((project, index) => (
            <button
              key={project.path}
              type="button"
              className="k-row"
              data-autofocus={index === 0 ? true : undefined}
              onClick={() => onMove(project.path)}
            >
              <Folder size={14} className="shrink-0" />
              <span className="shrink-0">{projectName(project)}</span>
              <span className="min-w-0 truncate text-k-small text-k-muted">{ownPath(project.path)}</span>
            </button>
          ))}
          <button type="button" className="k-row" onClick={onChooseFolder}>
            <FolderOpen size={14} className="shrink-0" />
            Another folder
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function FoldersDialog({ folders, project, onAdd, onRemove, onClose }: {
  folders: SessionSnapshot["folders"];
  project: string;
  onAdd: (forProject: boolean) => void;
  onRemove: (path: string) => void;
  onClose: () => void;
}) {
  const [forProject, setForProject] = useState(false);
  return (
    <Dialog title="Folders" onClose={onClose} className="w-[440px]">
      <div className="k-dialog-body flex flex-col gap-4">
        {folders.length === 0 && (
          <p className="text-k-muted">
            Add extra folders that Kestrel can read alongside {project}.
          </p>
        )}
        {folders.length > 0 && (
          <ul className="flex flex-col">
            {folders.map(({ path, ofSession }) => (
              <li key={path} className="flex min-h-10 items-center gap-2 border-b border-k-border">
                <Folder size={14} className="shrink-0" />
                <span className="max-w-[60%] shrink-0 truncate" title={path}>
                  {folderName(path)}
                </span>
                <span className="can-select min-w-0 flex-1 truncate text-k-small text-k-muted" title={path}>
                  {path}
                </span>
                {ofSession ? (
                  <IconButton label={`Remove ${path}`} onClick={() => onRemove(path)}>
                    <CloseIcon />
                  </IconButton>
                ) : (
                  <span className="shrink-0 text-k-small text-k-muted">in Settings</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-k-slate"
            checked={forProject}
            onChange={(e) => setForProject(e.target.checked)}
          />
          For all sessions of {project}
        </label>
        <div className="flex justify-end">
          <Button variant="primary" data-autofocus onClick={() => onAdd(forProject)}>
            Add folder
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
