import { Badge, Button, CloseIcon, ContextRing, IconButton, Select } from "@kestrel-code/ui/react";
import {
  ArrowUp,
  AtSign,
  ImagePlus,
  ListPlus,
  type LucideIcon,
  Plus,
  Slash,
  Square,
  SquareTerminal,
} from "lucide-react";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Draft, SessionView } from "../lib/desk";
import { readImages } from "../lib/images";
import { contextLeft, MOD, MODE_DESCRIPTIONS, MODES, modelName } from "../lib/names";
import { type OwnCommand, ownCommand } from "../lib/ownCommands";
import { complete, rank, startTyping, typingAt } from "../lib/suggest";
import { usePopover } from "../lib/usePopover";
import type { CommandSummary, ModelCatalogItem, PermissionMode } from "../types";
import { ContextPopover, type ContextPopoverProps } from "./ContextPopover";
import { ModelPicker } from "./ModelPicker";

export interface ComposerProps {
  view: SessionView;
  draft: Draft;
  commands: CommandSummary[];
  /** True when the session has no messages yet and the composer is centered in the canvas. */
  isNew?: boolean;
  /** Whether the model is known not to take images. */
  cannotSee: boolean;
  onDraft: (draft: Draft | ((prev: Draft) => Draft)) => void;
  /** Whether an approval request is currently waiting for this session. */
  hasApproval?: boolean;
  onDenyApproval?: (note?: string) => void;
  onLookupFiles: (query: string) => Promise<string[]>;
  /** With `steer`, a running turn gets it at its next step. Otherwise it waits for the turn's end. */
  onSend: (steer: boolean) => void;
  /** For a command that the app itself carries out. */
  onCommand: (command: OwnCommand) => void;
  onUnqueue: (messageId: number) => void;
  onStop: () => void;
  onModeChange: (mode: PermissionMode) => void;
  onThinkingChange: (level: string | null) => void;
  models: ModelCatalogItem[];
  /** Those that only the providers know, by provider. */
  otherModels: Record<string, ModelCatalogItem[]>;
  isChoosingModel: boolean;
  onChoosingModel: (isChoosing: boolean) => void;
  onModelChange: (model: string) => void;
  onConnect: () => void;
  contextParts: ContextPopoverProps["parts"];
  onCompact: () => void;
  onLoadUsage: ContextPopoverProps["onLoadUsage"];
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
  const {
    view,
    draft,
    commands,
    isNew = false,
    cannotSee,
    onDraft,
    hasApproval = false,
    onDenyApproval,
    onLookupFiles,
    onSend,
    onStop,
  } = props;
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
      return rank(commands, typing.query, (c) => [c.name, c.description]).map((c) => ({
        value: c.name,
        about: c.description,
      }));
    }
    return typing ? found.slice(0, 8).map((value) => ({ value })) : [];
  }, [typing, commands, found]);
  const typed = typing && draft.text.slice(typing.start, typing.end);
  const isOpen = suggestions.length > 0 && closed !== typed;
  useEffect(() => setChosen(0), [typed]);
  useEffect(() => {
    document.getElementById(`${listId}-${chosen}`)?.scrollIntoView({ block: "nearest" });
  }, [listId, chosen, isOpen]);

  // As high as its text, up to a limit in the styles.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [draft.text, isNew]);
  useEffect(() => input.current?.focus(), [snapshot.sessionId]);

  const write = ([text, at]: [string, number]) => {
    onDraft({ ...draft, text });
    setClosed(null);
    setCaret(at);
    // Once the new text is in the field.
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(at, at);
    });
  };
  const accept = (suggestion: Suggestion) => {
    if (typing) write(complete(draft.text, typing, suggestion.value));
  };
  const add = usePopover<HTMLDivElement>();
  const context = usePopover<HTMLDivElement>();
  const modeButton = useRef<HTMLButtonElement>(null);
  const thinkingButton = useRef<HTMLButtonElement>(null);
  const carryOut = (command: OwnCommand) => {
    onDraft({ ...draft, text: "" });
    setClosed(null);
    const { name } = command;
    const wanted = command.argument.toLowerCase();
    if (name === "image") files.current?.click();
    else if (name === "model" && wanted) props.onModelChange(command.argument);
    else if (name === "model") props.onChoosingModel(true);
    else if (name === "tokens" || name === "usage") context.open();
    else if (name === "mode") {
      const mode = MODES.find(({ value }) => value === wanted);
      if (mode) props.onModeChange(mode.value);
      else modeButton.current?.click();
    } else if (name === "thinking" && snapshot.thinkingLevels.length > 0) {
      if (wanted === "default") props.onThinkingChange(null);
      else if (snapshot.thinkingLevels.includes(wanted)) props.onThinkingChange(wanted);
      else thinkingButton.current?.click();
    } else props.onCommand(command);
  };
  /** A command of the app needs nothing after its name, so it starts right away. */
  const choose = (suggestion: Suggestion) => {
    const command = typing?.kind === "command" && ownCommand(`/${suggestion.value}`);
    if (command) carryOut(command);
    else accept(suggestion);
  };
  const attach = async (list: Iterable<File>) => {
    const { images, problems } = await readImages([...list]);
    for (const problem of problems) props.onProblem(problem);
    if (images.length > 0) {
      onDraft((prev) => ({ ...prev, images: [...prev.images, ...images] }));
    }
  };
  const hasContent = draft.text.trim() !== "" || draft.images.length > 0;
  const canSend = !needsModel && hasContent;
  const own = ownCommand(draft.text);
  const send = (steer: boolean) => {
    // Keep Composer drafts separate from ApprovalCard's dedicated Deny & tell input so an
    // existing follow-up draft is never accidentally converted into an approval denial.
    if (hasApproval) return;
    if (own) carryOut(own);
    else if (needsModel && hasContent) props.onChoosingModel(true);
    else if (canSend) onSend(steer);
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
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        accept(suggestions[chosen]);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !isWhole) {
        e.preventDefault();
        choose(suggestions[chosen]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setClosed(typed);
        return;
      }
    }
    if (e.key === "Escape" && hasApproval && onDenyApproval) {
      e.preventDefault();
      onDenyApproval();
    } else if (e.key === "Escape" && running) {
      e.preventDefault();
      onStop();
    } else if (e.key === "Tab" && !e.shiftKey && running && !hasApproval && canSend) {
      e.preventDefault();
      send(false);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(true);
    }
  };

  const picker = useRef<HTMLDivElement>(null);
  const { isChoosingModel, onChoosingModel } = props;
  useEffect(() => {
    if (!isChoosingModel) return;
    const elsewhere = (e: MouseEvent) => {
      if (!picker.current?.contains(e.target as Node)) onChoosingModel(false);
    };
    document.addEventListener("mousedown", elsewhere);
    return () => document.removeEventListener("mousedown", elsewhere);
  }, [isChoosingModel, onChoosingModel]);
  const model = snapshot.nextModel ?? snapshot.model;
  const left = contextLeft(snapshot);
  return (
    <div className="shrink-0 px-6 pb-2">
      <div className={`relative mx-auto ${isNew ? "max-w-[780px]" : "max-w-[740px]"}`}>
        {snapshot.queue.length > 0 && (
          <ul aria-label="Messages for after this turn" className="mb-2 flex flex-col gap-1.5">
            {snapshot.queue.map((message) => (
              <li
                key={message.id}
                className="flex items-center gap-2 rounded-k-md border border-k-border bg-k-surface-subtle/80 py-1 pr-1.5 pl-3 text-k-ui text-k-muted"
              >
                <ListPlus size={14} className="shrink-0 text-k-subtle" />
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
            className="k-popover k-scroll inset-x-0 bottom-full mb-2 max-h-[min(312px,calc(50vh-70px))] overflow-y-auto"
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
                onClick={() => choose(suggestion)}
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
          className={`message-box k-card flex flex-col rounded-k-lg! ${isOver ? "border-k-slate! bg-k-slate-soft!" : ""}`}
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
                    className="h-14 rounded-k-sm border border-k-border object-cover shadow-k-sm"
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
          <div className={isNew ? "flex flex-col" : "flex items-end gap-1 p-2"}>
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
            {isNew ? (
              <>
                <textarea
                  ref={input}
                  rows={3}
                  value={draft.text}
                  aria-label="Message to Kestrel"
                  role="combobox"
                  aria-expanded={isOpen}
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={isOpen ? `${listId}-${chosen}` : undefined}
                  placeholder={
                    running
                      ? "Add something for the next step"
                      : "Describe a task or ask a question"
                  }
                  className="k-scroll min-h-[104px] max-h-[38vh] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-[24px] outline-none placeholder:text-k-subtle"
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
                <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-2.5">
                  <div className="flex items-center gap-0.5">
                    <div ref={add.ref} className="relative">
                      <IconButton label="Add" size="md" {...add.button}>
                        <Plus size={17} />
                      </IconButton>
                      {add.isOpen && (
                        <div className="k-popover bottom-full left-0 mb-2 w-44" role="menu" onKeyDown={add.move}>
                          <AddEntry
                            label="Images"
                            Icon={ImagePlus}
                            onChoose={() => {
                              add.close();
                              files.current?.click();
                            }}
                          />
                          <AddEntry
                            label="File"
                            Icon={AtSign}
                            onChoose={() => {
                              add.close();
                              write(startTyping(draft.text, caret, "file"));
                            }}
                          />
                          <AddEntry
                            label="Command"
                            Icon={Slash}
                            isOff={draft.text.trim() !== ""}
                            onChoose={() => {
                              add.close();
                              write(startTyping("", 0, "command"));
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <IconButton
                      label="Attach images"
                      size="md"
                      onClick={() => files.current?.click()}
                    >
                      <ImagePlus size={16} />
                    </IconButton>
                    <IconButton
                      label="Mention a file (@)"
                      size="md"
                      onClick={() => write(startTyping(draft.text, caret, "file"))}
                    >
                      <AtSign size={16} />
                    </IconButton>
                  </div>
                  {running ? (
                    <IconButton
                      label="Stop (Esc)"
                      variant="secondary"
                      size="md"
                      className="rounded-k-md!"
                      disabled={stopping}
                      onClick={onStop}
                    >
                      <Square size={12} fill="currentColor" />
                    </IconButton>
                  ) : (
                    <IconButton
                      label={needsModel && hasContent ? "Choose a model to send (Enter)" : "Send (Enter)"}
                      variant="primary"
                      size="md"
                      className="rounded-k-md!"
                      disabled={hasApproval || (!hasContent && !own)}
                      onClick={() => send(true)}
                    >
                      <ArrowUp size={17} strokeWidth={2.25} />
                    </IconButton>
                  )}
                </div>
              </>
            ) : (
              <>
                <div ref={add.ref} className="relative">
                  <IconButton label="Add" size="md" {...add.button}>
                    <Plus size={17} />
                  </IconButton>
                  {add.isOpen && (
                    <div className="k-popover bottom-full -left-2 mb-3 w-44" role="menu" onKeyDown={add.move}>
                      <AddEntry
                        label="Images"
                        Icon={ImagePlus}
                        onChoose={() => {
                          add.close();
                          files.current?.click();
                        }}
                      />
                      <AddEntry
                        label="File"
                        Icon={AtSign}
                        onChoose={() => {
                          add.close();
                          write(startTyping(draft.text, caret, "file"));
                        }}
                      />
                      <AddEntry
                        label="Command"
                        Icon={Slash}
                        // It is the first word of a message.
                        isOff={draft.text.trim() !== ""}
                        onChoose={() => {
                          add.close();
                          write(startTyping("", 0, "command"));
                        }}
                      />
                    </div>
                  )}
                </div>
                <textarea
                  ref={input}
                  rows={1}
                  value={draft.text}
                  aria-label="Message to Kestrel"
                  role="combobox"
                  aria-expanded={isOpen}
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={isOpen ? `${listId}-${chosen}` : undefined}
                  placeholder={
                    running
                      ? "Add something for the next step"
                      : "Describe a task or ask a question"
                  }
                  className="k-scroll min-h-[33px] max-h-[38vh] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-[5.5px] text-k-read leading-[22px] outline-none placeholder:text-k-subtle"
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
                {/* Keep Stop accessible whenever a turn is running, including while an approval card is open. */}
                {running ? (
                  <IconButton
                    label="Stop (Esc)"
                    variant="secondary"
                    size="md"
                    className="rounded-k-md!"
                    disabled={stopping}
                    onClick={onStop}
                  >
                    <Square size={12} fill="currentColor" />
                  </IconButton>
                ) : (
                  <IconButton
                    label={needsModel && hasContent ? "Choose a model to send (Enter)" : "Send (Enter)"}
                    variant="primary"
                    size="md"
                    className="rounded-k-md!"
                    disabled={hasApproval || (!hasContent && !own)}
                    onClick={() => send(true)}
                  >
                    <ArrowUp size={17} strokeWidth={2.25} />
                  </IconButton>
                )}
              </>
            )}
          </div>
        </div>
        <div className="flex min-h-8 items-center gap-1 px-1 pt-1.5">
          <Select
            ref={modeButton}
            label={`Permissions: ${MODE_DESCRIPTIONS[snapshot.permissionMode]}`}
            className="min-w-16"
            value={snapshot.permissionMode}
            options={MODES}
            onChange={(mode) => props.onModeChange(mode as PermissionMode)}
          />
          {props.runningTasks > 0 && (
            <Button
              variant="ghost"
              size="sm"
              title="Commands in the background"
              onClick={props.onShowTasks}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-k-accent" aria-hidden="true" />
              <SquareTerminal size={13} />
              {props.runningTasks} running
            </Button>
          )}
          <span className="min-w-0 flex-1 truncate px-2 text-right text-k-small text-k-subtle">
            {hasApproval
              ? "Enter to deny and tell Kestrel, Esc to deny"
              : running && canSend && !own
                ? "Enter to add, Tab to queue"
                : needsModel && hasContent && !own
                  ? "Enter to choose a model"
                  : false}
          </span>
          <div ref={picker} className="k-select">
            {isChoosingModel && (
              <ModelPicker
                models={props.models}
                others={props.otherModels}
                activeModel={model}
                onSelect={props.onModelChange}
                onConnect={props.onConnect}
                onClose={() => {
                  onChoosingModel(false);
                  input.current?.focus();
                }}
              />
            )}
            <Button
              variant={needsModel ? "primary" : "ghost"}
              size="sm"
              className="min-w-0 shrink!"
              title={
                snapshot.nextModel
                  ? `${snapshot.nextModel}, once this turn is over`
                  : `Model: ${model}. Change it with ${MOD}K`
              }
              aria-haspopup="listbox"
              aria-expanded={isChoosingModel}
              onClick={() => onChoosingModel(!isChoosingModel)}
            >
              <span className="truncate">{needsModel ? "Choose a model" : modelName(model)}</span>
            </Button>
          </div>
          {snapshot.thinkingLevels.length > 0 && (
            <Select
              ref={thinkingButton}
              label="How much the model thinks"
              value={snapshot.thinkingLevel ?? ""}
              options={[
                { value: "", label: "Auto" },
                ...snapshot.thinkingLevels.map((level) => ({
                  value: level,
                  label: `${level[0].toUpperCase()}${level.slice(1)}`,
                })),
              ]}
              onChange={(level) => props.onThinkingChange(level || null)}
            />
          )}
          <div ref={context.ref} className="relative" onKeyDown={context.move}>
            {context.isOpen && (
              <ContextPopover
                snapshot={snapshot}
                parts={props.contextParts}
                onCompact={() => {
                  context.close();
                  props.onCompact();
                }}
                onLoadUsage={props.onLoadUsage}
              />
            )}
            <IconButton
              label={`${left}% of the context left`}
              {...context.button}
              aria-haspopup="dialog"
            >
              <ContextRing usedTokens={snapshot.usedTokens} limitTokens={snapshot.contextWindow} />
            </IconButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddEntry({ label, Icon, isOff, onChoose }: {
  label: string;
  Icon: LucideIcon;
  isOff?: boolean;
  onChoose: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="k-row" disabled={isOff} onClick={onChoose}>
      <Icon size={14} className="text-k-muted" />
      {label}
    </button>
  );
}
