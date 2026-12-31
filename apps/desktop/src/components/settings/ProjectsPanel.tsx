import { Button, Working } from "@kestrel-code/ui/react";
import React, { useCallback, useEffect, useState } from "react";
import { errorText } from "../../lib/names";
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
    <ul className="flex flex-col gap-7">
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
      return view !== null;
    } catch (error) {
      setProblem(errorText(error));
      return false;
    } finally {
      setIsBusy(false);
    }
  }, []);
  // `version` is there to read it again.
  useEffect(() => {
    if (isShown) void work(() => api.getSettings(path));
  }, [isShown, path, version, work]);

  const change = async (wanted: SettingsChange) => {
    const isDone = await work(() => api.changeSettings(path, wanted));
    if (isDone) onChanged(wanted);
    return isDone;
  };
  const add = async () => {
    let folder: string | null = null;
    await work(async () => {
      folder = await pickFolderFor(path, `Add a folder to ${name}`);
      return null;
    });
    if (folder) await change({ type: "addFolder", folder });
  };
  return (
    <li aria-label={name} className="flex flex-col">
      <h3 className="flex items-center gap-1.5 text-k-read font-semibold">
        <span className="truncate">{name}</span>
        <System path={path} />
      </h3>
      <p className="can-select mb-1 text-k-small text-k-muted wrap-anywhere">{ownPath(path)}</p>
      {folders && (
        <Rows>
          {folders.map(({ path: folder, everywhere, isOwn }) => (
            <Row
              key={`${folder} ${everywhere}`}
              title={folder}
              about={everywhere ? "All projects" : undefined}
              onRemove={
                isOwn ? () => change({ type: "removeFolder", folder, everywhere }) : undefined
              }
            />
          ))}
        </Rows>
      )}
      {problem && (
        <div role="alert" className="k-notice k-notice-bad mt-1">
          <p className="can-select whitespace-pre-wrap">{problem}</p>
        </div>
      )}
      <div className="mt-2 flex items-center gap-3">
        <Button size="sm" disabled={isBusy} onClick={() => void add()}>
          Add folder
        </Button>
        {!isShown && (
          <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => setIsShown(true)}>
            Show its folders
          </Button>
        )}
        {isBusy && !folders && <Working>{isReady ? "Reading…" : `Starting ${systemOf(path)}…`}</Working>}
      </div>
    </li>
  );
}
