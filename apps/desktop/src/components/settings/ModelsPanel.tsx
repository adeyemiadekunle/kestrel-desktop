import { Badge, Button, Segmented } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { errorText, modelName } from "../../lib/names";
import { systemOf } from "../../lib/places";
import { CHATGPT, choicesOf, providerDefaultModel, providerOf } from "../../lib/providers";
import { api } from "../../lib/tauri";
import type { ModelCatalogItem, ProviderAuthStatus, SavedAccess } from "../../types";
import { AddForm, Group, type PanelProps, Row, Rows, TextField } from "./parts";

export interface ModelsPanelProps {
  providers: ProviderAuthStatus[];
  models: ModelCatalogItem[];
  /** A folder in the system that has the keys. */
  keysAt: string | null;
  /** Reads providers and models again; receives the provider just connected if any. */
  onConnected: () => Promise<void>;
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
      {panel && (
        <Group>
          <TextField
            {...panel}
            name="default_model"
            label="Model for new sessions"
            about="You can change it in each session."
            usual="Not chosen"
            suggestions={specs}
          />
        </Group>
      )}
      <Group title="Providers">
        <ul className="flex flex-col">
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
      </Group>
      {panel && (
        <>
          <Group title={own.length > 0 ? "Your own models" : undefined}>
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
              label="Add your own model"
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
  onConnected: () => Promise<void>;
}

function Provider(props: ProviderProps) {
  const { provider, isOpen, onToggle } = props;
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li className="setting py-1">
      <button type="button" className="k-row -mx-[10px] w-[calc(100%+20px)]!" aria-expanded={isOpen} onClick={onToggle}>
        <span className="flex-1">{providerOf(provider.provider).name}</span>
        {provider.keyProblem ? (
          <Badge tone="warn">Key not readable</Badge>
        ) : (
          provider.hasCredentials && <Badge tone="good">Connected</Badge>
        )}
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

const capital = (text: string) => text.replace(/^your/, "Your");

/** A key or a sign-in that Kestrel saved. */
function Saved(props: {
  access: SavedAccess;
  isBusy: boolean;
  onRemove: () => Promise<void>;
}) {
  const { access, isBusy, onRemove } = props;
  const [asksRemoval, setAsksRemoval] = useState(false);
  const isChatGpt = access.name === CHATGPT;
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-k-muted">{capital(access.location)}</span>
      {asksRemoval ? (
        <>
          <Button
            variant="danger"
            size="sm"
            autoFocus
            disabled={isBusy}
            onClick={() => void onRemove().then(() => setAsksRemoval(false))}
          >
            {isChatGpt ? "Sign out" : "Remove key"}
          </Button>
          <Button size="sm" onClick={() => setAsksRemoval(false)}>
            Keep
          </Button>
        </>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => setAsksRemoval(true)}>
          {isChatGpt ? "Sign out" : "Remove key"}
        </Button>
      )}
    </div>
  );
}

/** How the user gets access to a provider, or what they have now. */
function Access({ provider, keysAt, defaultModel, onConnected }: ProviderProps) {
  const { provider: id, saved, keyProblem, place, hasCredentials } = provider;
  const [picked, setPicked] = useState<string | null>(null);
  const { otherSource, hasChoice, chosen, used, shown, canAddKey, canSignIn } = choicesOf(provider, picked);
  const { name, page, place: placeWords, command } = providerOf(id);
  const [key, setKey] = useState("");
  const [where, setWhere] = useState(place?.value ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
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
      await onConnected();
      setPicked(null);
    } catch (error) {
      if (mine === latest.current) setProblem(errorText(error));
    } finally {
      if (mine === latest.current) setBusy(null);
    }
  };
  const saveKey = (check: boolean) => work("key", () => api.authSave(id, key.trim(), check, keysAt));

  // It waits for the browser for some minutes, also while the user looks at the other choice.
  const [isSigningIn, setIsSigningIn] = useState(false);
  const signIn = () => {
    setIsSigningIn(true);
    void work("sign-in", () =>
      api.providerSignIn(id, keysAt).finally(() => setIsSigningIn(false)),
    );
  };
  const use = async (which: string) => {
    try {
      await api.authUse(which, keysAt);
    } catch (error) {
      // What is in use is shown again.
      setPicked(null);
      throw error;
    }
  };
  /** Uses what is there already, and else starts to set it up. */
  const pick = (next: string) => {
    latest.current++;
    setBusy(null);
    setProblem(null);
    setPicked(next);
    if (saved.some((one) => one.name === next)) {
      if (next !== used) void work("switch", () => use(next));
      else setPicked(null);
    } else if (next === CHATGPT && !isSigningIn) signIn();
  };
  const savePlace = () => {
    const typed = where.trim();
    if (typed && typed !== place?.value) void work("place", () => api.setProviderPlace(id, typed, keysAt));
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
      {otherSource && <p className="text-k-muted">{capital(otherSource)}</p>}
      {hasChoice && (
        <div className="flex items-center gap-3">
          <span className="text-k-muted">Use OpenAI with</span>
          <Segmented
            label="Use OpenAI with"
            value={chosen ?? ""}
            options={[
              { value: CHATGPT, label: "ChatGPT" },
              { value: id, label: "API key" },
            ]}
            onChange={pick}
          />
        </div>
      )}
      {shown.map((one) => (
        <Saved
          key={one.name}
          access={one}
          isBusy={busy !== null}
          onRemove={() => work("removal", () => api.authRemove(one.name, keysAt))}
        />
      ))}
      {keyProblem && (!hasChoice || chosen === used) && (
        <p className="k-notice k-notice-bad can-select">
          Kestrel {keyProblem}. Your next message to one of these models tries again. You can also
          remove the key and save it again.
        </p>
      )}
      {knowsPlace && (canAddKey || canSignIn) && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey(true);
          }}
        >
          {canAddKey && (
            <>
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
            </>
          )}
          {canSignIn && (
            <Button
              disabled={busy !== null || isSigningIn}
              onClick={signIn}
            >
              {isSigningIn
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
      {(hasChoice ? canAddKey : !hasCredentials) && (page || (command && knowsPlace)) && (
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
