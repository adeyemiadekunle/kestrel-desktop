import { Badge, Button, IconButton } from "@kestrel-code/ui/react";
import { Download, GitBranch, GitMerge, Search, SquarePaddingRight, Trash2 } from "lucide-react";
import React from "react";
import type { SessionView } from "../lib/desk";
import { isMac, MOD } from "../lib/names";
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
  onOpenPalette?: () => void;
  onExport?: () => void;
  onMergeWorktree?: () => void;
  onDiscardWorktree?: () => void;
}

export function formatSessionCost(usd: number): string | null {
  if (!Number.isFinite(usd) || usd <= 0) return null;
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

function isWorktreeWorkspace(workspace: string): boolean {
  return workspace.includes("/.kestrel/worktrees/") || workspace.includes("\\.kestrel\\worktrees\\");
}

export function SessionHeader(props: SessionHeaderProps) {
  const {
    view,
    isAtEdge,
    panelOpen,
    onTogglePanel,
    isMenuOpen,
    onMenu,
    onOpenPalette,
    onExport,
    onMergeWorktree,
    onDiscardWorktree,
  } = props;
  const start = !isAtEdge ? "pl-6" : isMac ? "pl-[120px]" : "pl-[46px]";
  if (!view) return <header data-tauri-drag-region className="h-[44px] shrink-0" />;
  const { snapshot } = view;
  const inWorktree = Boolean(snapshot.worktreeId) || isWorktreeWorkspace(snapshot.workspace);
  const branchLabel = snapshot.worktreeBranch ?? snapshot.worktreeId ?? "Worktree";
  const costLabel = formatSessionCost(snapshot.totalCostUsd);
  const canExport = view.items.length > 0 && Boolean(onExport);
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
          {branchLabel}
        </Badge>
      )}
      {inWorktree && onMergeWorktree && (
        <Button
          variant="ghost"
          size="sm"
          disabled={snapshot.running}
          title="Apply worktree changes into the main workspace"
          onClick={onMergeWorktree}
        >
          <GitMerge size={12} />
          Merge
        </Button>
      )}
      {inWorktree && onDiscardWorktree && (
        <Button
          variant="ghost"
          size="sm"
          disabled={snapshot.running}
          title="Remove this isolated worktree and its ephemeral branch"
          onClick={onDiscardWorktree}
        >
          <Trash2 size={12} />
          Discard
        </Button>
      )}
      <MenuButton isOpen={isMenuOpen} onOpen={onMenu} />
      <div data-tauri-drag-region className="flex-1 self-stretch" />
      {costLabel && (
        <span
          className="rounded-full border border-k-border/80 bg-k-surface-subtle px-2 py-0.5 font-mono text-[11px] text-k-muted tabular-nums"
          title={`Session spend: $${snapshot.totalCostUsd.toFixed(4)}`}
        >
          {costLabel}
        </span>
      )}
      {onOpenPalette && (
        <IconButton label={`Command palette (${MOD}K)`} onClick={onOpenPalette}>
          <Search size={15} />
        </IconButton>
      )}
      {canExport && onExport && (
        <IconButton label="Export Markdown" onClick={onExport}>
          <Download size={15} />
        </IconButton>
      )}
      <IconButton
        label={panelOpen ? "Hide side panel" : "Show side panel"}
        onClick={onTogglePanel}
      >
        <SquarePaddingRight size={16} />
      </IconButton>
    </header>
  );
}
