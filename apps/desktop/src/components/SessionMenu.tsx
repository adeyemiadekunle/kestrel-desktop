import { IconButton } from "@kestrel-code/ui/react";
import {
  Archive,
  Download,
  Ellipsis,
  FolderInput,
  FolderPlus,
  GitFork,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SessionRow } from "../lib/sessions";
import { moveInMenu } from "../lib/usePopover";

export type SessionAct =
  | "pin"
  | "rename"
  | "fork"
  | "folders"
  | "move"
  | "export"
  | "archive"
  | "delete";

/** One that the menu is about, as far as the menu has to know it. */
export type MenuSession = Pick<SessionRow, "id" | "title" | "isPinned" | "isSaved">;

interface Entry {
  act: SessionAct;
  label: string;
  Icon: typeof Pin;
}

/** Those that belong together, with a line between the groups. */
function entries({ isPinned, isSaved }: MenuSession): Entry[][] {
  const folders: Entry = { act: "folders", label: "Add folder", Icon: FolderPlus };
  // Nothing was said in it yet.
  if (!isSaved) return [[folders]];
  return [
    [
      isPinned ? { act: "pin", label: "Unpin", Icon: PinOff } : { act: "pin", label: "Pin", Icon: Pin },
      { act: "rename", label: "Rename", Icon: Pencil },
      { act: "fork", label: "Fork", Icon: GitFork },
    ],
    [folders, { act: "move", label: "Move to project", Icon: FolderInput }],
    [{ act: "export", label: "Export", Icon: Download }],
    [
      { act: "archive", label: "Archive", Icon: Archive },
      { act: "delete", label: "Delete", Icon: Trash2 },
    ],
  ];
}

export interface MenuPlace {
  x: number;
  y: number;
}

export function SessionMenu({ session, place, isBusy, onAct, onClose }: {
  session: MenuSession;
  /** Where its corner is, if there is room. */
  place: MenuPlace;
  /** Whether Kestrel works in the session, so that nothing else can use it. */
  isBusy: boolean;
  onAct: (act: SessionAct) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(place);
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setAt({
      x: Math.max(8, Math.min(place.x, window.innerWidth - box.width - 8)),
      y: Math.max(8, Math.min(place.y, window.innerHeight - box.height - 8)),
    });
  }, [place]);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)");
    (first ?? ref.current)?.focus();
    const elsewhere = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const leave = () => close.current();
    document.addEventListener("mousedown", elsewhere);
    // Not "scroll", as the conversation does that by itself while Kestrel writes.
    document.addEventListener("wheel", elsewhere, { passive: true });
    window.addEventListener("resize", leave);
    window.addEventListener("blur", leave);
    return () => {
      document.removeEventListener("mousedown", elsewhere);
      document.removeEventListener("wheel", elsewhere);
      window.removeEventListener("resize", leave);
      window.removeEventListener("blur", leave);
      before?.focus();
    };
  }, []);
  // Not in the list, which would cut it off.
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={session.title}
      tabIndex={-1}
      className="k-popover fixed! w-48 outline-none"
      style={{ left: at.x, top: at.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else {
          moveInMenu(ref.current, e);
        }
      }}
    >
      {entries(session).map((group, index) => (
        <React.Fragment key={group[0].act}>
          {index > 0 && <hr className="my-1 border-k-border" />}
          {group.map(({ act, label, Icon }) => (
            <button
              key={act}
              type="button"
              role="menuitem"
              className={`k-row ${act === "delete" ? "text-k-bad!" : ""}`}
              disabled={isBusy}
              title={isBusy ? "Once Kestrel is done" : undefined}
              onClick={() => {
                onClose();
                onAct(act);
              }}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </React.Fragment>
      ))}
    </div>,
    document.body,
  );
}

/** The button that opens the menu below itself. */
export function MenuButton({ isOpen, onOpen, className }: {
  isOpen: boolean;
  /** Without a place, the menu closes. */
  onOpen: (place: MenuPlace | null) => void;
  className?: string;
}) {
  return (
    <IconButton
      label="Session menu"
      className={className}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      // Else the menu would close with this, and open again with the click.
      onMouseDown={(e) => isOpen && e.stopPropagation()}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onOpen(isOpen ? null : { x: box.left, y: box.bottom + 4 });
      }}
    >
      <Ellipsis size={15} />
    </IconButton>
  );
}
