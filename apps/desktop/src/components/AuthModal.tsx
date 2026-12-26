import { Badge, Button } from "@kestrel-code/ui/react";
import { X } from "lucide-react";
import React, { useState } from "react";
import type { ProviderAuthStatus } from "../types";

export interface AuthModalProps {
  open: boolean;
  providers: ProviderAuthStatus[];
  onClose: () => void;
  onSaveKey: (provider: string, apiKey: string) => Promise<void>;
  onRemoveKey: (provider: string) => Promise<void>;
}

export function AuthModal({
  open,
  providers,
  onClose,
  onSaveKey,
  onRemoveKey,
}: AuthModalProps) {
  const [selected, setSelected] = useState(providers[0]?.provider ?? "anthropic");
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      await onSaveKey(selected, apiKey.trim());
      setApiKey("");
      setMessage(`Saved key for ${selected} in your system credential store.`);
    } catch (err) {
      setMessage(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55">
      <div className="k-card shadow-k-lg w-full max-w-lg p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Provider API Keys</h2>
            <p className="text-xs text-k-muted">
              Stored securely in your OS Keychain via Kestrel&apos;s credential store (shared with
              the CLI).
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <form onSubmit={handleSave} className="flex flex-col gap-2.5">
          <div className="flex gap-2">
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="k-btn k-btn-secondary k-btn-md"
            >
              {providers.map((p) => (
                <option key={p.provider} value={p.provider}>
                  {p.provider}
                </option>
              ))}
            </select>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste API key…"
              className="k-input flex-1 px-3 py-1.5 rounded-k-sm text-xs bg-k-surface-subtle border border-k-border text-k-text placeholder:text-k-subtle"
            />
            <Button type="submit" variant="primary" size="md" disabled={busy || !apiKey.trim()}>
              Save
            </Button>
          </div>
          {message && <div className="text-xs text-k-muted">{message}</div>}
        </form>

        <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto k-scroll">
          {providers.map((p) => (
            <div
              key={p.provider}
              className="flex items-center justify-between px-2.5 py-2 rounded-k-sm bg-k-surface-subtle"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold">{p.provider}</span>
                <Badge tone={p.hasCredentials ? "good" : "neutral"}>
                  {p.hasCredentials ? (p.savedLocation ?? "env") : "not set"}
                </Badge>
              </div>
              {p.savedLocation && (
                <Button variant="ghost" size="sm" onClick={() => void onRemoveKey(p.provider)}>
                  Remove
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
