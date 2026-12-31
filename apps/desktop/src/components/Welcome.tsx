import { Badge, Button, KestrelLogo, KestrelMark } from "@kestrel-code/ui/react";
import { FolderOpen, KeyRound, ShieldCheck, Sparkles, Terminal } from "lucide-react";
import React from "react";
import { isWindows } from "../lib/names";
import { OpenProject } from "./OpenProject";

/** The first thing a new user sees. */
export function Welcome({
  hasKey,
  system,
  onSystem,
  onOpen,
  onOpenFolder,
  onOpenKeys,
}: {
  /** Whether a model is connected in the system that is chosen. */
  hasKey: boolean;
  /** The Linux that is chosen on Windows. `null` is this computer. */
  system: string | null;
  onSystem: (system: string | null) => void;
  onOpen: (path: string) => void;
  onOpenFolder: () => void;
  onOpenKeys: () => void;
}) {
  const connect = !hasKey && (
    <Button variant="secondary" onClick={onOpenKeys}>
      <KeyRound size={15} />
      Connect a model
    </Button>
  );
  return (
    <div
      data-tauri-drag-region
      className="k-welcome-canvas flex flex-1 items-center justify-center px-8 pb-16"
    >
      <div className="flex max-w-[560px] flex-col gap-6">
        <div className="flex items-center gap-3">
          <KestrelLogo size={42} className="-ml-[2px]" />
          <Badge tone="slate">MIT Open Source · Local-First</Badge>
        </div>
        <h1 className="max-w-[16ch] text-[40px] leading-[1.06] font-semibold tracking-[-0.035em] text-balance">
          Open a project, say what to change
        </h1>
        <p className="max-w-[50ch] text-k-title leading-relaxed text-k-muted">
          Kestrel reads your code, edits files, and runs tests right on your computer. It asks
          before changing anything—and lets you decline with instructions in one step.
        </p>
        {isWindows ? (
          <OpenProject system={system} onSystem={onSystem} onOpen={onOpen}>
            {connect}
          </OpenProject>
        ) : (
          <div className="flex flex-wrap gap-3 pt-1">
            <Button variant="primary" onClick={onOpenFolder}>
              <FolderOpen size={15} />
              Open a folder
            </Button>
            {connect}
          </div>
        )}
        <div className="mt-2 grid grid-cols-1 gap-3 border-t border-k-border pt-5 text-k-small text-k-muted sm:grid-cols-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="shrink-0 text-k-good" />
            <span>OS-enforced sandbox</span>
          </div>
          <div className="flex items-center gap-2">
            <Sparkles size={14} className="shrink-0 text-k-accent" />
            <span>Any model or Ollama</span>
          </div>
          <div className="flex items-center gap-2">
            <Terminal size={14} className="shrink-0 text-k-slate" />
            <span>Zero telemetry</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Over the message box of a session in which nothing was said yet. */
export function FirstMessage({ project }: { project: string }) {
  return (
    <div className="k-empty-canvas flex min-h-0 flex-1 flex-col items-center justify-end gap-3 px-6 pb-7 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-k-border bg-k-surface shadow-k-sm">
        <KestrelMark size={28} className="text-k-accent" />
      </div>
      <h2 className="text-k-hero leading-tight font-semibold tracking-[-0.025em] text-balance">
        What should change in {project}?
      </h2>
    </div>
  );
}

const IDEAS: Array<{ label: string; hint: string; prompt: string }> = [
  {
    label: "Explain this project",
    hint: "Architecture & entry points",
    prompt: "Explain how this project is built, and where to start reading",
  },
  {
    label: "Review my changes",
    hint: "Check uncommitted diffs",
    prompt: "Review my changes that are not committed yet",
  },
  {
    label: "Run the tests",
    hint: "Verify & fix failures",
    prompt: "Run the tests, and fix what fails",
  },
];

/** Under that message box, which is in the middle of the two. */
export function Ideas({ onChoose }: { onChoose: (text: string) => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-wrap content-start justify-center gap-2.5 px-6 pt-4">
      {IDEAS.map(({ label, hint, prompt }) => (
        <button
          key={label}
          type="button"
          className="k-idea-card"
          title={prompt}
          onClick={() => onChoose(prompt)}
        >
          <span className="text-k-ui font-medium">{label}</span>
          <span className="text-k-small text-k-muted">{hint}</span>
        </button>
      ))}
    </div>
  );
}
