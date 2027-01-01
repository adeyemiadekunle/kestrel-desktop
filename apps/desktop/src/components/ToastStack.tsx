import { Button, CloseIcon, IconButton } from "@kestrel-code/ui/react";
import { CheckCircle2, Info, XCircle } from "lucide-react";
import React from "react";

export interface ToastItem {
  id: number;
  tone?: "info" | "good" | "bad";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

/** Quiet dismissible notifications anchored to the bottom-right above the composer. */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute right-5 bottom-20 z-30 flex w-[min(340px,86%)] flex-col gap-2"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === "good" ? CheckCircle2 : toast.tone === "bad" ? XCircle : Info;
        const iconTone =
          toast.tone === "good"
            ? "text-k-good"
            : toast.tone === "bad"
              ? "text-k-bad"
              : "text-k-accent";
        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 rounded-k-md border border-k-border bg-k-surface-hover/95 px-3 py-2 text-k-ui text-k-text shadow-k-md backdrop-blur-sm"
          >
            <Icon size={14} className={`shrink-0 ${iconTone}`} />
            <span className="min-w-0 flex-1 truncate">{toast.text}</span>
            {toast.actionLabel && toast.onAction && (
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 px-2! py-0.5! text-k-accent!"
                onClick={() => {
                  toast.onAction?.();
                  onDismiss(toast.id);
                }}
              >
                {toast.actionLabel}
              </Button>
            )}
            <IconButton label="Dismiss notification" onClick={() => onDismiss(toast.id)}>
              <CloseIcon />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
