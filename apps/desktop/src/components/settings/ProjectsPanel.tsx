import { Button, Working } from "@kestrel-code/ui/react";
import { Folder, FolderPlus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { errorText, folderName } from "../../lib/names";
import { ownPath, systemOf } from "../../lib/places";
import { api, pickFolderFor } from "../../lib/tauri";
import type { SettingsChange, SettingsView } from "../../types";
import { type Project, projectName, System } from "../WorkspaceSwitcher";
import { Row, Rows } from "./parts";

/** All projects, and the folders that Kestrel can work in besides each of them. */
export function ProjectsPanel({ projects, active, onChanged }: {
  projects: Project[];
  /** The path of the open project. */
  active: string | null;
  onChanged: () => void;
}) {
  /** Grows when a folder of all projects is removed, so that the others are read again. */
  const [version, setVersion] = useState(0);
  return (
    <>
      <p className="mb-5 text-k-muted">
        Kestrel works in the folder of a project. Add another folder to let it work there too.
      </p>
      <ul className="flex flex-col gap-3">
        {projects.map((project) => {
          const system = systemOf(project.path);
          return (
            <ProjectFolders
              key={project.path}
              project={project}
              // A Linux that is not in use only starts if the user asks for it.
              isReady={!system || system === systemOf(active)}
              version={version}
              onChanged={(change) => {
                onChanged();
                if (change.type === "removeFolder" && change.everywhere) setVersion((v) => v + 1);
              }}
            />
          );
        })}
      </ul>
    </>
  );
}

function ProjectFolders({ project, isReady, version, onChanged }: {
  project: Project;
  isReady: boolean;
  version: number;
  onChanged: (change: SettingsChange) => void;
}) {
  const { path } = project;
  const name = projectName(project);
  const [isShown, setIsShown] = useState(isReady);
  const [folders, setFolders] = useState<SettingsView["folders"] | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const work = useCallback(async (act: () => Promise<SettingsView | null>) => {
    setIsBusy(true);
    setProblem(null);
    try {
      const view = await act();
      if (view) setFolders(view.folders);
      return view;
    } catch (error) {
      setProblem(errorText(error));
      return null;
    } finally {
      setIsBusy(false);
    }
  }, []);
  // `version` is there to read it again.
  useEffect(() => {
    if (isShown) void work(() => api.getSettings(path));
  }, [isShown, path, version, work]);

  const change = async (wanted: SettingsChange) => {
    const view = await work(() => api.changeSettings(path, wanted));
    if (view) onChanged(wanted);
    return view;
  };
  const add = async () => {
    let folder: string | null = null;
    await work(async () => {
      folder = await pickFolderFor(path, `Add a folder to ${name}`);
      return null;
    });
    if (!folder) return;
    const before = folders?.length;
    const view = await change({ type: "addFolder", folder });
    if (view && view.folders.length === before) {
      setProblem(`${folderName(folder)} is already in the list.`);
    }
  };
  return (
    <li aria-label={name} className="rounded-k-md bg-k-text/5 px-4 py-3.5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 font-medium">
            <span className="truncate">{name}</span>
            <System path={path} />
          </h3>
          <p className="can-select mt-0.5 text-k-small text-k-muted wrap-anywhere">{ownPath(path)}</p>
        </div>
        {isBusy && !folders && (
          <Working>{isReady ? "Reading…" : `Starting ${systemOf(path)}…`}</Working>
        )}
        {!isShown && (
          <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => setIsShown(true)}>
            Show its folders
          </Button>
        )}
        <Button size="sm" disabled={isBusy} onClick={() => void add()}>
          <FolderPlus size={14} />
          Add folder
        </Button>
      </div>
      {folders && folders.length > 0 && (
        <div className="mt-3 border-t border-k-border pt-1">
          <Rows>
            {folders.map(({ path: folder, everywhere, isOwn }) => (
              <Row
                key={`${folder} ${everywhere}`}
                title={
                  <span className="flex items-center gap-2">
                    <Folder size={15} className="shrink-0 text-k-muted" />
                    {folderName(folder)}
                  </span>
                }
                about={everywhere ? `${folder}, in all projects` : folder}
                onRemove={
                  isOwn
                    ? async () => (await change({ type: "removeFolder", folder, everywhere })) !== null
                    : undefined
                }
              />
            ))}
          </Rows>
        </div>
      )}
      {problem && (
        <div role="alert" className="k-notice k-notice-bad mt-3">
          <p className="can-select whitespace-pre-wrap">{problem}</p>
        </div>
      )}
    </li>
  );
}
