import React, { useEffect, useId, useRef } from "react";
import { CloseIcon } from "./icons.js";
import { IconButton } from "./Button.js";

export interface DialogProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Hides the title and the button to close, for a dialog that is one field. */
  bare?: boolean;
  className?: string;
}

/**
 * A dialog that is open for as long as it is rendered. Esc and a click beside it close it. The focus
 * starts on what has `data-autofocus`.
 */
export function Dialog({ title, onClose, children, bare = false, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Without this, the focus would be on the button to close.
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`k-dialog ${className ?? ""}`}
      aria-labelledby={bare ? undefined : id}
      aria-label={bare ? title : undefined}
      onCancel={(e) => {
        // The owner decides, and takes it away.
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {!bare && (
        <div className="k-dialog-head">
          <h2 id={id}>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      )}
      {children}
    </dialog>
  );
}
