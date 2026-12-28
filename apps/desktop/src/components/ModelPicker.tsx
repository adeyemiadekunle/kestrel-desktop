import { formatTokenCount } from "@kestrel-code/ui/core";
import { Button } from "@kestrel-code/ui/react";
import { Check, Search, Settings } from "lucide-react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { modelName } from "../lib/names";
import { modelsToChoose, providerName } from "../lib/providers";
import type { ModelCatalogItem } from "../types";

export interface ModelPickerProps {
  models: ModelCatalogItem[];
  /** Those that only the providers know, by provider. There can be hundreds. */
  others: Record<string, ModelCatalogItem[]>;
  activeModel: string;
  onSelect: (model: string) => void;
  onConnect: () => void;
  onClose: () => void;
}

/** The models of the providers that are connected, above the button that opens it. */
export function ModelPicker(props: ModelPickerProps) {
  const { models, others, activeModel, onSelect, onConnect, onClose } = props;
  const [query, setQuery] = useState("");
  const [moved, setMoved] = useState<number | null>(null);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => modelsToChoose(models, others, query), [models, others, query]);
  // It starts at the one in use, or at the best match.
  const current = rows.findIndex((model) => model.spec === activeModel);
  const chosen = Math.min(moved ?? (query ? 0 : Math.max(current, 0)), rows.length - 1);

  useEffect(() => {
    list.current?.querySelector(`[data-at="${chosen}"]`)?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const choose = (model: ModelCatalogItem | undefined) => {
    if (!model) return;
    onClose();
    if (model.spec !== activeModel) onSelect(model.choice);
  };
  return (
    <div className="k-popover right-0 bottom-full mb-2 flex max-h-[min(420px,50vh)] w-[300px] flex-col p-0!">
      <div className="relative flex shrink-0 items-center border-b border-k-border">
        <Search
          size={13}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 text-k-subtle"
        />
        <input
          autoFocus
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-activedescendant={rows.length > 0 ? `${listId}-${chosen}` : undefined}
          aria-label="Find a model"
          placeholder="Find a model"
          spellCheck={false}
          className="w-full bg-transparent py-[9px] pr-[12px] pl-[32px] text-k-ui outline-none placeholder:text-k-subtle"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setMoved(null);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (by && rows.length > 0) {
              e.preventDefault();
              setMoved((chosen + by + rows.length) % rows.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(rows[chosen]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />
      </div>
      {rows.length > 0 ? (
        <>
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label="Models"
            className="k-scroll min-h-0 overflow-y-auto p-[4px]"
          >
            {rows.map((model, index) => (
              <React.Fragment key={model.choice}>
                {model.provider !== rows[index - 1]?.provider && (
                  <p
                    className="px-[9px] pt-2.5 pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase"
                    role="presentation"
                  >
                    {providerName(model.provider)}
                  </p>
                )}
                <div
                  id={`${listId}-${index}`}
                  data-at={index}
                  role="option"
                  aria-selected={index === chosen}
                  className="k-row"
                  title={model.spec}
                  onMouseMove={() => index !== chosen && setMoved(index)}
                  onClick={() => choose(model)}
                >
                  <span className="min-w-0 flex-1 truncate">{modelName(model.spec)}</span>
                  {model.spec === activeModel && <Check size={14} className="text-k-accent" aria-label="In use" />}
                  <span className="w-9 shrink-0 text-right text-k-small text-k-muted tabular-nums">
                    {model.contextWindow > 0 && formatTokenCount(model.contextWindow)}
                  </span>
                </div>
              </React.Fragment>
            ))}
          </div>
          <div className="shrink-0 border-t border-k-border p-[4px]">
            <button
              type="button"
              className="k-row text-k-small text-k-muted"
              onClick={() => {
                onClose();
                onConnect();
              }}
            >
              <Settings size={13} className="shrink-0 text-k-subtle" />
              Manage providers &amp; custom models
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-start gap-2 p-[12px]">
          <p className="text-k-muted">{query ? "Nothing found." : "No provider is connected."}</p>
          <Button
            size="sm"
            onClick={() => {
              onClose();
              onConnect();
            }}
          >
            Connect a provider
          </Button>
        </div>
      )}
    </div>
  );
}
