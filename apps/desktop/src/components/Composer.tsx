import { Badge, Button } from "@kestrel-code/ui/react";
import { Command, ImagePlus, Send, Square, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import type { CommandSummary, PromptImageInput, SessionSnapshot } from "../types";

export interface ComposerProps {
  session: SessionSnapshot | null;
  commands: CommandSummary[];
  onLookupFiles: (query: string) => Promise<string[]>;
  onSend: (prompt: string, images: PromptImageInput[]) => void;
  onSteer: (message: string) => void;
  onQueue: (message: string, images: PromptImageInput[]) => void;
  onStop: () => void;
  onModeChange: (mode: string) => void;
  onThinkingChange: (level: string | null) => void;
  onOpenPalette: () => void;
}

export function Composer({
  session,
  commands,
  onLookupFiles,
  onSend,
  onSteer,
  onQueue,
  onStop,
  onModeChange,
  onThinkingChange,
  onOpenPalette,
}: ComposerProps) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<PromptImageInput[]>([]);
  const [fileSuggestions, setFileSuggestions] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const running = Boolean(session?.running);

  const slashQuery =
    text.startsWith("/") && !text.includes(" ") ? text.slice(1).toLowerCase() : null;
  const atMatch = text.match(/(?:^|\s)@([^\s]*)$/);
  const atQuery = atMatch ? atMatch[1] : null;

  const matchingCommands =
    slashQuery !== null
      ? commands
          .filter(
            (c) =>
              c.name.toLowerCase().includes(slashQuery) ||
              c.description.toLowerCase().includes(slashQuery),
          )
          .slice(0, 6)
      : [];

  useEffect(() => {
    if (atQuery === null || !session) {
      setFileSuggestions([]);
      return;
    }
    let cancelled = false;
    onLookupFiles(atQuery)
      .then((list) => {
        if (!cancelled) setFileSuggestions(list.slice(0, 6));
      })
      .catch(() => {
        if (!cancelled) setFileSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [atQuery, session, onLookupFiles]);

  const attachFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith("image/")) continue;
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const dataBase64 = btoa(bin);
      setImages((prev) => [...prev, { mediaType: file.type, dataBase64, name: file.name }]);
    }
  };

  const submit = (asQueue = false) => {
    const trimmed = text.trim();
    if (!trimmed && images.length === 0) return;
    if (running) {
      if (asQueue) {
        onQueue(trimmed, images);
      } else {
        onSteer(trimmed);
      }
    } else {
      onSend(trimmed, images);
    }
    setText("");
    setImages([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && running) {
      e.preventDefault();
      onStop();
      return;
    }
    if (e.key === "Tab" && running && text.trim()) {
      e.preventDefault();
      submit(true);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(false);
    }
  };

  return (
    <div className="px-6 pb-4 pt-2 border-t border-k-border bg-k-bg">
      <div className="max-w-3xl mx-auto relative">
        {(matchingCommands.length > 0 || fileSuggestions.length > 0) && (
          <div className="k-card shadow-k-md absolute bottom-full left-0 right-0 mb-2 p-1.5 z-20">
            {matchingCommands.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => setText(`/${c.name} `)}
                className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded text-left text-xs hover:bg-k-surface-hover"
              >
                <span className="font-mono font-semibold text-k-accent">/{c.name}</span>
                <span className="truncate flex-1 text-k-muted">{c.description}</span>
                <Badge>{c.source}</Badge>
              </button>
            ))}
            {fileSuggestions.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setText((prev) => prev.replace(/@[^\s]*$/, `@${f} `))}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-xs font-mono hover:bg-k-surface-hover"
              >
                <span className="truncate">{f}</span>
              </button>
            ))}
          </div>
        )}

        <div
          className="k-card p-2.5 flex flex-col gap-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void attachFiles(e.dataTransfer.files);
          }}
        >
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {images.map((img, idx) => (
                <div key={idx} className="relative">
                  <img
                    src={`data:${img.mediaType};base64,${img.dataBase64}`}
                    alt={img.name ?? "image"}
                    className="h-14 rounded border border-k-border"
                  />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full flex items-center justify-center bg-k-ink text-white"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            value={text}
            disabled={!session}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => {
              const files = e.clipboardData?.files;
              if (files && files.length > 0) void attachFiles(files);
            }}
            placeholder={
              !session
                ? "Open a project folder to start chatting…"
                : running
                  ? "Enter to steer next step · Tab to queue · Esc to stop…"
                  : "Ask Kestrel to read, edit, test, or explain… (/ for commands, @ for files)"
            }
            className="w-full resize-none bg-transparent border-0 outline-none text-[13.5px] leading-relaxed text-k-text placeholder:text-k-subtle"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenPalette}
                disabled={!session}
                title="Switch model or run command (⌘K)"
              >
                <Command size={12} />
                <span className="font-mono text-[11.5px] max-w-[180px] truncate">
                  {session?.model ?? "No model"}
                </span>
              </Button>

              <select
                aria-label="Permission mode"
                disabled={!session}
                value={session?.permissionMode ?? "interactive"}
                onChange={(e) => onModeChange(e.target.value)}
                className="k-btn k-btn-secondary k-btn-sm font-mono text-[11.5px]"
              >
                <option value="interactive">interactive</option>
                <option value="workspace-write">workspace-write</option>
                <option value="read-only">read-only</option>
              </select>

              <select
                aria-label="Thinking effort"
                disabled={!session}
                value={session?.thinkingLevel ?? "default"}
                onChange={(e) =>
                  onThinkingChange(e.target.value === "default" ? null : e.target.value)
                }
                className="k-btn k-btn-secondary k-btn-sm text-[11.5px]"
              >
                <option value="default">effort: default</option>
                <option value="off">effort: off</option>
                <option value="low">effort: low</option>
                <option value="medium">effort: medium</option>
                <option value="high">effort: high</option>
              </select>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => void attachFiles(e.target.files)}
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={!session}
                onClick={() => fileInputRef.current?.click()}
                title="Attach image"
              >
                <ImagePlus size={14} />
              </Button>
            </div>

            <div className="flex items-center gap-1.5">
              {session && session.queuedCount > 0 && (
                <Badge tone="accent">{session.queuedCount} queued</Badge>
              )}
              {running && (
                <Button variant="danger" size="sm" onClick={onStop} title="Stop turn (Esc)">
                  <Square size={12} />
                  <span>Stop</span>
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={!session || (!text.trim() && images.length === 0)}
                onClick={() => submit(false)}
              >
                <Send size={12} />
                <span>{running ? "Steer" : "Send"}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
