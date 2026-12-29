import type { ApprovalChoice } from "@kestrel-code/ui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  Delivery,
  FoundInSession,
  GitHubStatus,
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
  UndoneTurn,
  WentBack,
  EarlierMessage,
  BackgroundTask,
  UsageReport,
  WorkspaceSummary,
  WorktreeMergeResult,
} from "../types";
import type { DeskAction } from "./desk";

export const api = {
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
  getUsageReport: (days: number) => invoke<UsageReport>("get_usage_report", { days }),
  sendMessage: (sessionId: string, text: string, images: PromptImage[], steer: boolean) =>
    invoke<Delivery>("send_message", { sessionId, text, images, steer }),
  unqueueMessage: (sessionId: string, messageId: number) =>
    invoke<boolean>("unqueue_message", { sessionId, messageId }),
  stopTurn: (sessionId: string) => invoke<boolean>("stop_turn", { sessionId }),
  switchModel: (sessionId: string, model: string) =>
    invoke<SessionSnapshot>("switch_model", { sessionId, model }),
  setPermissionMode: (sessionId: string, mode: PermissionMode) =>
    invoke<SessionSnapshot>("set_permission_mode", { sessionId, mode }),
  setThinkingLevel: (sessionId: string, level: string | null) =>
    invoke<SessionSnapshot>("set_thinking_level", { sessionId, level }),
  redoTurn: (sessionId: string) => invoke<string[]>("redo_turn", { sessionId }),
  undoTurn: (sessionId: string) => invoke<UndoneTurn>("undo_turn", { sessionId }),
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
  listModels: (sessionId: string | null) =>
    invoke<ModelCatalogItem[]>("list_models", { sessionId }),
  listFiles: (workspace: string, query: string) =>
    invoke<string[]>("list_workspace_files", { workspace, query }),
  readFile: (workspace: string, file: string) =>
    invoke<ShownFile>("read_file", { workspace, file }),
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
  showInFolder: (workspace: string, what: "settings" | "sessions") =>
    invoke<void>("show_in_folder", { workspace, what }),
  signInToServer: (workspace: string, server: string) =>
    invoke<void>("sign_in_to_server", { workspace, server }),
  tryServer: (workspace: string, server: string) =>
    invoke<string[]>("try_server", { workspace, server }),
  authStatus: () => invoke<ProviderAuthStatus[]>("auth_status"),
  /** With `check`, only a key that works is saved. */
  authSave: (provider: string, key: string, check: boolean) =>
    invoke<void>("auth_save", { provider, key, check }),
  authRemove: (provider: string) => invoke<void>("auth_remove", { provider }),
  providerSignIn: (provider: string) => invoke<void>("provider_sign_in", { provider }),
  setProviderPlace: (provider: string, value: string) =>
    invoke<void>("set_provider_place", { provider, value }),
  providerModels: (provider: string) =>
    invoke<ModelCatalogItem[]>("provider_models", { provider }),
  githubStatus: () => invoke<GitHubStatus>("github_status"),
  githubStart: () => invoke<{ code: string; page: string }>("github_start"),
  githubFinish: () => invoke<GitHubStatus>("github_finish"),
  githubCancel: () => invoke<void>("github_cancel"),
};

export async function pickFolder(title = "Open a project folder"): Promise<string | null> {
  const chosen = await open({ directory: true, multiple: false, title });
  return typeof chosen === "string" ? chosen : null;
}

export function pickExportFile(title: string): Promise<string | null> {
  const name = title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "session";
  return save({
    title: "Export this session",
    defaultPath: `${name}.md`,
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
}

/** Opens a page in the user's browser. */
export function openPage(url: string): Promise<void> {
  return /^(https?|mailto):/i.test(url)
    ? openUrl(url)
    : Promise.reject(new Error("Only web pages can be opened from here."));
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
  }),
  "turn-error": (p: { sessionId: string; error: string }) => ({ type: "turnError", ...p }),
  "messages-returned": (p: {
    sessionId: string;
    messages: Array<{ text: string; images: PromptImage[] }>;
  }) => ({ type: "returned", ...p }),
  "approval-request": (approval: OpenInteractions["approvals"][0]) => ({
    type: "asked",
    approvals: [approval],
    questions: [],
  }),
  "question-request": (question: OpenInteractions["questions"][0]) => ({
    type: "asked",
    approvals: [],
    questions: [question],
  }),
  "interaction-closed": (p: { requestId: number }) => ({
    type: "answered",
    requestId: p.requestId,
  }),
};

/** Passes the events on, in their order, and returns what ends that. */
export async function subscribe(take: (action: DeskAction) => void): Promise<() => void> {
  const ends = await Promise.all(
    Object.entries(EVENTS).map(([name, toAction]) =>
      listen(`kestrel://${name}`, (event) => take(toAction(event.payload as never))),
    ),
  );
  return () => {
    for (const end of ends) end();
  };
}
