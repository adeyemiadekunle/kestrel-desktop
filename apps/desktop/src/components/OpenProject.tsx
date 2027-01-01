import { Button, Dialog, Working } from "@kestrel-code/ui/react";
import { FolderOpen, Monitor, Terminal } from "lucide-react";
import React, { type ReactNode, useEffect, useRef, useState } from "react";
import { errorText } from "../lib/names";
import { api, pickFolder } from "../lib/tauri";

interface OpenProjectProps {
  /** The Linux that is chosen. `null` is this computer. */
  system: string | null;
  onSystem: (system: string | null) => void;
  onOpen: (path: string) => void;
}

/** Lets the user choose on Windows whether a project is there or in a Linux, and its folder. */
export function OpenProject({ system, onSystem, onOpen, isFocused, children }: OpenProjectProps & {
  /** Whether the choice has the focus first. */
  isFocused?: boolean;
  /** Buttons beside the one that opens the folder. */
  children?: ReactNode;
}) {
  const [distros, setDistros] = useState<string[] | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    api.environments().then(
      (found) => setDistros(found?.distros ?? []),
      () => setDistros([]),
    );
    return () => {
      isGone.current = true;
    };
  }, []);

  const choose = async () => {
    setIsBusy(true);
    setProblem(null);
    try {
      const home = system ? await api.environmentHome(system) : undefined;
      if (isGone.current) return;
      const title = system ? `Open a project in ${system}` : "Open a project folder";
      const folder = await pickFolder(title, home);
      if (!folder || isGone.current) return;
      onOpen(system ? await api.placeInEnvironment(folder, system) : folder);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setIsBusy(false);
    }
  };

  const systems = [
    { id: null, name: "This computer", about: "Windows folders and programs", Icon: Monitor },
    ...(distros ?? []).map((name) => ({
      id: name,
      name,
      about: "Linux in WSL, with its own folders and programs",
      Icon: Terminal,
    })),
  ];
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void choose();
      }}
    >
      <fieldset className="flex flex-col gap-1" disabled={isBusy}>
        <legend className="mb-2 font-medium text-k-text">Where is your project?</legend>
        {systems.map(({ id, name, about, Icon }) => (
          <label key={id ?? ""} className="k-row h-auto! py-2!">
            <input
              type="radio"
              name="system"
              className="accent-k-slate"
              data-autofocus={isFocused && id === system ? true : undefined}
              checked={id === system}
              onChange={() => {
                setProblem(null);
                onSystem(id);
              }}
            />
            <Icon size={15} className="shrink-0 text-k-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-k-text">{name}</span>
              <span className="block truncate text-k-small text-k-muted">{about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {distros === null && <Working>Looking for Linux systems…</Working>}
      {distros?.length === 0 && (
        <p className="text-k-small text-k-muted">
          To work in Linux too, run <code className="can-select">wsl --install -d Ubuntu</code> in
          PowerShell, and start Kestrel again.
        </p>
      )}
      {problem && (
        <div role="alert" className="k-notice k-notice-bad">
          <p className="can-select whitespace-pre-wrap">{problem}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={isBusy}>
          <FolderOpen size={15} />
          Choose folder
        </Button>
        {children}
        {isBusy && system && <Working>{`Starting ${system}…`}</Working>}
      </div>
    </form>
  );
}

export function OpenProjectDialog({ initial, onOpen, onClose }: {
  /** The system of the open project. */
  initial: string | null;
  onOpen: (path: string) => void;
  onClose: () => void;
}) {
  const [system, setSystem] = useState(initial);
  return (
    <Dialog title="Open a project" onClose={onClose} className="w-[440px]">
      <div className="k-dialog-body">
        <OpenProject system={system} onSystem={setSystem} onOpen={onOpen} isFocused>
          <Button onClick={onClose}>Cancel</Button>
        </OpenProject>
      </div>
    </Dialog>
  );
}
