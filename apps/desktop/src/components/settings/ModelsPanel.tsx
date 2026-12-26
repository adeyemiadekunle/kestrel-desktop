import { formatTokenCount } from "@kestrel-code/ui/core";
import { Badge, Button } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { errorText, modelName } from "../../lib/names";
import { modelsOf, providerOf } from "../../lib/providers";
import { api } from "../../lib/tauri";
import type { ModelCatalogItem, ProviderAuthStatus } from "../../types";
import { AddForm, Group, ListField, type PanelProps, Row, Rows, TextField } from "./parts";

export interface ModelsPanelProps {
  providers: ProviderAuthStatus[];
  models: ModelCatalogItem[];
  /** The provider to connect, if the user came for that. */
  wanted: string | null;
  /** Reads providers and models again. */
  onConnected: () => Promise<void>;
  /** Missing while no project is open, as settings depend on it. */
  panel: PanelProps | null;
}

export function ModelsPanel({ providers, models, wanted, onConnected, panel }: ModelsPanelProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(wanted);
  const [live, setLive] = useState<Record<string, ModelCatalogItem[]>>({});
  const chosen = String(panel?.view.values.default_model.own ?? "");
  const own = panel?.view.models ?? [];
  const specs = models.map((model) => model.choice);

  const shown = providers
    .map((provider) => ({
      provider,
      models: modelsOf(provider.provider, models, live[provider.provider] ?? [], query),
    }))
    .filter(({ models }) => models.length > 0 || !query);
  return (
    <>
      <input
        className="k-field mb-2"
        type="search"
        aria-label="Find a model"
        placeholder="Find a model"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="mb-8 flex flex-col">
        {shown.map(({ provider, models }) => (
          <Provider
            key={provider.provider}
            provider={provider}
            models={models}
            isOpen={query.trim() !== "" || open === provider.provider}
            isWanted={wanted === provider.provider}
            chosen={panel && chosen}
            onToggle={() => setOpen(open === provider.provider ? null : provider.provider)}
            onChoose={(model) =>
              void panel?.change({ type: "set", name: "default_model", value: model.choice })
            }
            onLive={(list) => setLive((all) => ({ ...all, [provider.provider]: list }))}
            onConnected={onConnected}
          />
        ))}
        {shown.length === 0 && <li className="py-2 text-k-muted">Nothing found.</li>}
      </ul>
      {panel && (
        <>
          <Group title="Custom models">
            <Rows>
              {own.map((model) => (
                <Row
                  key={model.alias}
                  title={model.alias}
                  about={[model.spec, model.address].filter(Boolean).join(" at ")}
                  badge={model.alias === chosen && <Badge tone="slate">default</Badge>}
                  actions={
                    model.alias !== chosen && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void panel.change({
                            type: "set",
                            name: "default_model",
                            value: model.alias,
                          })
                        }
                      >
                        Make default
                      </Button>
                    )
                  }
                  onRemove={
                    model.isOwn
                      ? () => panel.change({ type: "removeModel", alias: model.alias })
                      : undefined
                  }
                />
              ))}
            </Rows>
            <AddForm
              label="Add model"
              isBusy={panel.isBusy}
              fields={[
                { name: "alias", label: "Name", example: "my-model" },
                { name: "spec", label: "Provider and model", example: "compatible/some-model" },
                { name: "address", label: "Address", example: "https://", isOptional: true },
                { name: "key", label: "API key", example: "", isOptional: true, isSecret: true },
              ]}
              onAdd={async ({ alias, spec, address, key }) => {
                const done = await panel.change({
                  type: "addModel",
                  alias,
                  spec,
                  address: address || null,
                  key: key || null,
                });
                if (done) await onConnected();
                return done;
              }}
            />
          </Group>
          <Group title="Other roles">
            <TextField {...panel} name="router.planner_model" label="Planning" usual="Off" suggestions={specs} />
            <TextField {...panel} name="router.fast_model" label="Small tasks" usual="Same model" suggestions={specs} />
            <ListField {...panel} name="router.fallback_models" label="Fallbacks" example="gemini/some-model" />
          </Group>
        </>
      )}
    </>
  );
}

interface ProviderProps {
  provider: ProviderAuthStatus;
  models: ModelCatalogItem[];
  isOpen: boolean;
  isWanted: boolean;
  /** The default model, or null if none can be chosen now. */
  chosen: string | null;
  onToggle: () => void;
  onChoose: (model: ModelCatalogItem) => void;
  onLive: (models: ModelCatalogItem[]) => void;
  onConnected: () => Promise<void>;
}

function Provider(props: ProviderProps) {
  const { provider, models, isOpen, chosen, onLive } = props;
  const { provider: id, hasCredentials } = provider;
  const [problem, setProblem] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);
  const { name } = providerOf(id);

  // Only what the user opens, as each one is asked with the key of the user.
  const isAsked = isOpen && hasCredentials;
  const from = provider.source;
  useEffect(() => {
    if (!isAsked) return;
    let isLate = false;
    setIsReading(true);
    setProblem(null);
    api
      .providerModels(id)
      .then((list) => !isLate && onLive(list))
      .catch((error) => !isLate && setProblem(errorText(error)))
      .finally(() => !isLate && setIsReading(false));
    return () => {
      isLate = true;
    };
    // `onLive` is new each time, and does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isAsked, from]);

  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li className="border-b border-k-border py-1">
      <button type="button" className="k-row min-h-9!" aria-expanded={isOpen} onClick={props.onToggle}>
        <Chevron size={14} className="shrink-0 text-k-muted" />
        <span className="flex-1">{name}</span>
        {hasCredentials && <Badge tone="good">connected</Badge>}
      </button>
      {isOpen && (
        <div className="flex flex-col gap-3 pt-1 pb-3 pl-8">
          <Access {...props} />
          {problem && <p className="can-select text-k-small text-k-bad wrap-anywhere">{problem}</p>}
          <ul className="k-scroll flex max-h-72 flex-col overflow-y-auto" aria-label={`Models of ${name}`}>
            {models.map((model) => (
              <li key={model.choice}>
                <label className="flex min-h-7 items-center gap-2 pr-2" title={model.notes}>
                  {hasCredentials && chosen !== null && (
                    <input
                      type="radio"
                      name="default-model"
                      checked={model.choice === chosen}
                      onChange={() => props.onChoose(model)}
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">{modelName(model.spec)}</span>
                  <span className="text-k-small text-k-muted">
                    {formatTokenCount(model.contextWindow)}
                  </span>
                </label>
              </li>
            ))}
            {isReading && <li className="text-k-small text-k-muted" role="status">Loading</li>}
          </ul>
        </div>
      )}
    </li>
  );
}

/** How the user gets access to a provider, or what they have now. */
function Access({ provider, isWanted, onConnected }: ProviderProps) {
  const { provider: id, source, isSaved, place, hasCredentials } = provider;
  const { name, page, place: placeWords, command } = providerOf(id);
  const [key, setKey] = useState("");
  const [where, setWhere] = useState(place?.value ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asksRemoval, setAsksRemoval] = useState(false);
  useEffect(() => setWhere(place?.value ?? ""), [place?.value]);

  // A sign-in in the browser can be given up for a key. What comes of it then does not matter.
  const latest = useRef(0);
  const work = async (what: string, act: () => Promise<void>) => {
    const mine = ++latest.current;
    setBusy(what);
    setProblem(null);
    try {
      await act();
      setKey("");
      setAsksRemoval(false);
      await onConnected();
    } catch (error) {
      if (mine === latest.current) setProblem(errorText(error));
    } finally {
      if (mine === latest.current) setBusy(null);
    }
  };
  const saveKey = (check: boolean) => work("key", () => api.authSave(id, key.trim(), check));
  const savePlace = () => {
    const typed = where.trim();
    if (typed && typed !== place?.value) void work("place", () => api.setProviderPlace(id, typed));
  };
  const takesKey = id !== "ollama";
  const knowsPlace = !place || !takesKey || place.value !== null;
  return (
    <div className="flex flex-col gap-2">
      {place && placeWords && (
        <label className="flex items-center gap-3">
          <span className="w-20 shrink-0 text-k-muted">{placeWords.label}</span>
          <input
            className="k-field"
            spellCheck={false}
            disabled={place.isFixed || busy !== null}
            title={place.isFixed ? `Set by ${place.variable}` : undefined}
            placeholder={placeWords.example}
            value={where}
            onChange={(e) => setWhere(e.target.value)}
            onBlur={savePlace}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) savePlace();
            }}
          />
        </label>
      )}
      {source && (
        <div className="flex min-h-7 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-k-muted">
            {source.replace(/^your/, "Your")}
          </span>
          {isSaved &&
            (asksRemoval ? (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  autoFocus
                  disabled={busy !== null}
                  onClick={() => void work("removal", () => api.authRemove(id))}
                >
                  Remove key
                </Button>
                <Button size="sm" onClick={() => setAsksRemoval(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setAsksRemoval(true)}>
                Remove
              </Button>
            ))}
        </div>
      )}
      {takesKey && knowsPlace && !isSaved && (!source || command) && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey(true);
          }}
        >
          <input
            data-autofocus={isWanted ? true : undefined}
            type="password"
            autoComplete="off"
            spellCheck={false}
            className="k-field"
            aria-label={`API key for ${name}`}
            placeholder="API key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={busy === "key" || !key.trim()}>
            {busy === "key" ? "Checking" : "Save"}
          </Button>
          {id === "openrouter" && (
            <Button
              disabled={busy !== null}
              onClick={() => void work("sign-in", () => api.providerSignIn(id))}
            >
              {busy === "sign-in" ? "Waiting for your browser" : "Sign in"}
            </Button>
          )}
        </form>
      )}
      {problem && (
        <div role="alert" className="k-notice k-notice-bad">
          <p className="can-select">{problem}</p>
          {/could not be checked/.test(problem) && key.trim() && (
            <Button size="sm" onClick={() => void saveKey(false)}>
              Save anyway
            </Button>
          )}
        </div>
      )}
      {!hasCredentials && (page || (command && knowsPlace)) && (
        <p className="text-k-small">
          {page ? (
            <a className="k-link" href={page}>
              {id === "ollama" ? "Get Ollama" : "Get a key"}
            </a>
          ) : (
            <span className="text-k-muted">
              Or sign in with <code className="can-select">{command}</code>
            </span>
          )}
        </p>
      )}
    </div>
  );
}
