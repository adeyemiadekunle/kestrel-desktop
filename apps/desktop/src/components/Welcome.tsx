import { Button, KestrelLogo, KestrelMark } from "@kestrel-code/ui/react";
import React from "react";

/** The first thing a new user sees. */
export function Welcome({ hasKey, onOpenFolder, onOpenKeys }: {
  hasKey: boolean;
  onOpenFolder: () => void;
  onOpenKeys: () => void;
}) {
  return (
    <div data-tauri-drag-region className="flex flex-1 items-center justify-center px-6 pb-16">
      <div className="flex flex-col gap-6">
        <KestrelLogo size={44} className="-ml-[3px]" />
        <h1 className="max-w-[16ch] text-[40px] leading-[1.08] font-semibold tracking-tight text-balance">
          Open a project, say what to change
        </h1>
        <p className="max-w-[52ch] text-k-title leading-normal text-k-muted">
          Kestrel reads the code in a folder of yours, edits it and runs its tests. It asks before it
          changes anything, until you tell it not to.
        </p>
        <div className="flex gap-3">
          <Button variant="primary" onClick={onOpenFolder}>
            Open a folder
          </Button>
          {!hasKey && <Button onClick={onOpenKeys}>Connect a model</Button>}
        </div>
      </div>
    </div>
  );
}

/** Over the message box of a session in which nothing was said yet. */
export function FirstMessage({ project }: { project: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-end justify-center px-6 pb-6">
      <h2 className="flex items-center gap-3 text-k-hero leading-tight font-semibold tracking-tight text-balance">
        <KestrelMark size={36} className="shrink-0 text-k-accent" />
        What should change in {project}?
      </h2>
    </div>
  );
}

const IDEAS = {
  "Explain this project": "Explain how this project is built, and where to start reading",
  "Review my changes": "Review my changes that are not committed yet",
  "Run the tests": "Run the tests, and fix what fails",
};

/** Under that message box, which is in the middle of the two. */
export function Ideas({ onChoose }: { onChoose: (text: string) => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-wrap content-start justify-center gap-2 px-6 pt-4">
      {Object.entries(IDEAS).map(([label, text]) => (
        <Button key={label} size="sm" title={text} onClick={() => onChoose(text)}>
          {label}
        </Button>
      ))}
    </div>
  );
}
