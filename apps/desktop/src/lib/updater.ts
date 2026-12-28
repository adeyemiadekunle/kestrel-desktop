import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./names";

const AUTO_UPDATE_KEY = "kestrel-desktop-auto-update";
const INITIAL_DELAY_MS = 5_000;
const RECHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "upToDate"
  | "error";

export interface UpdaterState {
  status: UpdaterStatus;
  version: string | null;
  notes: string | null;
  progress: number | null;
  error: string | null;
}

export interface UpdaterController {
  state: UpdaterState;
  autoCheck: boolean;
  setAutoCheck: (enabled: boolean) => void;
  checkNow: () => Promise<void>;
  installNow: () => Promise<void>;
}

const INITIAL_STATE: UpdaterState = {
  status: "idle",
  version: null,
  notes: null,
  progress: null,
  error: null,
};

export function loadAutoUpdate(storage?: Pick<Storage, "getItem">): boolean {
  try {
    const store = storage ?? window.localStorage;
    return store.getItem(AUTO_UPDATE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveAutoUpdate(enabled: boolean, storage?: Pick<Storage, "setItem">): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(AUTO_UPDATE_KEY, enabled ? "true" : "false");
  } catch {
    // Without storage, the preference holds for this run only.
  }
}

export function downloadPercent(downloaded: number, total: number | undefined): number | null {
  if (!total || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((downloaded / total) * 100)));
}

export function updaterSummary(state: UpdaterState): string {
  switch (state.status) {
    case "checking":
      return "Checking for updates…";
    case "available":
      return state.version
        ? `Version ${state.version} is ready to install.`
        : "An update is ready to install.";
    case "downloading":
      return state.progress !== null
        ? `Downloading update (${state.progress}%)…`
        : "Downloading update…";
    case "installing":
      return "Installing update and restarting…";
    case "upToDate":
      return "You’re on the latest version.";
    case "error":
      return "Could not check for updates.";
    default:
      return "Checks signed releases on GitHub.";
  }
}

export function useUpdater(): UpdaterController {
  const [autoCheck, setAutoCheckState] = useState<boolean>(() => loadAutoUpdate());
  const [state, setState] = useState<UpdaterState>(INITIAL_STATE);
  const pending = useRef<Update | null>(null);
  const inFlight = useRef(false);

  const replacePending = useCallback((next: Update | null) => {
    const prev = pending.current;
    pending.current = next;
    if (prev && prev !== next) void prev.close().catch(() => {});
  }, []);

  useEffect(() => () => replacePending(null), [replacePending]);

  const setAutoCheck = useCallback((enabled: boolean) => {
    setAutoCheckState(enabled);
    saveAutoUpdate(enabled);
  }, []);

  const runCheck = useCallback(
    async (silent: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (!silent) {
        setState((prev) => ({ ...prev, status: "checking", error: null }));
      }
      try {
        const update = await check();
        if (update) {
          replacePending(update);
          setState({
            status: "available",
            version: update.version,
            notes: update.body ?? null,
            progress: null,
            error: null,
          });
        } else {
          replacePending(null);
          setState((prev) => ({
            ...INITIAL_STATE,
            status: silent && prev.status === "idle" ? "idle" : "upToDate",
          }));
        }
      } catch (error) {
        if (!silent) {
          setState((prev) => ({
            ...prev,
            status: "error",
            progress: null,
            error: errorText(error),
          }));
        }
      } finally {
        inFlight.current = false;
      }
    },
    [replacePending],
  );

  const checkNow = useCallback(() => runCheck(false), [runCheck]);

  const installNow = useCallback(async () => {
    const update = pending.current;
    if (!update || inFlight.current) return;
    inFlight.current = true;
    let total: number | undefined;
    let downloaded = 0;
    setState((prev) => ({ ...prev, status: "downloading", progress: 0, error: null }));
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          downloaded = 0;
          setState((prev) => ({
            ...prev,
            status: "downloading",
            progress: downloadPercent(0, total),
          }));
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setState((prev) => ({
            ...prev,
            status: "downloading",
            progress: downloadPercent(downloaded, total),
          }));
        } else if (event.event === "Finished") {
          setState((prev) => ({ ...prev, status: "installing", progress: 100 }));
        }
      });
      setState((prev) => ({ ...prev, status: "installing", progress: 100 }));
      await relaunch();
    } catch (error) {
      setState((prev) => ({
        ...prev,
        status: "error",
        progress: null,
        error: errorText(error),
      }));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const isProd = (import.meta as { env?: { PROD?: boolean } }).env?.PROD === true;
    if (!autoCheck || !isProd) return;
    const initial = window.setTimeout(() => void runCheck(true), INITIAL_DELAY_MS);
    const periodic = window.setInterval(() => void runCheck(true), RECHECK_INTERVAL_MS);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(periodic);
    };
  }, [autoCheck, runCheck]);

  return { state, autoCheck, setAutoCheck, checkNow, installNow };
}
