import { Button, Dialog, Select } from "@kestrel-code/ui/react";
import React, { useState } from "react";
import { errorText, providerName } from "../lib/names";
import type { ProviderAuthStatus } from "../types";

export interface KeysDialogProps {
  providers: ProviderAuthStatus[];
  /** The company to add a key for, if the user came for that. */
  wanted: string | null;
  onClose: () => void;
  /** Returns where it was saved. */
  onSave: (provider: string, key: string, baseUrl: string | null) => Promise<string>;
  onRemove: (provider: string) => Promise<void>;
}

export function KeysDialog({ providers, wanted, onClose, onSave, onRemove }: KeysDialogProps) {
  const [provider, setProvider] = useState(wanted ?? providers[0]?.provider ?? "anthropic");
  const [key, setKey] = useState("");
  const [address, setAddress] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isBad: boolean } | null>(null);
  const needsAddress = providers.some((p) => p.provider === provider && !p.defaultBaseUrl);

  const work = async (act: () => Promise<string>) => {
    setIsBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await act(), isBad: false });
    } catch (error) {
      setMessage({ text: errorText(error), isBad: true });
    } finally {
      setIsBusy(false);
      setAsked(null);
    }
  };
  const save = () =>
    work(async () => {
      const place = await onSave(provider, key.trim(), needsAddress ? address.trim() : null);
      setKey("");
      return `The key for ${providerName(provider)} is in ${place}.`;
    });
  const remove = (id: string) =>
    work(async () => {
      await onRemove(id);
      return `The key for ${providerName(id)} is removed.`;
    });

  return (
    <Dialog title="API keys" onClose={onClose}>
      <div className="k-dialog-body k-scroll flex flex-col gap-5">
        <p className="text-k-muted">
          A key lets Kestrel use the models of a company, which bills you for them. Keys stay in the
          credential store of this computer, and Kestrel in the terminal uses the same ones.
        </p>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex gap-2">
            <Select
              label="Company"
              size="md"
              variant="secondary"
              className="w-52 shrink-0 [&>select]:w-full"
              value={provider}
              options={providers.map((p) => ({ value: p.provider, label: providerName(p.provider) }))}
              onChange={setProvider}
            />
            <input
              data-autofocus
              type="password"
              autoComplete="off"
              spellCheck={false}
              className="k-field"
              aria-label={`API key for ${providerName(provider)}`}
              placeholder="Paste the key here"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <Button
              type="submit"
              variant="primary"
              disabled={isBusy || !key.trim() || (needsAddress && !address.trim())}
            >
              Save key
            </Button>
          </div>
          {needsAddress && (
            <label className="k-label">
              Address of its server
              <input
                className="k-field"
                type="url"
                placeholder="https://"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
          )}
          <div role="status">
            {message && (
              <p className={message.isBad ? "text-k-bad" : "text-k-good"}>{message.text}</p>
            )}
          </div>
        </form>
        <ul className="flex flex-col">
          {providers
            .filter((p) => p.hasCredentials)
            .map((p) => (
              <li
                key={p.provider}
                className="flex min-h-11 items-center gap-3 border-t border-k-border py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p>{providerName(p.provider)}</p>
                  <p className="text-k-small text-k-muted">
                    {p.savedLocation ? `In ${p.savedLocation}` : "From an environment variable"}
                  </p>
                </div>
                {p.savedLocation &&
                  (asked === p.provider ? (
                    <>
                      <Button
                        variant="danger"
                        size="sm"
                        autoFocus
                        disabled={isBusy}
                        onClick={() => void remove(p.provider)}
                      >
                        Remove for good
                      </Button>
                      <Button size="sm" onClick={() => setAsked(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setAsked(p.provider)}>
                      Remove
                    </Button>
                  ))}
              </li>
            ))}
        </ul>
      </div>
    </Dialog>
  );
}
