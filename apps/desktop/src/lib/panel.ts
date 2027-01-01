/**
 * The tabs of the side panel, which work like those of a browser. Each project has its own.
 */

/** Things of which there is one each. */
export type View = "changes" | "files" | "terminal" | "backgrounds" | "new";
export type Content =
  | { kind: View }
  | { kind: "file"; path: string; line?: number; endLine?: number }
  | {
      kind: "page";
      url: string;
      title: string;
      /** `opening` until there is something to show. */
      state: "opening" | "loading" | "ready";
    };
export type Tab = { id: number } & Content;

export interface Strip {
  tabs: Tab[];
  activeId: number;
}

export interface PanelState {
  strips: Record<string, Strip>;
  nextId: number;
}

export type PanelAction =
  /** Shows something, in the place of `instead` if that is given. */
  | { type: "open"; place: string; what: Content; instead?: number }
  | { type: "show" | "close"; place: string; id: number }
  /** Moves a tab to where another one is. */
  | { type: "move"; place: string; id: number; to: number }
  | { type: "page"; id: number; change: Partial<Extract<Content, { kind: "page" }>> };

export const EMPTY_PANEL: PanelState = { strips: {}, nextId: 1 };

/** What a project starts with: only the choice of what to open. */
const FIRST: Strip = { tabs: [{ id: -1, kind: "new" }], activeId: -1 };

export function stripOf(state: PanelState, place: string | null | undefined): Strip {
  return (place && state.strips[place]) || FIRST;
}

/** A new page, which has only its address so far. */
export function pageAt(url: string): Content {
  return { kind: "page", url, title: "", state: "opening" };
}

function isSame(tab: Content, what: Content): boolean {
  if (tab.kind === "file") return what.kind === "file" && tab.path === what.path;
  if (tab.kind === "page") return what.kind === "page" && tab.url === what.url;
  return tab.kind === what.kind;
}

export function reducePanel(state: PanelState, action: PanelAction): PanelState {
  if (action.type === "page") {
    const strips = Object.entries(state.strips).map(([place, strip]) => {
      const tabs = strip.tabs.map((tab) =>
        tab.id === action.id && tab.kind === "page" ? { ...tab, ...action.change } : tab,
      );
      return [place, { ...strip, tabs }];
    });
    return { ...state, strips: Object.fromEntries(strips) };
  }
  const { place } = action;
  const strip = stripOf(state, place);
  const put = (next: Strip | null, nextId = state.nextId): PanelState => {
    const { [place]: _, ...others } = state.strips;
    return { strips: next ? { ...others, [place]: next } : others, nextId };
  };
  switch (action.type) {
    case "open": {
      const { what } = action;
      // The first thing takes the place of the choice.
      const instead = action.instead ?? (state.strips[place] ? undefined : FIRST.activeId);
      const there = strip.tabs.find((tab) => tab.id !== instead && isSame(tab, what));
      if (there) {
        const tabs = strip.tabs
          .filter((tab) => tab.id !== instead)
          .map((tab) =>
            tab.id === there.id && tab.kind === "file" && what.kind === "file"
              ? { ...tab, line: what.line, endLine: what.endLine }
              : tab,
          );
        return put({ tabs, activeId: there.id });
      }
      const tab: Tab = { ...what, id: state.nextId };
      const tabs = [...strip.tabs];
      const at = tabs.findIndex(({ id }) => id === (instead ?? strip.activeId));
      if (instead !== undefined && at >= 0) tabs[at] = tab;
      else tabs.splice(at + 1 || tabs.length, 0, tab);
      return put({ tabs, activeId: tab.id }, state.nextId + 1);
    }
    case "show":
      return put({ ...strip, activeId: action.id });
    case "close": {
      const at = strip.tabs.findIndex(({ id }) => id === action.id);
      if (at < 0) return state;
      const tabs = strip.tabs.filter(({ id }) => id !== action.id);
      // Without tabs, it starts anew the next time.
      if (tabs.length === 0) return put(null);
      const next = tabs[Math.min(at, tabs.length - 1)].id;
      return put({ tabs, activeId: strip.activeId === action.id ? next : strip.activeId });
    }
    case "move": {
      const from = strip.tabs.findIndex(({ id }) => id === action.id);
      const to = strip.tabs.findIndex(({ id }) => id === action.to);
      if (from < 0 || to < 0) return state;
      const tabs = [...strip.tabs];
      tabs.splice(to, 0, ...tabs.splice(from, 1));
      return put({ ...strip, tabs });
    }
  }
}

const NAMES: Record<View, string> = {
  changes: "Changes",
  files: "Files",
  terminal: "Terminal",
  backgrounds: "Backgrounds",
  new: "New tab",
};

export function tabName(tab: Content): string {
  if (tab.kind === "file") return tab.path.slice(tab.path.lastIndexOf("/") + 1);
  if (tab.kind === "page") return tab.title || hostOf(tab.url);
  return NAMES[tab.kind];
}

/** What an address is called where there is little space. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const LOCAL = /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\])(:\d+)?([/?#].*)?$/i;
const HOST = /^[\p{L}\d-]+(\.[\p{L}\d-]+)+(:\d+)?([/?#].*)?$/u;

/** The address that someone means, or null if it is none. This never searches the web. */
export function addressOf(typed: string): string | null {
  const text = typed.trim();
  if (/\s/.test(text)) return null;
  const whole = /^https?:\/\//i.test(text)
    ? text
    : LOCAL.test(text)
      ? `http://${text}`
      : HOST.test(text)
        ? `https://${text}`
        : null;
  if (!whole || !URL.canParse(whole)) return null;
  const url = new URL(whole);
  // Servers write this for "from everywhere", and it is no address for a browser.
  if (url.hostname === "0.0.0.0" || url.hostname === "[::]") url.hostname = "localhost";
  return url.href;
}

/** Whether a page is on this computer, such as what a development server shows. */
export function isLocal(url: string): boolean {
  return /^https?:\/\//i.test(url) && LOCAL.test(url.replace(/^https?:\/\//i, ""));
}

/** The pages on this computer that a program names in what it writes. */
export function localPages(output: string): string[] {
  const found = output.match(/https?:\/\/[^\s"'`<>()]+/gi) ?? [];
  const pages = found.map((url) => url.replace(/[.,;:!?]+$/, "")).filter(isLocal);
  return [...new Set(pages.map(addressOf))].filter((url) => url !== null);
}
