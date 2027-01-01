import { applyTheme, readStoredTheme, type ThemeMode } from "@kestrel-code/ui/core";
import {
  ApprovalCard,
  type ApprovalChoice,
  Button,
  CloseIcon,
  IconButton,
  QuestionCard,
  Working,
} from "@kestrel-code/ui/react";
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChatView, type Own } from "./components/ChatView";
import { CommandPalette } from "./components/CommandPalette";
import { Composer } from "./components/Composer";
import { GoBackDialog } from "./components/GoBackDialog";
import { MarkdownView } from "./components/MarkdownView";
import { OpenProjectDialog } from "./components/OpenProject";
import { DeleteDialog, DiscardDialog, FoldersDialog, MoveDialog, RenameDialog } from "./components/SessionDialogs";
import { SessionHeader } from "./components/SessionHeader";
import {
  type MenuPlace,
  type MenuSession,
  type SessionAct,
  SessionMenu,
} from "./components/SessionMenu";
import { SidePanel } from "./components/SidePanel";
import type { SelectedBackground } from "./components/Inspector";
import { SettingsDialog, type SettingsSection } from "./components/SettingsDialog";
import { type Project, projectName, Sidebar, SidebarButton } from "./components/Sidebar";
import { type ToastItem, ToastStack } from "./components/ToastStack";
import { FirstMessage, Ideas, Welcome } from "./components/Welcome";
import { type Draft, EMPTY_DRAFT, resend, waitingSessions } from "./lib/desk";
import { messageNumber } from "./lib/goBack";
import { CONTINUE_AFTER_LIMIT_MESSAGE, errorText, isWindows } from "./lib/names";
import { allCommands, lastPlan, lastReply, type OwnCommand } from "./lib/ownCommands";
import { usePages } from "./lib/pages";
import { type Content, EMPTY_PANEL, isLocal, pageAt, type PanelAction, reducePanel, stripOf } from "./lib/panel";
import { rootOf, systemOf } from "./lib/places";
import { loadProjects, saveProjects } from "./lib/projects";
import { defaultModelFor } from "./lib/providers";
import { titleOf } from "./lib/sessions";
import { shortcutOf } from "./lib/shortcuts";
import { loadSidebar, saveSidebar } from "./lib/sidebar";
import { api, openPage, pickExportFile, pickFolder, subscribeClose, subscribeTerminal } from "./lib/tauri";
import { reduceTerminals, reduceTerminalTabs, terminalTabsOf } from "./lib/terminal";
import { useUpdater } from "./lib/updater";
import { useDesk } from "./lib/useDesk";
import { isTauriRuntime } from "./lib/webPreview";
import type {
  BackgroundTask,
  InspectorSnapshot,
  ModelCatalogItem,
  OpenedSession,
  ProviderAuthStatus,
} from "./types";

type Overlay =
  | { kind: "model" }
  | { kind: "palette" }
  | { kind: "discard" }
  | { kind: "open" }
  | { kind: "settings"; section: SettingsSection }
  | { kind: "goBack"; item: Own; number: number }
  | { kind: "rename" | "move" | "delete" | "folders"; session: MenuSession }
  | null;

const NO_TASKS: BackgroundTask[] = [];

/** Where a folder dialog starts for a session in a Linux, as its folders are not on this computer. */
const startOf = (path: string | null) => (path && systemOf(path) ? path : undefined);

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [projects, setProjects] = useState<Project[]>(() =>
    loadProjects().map((path) => ({ path, summary: null })),
  );
  const [activePath, setActivePath] = useState<string | null>(null);
  /** Why the project could not be opened. */
  const [openError, setOpenError] = useState<string | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const [inspector, setInspector] = useState<{ id: string; data: InspectorSnapshot } | null>(null);
  const [background, setBackground] = useState<{ id: string; tasks: BackgroundTask[] } | null>(null);
  const [panel, changePanel] = useReducer(reducePanel, EMPTY_PANEL);
  const [selectedBackground, setSelectedBackground] = useState<SelectedBackground>(null);
  const [terminals, dispatchTerminal] = useReducer(reduceTerminals, {});
  const [terminalTabs, dispatchTerminalTabs] = useReducer(reduceTerminalTabs, {});
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);
  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list.slice(-2), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, 6000);
  }, []);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void subscribeTerminal(
      (event) => dispatchTerminal({ type: "output", event }),
      (event) => dispatchTerminal({ type: "exit", event }),
    ).then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia("(max-width: 1119px)").matches);
  /** Closed until the user opens it, or something in it. */
  const [panelOpen, setPanelOpen] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1119px)");
    const onChange = (e: MediaQueryListEvent) => setIsNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(loadSidebar);
  const showSidebar = (isOpen: boolean) => {
    setSidebarOpen(isOpen);
    saveSidebar(isOpen);
  };
  const [models, setModels] = useState<ModelCatalogItem[]>([]);
  const [providers, setProviders] = useState<ProviderAuthStatus[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [menu, setMenu] = useState<{
    from: "sidebar" | "header";
    session: MenuSession;
    place: MenuPlace;
  } | null>(null);
  /** Counts how often the user went back, after which the message box is new and has the focus. */
  const [wentBack, setWentBack] = useState(0);
  /** Counts what the user opened, so that only the last of it comes on the screen. */
  const opening = useRef(0);

  const start = useRef(() => {});
  const { state, dispatch, attempt } = useDesk(() => start.current());
  const updater = useUpdater();
  const anyRunning = Object.values(state.sessions).some((session) => session.snapshot.running);
  const view = state.activeId ? state.sessions[state.activeId] : null;
  const activeId = state.activeId;
  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;
  const activeSystem = systemOf(activePath);
  /** The Linux that a new user chose before there is a project. */
  const [firstSystem, setFirstSystem] = useState<string | null>(null);
  /** A folder in the system whose keys and sign-ins are used. */
  const keysAt = activePath ?? (firstSystem && rootOf(firstSystem));
  const project = projects.find((p) => p.path === activePath) ?? null;
  const snapshot = view?.snapshot ?? null;

  useEffect(() => {
    applyTheme(theme);
    void api.setWindowTheme(theme === "system" ? null : theme).catch(() => {});
  }, [theme]);
  useEffect(() => {
    // The one in use comes first, so that the app opens with it the next time.
    const paths = projects.map((p) => p.path);
    saveProjects(paths.sort((a, b) => Number(b === activePath) - Number(a === activePath)));
  }, [projects, activePath]);

  const readProject = useCallback(async (path: string) => {
    const summary = await api.openWorkspace(path);
    setProjects((all) => {
      const isKnown = all.some((p) => p.path === path || p.path === summary.path);
      if (!isKnown) return [{ path: summary.path, summary }, ...all];
      const read = all.map((p) => (p.path === path ? { path: summary.path, summary } : p));
      // Two ways to write the same folder are one project.
      return read.filter((p, at) => read.findIndex((other) => other.path === p.path) === at);
    });
    return summary;
  }, []);

  /** Shows a session, unless the user has opened something else meanwhile. */
  const show = useCallback(
    async (path: string, open: (path: string) => Promise<OpenedSession>) => {
      const turn = ++opening.current;
      setOpenError(null);
      setIsOpening(true);
      try {
        const summary = await readProject(path);
        if (turn !== opening.current) return;
        setActivePath(summary.path);
        const opened = await open(summary.path);
        dispatch({ type: "opened", opened, show: turn === opening.current });
      } catch (error) {
        if (turn !== opening.current) return;
        setActivePath(path);
        dispatch({ type: "leave" });
        setOpenError(errorText(error));
      } finally {
        if (turn === opening.current) setIsOpening(false);
      }
    },
    [dispatch, readProject],
  );
  const newSession = useCallback((path: string) => show(path, api.createSession), [show]);
  const newWorktreeSession = useCallback(
    (path: string) => show(path, (workspace) => api.createWorktreeSession(workspace)),
    [show],
  );

  const [otherModels, setOtherModels] = useState<Record<string, ModelCatalogItem[]>>({});
  const autoSelecting = useRef<string | null>(null);
  const modelsRead = useRef(0);
  const readModels = useCallback(async () => {
    const mine = ++modelsRead.current;
    // The providers are asked for their models, and one can take some seconds to answer.
    const list = api.listModels(activeId, keysAt);
    list.catch(() => {});
    const auth = await api.authStatus(keysAt);
    if (mine !== modelsRead.current) return;
    setProviders(auth);
    const found = await list;
    if (mine !== modelsRead.current) return;
    setModels(found);
    setOtherModels({});
    // After a turn too, as ChatGPT only says then that an account does not have a model.
  }, [activeId, keysAt, snapshot?.needsModel, snapshot?.running]);
  useEffect(() => {
    readModels().catch((error) => dispatch({ type: "failed", text: errorText(error) }));
  }, [readModels, dispatch]);

  // The user can have answered since whether a saved key may be read.
  const isInSettings = overlay?.kind === "settings";
  useEffect(() => {
    if (isInSettings) api.authStatus(keysAt).then(setProviders, () => {});
  }, [isInSettings, keysAt]);

  // Kestrel chooses a model when a provider is connected. This is for a key that came otherwise,
  // such as from the `.env` file of the project.
  useEffect(() => {
    if (!activeId || !snapshot?.needsModel || snapshot.running) {
      autoSelecting.current = null;
      return;
    }
    const auto = defaultModelFor(models);
    if (!auto) return;
    const key = `${activeId}:${auto.choice}`;
    if (autoSelecting.current === key) return;
    autoSelecting.current = key;
    void api.switchModel(activeId, auto.choice).then(
      (next) => dispatch({ type: "snapshot", snapshot: next }),
      () => {
        if (autoSelecting.current === key) autoSelecting.current = null;
      },
    );
  }, [activeId, snapshot?.needsModel, snapshot?.running, models, dispatch]);

  // Only once the user looks for a model, as each provider is asked with the key of the user.
  const isChoosing = overlay?.kind === "model";
  useEffect(() => {
    if (!isChoosing) return;
    let isLate = false;
    for (const { provider, hasCredentials, keyProblem } of providers) {
      // The system would ask for a key again that the user did not let it hand over.
      if (!hasCredentials || keyProblem) continue;
      // Without an answer, there are still those that Kestrel knows.
      api.providerModels(provider, keysAt).then(
        (list) => !isLate && setOtherModels((all) => ({ ...all, [provider]: list })),
        () => {},
      );
    }
    return () => {
      isLate = true;
    };
  }, [isChoosing, providers, keysAt]);

  start.current = () => {
    if (projects.length === 0) return;
    void newSession(projects[0].path);
    // A folder that is gone, such as on a drive that is not connected, stays on the list.
    // A Linux only starts for a project that is opened.
    const others = projects.slice(1).filter((other) => !systemOf(other.path));
    for (const other of others) readProject(other.path).catch(() => {});
  };

  const place = snapshot?.workspace;
  const strip = stripOf(panel, place);
  const openInPanel = (what: Content) => {
    if (!place) return;
    changePanel({ type: "open", place, what });
    setPanelOpen(true);
  };
  const openFileInPanel = useCallback(
    (path: string, line?: number, endLine?: number) => {
      if (!place) return;
      changePanel({ type: "open", place, what: { kind: "file", path, line, endLine } });
      setPanelOpen(true);
    },
    [place],
  );
  const onPanel = (action: PanelAction) => {
    if (action.type === "close" && strip.tabs.length === 1) setPanelOpen(false);
    changePanel(action);
  };
  usePages(panel, changePanel, (text) => dispatch({ type: "failed", text }));

  const openFolder = async () => {
    if (isWindows && isTauriRuntime()) return setOverlay({ kind: "open" });
    const path = await attempt(pickFolder());
    if (path) void newSession(path);
  };
  const forget = (path: string) => {
    const rest = projects.filter((p) => p.path !== path);
    setProjects(rest);
    if (rest.length > 0) {
      void newSession(rest[0].path);
      return;
    }
    opening.current++;
    setActivePath(null);
    setOpenError(null);
    dispatch({ type: "leave" });
  };

  // Shortcuts that work wherever the focus is.
  const shortcuts = useRef<Record<string, () => void>>({});
  shortcuts.current = {
    k: () => setOverlay((now) => (now?.kind === "palette" ? null : { kind: "palette" })),
    n: () => activePath && void newSession(activePath),
    o: () => void openFolder(),
    t: () => openInPanel({ kind: "new" }),
    "`": () => openInPanel({ kind: "terminal" }),
    b: () => projects.length > 0 && showSidebar(!sidebarOpen),
    ",": () => setOverlay({ kind: "settings", section: activePath ? "general" : "models" }),
  };
  /** Closes what is in front: a dialog, a tab beside the conversation, or the window. */
  const closeFront = useRef(() => {});
  closeFront.current = () => {
    if (overlay?.kind === "settings") void closeSettings();
    else if (overlay) setOverlay(null);
    else if (panelOpen && place) onPanel({ type: "close", place, id: strip.activeId });
    else void attempt(api.closeWindow());
  };
  useEffect(() => {
    let isOver = false;
    let stop = () => {};
    void subscribeClose(() => closeFront.current()).then((end) => {
      if (isOver) end();
      else stop = end;
    });
    return () => {
      isOver = true;
      stop();
    };
  }, []);
  const follow = useRef((_url: string) => {});
  follow.current = (url) => {
    if (isLocal(url) && place) openInPanel(pageAt(url));
    else void attempt(openPage(url));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !overlay && isNarrow && panelOpen) {
        e.preventDefault();
        setPanelOpen(false);
        return;
      }
      const act = shortcuts.current[shortcutOf(e) ?? ""];
      if (!act) return;
      e.preventDefault();
      act();
    };
    // Links open in the browser, or beside the conversation if they lead to this computer.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a[href]");
      if (!link) return;
      e.preventDefault();
      follow.current(link.getAttribute("href") ?? "");
    };
    // A file that is dropped beside the composer would replace the app.
    const onDrop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    window.addEventListener("dragover", onDrop);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
      window.removeEventListener("dragover", onDrop);
      window.removeEventListener("drop", onDrop);
    };
  }, [attempt, overlay, isNarrow, panelOpen]);

  // Changes and context, whenever they can be different.
  const steps = view?.steps;
  const running = snapshot?.running;
  /** Nothing was said in it yet. */
  const isNew = view?.items.length === 0 && !running;
  const readInspector = useCallback(
    async (id: string) => {
      const data = await attempt(api.getInspector(id));
      if (data && activeIdRef.current === id) setInspector({ id, data });
    },
    [attempt],
  );
  useEffect(() => {
    if (!activeId) return;
    const timer = window.setTimeout(() => void readInspector(activeId), 250);
    return () => window.clearTimeout(timer);
  }, [activeId, steps, running, readInspector]);
  const details = inspector?.id === activeId ? inspector.data : null;
  const commands = useMemo(() => allCommands(details), [details]);

  // Commands in the background. They end by themselves, so they are looked at now and then.
  const tasks = background?.id === activeId ? background.tasks : NO_TASKS;
  const runningHelpers =
    view?.items.filter((item) => item.kind === "helper" && !item.done).length ?? 0;
  const runningTasks = tasks.filter((task) => task.state === "running").length + runningHelpers;
  const isBusy = running || runningTasks > 0;
  useEffect(() => {
    if (!activeId) return;
    let isLate = false;
    const look = () =>
      api.backgroundTasks(activeId).then(
        (tasks) => !isLate && setBackground({ id: activeId, tasks }),
        () => {},
      );
    void look();
    const timer = isBusy ? window.setInterval(look, 2000) : undefined;
    return () => {
      isLate = true;
      window.clearInterval(timer);
    };
  }, [activeId, isBusy]);
  const stopTask = async (id: string) => {
    if (!activeId) return;
    const tasks = await attempt(api.stopTask(activeId, id));
    if (tasks) setBackground({ id: activeId, tasks });
  };

  // Notify with a quiet toast when a background task or sub-agent completes.
  const prevTaskStates = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const next = new Map<string, string>();
    for (const task of tasks) {
      const key = `${activeId}:${task.id}`;
      const was = prevTaskStates.current.get(key);
      next.set(key, task.state);
      if (was === "running" && task.state !== "running") {
        const label = task.label ?? task.command;
        const ok = task.exitCode === 0 || task.exitCode === null;
        pushToast({
          tone: ok ? "good" : "bad",
          text: `${label} ${task.state === "stopped" ? "stopped" : ok ? "finished" : `exited (${task.exitCode})`}`,
          actionLabel: "View",
          onAction: () => {
            setSelectedBackground({ kind: "task", id: task.id });
            openInPanel({ kind: "backgrounds" });
          },
        });
      }
    }
    prevTaskStates.current = next;
  }, [tasks, activeId, pushToast]);

  const prevHelperDone = useRef<Map<string, boolean>>(new Map());
  useEffect(() => {
    const next = new Map<string, boolean>();
    for (const [sid, session] of Object.entries(state.sessions)) {
      for (const item of session.items) {
        if (item.kind !== "helper") continue;
        const key = `${sid}:${item.helperId}`;
        const wasDone = prevHelperDone.current.get(key);
        next.set(key, item.done);
        if (wasDone === false && item.done) {
          const isOther = sid !== activeId;
          pushToast({
            tone: item.failed ? "bad" : "good",
            text: `${item.role || "Sub-agent"} ${item.failed ? "failed" : "finished"}`,
            actionLabel: isOther ? "Open" : "View",
            onAction: () => {
              if (isOther) {
                const ws = session.snapshot.historyRoot ?? session.snapshot.workspace;
                void show(ws, (p) => api.openSession(p, sid));
              }
              setSelectedBackground({ kind: "helper", id: item.helperId });
              openInPanel({ kind: "backgrounds" });
            },
          });
        }
      }
    }
    prevHelperDone.current = next;
  }, [state.sessions, activeId, pushToast, show]);

  // Titles and new sessions, once a turn is over, in whichever session.
  const runningNow = Object.values(state.sessions)
    .filter((session) => session.snapshot.running)
    .map((session) => session.snapshot.sessionId)
    .join();
  useEffect(() => {
    if (activePath) readProject(activePath).catch(() => {});
  }, [runningNow, activePath, readProject]);

  // The window opened in the middle of a turn. Now all of it is saved.
  const isPartial = view?.partial && !running;
  useEffect(() => {
    if (!isPartial || !activeId || !snapshot) return;
    const root = snapshot.historyRoot ?? snapshot.workspace;
    void attempt(api.openSession(root, activeId)).then((opened) => {
      if (opened) dispatch({ type: "opened", opened, show: false });
    });
  }, [isPartial, activeId, snapshot, attempt, dispatch]);

  const lookupFiles = useCallback(
    (query: string) => (place ? api.listFiles(place, query) : Promise.resolve([])),
    [place],
  );
  const loadUsage = useCallback(() => api.getUsageReport(30, keysAt), [keysAt]);

  const setDraft = (draft: Draft | ((prev: Draft) => Draft)) => {
    if (!activeId) return;
    if (typeof draft === "function") {
      dispatch({ type: "draftUpdate", sessionId: activeId, update: draft });
    } else {
      dispatch({ type: "draft", sessionId: activeId, draft });
    }
  };
  const send = async (steer: boolean) => {
    if (!activeId) return;
    const sessionId = activeId;
    const { text, images } = state.drafts[sessionId] ?? EMPTY_DRAFT;
    dispatch({ type: "draft", sessionId, draft: EMPTY_DRAFT });
    const delivery = await attempt(api.sendMessage(sessionId, text.trim(), images, steer));
    if (delivery) dispatch({ type: "delivered", sessionId, text: text.trim(), delivery });
    else dispatch({ type: "returned", sessionId, messages: [{ text, images }] });
  };
  /** For a command that answers with the session as it is now. */
  const change = async (work: Promise<NonNullable<typeof snapshot>>) => {
    const next = await attempt(work);
    if (next) dispatch({ type: "snapshot", snapshot: next });
  };
  const undo = async () => {
    if (!activeId) return;
    const undone = await attempt(api.undoTurn(activeId));
    if (!undone) return;
    const files = undone.files.length > 0 ? `Put back: ${undone.files.join(", ")}.` : "Nothing to put back.";
    dispatch({
      type: "note",
      sessionId: activeId,
      text: [files, undone.note].filter(Boolean).join("\n"),
    });
    void readInspector(activeId);
  };
  const undoFile = async (filePath: string) => {
    if (!activeId) return;
    const undone = await attempt(api.undoFile(activeId, filePath));
    if (!undone) return;
    const shortName = filePath.split(/[\\/]/).pop() ?? filePath;
    pushToast({
      tone: undone.files.length > 0 ? "good" : "info",
      text: undone.files.length > 0 ? `Reverted ${shortName}` : `Nothing to revert for ${shortName}`,
    });
    void readInspector(activeId);
  };
  const items = view?.items;
  const askToGoBack = useCallback(
    async (item: Own) => {
      if (!activeId || !items) return;
      const earlier = await attempt(api.earlierMessages(activeId));
      if (!earlier) return;
      const number = messageNumber(items, item.id, earlier);
      if (number) setOverlay({ kind: "goBack", item, number });
      else dispatch({ type: "failed", text: "Kestrel can no longer go back to this message." });
    },
    [activeId, items, attempt, dispatch],
  );
  const editAndResend = useCallback(
    async (item: Own, nextText: string) => {
      if (!activeId || !items || !snapshot) return;
      const earlier = await attempt(api.earlierMessages(activeId));
      const number = earlier ? messageNumber(items, item.id, earlier) : null;
      const goBack = async () => {
        if (!number) return true;
        const back = await attempt(api.goBack(activeId, number, item.text, true));
        if (!back) return false;
        dispatch({
          type: "wentBack",
          opened: back.opened,
          message: EMPTY_DRAFT,
          note: "",
        });
        readProject(snapshot.historyRoot ?? snapshot.workspace).catch(() => {});
        return true;
      };
      const send = () => attempt(api.sendMessage(activeId, nextText, item.images, false));
      await resend(activeId, { text: nextText, images: item.images }, { goBack, send }, dispatch);
      void readInspector(activeId);
    },
    [activeId, items, snapshot, attempt, dispatch, readInspector, readProject],
  );
  const exportActiveSession = useCallback(async () => {
    if (!view || !activeId) return;
    const title = titleOf(view);
    if (!isTauriRuntime()) {
      const md = [
        `# ${title}`,
        "",
        ...view.items.flatMap((it) => {
          if (it.kind === "user") return [`## You`, "", it.text, ""];
          if (it.kind === "text") return [`## Kestrel`, "", it.text, ""];
          return [];
        }),
      ].join("\n");
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[^\w-]+/g, "-").slice(0, 50) || "session"}.md`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: "good", text: "Exported session to Markdown" });
      return;
    }
    const file = await attempt(pickExportFile(title));
    if (!file) return;
    const ok = await attempt(api.exportSession(activeId, file).then(() => true));
    if (ok) pushToast({ tone: "good", text: "Exported session to Markdown" });
  }, [view, activeId, attempt, pushToast]);
  const goBack = async (item: Own, number: number, keepFiles: boolean) => {
    setOverlay(null);
    if (!activeId || !snapshot) return;
    const back = await attempt(api.goBack(activeId, number, item.text, keepFiles));
    if (!back) return;
    const files = back.files.length > 0 ? `Put back: ${back.files.join(", ")}.` : "";
    dispatch({
      type: "wentBack",
      opened: back.opened,
      message: { text: item.text, images: item.images },
      note: [files, ...back.notes].filter(Boolean).join("\n"),
    });
    setWentBack((times) => times + 1);
    void readInspector(activeId);
    // The copy is new on the list.
    readProject(snapshot.historyRoot ?? snapshot.workspace).catch(() => {});
  };
  const editQueued = async (id: number) => {
    if (!snapshot) return;
    const { sessionId } = snapshot;
    const message = await attempt(api.unqueueMessage(sessionId, id));
    // It may have started a turn meanwhile.
    if (message) dispatch({ type: "returned", sessionId, messages: [message] });
  };
  const sendQueuedNow = async (id: number) => {
    if (!snapshot) return;
    const { sessionId } = snapshot;
    const message = await attempt(api.unqueueMessage(sessionId, id));
    if (!message) return;
    const { text, images } = message;
    const delivery = await attempt(api.sendMessage(sessionId, text, images, true));
    if (delivery) dispatch({ type: "delivered", sessionId, text, delivery });
    else dispatch({ type: "returned", sessionId, messages: [message] });
  };
  const mergeWorktree = async () => {
    if (!activeId || !snapshot) return;
    const res = await attempt(api.mergeWorktree(activeId, false));
    if (!res) return;
    dispatch({
      type: "note",
      sessionId: activeId,
      text: res.summary,
    });
    const root = snapshot.historyRoot ?? snapshot.workspace;
    if (res.merged && res.cleanedUp) {
      void newSession(root);
    } else {
      void readInspector(activeId);
    }
    readProject(root).catch(() => {});
  };
  const discardWorktree = async () => {
    setOverlay(null);
    if (!activeId || !snapshot) return;
    const root = snapshot.historyRoot ?? snapshot.workspace;
    const ok = await attempt(api.removeWorktree(activeId));
    if (ok === undefined) return;
    void newSession(root);
    readProject(root).catch(() => {});
  };
  /** Uses a session that may not be open yet, without showing it. */
  const opened = async (path: string, id: string) => {
    if (state.sessions[id]) return true;
    const opened = await attempt(api.openSession(path, id));
    if (opened) dispatch({ type: "opened", opened, show: false });
    return opened !== undefined;
  };
  /** Does something after which the session is no longer in this project. */
  const takeAway = async (path: string, id: string, act: Promise<unknown>) => {
    setOverlay(null);
    const isDone = await attempt(act.then(() => true));
    if (isDone) dispatch({ type: "gone", sessionId: id });
    readProject(path).catch(() => {});
    return isDone;
  };
  const act = async (session: MenuSession, what: SessionAct) => {
    if (!activePath) return;
    const { id } = session;
    const path = activePath;
    switch (what) {
      case "rename":
      case "move":
      case "delete":
        setOverlay({ kind: what, session });
        return;
      case "folders":
        if (await opened(path, id)) setOverlay({ kind: "folders", session });
        return;
      case "pin":
        await attempt(api.pinSession(path, id, !session.isPinned));
        break;
      case "fork": {
        if (!(await opened(path, id))) return;
        const copy = await attempt(api.forkSession(id));
        if (copy) dispatch({ type: "opened", opened: copy, show: true });
        break;
      }
      case "export": {
        const file = await attempt(pickExportFile(session.title));
        if (file && (await opened(path, id))) await attempt(api.exportSession(id, file));
        return;
      }
      case "archive":
        if ((await takeAway(path, id, api.archiveSession(path, id, true))) && id === activeId) {
          void newSession(path);
        }
        return;
    }
    readProject(path).catch(() => {});
  };
  const rename = async ({ id }: MenuSession, name: string) => {
    setOverlay(null);
    if (!activePath) return;
    await attempt(api.renameSession(activePath, id, name));
    readProject(activePath).catch(() => {});
  };
  const remove = async ({ id }: MenuSession) => {
    if (!activePath) return;
    const isDone = await takeAway(activePath, id, api.deleteSession(activePath, id));
    if (isDone && id === activeId) void newSession(activePath);
  };
  const move = async ({ id }: MenuSession, to: string | null | undefined) => {
    if (!activePath || !to) return;
    let there = "";
    const moved = api.moveSession(activePath, id, to).then((id) => (there = id));
    const isDone = await takeAway(activePath, id, moved);
    if (!isDone) return;
    // The one on the screen stays there.
    if (id === activeId) void show(to, (path) => api.openSession(path, there));
    else readProject(to).catch(() => {});
  };
  const addFolder = async ({ id }: MenuSession, forProject: boolean) => {
    const folder = await attempt(pickFolder("Add a folder", startOf(activePath)));
    if (folder) await change(api.addFolder(id, folder, forProject));
  };
  const trust = async () => {
    if (!activeId) return;
    const opened = await attempt(api.trustWorkspace(activeId));
    if (opened) dispatch({ type: "opened", opened, show: false });
    void readInspector(activeId);
  };
  const answerApproval = (requestId: number, choice: ApprovalChoice, note?: string) => {
    dispatch({ type: "answered", requestId, at: Date.now() });
    void attempt(api.answerApproval(requestId, choice, note));
  };
  const answerQuestion = (requestId: number, answer: string | null) => {
    dispatch({ type: "answered", requestId, at: Date.now() });
    void attempt(api.answerQuestion(requestId, answer));
  };

  const menuSession = (open: NonNullable<typeof view>): MenuSession => {
    const id = open.snapshot.sessionId;
    const saved = project?.summary?.sessions.find((session) => session.id === id);
    return {
      id,
      title: titleOf(open),
      isPinned: saved?.isPinned ?? false,
      isSaved: saved !== undefined,
    };
  };
  const approval = state.approvals.find((ask) => ask.sessionId === activeId);
  const question = state.questions.find((ask) => ask.sessionId === activeId);
  const carryOut = async ({ name, argument }: OwnCommand) => {
    if (!view || !activeId || !activePath) return;
    const say = (text: string) => dispatch({ type: "note", sessionId: activeId, text });
    const settings = (section: SettingsSection) => setOverlay({ kind: "settings", section });
    const session = menuSession(view);
    switch (name) {
      case "diff":
        return openInPanel({ kind: "changes" });
      case "tasks":
        return openInPanel({ kind: "backgrounds" });
      case "undo":
        return undo();
      case "redo": {
        const files = await attempt(api.redoTurn(activeId));
        if (!files) return;
        say(files.length > 0 ? `Brought back: ${files.join(", ")}.` : "Nothing to bring back.");
        return void readInspector(activeId);
      }
      case "compact":
        if (view.snapshot.turnsCompleted === 0) return say("There is nothing to summarize yet.");
        return void attempt(api.compactSession(activeId, argument || null));
      case "copy": {
        const isCode = argument === "code";
        const text = lastReply(view.items, isCode);
        if (text === null) return say(isCode ? "The last reply has no code." : "There is no reply yet.");
        const isDone = await attempt(navigator.clipboard.writeText(text).then(() => true));
        return isDone && say(isCode ? "Copied the last code." : "Copied the last reply.");
      }
      case "plan":
        return say(lastPlan(view.items) ?? "There is no plan at the moment.");
      case "thinking":
        return say("This model has no levels of thinking to choose from.");
      case "rewind": {
        const last = view.items.findLast((item): item is Own => item.kind === "user");
        return last ? askToGoBack(last) : say("There is no message to go back to yet.");
      }
      case "clear":
        return void newSession(activePath);
      case "resume":
        // It has to be there first.
        flushSync(() => showSidebar(true));
        return document.getElementById("find-session")?.focus();
      case "rename":
        if (session.isSaved && argument) return rename(session, argument);
      // falls through
      case "pin":
      case "fork":
      case "archive":
      case "export":
        return session.isSaved ? act(session, name) : say("Nothing has been said in this session yet.");
      case "add-dir":
        if (!argument) return addFolder(session, false);
        return change(api.addFolder(activeId, argument, false));
      case "remove-dir":
        return act(session, "folders");
      case "theme": {
        const wanted = argument.toLowerCase();
        if (wanted === "light" || wanted === "dark" || wanted === "system") return setTheme(wanted);
        return settings("general");
      }
      case "limit":
        return settings("general");
      case "memory":
        return settings("memory");
      case "skills":
        return settings("skills");
      case "plugins":
        return settings("integrations");
      case "agents":
        return settings("data");
      case "models":
      case "login":
        return settings("models");
    }
  };
  const model = models.find((m) => m.spec === (snapshot?.nextModel ?? snapshot?.model));
  const openModels = useCallback(() => setOverlay({ kind: "settings", section: "models" }), []);
  const continueAfterLimit = useCallback(() => {
    if (!activeId || running) return;
    const sessionId = activeId;
    void (async () => {
      const delivery = await attempt(
        api.sendMessage(sessionId, CONTINUE_AFTER_LIMIT_MESSAGE, [], false),
      );
      if (delivery) {
        dispatch({ type: "delivered", sessionId, text: CONTINUE_AFTER_LIMIT_MESSAGE, delivery });
      }
    })();
  }, [activeId, running, attempt, dispatch]);
  const chooseModel = useCallback(
    (isChoosing: boolean) =>
      setOverlay((now) => (isChoosing ? { kind: "model" } : now?.kind === "model" ? null : now)),
    [],
  );
  const searchSessions = useCallback(
    (words: string) => (activePath ? api.searchSessions(activePath, words) : Promise.resolve([])),
    [activePath],
  );

  /** Whether settings were changed that the open session does not follow yet. */
  const isBehind = useRef(false);
  const closeSettings = async () => {
    setOverlay(null);
    if (!isBehind.current) return;
    isBehind.current = false;
    // One that works follows with its next message.
    if (activeId && !running) {
      const opened = await attempt(api.renewSession(activeId));
      if (opened) dispatch({ type: "opened", opened, show: false });
      void readInspector(activeId);
    }
    void attempt(readModels());
  };

  // Beside the panel, as a page in it would lie above them.
  const failures = state.failures.length > 0 && (
    <div role="alert" className="absolute top-3 left-1/2 z-40 flex w-[min(560px,90%)] -translate-x-1/2 flex-col gap-2">
      {state.failures.map((failure) => (
        <div key={failure.id} className="k-notice k-notice-bad flex-nowrap! shadow-k-md">
          <p className="can-select">{failure.text}</p>
          <IconButton label="Close" onClick={() => dispatch({ type: "dismissed", id: failure.id })}>
            <CloseIcon />
          </IconButton>
        </div>
      ))}
    </div>
  );

  return (
    <div className="relative flex h-full overflow-hidden">
      {projects.length > 0 && (
        <SidebarButton
          isOpen={sidebarOpen}
          isWaiting={[...waitingSessions(state)].some((id) => id !== activeId)}
          onToggle={() => showSidebar(!sidebarOpen)}
        />
      )}
      {projects.length > 0 && sidebarOpen && (
        <Sidebar
          projects={projects}
          active={project}
          desk={state}
          onOpenFolder={() => void openFolder()}
          onSelectProject={(path) => void newSession(path)}
          onForgetProject={forget}
          onNewSession={() => activePath && void newSession(activePath)}
          onNewWorktreeSession={() => activePath && void newWorktreeSession(activePath)}
          onOpenSession={(id) =>
            activePath && void show(activePath, (path) => api.openSession(path, id))
          }
          onSearch={searchSessions}
          menuFor={menu?.from === "sidebar" ? menu.session.id : null}
          onMenu={(session, place) => setMenu(place && { from: "sidebar", place, session })}
          onOpenSettings={() =>
            setOverlay({ kind: "settings", section: activePath ? "general" : "models" })
          }
          onOpenFolders={
            view ? () => setOverlay({ kind: "folders", session: menuSession(view) }) : undefined
          }
          linkedFolderCount={snapshot?.folders.length ?? 0}
          updater={updater}
          onOpenUpdates={() => setOverlay({ kind: "settings", section: "about" })}
        />
      )}
      {projects.length === 0 && (
        <Welcome
          hasKey={providers.some((p) => p.hasCredentials)}
          system={firstSystem}
          onSystem={setFirstSystem}
          onOpen={(path) => void newSession(path)}
          onOpenFolder={() => void openFolder()}
          onOpenKeys={openModels}
        />
      )}
      {projects.length > 0 && (
        <main className={`relative flex min-w-0 flex-1 overflow-hidden bg-k-surface ${sidebarOpen ? "border-l border-k-border" : ""}`}>
          <div className="relative flex min-w-0 flex-1 flex-col">
            {failures}
            <SessionHeader
              key={activeId}
              view={view}
              isAtEdge={!sidebarOpen}
              panelOpen={panelOpen}
              onTogglePanel={() => setPanelOpen(!panelOpen)}
              isMenuOpen={menu?.from === "header"}
              onMenu={(place) =>
                setMenu(place && view && { from: "header", place, session: menuSession(view) })
              }
              onOpenPalette={() => setOverlay({ kind: "palette" })}
              onExport={() => void exportActiveSession()}
              onMergeWorktree={() => void mergeWorktree()}
              onDiscardWorktree={() => setOverlay({ kind: "discard" })}
            />
            {!view && !openError && isOpening && (
              <div className="flex flex-1 items-center justify-center">
                <Working>{activeSystem ? `Starting in ${activeSystem}…` : "Starting session…"}</Working>
              </div>
            )}
            {openError && project && (
              <div className="flex flex-1 flex-col items-start justify-center gap-4 px-[12%]">
                <h2 className="text-k-hero leading-tight font-semibold tracking-[-0.02em]">
                  {projectName(project)} could not be opened
                </h2>
                <div role="alert" className="k-notice k-notice-bad max-w-[70ch]">
                  <p className="can-select whitespace-pre-wrap">{openError}</p>
                </div>
                <Button variant="primary" onClick={() => void newSession(project.path)}>
                  Try again
                </Button>
              </div>
            )}
            {view && snapshot && (
              <>
                {isNew ? (
                  <FirstMessage project={project ? projectName(project) : "this project"} />
                ) : (
                  <ChatView
                    key={activeId}
                    view={view}
                    isAsking={Boolean(approval || question)}
                    onOpenKeys={openModels}
                    onContinue={continueAfterLimit}
                    onGoBack={askToGoBack}
                    onEditAndResend={(item, nextText) => void editAndResend(item, nextText)}
                    onOpenHelper={(helperId) => {
                      setSelectedBackground({ kind: "helper", id: helperId });
                      openInPanel({ kind: "backgrounds" });
                    }}
                    onOpenFile={openFileInPanel}
                    onOpenDiff={() => openInPanel({ kind: "changes" })}
                    canUndo={Boolean(details?.canUndo)}
                    onUndo={() => void undo()}
                    onUndoFile={(path) => void undoFile(path)}
                  />
                )}
                <div className="k-scroll flex max-h-[55%] shrink-0 flex-col gap-2 overflow-y-auto px-6 pb-2 empty:hidden *:mx-auto *:w-full *:max-w-[740px]" aria-live="polite">
                  {snapshot.untrustedSettings.length > 0 && (
                    <div className="k-notice">
                      <p>
                        This project comes with settings that Kestrel leaves out until you trust it:{" "}
                        {snapshot.untrustedSettings.join(", ")}.
                      </p>
                      <Button size="sm" disabled={running} onClick={() => void trust()}>
                        Trust these settings
                      </Button>
                    </div>
                  )}
                  {approval && (
                    <ApprovalCard
                      key={approval.requestId}
                      actionSummary={approval.actionSummary}
                      alwaysLabel={approval.alwaysLabel}
                      saveLabel={approval.saveLabel}
                      risk={approval.risk}
                      usesNetwork={approval.usesNetwork}
                      targetPath={approval.targetPath}
                      onDecide={(choice, note) => answerApproval(approval.requestId, choice, note)}
                    />
                  )}
                  {question && (
                    <QuestionCard
                      key={question.requestId}
                      text={question.text}
                      options={question.options}
                      server={question.server ?? undefined}
                      url={question.url ?? undefined}
                      renderText={(text) => (
                        <MarkdownView text={text} onOpenFile={openFileInPanel} />
                      )}
                      onOpenPage={(url) => void attempt(openPage(url))}
                      onAnswer={(answer) => answerQuestion(question.requestId, answer)}
                    />
                  )}
                </div>
                <Composer
                  key={wentBack}
                  view={view}
                  draft={state.drafts[snapshot.sessionId] ?? EMPTY_DRAFT}
                  commands={commands}
                  isNew={Boolean(isNew)}
                  onCommand={(command) => void carryOut(command)}
                  cannotSee={model?.supportsVision === false}
                  onDraft={setDraft}
                  hasApproval={Boolean(approval)}
                  onDenyApproval={(note) => approval && answerApproval(approval.requestId, "deny", note)}
                  onLookupFiles={lookupFiles}
                  onSend={(steer) => void send(steer)}
                  onUnqueue={(id) => void attempt(api.unqueueMessage(snapshot.sessionId, id))}
                  onSendQueuedNow={(msg) => void sendQueuedNow(msg.id)}
                  onEditQueued={(msg) => void editQueued(msg.id)}
                  onStop={() => void attempt(api.stopTurn(snapshot.sessionId))}
                  onModeChange={(mode) => void change(api.setPermissionMode(snapshot.sessionId, mode))}
                  onThinkingChange={(level) =>
                    void change(api.setThinkingLevel(snapshot.sessionId, level))
                  }
                  models={models}
                  otherModels={otherModels}
                  isChoosingModel={isChoosing}
                  onChoosingModel={chooseModel}
                  onModelChange={(model) => void change(api.switchModel(snapshot.sessionId, model))}
                  onConnect={openModels}
                  contextParts={details?.contextParts ?? []}
                  onCompact={() => void attempt(api.compactSession(snapshot.sessionId))}
                  onLoadUsage={loadUsage}
                  runningTasks={runningTasks}
                  onShowTasks={() => openInPanel({ kind: "backgrounds" })}
                  onProblem={(text) => dispatch({ type: "failed", text })}
                />
                {isNew && (
                  <Ideas
                    onChoose={(text) => {
                      setDraft({ ...(state.drafts[snapshot.sessionId] ?? EMPTY_DRAFT), text });
                    }}
                  />
                )}
              </>
            )}
          </div>
          <ToastStack toasts={toasts} onDismiss={dismissToast} />
          {panelOpen && view && snapshot && (
            <>
              {isNarrow && (
                <div
                  className="absolute inset-0 z-10 bg-black/50"
                  aria-hidden="true"
                  onClick={() => setPanelOpen(false)}
                />
              )}
              <SidePanel
                strip={strip}
                onPanel={onPanel}
                terminals={terminals}
                terminalTabs={terminalTabsOf(terminalTabs, snapshot.workspace)}
                onTerminalTabs={dispatchTerminalTabs}
                onTerminal={dispatchTerminal}
                selectedBackground={selectedBackground}
                onSelectBackground={setSelectedBackground}
                isCovered={overlay !== null || (state.failures.length > 0 && isNarrow)}
                onClose={isNarrow ? () => setPanelOpen(false) : undefined}
                onLookupFiles={lookupFiles}
                onOpenOutside={(url) => void attempt(openPage(url))}
                view={view}
                data={details}
                tasks={tasks}
                onUndo={() => void undo()}
                onUndoFile={(path) => void undoFile(path)}
                onStopTask={(id) => void stopTask(id)}
              />
            </>
          )}
        </main>
      )}

      {projects.length === 0 && failures}
      {overlay?.kind === "settings" && (
        <SettingsDialog
          section={overlay.section}
          onSection={(section) => setOverlay({ kind: "settings", section })}
          workspace={openError ? null : activePath}
          keysAt={keysAt}
          projects={projects}
          projectName={project ? projectName(project) : ""}
          theme={theme}
          onTheme={setTheme}
          updater={updater}
          providers={providers}
          models={models}
          onConnected={readModels}
          problems={[...(details?.mcpProblems ?? []), ...(snapshot?.notes ?? [])]}
          onChanged={() => {
            isBehind.current = true;
          }}
          onSessions={() => void (activePath && readProject(activePath).catch(() => {}))}
          onClose={() => void closeSettings()}
        />
      )}
      {menu && (
        <SessionMenu
          key={`${menu.session.id} ${menu.place.x} ${menu.place.y}`}
          session={menu.session}
          place={menu.place}
          isBusy={state.sessions[menu.session.id]?.snapshot.running ?? false}
          onAct={(what) => void act(menu.session, what)}
          onClose={() => setMenu(null)}
        />
      )}
      {overlay?.kind === "rename" && (
        <RenameDialog
          title={overlay.session.title}
          onRename={(name) => void rename(overlay.session, name)}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "delete" && (
        <DeleteDialog
          title={overlay.session.title}
          onDelete={() => void remove(overlay.session)}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "open" && (
        <OpenProjectDialog
          initial={activeSystem}
          onOpen={(path) => {
            setOverlay(null);
            void newSession(path);
          }}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "discard" && (
        <DiscardDialog
          branch={snapshot?.worktreeBranch ?? null}
          onDiscard={() => void discardWorktree()}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "move" && (
        <MoveDialog
          projects={projects.filter(
            (other) =>
              other.path !== activePath && systemOf(other.path) === systemOf(activePath),
          )}
          onMove={(path) => void move(overlay.session, path)}
          onChooseFolder={() =>
            void attempt(pickFolder("Move to project", startOf(activePath))).then((path) => move(overlay.session, path))
          }
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "folders" && state.sessions[overlay.session.id] && (
        <FoldersDialog
          folders={state.sessions[overlay.session.id].snapshot.folders}
          project={project ? projectName(project) : "this project"}
          onAdd={(forProject) => void addFolder(overlay.session, forProject)}
          onRemove={(path) => void change(api.removeFolder(overlay.session.id, path))}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "goBack" && (
        <GoBackDialog
          onGoBack={(keepFiles) => void goBack(overlay.item, overlay.number, keepFiles)}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === "palette" && (
        <CommandPalette
          hasSession={Boolean(view && snapshot)}
          hasWorkspace={Boolean(activePath)}
          sessions={project?.summary?.sessions ?? []}
          activeSessionId={activeId}
          projects={projects}
          activePath={activePath}
          onLookupFiles={lookupFiles}
          onSwitchModel={() => setOverlay({ kind: "model" })}
          onNewSession={() => activePath && void newSession(activePath)}
          onNewWorktreeSession={() => activePath && void newWorktreeSession(activePath)}
          onOpenFolder={() => void openFolder()}
          onOpenSession={(id) =>
            activePath && void show(activePath, (path) => api.openSession(path, id))
          }
          onSelectProject={(path) => void newSession(path)}
          onOpenFile={(filePath) => openFileInPanel(filePath)}
          onOpenPanel={(kind) => openInPanel({ kind })}
          onExport={view && view.items.length > 0 ? () => void exportActiveSession() : undefined}
          onCompact={
            snapshot && snapshot.turnsCompleted > 0
              ? () => void attempt(api.compactSession(snapshot.sessionId))
              : undefined
          }
          onOpenSettings={() =>
            setOverlay({ kind: "settings", section: activePath ? "general" : "models" })
          }
          onClose={() => setOverlay(null)}
        />
      )}
    </div>
  );
}
