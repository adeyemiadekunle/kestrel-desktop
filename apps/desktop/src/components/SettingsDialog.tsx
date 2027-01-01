import type { ThemeMode } from "@kestrel-code/ui/core";
import { Button, CloseIcon, Dialog, IconButton } from "@kestrel-code/ui/react";
import { Blocks, BookOpen, Brain, Cpu, Folder, HardDrive, Info, type LucideIcon, ShieldCheck, SlidersHorizontal } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { errorText } from "../lib/names";
import { api } from "../lib/tauri";
import type { UpdaterController } from "../lib/updater";
import type { SettingsView } from "../types";
import { About } from "./settings/About";
import { IntegrationsPanel } from "./settings/IntegrationsPanel";
import { ModelsPanel, type ModelsPanelProps } from "./settings/ModelsPanel";
import { Data, General, Memory, Permissions } from "./settings/panels";
import { Skills } from "./settings/SkillsPanel";
import type { PanelProps } from "./settings/parts";
import { ProjectsPanel } from "./settings/ProjectsPanel";
import type { Project } from "./WorkspaceSwitcher";

const SECTIONS = [
  { id: "general", label: "General", Icon: SlidersHorizontal },
  { id: "projects", label: "Projects", Icon: Folder },
  { id: "models", label: "Models", Icon: Cpu },
  { id: "permissions", label: "Permissions", Icon: ShieldCheck },
  { id: "integrations", label: "Integrations", Icon: Blocks },
  { id: "skills", label: "Skills", Icon: BookOpen },
  { id: "memory", label: "Memory", Icon: Brain },
  { id: "data", label: "Data", Icon: HardDrive },
  { id: "about", label: "About", Icon: Info },
] as const satisfies ReadonlyArray<{ id: string; label: string; Icon: LucideIcon }>;

export type SettingsSection = (typeof SECTIONS)[number]["id"];

export interface SettingsDialogProps extends Omit<ModelsPanelProps, "panel"> {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  /** The open project, whose own settings are taken into account. */
  workspace: string | null;
  projectName: string;
  /** All that the user has opened. */
  projects: Project[];
  theme: ThemeMode;
  onTheme: (theme: ThemeMode) => void;
  updater: UpdaterController;
  /** What did not work of the servers, skills and plugins in the open session. */
  problems: string[];
  onClose: () => void;
  /** Called when the list of sessions has changed. */
  onSessions: () => void;
  /** Called when something was changed, so that open sessions follow. */
  onChanged: () => void;
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { section, onSection, workspace, projectName, onClose, onChanged } = props;
  const [view, setView] = useState<SettingsView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const read = useCallback(async () => {
    if (!workspace) return;
    try {
      setView(await api.getSettings(workspace));
      setProblem(null);
    } catch (error) {
      setProblem(errorText(error));
    }
  }, [workspace]);
  useEffect(() => void read(), [read]);

  const work: PanelProps["work"] = async (act) => {
    setIsBusy(true);
    setProblem(null);
    try {
      return await act();
    } catch (error) {
      setProblem(errorText(error));
      return undefined;
    } finally {
      setIsBusy(false);
    }
  };
  const change: PanelProps["change"] = async (wanted) => {
    if (!workspace) return false;
    const next = await work(() => api.changeSettings(workspace, wanted));
    if (!next) return false;
    setView(next);
    onChanged();
    return true;
  };

  // Without an open project, models can be connected and the app can be updated. The rest depends on where Kestrel works.
  const has = { models: true, about: true, projects: props.projects.length > 0 } as Record<string, boolean>;
  const sections = workspace ? SECTIONS : SECTIONS.filter((s) => has[s.id]);
  const panel = view && workspace ? { view, workspace, projectName, isBusy, change, work } : null;
  return (
    <Dialog
      title="Settings"
      onClose={onClose}
      bare
      className="h-[min(740px,calc(100vh-48px))] max-h-none! w-[min(960px,calc(100vw-48px))]!"
    >
      <div className="flex h-14 shrink-0 items-center border-b border-k-border pr-3.5 pl-5">
        <h2 className="flex-1 text-k-read font-semibold">Settings</h2>
        <IconButton label="Close" size="md" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Settings"
          className="k-scroll flex w-54 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-k-border p-3 outline-none"
          tabIndex={-1}
          data-autofocus
        >
          {sections.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="k-row"
              aria-current={id === section}
              onClick={() => {
                setProblem(null);
                onSection(id);
              }}
            >
              <Icon
                size={16}
                className={`shrink-0 ${id === section ? "text-k-text" : "text-k-muted"}`}
              />
              {label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div key={section} className="k-scroll min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
            <h2 className="sr-only">{SECTIONS.find(({ id }) => id === section)?.label}</h2>
            {problem && (
              <div role="alert" className="k-notice k-notice-bad mb-5">
                <p className="can-select whitespace-pre-wrap">{problem}</p>
                {!view && workspace && (
                  <>
                    <Button size="sm" onClick={() => void work(() => api.showInFolder(workspace, "settings"))}>
                      Show the file
                    </Button>
                    <Button size="sm" onClick={() => void read()}>
                      Try again
                    </Button>
                  </>
                )}
              </div>
            )}
            {section === "projects" && (
              <ProjectsPanel
                projects={props.projects}
                active={workspace}
                onChanged={() => {
                  onChanged();
                  void read();
                }}
              />
            )}
            {section === "models" && (
              <ModelsPanel
                {...props}
                onConnected={async () => {
                  await props.onConnected();
                  await read();
                }}
                panel={panel}
              />
            )}
            {section === "about" && <About updater={props.updater} work={work} />}
            {panel && (
              <div key={`${workspace} ${section}`} className="flex flex-col">
                {section === "general" && (
                  <General
                    {...panel}
                    theme={props.theme}
                    onTheme={props.onTheme}
                  />
                )}
                {section === "permissions" && <Permissions {...panel} />}
                {section === "integrations" && <IntegrationsPanel {...panel} problems={props.problems} onChanged={onChanged} />}
                {section === "skills" && <Skills {...panel} />}
                {section === "memory" && <Memory {...panel} />}
                {section === "data" && <Data {...panel} onSessions={props.onSessions} />}
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
