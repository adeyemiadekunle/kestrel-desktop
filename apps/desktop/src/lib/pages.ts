/** Web pages in the side panel. The system draws them above the window, so they need a place. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type Dispatch, useEffect, useRef } from "react";
import { errorText } from "./names";
import { pageAt, type PanelAction, type PanelState } from "./panel";
import { isTauriRuntime } from "./webPreview";

export type Steer = { to: "back" | "forward" | "reload" } | { to: "address"; url: string };
type Place = { x: number; y: number; width: number; height: number };

// Commands can overtake each other, and a page that is hidden last has to stay hidden.
let last: Promise<unknown> = Promise.resolve();
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work);
  last = next;
  return next;
}

/** Where pages belong that are not there yet. Only the latest place of each counts. */
const wanted = new Map<number, Place | null>();

export const pages = {
  open: (id: number, url: string) => inOrder(() => invoke<void>("open_page", { id, url })),
  close: (id: number) => inOrder(() => invoke<void>("close_page", { id })),
  closeAll: () => inOrder(() => invoke<void>("close_pages")),
  steer: (id: number, steer: Steer) => inOrder(() => invoke<void>("steer_page", { id, steer })),
  address: (id: number) => invoke<string>("page_address", { id }),
  /** Shows a page there, or hides it. */
  place: (id: number, place: Place | null) => {
    const isComing = wanted.has(id);
    wanted.set(id, place);
    if (isComing) return;
    inOrder(() => {
      const place = wanted.get(id) ?? null;
      wanted.delete(id);
      return invoke<void>("place_page", { id, place });
      // One that was closed meanwhile needs no place.
    }).catch(() => {});
  },
};

type PageEvent = { id: number; url: string } & (
  | { kind: "loaded"; isWhole: boolean }
  | { kind: "named"; title: string }
  | { kind: "wantsTab" | "wantsDownload" }
);

/** Opens and closes pages as their tabs do, and passes on what happens in them. */
export function usePages(
  panel: PanelState,
  dispatch: Dispatch<PanelAction>,
  onProblem: (text: string) => void,
) {
  const open = useRef<Set<number> | null>(null);
  const latest = useRef({ panel, onProblem });
  /** When a page last opened a tab. */
  const lastTab = useRef(-Infinity);
  latest.current = { panel, onProblem };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const failed = (error: unknown) => latest.current.onProblem(errorText(error));
    if (!open.current) {
      // Of an interface that was loaded before this one.
      open.current = new Set();
      pages.closeAll().catch(() => {});
    }
    const now = new Set<number>();
    for (const strip of Object.values(panel.strips)) {
      for (const tab of strip.tabs) {
        if (tab.kind !== "page") continue;
        now.add(tab.id);
        if (!open.current.has(tab.id)) pages.open(tab.id, tab.url).catch(failed);
      }
    }
    for (const id of open.current) if (!now.has(id)) pages.close(id).catch(failed);
    open.current = now;
  }, [panel]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const end = listen<PageEvent>("kestrel://page", ({ payload }) => {
      const { id, url } = payload;
      if (payload.kind === "loaded") {
        const state = payload.isWhole ? "ready" : "loading";
        dispatch({ type: "page", id, change: { url, state } });
      } else if (payload.kind === "named") {
        dispatch({ type: "page", id, change: { url, title: payload.title } });
      } else if (payload.kind === "wantsTab") {
        // A page could open them without end.
        if (performance.now() - lastTab.current < 1000) return;
        lastTab.current = performance.now();
        const strips = Object.entries(latest.current.panel.strips);
        const place = strips.find(([, strip]) => strip.tabs.some((tab) => tab.id === id))?.[0];
        if (place) dispatch({ type: "open", place, what: pageAt(url) });
      } else {
        latest.current.onProblem(
          "Pages in Kestrel cannot save files. Open this one in your browser for that.",
        );
      }
    });
    return () => void end.then((stop) => stop());
  }, [dispatch]);
}
