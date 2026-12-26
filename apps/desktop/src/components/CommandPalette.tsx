import { formatTokenCount } from "@kestrel-code/ui/core";
import { Badge, Dialog } from "@kestrel-code/ui/react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { modelName } from "../lib/names";
import { providerName, withOthers } from "../lib/providers";
import { rank } from "../lib/suggest";
import type { CommandSummary, ModelCatalogItem } from "../types";

export interface CommandPaletteProps {
  models: ModelCatalogItem[];
  /** Those that only the providers know, by provider. There can be hundreds. */
  others: Record<string, ModelCatalogItem[]>;
  commands: CommandSummary[];
  activeModel: string | null;
  onClose: () => void;
  onSelectModel: (spec: string) => void;
  /** Called for a model whose provider is not connected yet. */
  onNeedsKey: (provider: string) => void;
  onSelectCommand: (name: string) => void;
}

interface Row {
  id: string;
  group: string;
  title: string;
  about: string;
  badge?: React.ReactNode;
  isCurrent?: boolean;
  choose: () => void;
}

export function CommandPalette(props: CommandPaletteProps) {
  const { others, commands, activeModel, onClose } = props;
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);

  const rows = useMemo((): Row[] => {
    // Ollama has only what the user has put there.
    const more = query.trim() ? Object.values(others).flat() : (others.ollama ?? []);
    const models = withOthers(props.models, more);
    // Those that can be used right away come first.
    const usable = [...models].sort((a, b) => Number(b.hasCredentials) - Number(a.hasCredentials));
    const modelRows = rank(usable, query, (m) => [modelName(m.spec), m.spec, m.choice, providerName(m.provider), m.notes]).map(
      (model): Row => ({
        id: model.choice,
        group: "Models",
        title: modelName(model.spec),
        about: `${providerName(model.provider)}, ${formatTokenCount(model.contextWindow)} tokens`,
        isCurrent: model.spec === activeModel,
        badge: !model.hasCredentials && <Badge>not connected</Badge>,
        choose: () =>
          model.hasCredentials ? props.onSelectModel(model.choice) : props.onNeedsKey(model.provider),
      }),
    );
    const typed = query.trim();
    if (/^[\w.-]+\/\S+$/.test(typed) && !models.some((model) => model.spec === typed)) {
      modelRows.push({
        id: `own:${typed}`,
        group: "Models",
        title: typed,
        about: "Use it, though it is not on the list",
        choose: () => props.onSelectModel(typed),
      });
    }
    const commandRows = rank(commands, query.replace(/^\//, ""), (c) => [c.name, c.description]).map(
      (command): Row => ({
        id: `/${command.name}`,
        group: "Commands",
        title: `/${command.name}`,
        about: command.description,
        choose: () => props.onSelectCommand(command.name),
      }),
    );
    return query.startsWith("/") ? commandRows : [...modelRows, ...commandRows];
  }, [others, commands, activeModel, query, props]);

  useEffect(() => {
    list.current
      ?.querySelector(`[data-at="${chosen}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const choose = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    row.choose();
  };
  return (
    <Dialog bare title="Models and commands" onClose={onClose} className="mt-[12vh]!">
      <input
        data-autofocus
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={rows[chosen] && `${listId}-${chosen}`}
        aria-label="Find a model or a command"
        placeholder="Find a model or a command"
        className="shrink-0 border-b border-k-border bg-transparent px-5 py-4 text-k-title outline-none placeholder:text-k-subtle"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setChosen(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (by && rows.length > 0) {
            e.preventDefault();
            setChosen((chosen + by + rows.length) % rows.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(rows[chosen]);
          }
        }}
      />
      <div ref={list} id={listId} role="listbox" aria-label="Models and commands" className="k-scroll min-h-0 overflow-y-auto p-2">
        {rows.map((row, index) => (
          <React.Fragment key={row.id}>
            {row.group !== rows[index - 1]?.group && (
              <p className="px-2 pt-2 pb-1 text-k-small text-k-muted" role="presentation">
                {row.group}
              </p>
            )}
            <div
              id={`${listId}-${index}`}
              data-at={index}
              role="option"
              aria-selected={index === chosen}
              className="k-row"
              onMouseMove={() => index !== chosen && setChosen(index)}
              onClick={() => choose(row)}
            >
              <span className={`max-w-[55%] shrink-0 truncate ${row.isCurrent ? "font-semibold" : ""}`}>
                {row.title}
              </span>
              <span className="min-w-0 flex-1 truncate text-k-muted">{row.about}</span>
              {row.isCurrent ? <Badge tone="slate">in use</Badge> : row.badge}
            </div>
          </React.Fragment>
        ))}
        {rows.length === 0 && (
          <p className="px-2 py-3 text-k-muted">
            Nothing found. To use a model that is not on the list, type its provider and name, such as
            openrouter/some-model.
          </p>
        )}
      </div>
    </Dialog>
  );
}
