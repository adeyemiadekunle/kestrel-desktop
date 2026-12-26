import { Badge, Button } from "@kestrel-code/ui/react";
import { clsx } from "clsx";
import { Search, X } from "lucide-react";
import React, { useMemo, useState } from "react";
import type { CommandSummary, ModelCatalogItem } from "../types";

export interface CommandPaletteProps {
  open: boolean;
  models: ModelCatalogItem[];
  commands: CommandSummary[];
  activeModel: string | null;
  onClose: () => void;
  onSelectModel: (spec: string) => void;
  onSelectCommand: (name: string) => void;
}

export function CommandPalette({
  open,
  models,
  commands,
  activeModel,
  onClose,
  onSelectModel,
  onSelectCommand,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models
      .filter((m) => !q || m.spec.toLowerCase().includes(q) || m.notes.toLowerCase().includes(q))
      .slice(0, 12);
  }, [models, query]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commands
      .filter(
        (c) => !q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [commands, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/55"
      onClick={onClose}
    >
      <div
        className="k-card shadow-k-lg w-full max-w-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-k-border">
          <Search size={15} className="text-k-subtle shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Switch model or run a /command…"
            className="flex-1 bg-transparent border-0 outline-none text-sm text-k-text placeholder:text-k-subtle"
          />
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X size={14} />
          </Button>
        </div>

        <div className="max-h-96 overflow-y-auto k-scroll p-2 flex flex-col gap-3">
          <div>
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-k-subtle">
              Models
            </div>
            {filteredModels.map((m) => {
              const isActive = m.spec === activeModel;
              return (
                <button
                  key={m.spec}
                  type="button"
                  onClick={() => {
                    onSelectModel(m.spec);
                    onClose();
                  }}
                  className={clsx(
                    "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left text-xs hover:bg-k-surface-hover",
                    isActive && "bg-k-accent-soft text-k-accent",
                  )}
                >
                  <span className="font-mono font-medium truncate">
                    {m.spec}
                    {isActive && " (active)"}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {m.hasCredentials && <Badge tone="good">key ready</Badge>}
                    <Badge>{Math.round(m.contextWindow / 1000)}k</Badge>
                  </div>
                </button>
              );
            })}
          </div>

          {filteredCommands.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-k-subtle">
                Slash Commands & MCP Prompts
              </div>
              {filteredCommands.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    onSelectCommand(c.name);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left text-xs hover:bg-k-surface-hover"
                >
                  <span className="font-mono font-semibold text-k-accent">/{c.name}</span>
                  <span className="truncate flex-1 text-k-muted">{c.description}</span>
                  <Badge>{c.source}</Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
