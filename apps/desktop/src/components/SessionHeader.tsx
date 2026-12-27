import { IconButton } from "@kestrel-code/ui/react";
import { PanelRight } from "lucide-react";
import React from "react";
import type { SessionView } from "../lib/desk";
import { titleOf } from "../lib/sessions";
import { MenuButton, type MenuPlace } from "./SessionMenu";

export interface SessionHeaderProps {
  view: SessionView | null;
  panelOpen: boolean;
  onTogglePanel: () => void;
  isMenuOpen: boolean;
  onMenu: (place: MenuPlace | null) => void;
}

export function SessionHeader({ view, panelOpen, onTogglePanel, isMenuOpen, onMenu }: SessionHeaderProps) {
  if (!view) return <header data-tauri-drag-region className="h-12 shrink-0" />;
  return (
    <header
      data-tauri-drag-region
      className="flex h-12 shrink-0 items-center gap-1 border-b border-k-border pr-3 pl-5"
    >
      <h1 data-tauri-drag-region className="min-w-0 truncate text-k-read font-semibold">
        {titleOf(view.snapshot)}
      </h1>
      <MenuButton isOpen={isMenuOpen} onOpen={onMenu} />
      <div data-tauri-drag-region className="flex-1 self-stretch" />
      <IconButton
        label={panelOpen ? "Hide side panel" : "Show side panel"}
        aria-pressed={panelOpen}
        onClick={onTogglePanel}
      >
        <PanelRight size={15} />
      </IconButton>
    </header>
  );
}
