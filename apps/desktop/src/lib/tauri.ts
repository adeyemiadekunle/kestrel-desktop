import type { ApprovalChoice } from "@kestrel-code/ui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AtWork,
  Delivery,
  DirEntry,
  FoundInSession,
  FoundSkills,
  GitHubStatus,
  GitLabStatus,
  PageCode,
  InspectorSnapshot,
  ModelCatalogItem,
  OpenedSession,
  OpenInteractions,
  PermissionMode,
  PromptImage,
  ProviderAuthStatus,
  SessionListItem,
  SessionSnapshot,
  SettingsChange,
  SettingsView,
  ShownFile,
  TerminalExitEvent,
  TerminalOutputEvent,
  TerminalRunResult,
  TerminalShell,
  UndoneTurn,
  WentBack,
  EarlierMessage,
  BackgroundTask,
  UsageReport,
  WorkspaceSummary,
  WorktreeMergeResult,
} from "../types";
import type { DeskAction } from "./desk";
import { ownPath, systemOf } from "./places";
import {
  DEMO_FOLDER,
  DEMO_WORKSPACE,
  isTauriRuntime,
  subscribeWebPreview,
  subscribeWebPreviewTerminal,
  webPreviewApi,
} from "./webPreview";

const nativeApi = {
  /** For what the system draws of the window. `null` follows the system. */
  setWindowTheme: (theme: "light" | "dark" | null) => getCurrentWindow().setTheme(theme),
  openWorkspace: (path: string) => invoke<WorkspaceSummary>("open_workspace", { path }),
  trustWorkspace: (sessionId: string) => invoke<OpenedSession>("trust_workspace", { sessionId }),
  createSession: (workspace: string) => invoke<OpenedSession>("create_session", { workspace }),
  createWorktreeSession: (workspace: string, label: string | null = null) =>
    invoke<OpenedSession>("create_worktree_session", { workspace, label }),
  mergeWorktree: (sessionId: string, commit = false) =>
    invoke<WorktreeMergeResult>("merge_worktree", { sessionId, commit }),
  removeWorktree: (sessionId: string) => invoke<void>("remove_worktree", { sessionId }),
  openSession: (workspace: string, sessionId: string) =>
    invoke<OpenedSession>("open_session", { workspace, sessionId }),
  forkSession: (sessionId: string) => invoke<OpenedSession>("fork_session", { sessionId }),
  renameSession: (workspace: string, sessionId: string, name: string) =>
    invoke<void>("rename_session", { workspace, sessionId, name }),
  pinSession: (workspace: string, sessionId: string, on: boolean) =>
    invoke<void>("pin_session", { workspace, sessionId, on }),
  archiveSession: (workspace: string, sessionId: string, on: boolean) =>
    invoke<void>("archive_session", { workspace, sessionId, on }),
  archivedSessions: (workspace: string) =>
    invoke<SessionListItem[]>("archived_sessions", { workspace }),
  deleteSession: (workspace: string, sessionId: string) =>
    invoke<void>("delete_session", { workspace, sessionId }),
  moveSession: (workspace: string, sessionId: string, to: string) =>
    invoke<string>("move_session", { workspace, sessionId, to }),
  addFolder: (sessionId: string, folder: string, forProject: boolean) =>
    invoke<SessionSnapshot>("add_folder", { sessionId, folder, forProject }),
  removeFolder: (sessionId: string, folder: string) =>
    invoke<SessionSnapshot>("remove_folder", { sessionId, folder }),
  compactSession: (sessionId: string, focus: string | null = null) =>
    invoke<void>("compact_session", { sessionId, focus }),
  exportSession: (sessionId: string, path: string) =>
    invoke<void>("export_session", { sessionId, path }),
  getUsageReport: (days: number, workspace: string | null) =>
    invoke<UsageReport>("get_usage_report", { days, workspace }),
  sendMessage: (sessionId: string, text: string, images: PromptImage[], steer: boolean) =>
    invoke<Delivery>("send_message", { sessionId, text, images, steer }),
  unqueueMessage: (sessionId: string, messageId: number) =>
    invoke<{ text: string; images: PromptImage[] } | null>("unqueue_message", { sessionId, messageId }),
  stopTurn: (sessionId: string) => invoke<boolean>("stop_turn", { sessionId }),
  switchModel: (sessionId: string, model: string) =>
    invoke<SessionSnapshot>("switch_model", { sessionId, model }),
  setPermissionMode: (sessionId: string, mode: PermissionMode) =>
    invoke<SessionSnapshot>("set_permission_mode", { sessionId, mode }),
  setThinkingLevel: (sessionId: string, level: string | null) =>
    invoke<SessionSnapshot>("set_thinking_level", { sessionId, level }),
  redoTurn: (sessionId: string) => invoke<string[]>("redo_turn", { sessionId }),
  undoTurn: (sessionId: string) => invoke<UndoneTurn>("undo_turn", { sessionId }),
  undoFile: (sessionId: string, path: string) =>
    invoke<UndoneTurn>("undo_file", { sessionId, path }),
  earlierMessages: (sessionId: string) =>
    invoke<EarlierMessage[]>("earlier_messages", { sessionId }),
  /** `number` counts from the last message, which is 1. */
  goBack: (sessionId: string, number: number, text: string, keepFiles: boolean) =>
    invoke<WentBack>("go_back", { sessionId, number, text, keepFiles }),
  backgroundTasks: (sessionId: string) =>
    invoke<BackgroundTask[]>("background_tasks", { sessionId }),
  stopTask: (sessionId: string, task: string) =>
    invoke<BackgroundTask[]>("stop_task", { sessionId, task }),
  getInspector: (sessionId: string) => invoke<InspectorSnapshot>("get_inspector", { sessionId }),
  // Keys and sign-ins belong to the system that the project is in.
  listModels: (sessionId: string | null, workspace: string | null) =>
    invoke<ModelCatalogItem[]>("list_models", { sessionId, workspace }),
  listFiles: (workspace: string, query: string) =>
    invoke<string[]>("list_workspace_files", { workspace, query }),
  listDirectory: (workspace: string, dir: string) =>
    invoke<DirEntry[]>("list_directory", { workspace, dir }),
  readFile: (workspace: string, file: string) =>
    invoke<ShownFile>("read_file", { workspace, file }),
  /** The Linux systems that Windows has in WSL. `null` on other computers. */
  environments: () => invoke<{ distros: string[] } | null>("environments"),
  environmentHome: (distro: string) => invoke<string>("environment_home", { distro }),
  /** The path to use for a folder if a project in it is to run in this Linux. */
  placeInEnvironment: (path: string, distro: string) =>
    invoke<string>("place_in_environment", { path, distro }),
  terminalShells: () => invoke<TerminalShell[]>("terminal_shells"),
  terminalRun: (
    terminalId: string,
    workspace: string,
    cwd: string | null,
    command: string,
    shell: string | null,
  ) =>
    invoke<TerminalRunResult>("terminal_run", {
      terminalId,
      workspace,
      cwd,
      command,
      shell,
    }),
  terminalInput: (terminalId: string, text: string) =>
    invoke<boolean>("terminal_input", { terminalId, text }),
  terminalKill: (terminalId: string) => invoke<boolean>("terminal_kill", { terminalId }),
  openInteractions: () => invoke<OpenInteractions>("open_interactions"),
  answerApproval: (requestId: number, choice: ApprovalChoice, note?: string) =>
    invoke<boolean>("answer_approval", { requestId, choice, note: note ?? null }),
  answerQuestion: (requestId: number, answer: string | null) =>
    invoke<boolean>("answer_question", { requestId, answer }),
  searchSessions: (workspace: string, words: string) =>
    invoke<FoundInSession[]>("search_sessions", { workspace, words }),
  renewSession: (sessionId: string) => invoke<OpenedSession>("renew_session", { sessionId }),
  getSettings: (workspace: string) => invoke<SettingsView>("get_settings", { workspace }),
  changeSettings: (workspace: string, change: SettingsChange) =>
    invoke<SettingsView>("change_settings", { workspace, change }),
  findSkills: (workspace: string, source: string) =>
    invoke<FoundSkills>("find_skills", { workspace, source }),
  showInFolder: (workspace: string, what: "settings" | "sessions") =>
    invoke<void>("show_in_folder", { workspace, what }),
  signInToServer: (workspace: string, server: string) =>
    invoke<void>("sign_in_to_server", { workspace, server }),
  tryServer: (workspace: string, server: string) =>
    invoke<string[]>("try_server", { workspace, server }),
  authStatus: (workspace: string | null) =>
    invoke<ProviderAuthStatus[]>("auth_status", { workspace }),
  /** With `check`, only a key that works is saved. */
  authSave: (provider: string, key: string, check: boolean, workspace: string | null) =>
    invoke<void>("auth_save", { provider, key, check, workspace }),
  /** `name` is a provider, or `chatgpt`. */
  authRemove: (name: string, workspace: string | null) =>
    invoke<void>("auth_remove", { name, workspace }),
  /** Uses this one of two that are saved. */
  authUse: (name: string, workspace: string | null) => invoke<void>("auth_use", { name, workspace }),
  providerSignIn: (provider: string, workspace: string | null) =>
    invoke<void>("provider_sign_in", { provider, workspace }),
  setProviderPlace: (provider: string, value: string, workspace: string | null) =>
    invoke<void>("set_provider_place", { provider, value, workspace }),
  providerModels: (provider: string, workspace: string | null) =>
    invoke<ModelCatalogItem[]>("provider_models", { provider, workspace }),
  githubStatus: (workspace: string) => invoke<GitHubStatus>("github_status", { workspace }),
  githubStart: (workspace: string) => invoke<PageCode>("github_start", { workspace }),
  githubFinish: (workspace: string) => invoke<GitHubStatus>("github_finish", { workspace }),
  githubSignOut: (workspace: string) => invoke<GitHubStatus>("github_sign_out", { workspace }),
  versions: () => invoke<{ app: string; kestrel: string }>("versions"),
  /** How much would stop with the app, in all sessions. */
  atWork: () => invoke<AtWork>("at_work"),
  /** The app asks first if something is at work. */
  closeWindow: () => getCurrentWindow().close(),
  githubCancel: (workspace: string) => invoke<void>("github_cancel", { workspace }),
  gitlabStatus: (workspace: string) => invoke<GitLabStatus>("gitlab_status", { workspace }),
  gitlabStart: (workspace: string, host: string) =>
    invoke<PageCode>("gitlab_start", { workspace, host }),
  gitlabFinish: (workspace: string) => invoke<GitLabStatus>("gitlab_finish", { workspace }),
  gitlabCancel: (workspace: string) => invoke<void>("gitlab_cancel", { workspace }),
  gitlabSignOut: (workspace: string, host: string) =>
    invoke<GitLabStatus>("gitlab_sign_out", { workspace, host }),
};

export const api: typeof nativeApi = new Proxy(nativeApi, {
  get(target, prop, receiver) {
    if (!isTauriRuntime() && prop in webPreviewApi) {
      return Reflect.get(webPreviewApi, prop, webPreviewApi);
    }
    return Reflect.get(target, prop, receiver);
  },
});

/** `start` is the folder that the dialog shows first. */
export async function pickFolder(
  title = "Open a project folder",
  start?: string,
): Promise<string | null> {
  if (!isTauriRuntime()) return DEMO_WORKSPACE;
  const chosen = await open({ directory: true, multiple: false, title, defaultPath: start });
  return typeof chosen === "string" ? chosen : null;
}

/** Asks for a folder that the settings of a project can name, as its own system calls it. */
export async function pickFolderFor(workspace: string, title: string): Promise<string | null> {
  if (!isTauriRuntime()) return DEMO_FOLDER;
  const system = systemOf(workspace);
  // Next to the project, as what is in it needs no adding.
  if (!system) return pickFolder(title, workspace.replace(/[\\/][^\\/]+[\\/]?$/, "") || undefined);
  const chosen = await pickFolder(title, workspace);
  if (!chosen) return null;
  const place = await api.placeInEnvironment(chosen, system);
  if (systemOf(place)?.toLowerCase() !== system.toLowerCase()) {
    throw new Error(`${chosen} is in another Linux than ${system}.`);
  }
  return ownPath(place);
}

export function pickExportFile(title: string): Promise<string | null> {
  if (!isTauriRuntime()) return Promise.resolve(null);
  const name = title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "session";
  return save({
    title: "Export this session",
    defaultPath: `${name}.md`,
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
}

/** Opens a page in the user's browser. */
export function openPage(url: string): Promise<void> {
  if (!/^(https?|mailto):/i.test(url)) {
    return Promise.reject(new Error("Only web pages can be opened from here."));
  }
  if (!isTauriRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return Promise.resolve();
  }
  return openUrl(url);
}

/** Events of the backend, and the action that each of them is. */
const EVENTS: Record<string, (payload: never) => DeskAction> = {
  "session-changed": (snapshot: SessionSnapshot) => ({ type: "snapshot", snapshot }),
  "message-started": (p: { sessionId: string; text: string; images: PromptImage[] }) => ({
    type: "started",
    at: Date.now(),
    ...p,
  }),
  "harness-event": (p: { sessionId: string; event: { type: string } }) => ({
    ...p,
    type: "harness",
    at: Date.now(),
  }),
  "turn-error": (p: { sessionId: string; error: string }) => ({
    type: "turnError",
    at: Date.now(),
    ...p,
  }),
  "messages-returned": (p: {
    sessionId: string;
    messages: Array<{ text: string; images: PromptImage[] }>;
  }) => ({ type: "returned", ...p }),
  "approval-request": (approval: OpenInteractions["approvals"][0]) => ({
    type: "asked",
    approvals: [approval],
    questions: [],
    at: Date.now(),
  }),
  "question-request": (question: OpenInteractions["questions"][0]) => ({
    type: "asked",
    approvals: [],
    questions: [question],
    at: Date.now(),
  }),
  "interaction-closed": (p: { requestId: number }) => ({
    type: "answered",
    requestId: p.requestId,
    at: Date.now(),
  }),
};

/** Passes the events on, in their order, and returns what ends that. */
export async function subscribe(take: (action: DeskAction) => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    return subscribeWebPreview(take);
  }
  const ends = await Promise.all(
    Object.entries(EVENTS).map(([name, toAction]) =>
      listen(`kestrel://${name}`, (event) => take(toAction(event.payload as never))),
    ),
  );
  return () => {
    for (const end of ends) end();
  };
}

/** Calls back when the user chooses Close in the menu of macOS, or presses Cmd+W. */
export async function subscribeClose(onClose: () => void): Promise<() => void> {
  return isTauriRuntime() ? listen("kestrel://close", onClose) : () => {};
}

/** Subscribes to streamed output and exit events for the built-in terminal. */
export async function subscribeTerminal(
  onOutput: (event: TerminalOutputEvent) => void,
  onExit: (event: TerminalExitEvent) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return subscribeWebPreviewTerminal(onOutput, onExit);
  }
  const [unlistenOut, unlistenExit] = await Promise.all([
    listen<TerminalOutputEvent>("kestrel://terminal-output", (e) => onOutput(e.payload)),
    listen<TerminalExitEvent>("kestrel://terminal-exit", (e) => onExit(e.payload)),
  ]);
  return () => {
    unlistenOut();
    unlistenExit();
  };
}
