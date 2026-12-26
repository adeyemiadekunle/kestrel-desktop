import { Button, IconButton } from "@kestrel-code/ui/react";
import { Download, GitFork, PanelRight, Pencil } from "lucide-react";
import React, { useState } from "react";
import type { SessionView } from "../lib/desk";
import { titleOf } from "../lib/sessions";

export interface SessionHeaderProps {
  view: SessionView | null;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onRename: (name: string) => void;
  onFork: () => void;
  onExport: () => void;
}

export function SessionHeader(props: SessionHeaderProps) {
  const { view, panelOpen, onTogglePanel, onRename, onFork, onExport } = props;
  const [name, setName] = useState<string | null>(null);
  if (!view) return <header data-tauri-drag-region className="h-12 shrink-0" />;
  // These need the agent, which is busy during a turn.
  const isEmpty = view.items.length === 0;
  const isBusy = view.snapshot.running;
  const later = (label: string) => (isBusy ? `${label}, once Kestrel is done` : label);

  return (
    <header
      data-tauri-drag-region
      className="flex h-12 shrink-0 items-center gap-1 border-b border-k-border pr-3 pl-5"
    >
      {name === null ? (
        <>
          <h1 data-tauri-drag-region className="min-w-0 truncate text-k-read font-semibold">
            {titleOf(view.snapshot)}
          </h1>
          {!isEmpty && (
            <IconButton
              label={later("Rename")}
              disabled={isBusy}
              onClick={() => setName(titleOf(view.snapshot))}
            >
              <Pencil size={13} />
            </IconButton>
          )}
          <div data-tauri-drag-region className="flex-1 self-stretch" />
        </>
      ) : (
        <form
          className="flex flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onRename(name.trim());
            setName(null);
          }}
        >
          <input
            autoFocus
            aria-label="Name of this session"
            className="k-field max-w-96"
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setName(null);
            }}
          />
          <Button type="submit" size="sm">
            Rename
          </Button>
        </form>
      )}
      {!isEmpty && (
        <>
          <IconButton label={later("Go on in a copy of this session")} disabled={isBusy} onClick={onFork}>
            <GitFork size={15} />
          </IconButton>
          <IconButton label={later("Export as Markdown")} disabled={isBusy} onClick={onExport}>
            <Download size={15} />
          </IconButton>
        </>
      )}
      <IconButton
        label={panelOpen ? "Hide changes and context" : "Show changes and context"}
        aria-pressed={panelOpen}
        onClick={onTogglePanel}
      >
        <PanelRight size={15} />
      </IconButton>
    </header>
  );
}
