import { Button, KestrelMark } from "@kestrel-code/ui/react";
import React from "react";

/** The first thing a new user sees: the bird over an empty field. */
export function Welcome({ hasKey, onOpenFolder, onOpenKeys }: {
  hasKey: boolean;
  onOpenFolder: () => void;
  onOpenKeys: () => void;
}) {
  return (
    <div data-tauri-drag-region className="flex flex-1 flex-col justify-center gap-6 px-[12%] pb-16">
      <KestrelMark size={132} className="-ml-2 text-k-accent" />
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
  );
}

const IDEAS = [
  "Explain how this project is built, and where to start reading",
  "Review my changes that are not committed yet",
  "Run the tests, and fix what fails",
];

/** A session in which nothing was said yet. */
export function FirstMessage({ project, onChoose }: {
  project: string;
  onChoose: (text: string) => void;
}) {
  return (
    <div className="k-scroll flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-8 pb-6">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3">
        <h2 className="text-k-hero leading-tight font-semibold tracking-tight text-balance">
          What should change in {project}?
        </h2>
        <div className="-ml-2 flex flex-col items-start">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" className="k-row w-auto! text-k-muted!" onClick={() => onChoose(idea)}>
              {idea}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
