import { Button, IconButton } from "@kestrel-code/ui/react";
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { pages } from "../lib/pages";
import { addressOf, hostOf, type Tab } from "../lib/panel";

type Page = Extract<Tab, { kind: "page" }>;

export interface PageViewProps {
  page: Page;
  /** Whether something of the app lies above it, which a page would cover. */
  isCovered: boolean;
  /** The user wants to go there. */
  onAddress: (url: string) => void;
  /** It went there by itself. */
  onMoved: (url: string) => void;
  onOpenOutside: (url: string) => void;
}

export function PageView({ page, isCovered, onAddress, onMoved, onOpenOutside }: PageViewProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const latest = useRef({ page, onMoved });
  latest.current = { page, onMoved };
  useEffect(() => {
    const timer = window.setInterval(() => {
      const { id, state } = latest.current.page;
      if (state !== "ready") return;
      pages.address(id).then(
        (url) => {
          const { page, onMoved } = latest.current;
          if (page.id === id && page.state === "ready" && page.url !== url) onMoved(url);
        },
        () => {},
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const steer = (to: "back" | "forward" | "reload") => {
    pages.steer(page.id, { to }).catch(() => {});
  };
  return (
    <div className="flex h-full flex-col">
      <form
        className="k-pane-head gap-0.5! px-2!"
        onSubmit={(e) => {
          e.preventDefault();
          const url = addressOf(typed ?? page.url);
          if (!url) return;
          setTyped(null);
          onAddress(url);
        }}
      >
        <IconButton type="button" label="Back" onClick={() => steer("back")}>
          <ArrowLeft size={15} />
        </IconButton>
        <IconButton type="button" label="Forward" onClick={() => steer("forward")}>
          <ArrowRight size={15} />
        </IconButton>
        <IconButton type="button" label="Load again" onClick={() => steer("reload")}>
          <RotateCw
            size={14}
            className={page.state === "loading" ? "animate-spin motion-reduce:animate-none" : ""}
          />
        </IconButton>
        <input
          aria-label="Address"
          className="k-field k-field-quiet mx-1 min-h-[28px]! min-w-0 flex-1 py-[3px]!"
          spellCheck={false}
          value={typed ?? page.url}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setTyped(null);
          }}
        />
        <IconButton
          type="button"
          label="Open in your browser"
          onClick={() => onOpenOutside(page.url)}
        >
          <ExternalLink size={14} />
        </IconButton>
      </form>
      {page.state === "opening" ? (
        <Opening key={page.url} url={page.url} onAgain={() => onAddress(page.url)} />
      ) : (
        <Frame id={page.id} isCovered={isCovered} />
      )}
    </div>
  );
}

/** Keeps the page, which is not part of this document, at the place of this element. */
function Frame({ id, isCovered }: { id: number; isCovered: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || isCovered) return;
    const place = () => {
      const { x, y, width, height } = box.getBoundingClientRect();
      pages.place(id, { x, y, width, height });
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(box);
    // Then it can move without another size.
    window.addEventListener("resize", place);
    return () => {
      size.disconnect();
      window.removeEventListener("resize", place);
      pages.place(id, null);
    };
  }, [id, isCovered]);
  // The corners of the window are round, and those of a page are not.
  return <div ref={ref} className="mx-2 mb-2 min-h-0 flex-1 rounded-k-md border border-k-border bg-k-surface-subtle" />;
}

function Opening({ url, onAgain }: { url: string; onAgain: () => void }) {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (isLate) return;
    const timer = window.setTimeout(() => setIsLate(true), 5000);
    return () => window.clearTimeout(timer);
  }, [isLate]);
  if (!isLate) {
    return (
      <p className="flex items-center gap-2 p-[16px] text-k-muted">
        <RotateCw size={13} className="animate-spin motion-reduce:animate-none" />
        Opening {hostOf(url)}
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 p-[16px]">
      <p>{hostOf(url)} has not answered.</p>
      <Button
        size="sm"
        onClick={() => {
          setIsLate(false);
          onAgain();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
