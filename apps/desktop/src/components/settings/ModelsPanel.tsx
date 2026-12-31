import { Badge, Button } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { errorText, modelName } from "../../lib/names";
import { systemOf } from "../../lib/places";
import { providerDefaultModel, providerOf } from "../../lib/providers";
import { api } from "../../lib/tauri";
import type { ModelCatalogItem, ProviderAuthStatus } from "../../types";
import { AddForm, Group, ListField, type PanelProps, Row, Rows, TextField } from "./parts";

export interface ModelsPanelProps {
  providers: ProviderAuthStatus[];
  models: ModelCatalogItem[];
  /** A folder in the system that has the keys. */
  keysAt: string | null;
  /** Reads providers and models again; receives the provider just connected if any. */
  onConnected: (provider?: string) => Promise<void>;
  /** Missing while no project is open, as settings depend on it. */
  panel: PanelProps | null;
}

export function ModelsPanel({ providers, models, keysAt, onConnected, panel }: ModelsPanelProps) {
  const [open, setOpen] = useState<string | null>(null);
  const chosen = String(panel?.view.values.default_model.own ?? "");
  const own = panel?.view.models ?? [];
  const system = systemOf(keysAt);
  const specs = models.filter((model) => model.hasCredentials).map((model) => model.choice);
  return (
    <>
      {system && (
        <p className="mb-4 text-k-muted">
          These are the keys and sign-ins in {system}. Projects in other systems do not use them.
        </p>
      )}
      <ul className="mb-8 flex flex-col">
        {providers.map((provider) => (
          <Provider
            key={provider.provider}
            provider={provider}
            keysAt={keysAt}
            defaultModel={providerDefaultModel(models, provider.provider)}
            isOpen={open === provider.provider}
            onToggle={() => setOpen(open === provider.provider ? null : provider.provider)}
            onConnected={onConnected}
          />
        ))}
      </ul>
      {panel && (
        <>
          <Group title="Used for">
            <TextField {...panel} name="default_model" label="New sessions" usual="Not chosen" suggestions={specs} />
            <TextField {...panel} name="router.fast_model" label="Small tasks" usual="Same model" suggestions={specs} />
            <ListField {...panel} name="router.fallback_models" label="Fallbacks" example="gemini/some-model" />
          </Group>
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
        </>
      )}
    </>
  );
}

interface ProviderProps {
  provider: ProviderAuthStatus;
  keysAt: string | null;
  defaultModel: ModelCatalogItem | null;
  isOpen: boolean;
  onToggle: () => void;
  onConnected: (provider?: string) => Promise<void>;
}

function Provider(props: ProviderProps) {
  const { provider, defaultModel, isOpen, onToggle } = props;
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li className="setting py-1">
      <button type="button" className="k-row -mx-[8px] min-h-9! w-[calc(100%+16px)]!" aria-expanded={isOpen} onClick={onToggle}>
        <span className="flex-1">{providerOf(provider.provider).name}</span>
        {provider.hasCredentials && defaultModel && (
          <span className="hidden max-w-[200px] truncate text-k-small text-k-muted sm:inline" title={defaultModel.spec}>
            {modelName(defaultModel.spec)}
          </span>
        )}
        {provider.hasCredentials && <Badge tone="good">Connected</Badge>}
        <Chevron size={14} className="shrink-0 text-k-muted" />
      </button>
      {isOpen && (
        <div className="pt-1 pb-3">
          <Access {...props} />
        </div>
      )}
    </li>
  );
}

/** How the user gets access to a provider, or what they have now. */
function Access({ provider, keysAt, defaultModel, onConnected }: ProviderProps) {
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
  const work = async (what: string, act: () => Promise<void>, connectedProvider?: string) => {
    const mine = ++latest.current;
    setBusy(what);
    setProblem(null);
    try {
      await act();
      setKey("");
      setAsksRemoval(false);
      await onConnected(connectedProvider);
    } catch (error) {
      if (mine === latest.current) setProblem(errorText(error));
    } finally {
      if (mine === latest.current) setBusy(null);
    }
  };
  const saveKey = (check: boolean) => work("key", () => api.authSave(id, key.trim(), check, keysAt), id);
  const savePlace = () => {
    const typed = where.trim();
    if (typed && typed !== place?.value) void work("place", () => api.setProviderPlace(id, typed, keysAt), id);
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
                  onClick={() => void work("removal", () => api.authRemove(id, keysAt))}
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
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey(true);
          }}
        >
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            className="k-field min-w-[180px] flex-1"
            aria-label={`API key for ${name}`}
            placeholder="API key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={busy === "key" || !key.trim()}>
            {busy === "key" ? "Checking" : "Save"}
          </Button>
          {(id === "openrouter" || id === "openai") && (
            <Button
              disabled={busy !== null}
              onClick={() => void work("sign-in", () => api.providerSignIn(id, keysAt), id)}
            >
              {busy === "sign-in"
                ? "Waiting for your browser"
                : id === "openai"
                  ? "Sign in with ChatGPT"
                  : "Sign in"}
            </Button>
          )}
        </form>
      )}
      {hasCredentials && defaultModel && (
        <p className="text-k-small text-k-muted">
          <code className="can-select text-k-text">{modelName(defaultModel.spec)}</code>
        </p>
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
