import { Badge, IconButton } from "@kestrel-code/ui/react";
import { GitBranch, SquarePaddingRight } from "lucide-react";
import React from "react";
import type { SessionView } from "../lib/desk";
import { isMac } from "../lib/names";
import { titleOf } from "../lib/sessions";
import { MenuButton, type MenuPlace } from "./SessionMenu";

export interface SessionHeaderProps {
  view: SessionView | null;
  /** The button of the hidden sidebar is here, and on a Mac those of the window. */
  isAtEdge: boolean;
  panelOpen: boolean;
  onTogglePanel: () => void;
  isMenuOpen: boolean;
  onMenu: (place: MenuPlace | null) => void;
}

function isWorktreeWorkspace(workspace: string): boolean {
  return workspace.includes("/.kestrel/worktrees/") || workspace.includes("\\.kestrel\\worktrees\\");
}

export function SessionHeader(props: SessionHeaderProps) {
  const { view, isAtEdge, panelOpen, onTogglePanel, isMenuOpen, onMenu } = props;
  const start = !isAtEdge ? "pl-6" : isMac ? "pl-[120px]" : "pl-[46px]";
  if (!view) return <header data-tauri-drag-region className="h-[44px] shrink-0" />;
  const inWorktree = isWorktreeWorkspace(view.snapshot.workspace);
  return (
    <header
      data-tauri-drag-region
      className={`flex h-[44px] shrink-0 items-center gap-1.5 border-b border-k-border pr-2 ${start}`}
    >
      <h1 data-tauri-drag-region className="min-w-0 truncate font-semibold tracking-[-0.01em]">
        {titleOf(view)}
      </h1>
      {inWorktree && (
        <Badge tone="accent">
          <GitBranch size={11} />
          Worktree
        </Badge>
      )}
      <MenuButton isOpen={isMenuOpen} onOpen={onMenu} />
      <div data-tauri-drag-region className="flex-1 self-stretch" />
      <IconButton
        label={panelOpen ? "Hide side panel" : "Show side panel"}
        onClick={onTogglePanel}
      >
        <SquarePaddingRight size={16} />
      </IconButton>
    </header>
  );
}
