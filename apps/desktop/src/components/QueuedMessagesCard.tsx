import { IconButton } from "@kestrel-code/ui/react";
import { ArrowRight, ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import React, { useState } from "react";
import type { QueuedMessage } from "../types";

export interface QueuedMessagesCardProps {
  messages: QueuedMessage[];
  onSendNow?: (message: QueuedMessage) => void;
  onEdit?: (message: QueuedMessage) => void;
  onRemove: (messageId: number) => void;
}

/**
 * Collapsible queued-messages card stacked directly above the Composer (and beneath any active
 * QuestionCard / ApprovalCard). Supports steering a queued message immediately, editing it back
 * into the Composer, or deleting it.
 */
export function QueuedMessagesCard({
  messages,
  onSendNow,
  onEdit,
  onRemove,
}: QueuedMessagesCardProps) {
  const [open, setOpen] = useState(true);
  if (messages.length === 0) return null;

  return (
    <section
      aria-label="Queued messages"
      className="mb-2 overflow-hidden rounded-k-lg border border-k-border bg-k-surface shadow-k-sm"
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-k-small text-k-muted hover:bg-k-surface-hover/50"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="font-medium text-k-text">Queued Messages</span>
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-k-surface-hover px-1.5 text-[11px] font-medium text-k-muted tabular-nums">
          {messages.length}
        </span>
        <span className="ml-auto text-k-subtle">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>

      {open && (
        <ul className="flex flex-col divide-y divide-k-border/60 border-t border-k-border/70">
          {messages.map((message) => {
            const label =
              message.text || (message.imageCount === 1 ? "1 image" : `${message.imageCount} images`);
            return (
              <li
                key={message.id}
                className="flex items-center gap-2 px-3.5 py-2 text-k-ui text-k-text"
              >
                <span className="line-clamp-2 min-w-0 flex-1 leading-[1.45] wrap-anywhere">
                  {label}
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                  {/* Images cannot reach a turn that runs. */}
                  {onSendNow && message.text && message.imageCount === 0 && (
                    <IconButton label="Send now" onClick={() => onSendNow(message)}>
                      <ArrowRight size={13} />
                    </IconButton>
                  )}
                  {onEdit && (
                    <IconButton label="Edit queued message" onClick={() => onEdit(message)}>
                      <Pencil size={13} />
                    </IconButton>
                  )}
                  <IconButton label="Remove queued message" onClick={() => onRemove(message.id)}>
                    <Trash2 size={13} />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
