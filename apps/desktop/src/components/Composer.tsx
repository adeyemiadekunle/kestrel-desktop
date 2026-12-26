import { Badge, Button, CloseIcon, IconButton, Select } from "@kestrel-code/ui/react";
import { ArrowUp, ImagePlus, ListPlus, Square, SquareTerminal } from "lucide-react";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Draft, SessionView } from "../lib/desk";
import { readImages } from "../lib/images";
import { contextLeft, MOD, MODES, modelName } from "../lib/names";
import { complete, rank, typingAt } from "../lib/suggest";
import type { CommandSummary, PermissionMode } from "../types";

export interface ComposerProps {
  view: SessionView;
  draft: Draft;
  commands: CommandSummary[];
  /** Whether the model is known not to take images. */
  cannotSee: boolean;
  onDraft: (draft: Draft) => void;
  onLookupFiles: (query: string) => Promise<string[]>;
  /** With `steer`, a running turn gets it at its next step. Otherwise it waits for the turn's end. */
  onSend: (steer: boolean) => void;
  onUnqueue: (messageId: number) => void;
  onStop: () => void;
  onModeChange: (mode: PermissionMode) => void;
  onThinkingChange: (level: string | null) => void;
  onChooseModel: () => void;
  onShowContext: () => void;
  /** How many commands run in the background. */
  runningTasks: number;
  onShowTasks: () => void;
  onProblem: (text: string) => void;
}

interface Suggestion {
  value: string;
  about?: string;
}

export function Composer(props: ComposerProps) {
  const { view, draft, commands, cannotSee, onDraft, onLookupFiles, onSend, onStop } = props;
  const { snapshot } = view;
  const { running, stopping, needsModel } = snapshot;
  const input = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [found, setFound] = useState<string[]>([]);
  const [chosen, setChosen] = useState(0);
  const [closed, setClosed] = useState<string | null>(null);
  const [isOver, setIsOver] = useState(false);

  const typing = useMemo(() => typingAt(draft.text, caret), [draft.text, caret]);
  const fileQuery = typing?.kind === "file" ? typing.query : null;
  useEffect(() => {
    setFound([]);
    if (fileQuery === null) return;
    let isLate = false;
    const timer = window.setTimeout(() => {
      onLookupFiles(fileQuery).then(
        (list) => !isLate && setFound(list),
        () => {},
      );
    }, 80);
    return () => {
      isLate = true;
      window.clearTimeout(timer);
    };
  }, [fileQuery, onLookupFiles]);

  const suggestions = useMemo((): Suggestion[] => {
    if (typing?.kind === "command") {
      return rank(commands, typing.query, (c) => [c.name, c.description])
        .slice(0, 8)
        .map((c) => ({ value: c.name, about: c.description }));
    }
    return typing ? found.slice(0, 8).map((value) => ({ value })) : [];
  }, [typing, commands, found]);
  const typed = typing && draft.text.slice(typing.start, typing.end);
  const isOpen = suggestions.length > 0 && closed !== typed;
  useEffect(() => setChosen(0), [typed]);

  // As high as its text, up to a limit in the styles.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [draft.text]);
  useEffect(() => input.current?.focus(), [snapshot.sessionId]);

  const accept = (suggestion: Suggestion) => {
    if (!typing) return;
    const [text, at] = complete(draft.text, typing, suggestion.value);
    onDraft({ ...draft, text });
    setCaret(at);
    // Once the new text is in the field.
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(at, at);
    });
  };
  const attach = async (list: Iterable<File>) => {
    const { images, problems } = await readImages([...list]);
    for (const problem of problems) props.onProblem(problem);
    if (images.length > 0) onDraft({ ...draft, images: [...draft.images, ...images] });
  };
  const canSend = !needsModel && (draft.text.trim() !== "" || draft.images.length > 0);
  const send = (steer: boolean) => {
    if (canSend) onSend(steer);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also ends a word in Japanese or Chinese. Safari says so with the code 229 only.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (isOpen) {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by) {
        e.preventDefault();
        setChosen((chosen + by + suggestions.length) % suggestions.length);
        return;
      }
      // What is complete already is sent, not completed.
      const isWhole = typed?.slice(1) === suggestions[chosen].value;
      if ((e.key === "Enter" && !e.shiftKey && !isWhole) || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        accept(suggestions[chosen]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setClosed(typed);
        return;
      }
    }
    if (e.key === "Escape" && running) {
      e.preventDefault();
      onStop();
    } else if (e.key === "Tab" && !e.shiftKey && running && canSend) {
      e.preventDefault();
      send(false);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(true);
    }
  };

  const model = snapshot.nextModel ?? snapshot.model;
  const left = contextLeft(snapshot);
  return (
    <div className="shrink-0 px-8 pb-3">
      <div className="relative mx-auto max-w-[760px]">
        {snapshot.queue.length > 0 && (
          <ul aria-label="Messages for after this turn" className="mb-2 flex flex-col gap-1">
            {snapshot.queue.map((message) => (
              <li key={message.id} className="flex items-center gap-2 pl-4 text-k-ui text-k-muted">
                <ListPlus size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  Next: {message.text || (message.imageCount === 1 ? "an image" : "images")}
                </span>
                <IconButton label="Do not send this" onClick={() => props.onUnqueue(message.id)}>
                  <CloseIcon />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        {isOpen && (
          <div
            id={listId}
            role="listbox"
            aria-label={typing?.kind === "command" ? "Commands" : "Files"}
            className="k-popover inset-x-0 bottom-full mb-2"
          >
            {suggestions.map((suggestion, index) => (
              <div
                key={suggestion.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === chosen}
                className="k-row"
                // The field keeps the focus.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => accept(suggestion)}
              >
                <span className="shrink-0 max-w-full truncate">
                  {typing?.kind === "command" && "/"}
                  {suggestion.value}
                </span>
                <span className="truncate text-k-muted">{suggestion.about}</span>
              </div>
            ))}
          </div>
        )}
        <div
          className={`k-card flex flex-col rounded-k-lg! focus-within:border-k-slate ${isOver ? "border-k-slate! bg-k-slate-soft!" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsOver(true);
          }}
          onDragLeave={() => setIsOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsOver(false);
            void attach(e.dataTransfer.files);
          }}
        >
          {draft.images.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
              {draft.images.map((image, index) => (
                <div key={index} className="relative">
                  <img
                    src={`data:${image.mediaType};base64,${image.dataBase64}`}
                    alt={`Attached image ${index + 1}`}
                    className="h-14 rounded-k-sm"
                  />
                  <IconButton
                    label={`Remove image ${index + 1}`}
                    variant="secondary"
                    className="absolute -top-2 -right-2 h-5! min-h-0! w-5! rounded-full!"
                    onClick={() =>
                      onDraft({ ...draft, images: draft.images.filter((_, at) => at !== index) })
                    }
                  >
                    <CloseIcon />
                  </IconButton>
                </div>
              ))}
              {cannotSee && <Badge tone="warn">{modelName(model)} cannot see images</Badge>}
            </div>
          )}
          <textarea
            ref={input}
            rows={2}
            value={draft.text}
            aria-label="Message to Kestrel"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={isOpen ? `${listId}-${chosen}` : undefined}
            placeholder={
              running
                ? "Add something for Kestrel’s next step"
                : "Describe a task. Type / for commands, @ for files"
            }
            className="k-scroll max-h-[38vh] w-full resize-none bg-transparent px-4 pt-3 pb-1 text-k-read leading-[1.55] outline-none placeholder:text-k-subtle"
            onChange={(e) => {
              setCaret(e.target.selectionStart);
              setClosed(null);
              onDraft({ ...draft, text: e.target.value });
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              if (e.clipboardData.files.length === 0) return;
              e.preventDefault();
              void attach(e.clipboardData.files);
            }}
          />
          <div className="flex items-center gap-1 px-2 pb-2">
            <input
              ref={files}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              hidden
              onChange={(e) => {
                void attach(e.target.files ?? []);
                // So that the same file can be chosen again.
                e.target.value = "";
              }}
            />
            <IconButton label="Add images" onClick={() => files.current?.click()}>
              <ImagePlus size={15} />
            </IconButton>
            <Button
              variant={needsModel ? "primary" : "ghost"}
              size="sm"
              className="min-w-0 shrink!"
              title={
                snapshot.nextModel
                  ? `${snapshot.nextModel}, once this turn is over`
                  : `Model: ${model}. Change it with ${MOD}K`
              }
              onClick={props.onChooseModel}
            >
              <span className="truncate">{needsModel ? "Choose a model" : modelName(model)}</span>
            </Button>
            {snapshot.thinkingLevels.length > 0 && (
              <Select
                label="How much the model thinks"
                value={snapshot.thinkingLevel ?? ""}
                options={[
                  { value: "", label: "Usual effort" },
                  ...snapshot.thinkingLevels.map((level) => ({
                    value: level,
                    label: `${level[0].toUpperCase()}${level.slice(1)} effort`,
                  })),
                ]}
                onChange={(level) => props.onThinkingChange(level || null)}
              />
            )}
            <Select
              label="What Kestrel may do without asking"
              className="min-w-16"
              value={snapshot.permissionMode}
              options={MODES}
              onChange={(mode) => props.onModeChange(mode as PermissionMode)}
            />
            <div className="flex-1" />
            {running && canSend && (
              <span className="text-k-small text-k-muted">Enter to add, Tab to queue</span>
            )}
            {/* One place for both, as only one of them makes sense at a time. */}
            {running ? (
              <IconButton
                label="Stop (Esc)"
                variant="primary"
                disabled={stopping}
                onClick={onStop}
              >
                <Square size={12} fill="currentColor" />
              </IconButton>
            ) : (
              <IconButton
                label="Send (Enter)"
                variant="primary"
                disabled={!canSend}
                onClick={() => send(true)}
              >
                <ArrowUp size={16} strokeWidth={2.5} />
              </IconButton>
            )}
          </div>
        </div>
        <div className="flex justify-end pt-1">
          {props.runningTasks > 0 && (
            <Button variant="ghost" size="sm" className="mr-auto" onClick={props.onShowTasks}>
              <SquareTerminal size={13} />
              {props.runningTasks} in the background
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={props.onShowContext}>
            {left}% of the context left
          </Button>
        </div>
      </div>
    </div>
  );
}
