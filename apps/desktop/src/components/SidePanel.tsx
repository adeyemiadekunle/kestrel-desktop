import { CloseIcon, IconButton } from "@kestrel-code/ui/react";
import {
  FileDiff,
  FileText,
  FolderTree,
  Globe,
  Layers,
  type LucideIcon,
  Plus,
  Terminal,
} from "lucide-react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { HelperItem } from "../lib/desk";
import {
  type Content,
  localPages,
  pageAt,
  type PanelAction,
  type Strip,
  type Tab,
  tabName,
} from "../lib/panel";
import { pages } from "../lib/pages";
import type {
  TerminalAction,
  TerminalsState,
  TerminalTabsAction,
  WorkspaceTerminalTabs,
} from "../lib/terminal";
import { FilesView } from "./FilesView";
import { FileView } from "./FileView";
import {
  Backgrounds,
  Changes,
  type InspectorProps,
  type SelectedBackground,
} from "./Inspector";
import { NewTab } from "./NewTab";
import { PageView } from "./PageView";
import { TerminalView } from "./TerminalView";

export interface SidePanelProps extends InspectorProps {
  strip: Strip;
  onPanel: (action: PanelAction) => void;
  terminals: TerminalsState;
  terminalTabs: WorkspaceTerminalTabs;
  onTerminalTabs: (action: TerminalTabsAction) => void;
  onTerminal: (action: TerminalAction) => void;
  selectedBackground: SelectedBackground;
  onSelectBackground: (next: SelectedBackground) => void;
  /** Whether something of the app lies above the panel. */
  isCovered: boolean;
  /** Present on narrow viewports where the panel overlays the chat and needs an explicit close action. */
  onClose?: () => void;
  onLookupFiles: (query: string) => Promise<string[]>;
  onOpenOutside: (url: string) => void;
}

export function SidePanel(props: SidePanelProps) {
  const { strip, view, tasks, onPanel } = props;
  const place = view.snapshot.workspace;
  const active = strip.tabs.find((tab) => tab.id === strip.activeId) ?? strip.tabs[0];
  const base = useId();
  const [width, setWidth] = useWidth();
  const helpers = useMemo(
    () => view.items.filter((item): item is HelperItem => item.kind === "helper"),
    [view.items],
  );
  const open = (what: Content, instead?: number) => onPanel({ type: "open", place, what, instead });
  // The others scroll parts of what they show.
  const scrolls = active.kind === "changes";
  return (
    <aside
      aria-label="Side panel"
      className="side-panel relative flex shrink-0 flex-col border-l border-k-border bg-k-surface"
      style={{ width }}
    >
      <Grip width={width} onWidth={setWidth} />
      <TabStrip
        base={base}
        place={place}
        strip={strip}
        active={active}
        onPanel={onPanel}
        onClosePanel={props.onClose}
      />
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-${active.id}`}
        className={`min-h-0 flex-1 ${scrolls ? "k-scroll overflow-y-auto" : ""}`}
      >
        {active.kind === "changes" && (
          <Changes {...props} onOpenFile={(path) => open({ kind: "file", path })} />
        )}
        {active.kind === "files" && (
          <FilesView
            workspace={place}
            version={`${view.steps} ${view.snapshot.revision}`}
            onOpenFile={(path) => open({ kind: "file", path })}
            onLookupFiles={props.onLookupFiles}
          />
        )}
        {active.kind === "terminal" && (
          <TerminalView
            workspace={place}
            terminals={props.terminals}
            tabs={props.terminalTabs}
            onTabs={props.onTerminalTabs}
            onDispatch={props.onTerminal}
            onOpenPage={(url) => open(pageAt(url))}
          />
        )}
        {active.kind === "backgrounds" && (
          <Backgrounds
            tasks={tasks}
            helpers={helpers}
            selected={props.selectedBackground}
            onSelect={props.onSelectBackground}
            onStopTask={props.onStopTask}
            onOpenPage={(url) => open(pageAt(url))}
          />
        )}
        {active.kind === "new" && (
          <NewTab
            key={`${place} ${active.id}`}
            takesFocus={active.id > 0}
            served={tasks.filter((t) => t.state === "running").flatMap((t) => localPages(t.output))}
            helpers={helpers}
            tasks={tasks}
            onLookupFiles={props.onLookupFiles}
            onOpen={(what) => open(what, active.id)}
            onOpenBackground={(selected) => {
              props.onSelectBackground(selected);
              open({ kind: "backgrounds" }, active.id);
            }}
          />
        )}
        {active.kind === "file" && (
          <FileView
            key={active.id}
            workspace={place}
            path={active.path}
            line={active.line}
            endLine={active.endLine}
            version={`${view.steps} ${view.snapshot.revision}`}
          />
        )}
        {active.kind === "page" && (
          <PageView
            key={active.id}
            page={active}
            isCovered={props.isCovered}
            onOpenOutside={props.onOpenOutside}
            onMoved={(url) => onPanel({ type: "page", id: active.id, change: { url } })}
            onAddress={(url) => {
              // Going to another part of the same page loads nothing.
              const isPart = url.includes("#") && url.split("#")[0] === active.url.split("#")[0];
              const state = isPart ? active.state : "opening";
              onPanel({ type: "page", id: active.id, change: { url, state } });
              pages.steer(active.id, { to: "address", url }).catch(() => {});
            }}
          />
        )}
      </div>
    </aside>
  );
}

const ICONS: Record<Tab["kind"], LucideIcon> = {
  changes: FileDiff,
  files: FolderTree,
  terminal: Terminal,
  backgrounds: Layers,
  new: Plus,
  file: FileText,
  page: Globe,
};

interface TabStripProps {
  base: string;
  place: string;
  strip: Strip;
  active: Tab;
  onPanel: (action: PanelAction) => void;
  onClosePanel?: () => void;
}

function TabStrip({ base, place, strip, active, onPanel, onClosePanel }: TabStripProps) {
  const list = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const show = (id: number) => onPanel({ type: "show", place, id });
  const close = (id: number) => onPanel({ type: "close", place, id });
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-tab="${active.id}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active.id]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      close(active.id);
      return;
    }
    const at = strip.tabs.indexOf(active);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const { id } = strip.tabs[(to + strip.tabs.length) % strip.tabs.length];
    show(id);
    list.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.focus();
  };
  return (
    <div data-tauri-drag-region className="panel-strip">
      <div
        ref={list}
        role="tablist"
        aria-label="Side panel"
        className="panel-tablist flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
        onKeyDown={onKeyDown}
      >
        {strip.tabs.map((tab) => {
          const Icon = ICONS[tab.kind];
          const name = tabName(tab);
          return (
            <div
              key={tab.id}
              role="presentation"
              className="panel-tab group"
              style={{ maxWidth: tab.kind === "file" || tab.kind === "page" ? 176 : 132 }}
              data-active={tab === active || undefined}
              title={tab.kind === "file" ? tab.path : tab.kind === "page" ? tab.url : undefined}
              draggable
              onDragStart={(e) => {
                setDragged(tab.id);
                e.dataTransfer.effectAllowed = "move";
                // Without data, some systems do not begin.
                e.dataTransfer.setData("application/x-kestrel-tab", String(tab.id));
              }}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => {
                if (dragged === null) return;
                e.preventDefault();
                if (dragged === tab.id) return;
                // Only past its middle, as a wider tab would jump back and forth.
                const box = e.currentTarget.getBoundingClientRect();
                const isAfter = e.clientX > box.x + box.width / 2;
                const order = strip.tabs.map(({ id }) => id);
                const goesRight = order.indexOf(dragged) < order.indexOf(tab.id);
                if (goesRight === isAfter)
                  onPanel({ type: "move", place, id: dragged, to: tab.id });
              }}
              onMouseDown={(e) => {
                // The middle button, which would scroll on Windows.
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) close(tab.id);
              }}
            >
              <button
                type="button"
                role="tab"
                id={`${base}-${tab.id}`}
                data-tab={tab.id}
                aria-selected={tab === active}
                aria-controls={`${base}-panel`}
                tabIndex={tab === active ? 0 : -1}
                onClick={() => show(tab.id)}
              >
                <Icon size={13} className="shrink-0" />
                <span className="truncate">{name}</span>
              </button>
              <IconButton
                label={`Close ${name}`}
                tabIndex={tab === active ? 0 : -1}
                className="panel-tab-close"
                onClick={() => close(tab.id)}
              >
                <CloseIcon />
              </IconButton>
            </div>
          );
        })}
      </div>
      <IconButton
        label="New tab"
        onClick={() => onPanel({ type: "open", place, what: { kind: "new" } })}
      >
        <Plus size={15} />
      </IconButton>
      {onClosePanel && (
        <IconButton label="Close side panel" onClick={onClosePanel}>
          <CloseIcon />
        </IconButton>
      )}
    </div>
  );
}

const USUAL_WIDTH = 400;
const LEAST_WIDTH = 300;
const WIDTH_KEY = "kestrel-desktop-panel-width";

/** The width that the user wants. The styles keep it from leaving no space for the conversation. */
function useWidth(): [number, (width: number) => void] {
  const [width, setWidth] = useState(() => {
    try {
      return Math.max(LEAST_WIDTH, Number(window.localStorage.getItem(WIDTH_KEY)) || USUAL_WIDTH);
    } catch {
      return USUAL_WIDTH;
    }
  });
  const change = (wanted: number) => {
    const next = Math.round(Math.max(LEAST_WIDTH, wanted));
    setWidth(next);
    try {
      window.localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // Without storage, it is for this window only.
    }
  };
  return [width, change];
}

/** The edge of the panel, which can be dragged. */
function Grip({ width, onWidth }: { width: number; onWidth: (width: number) => void }) {
  const [isHeld, setIsHeld] = useState(false);
  /** As wide as it is, which can be less than what the user wants in a small window. */
  const real = (grip: HTMLElement) =>
    grip.parentElement?.getBoundingClientRect() ?? { right: 0, width };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the side panel"
      aria-valuenow={width}
      aria-valuemin={LEAST_WIDTH}
      tabIndex={0}
      className="panel-grip"
      data-held={isHeld || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setIsHeld(true);
      }}
      onPointerMove={(e) => {
        if (isHeld) onWidth(real(e.currentTarget).right - e.clientX);
      }}
      onLostPointerCapture={(e) => {
        setIsHeld(false);
        // What was dragged further than there is space for does not count.
        onWidth(real(e.currentTarget).width);
      }}
      onDoubleClick={() => onWidth(USUAL_WIDTH)}
      onKeyDown={(e) => {
        const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
        if (!by) return;
        e.preventDefault();
        onWidth(real(e.currentTarget).width + by);
      }}
    />
  );
}
