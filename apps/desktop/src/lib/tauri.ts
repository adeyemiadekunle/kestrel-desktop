import type { ApprovalChoice } from "@kestrel-code/ui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  Delivery,
  InspectorSnapshot,
  ModelCatalogItem,
  OpenedSession,
  OpenInteractions,
  PermissionMode,
  PromptImage,
  ProviderAuthStatus,
  SessionSnapshot,
  UndoneTurn,
  UsageReport,
  WorkspaceSummary,
} from "../types";
import type { DeskAction } from "./desk";

export const api = {
  openWorkspace: (path: string) => invoke<WorkspaceSummary>("open_workspace", { path }),
  trustWorkspace: (sessionId: string) => invoke<OpenedSession>("trust_workspace", { sessionId }),
  createSession: (workspace: string) => invoke<OpenedSession>("create_session", { workspace }),
  openSession: (workspace: string, sessionId: string) =>
    invoke<OpenedSession>("open_session", { workspace, sessionId }),
  forkSession: (sessionId: string) => invoke<OpenedSession>("fork_session", { sessionId }),
  renameSession: (workspace: string, sessionId: string, name: string) =>
    invoke<void>("rename_session", { workspace, sessionId, name }),
  compactSession: (sessionId: string) =>
    invoke<void>("compact_session", { sessionId, focus: null }),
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
  undoTurn: (sessionId: string) => invoke<UndoneTurn>("undo_turn", { sessionId }),
  getInspector: (sessionId: string) => invoke<InspectorSnapshot>("get_inspector", { sessionId }),
  listModels: (sessionId: string | null) =>
    invoke<ModelCatalogItem[]>("list_models", { sessionId }),
  listFiles: (workspace: string, query: string) =>
    invoke<string[]>("list_workspace_files", { workspace, query }),
  openInteractions: () => invoke<OpenInteractions>("open_interactions"),
  answerApproval: (requestId: number, choice: ApprovalChoice) =>
    invoke<boolean>("answer_approval", { requestId, choice }),
  answerQuestion: (requestId: number, answer: string | null) =>
    invoke<boolean>("answer_question", { requestId, answer }),
  authStatus: () => invoke<ProviderAuthStatus[]>("auth_status"),
  authSave: (provider: string, apiKey: string, baseUrl: string | null) =>
    invoke<string>("auth_save", { provider, apiKey, baseUrl }),
  authRemove: (provider: string) => invoke<number>("auth_remove", { provider, baseUrl: null }),
};

export async function pickFolder(): Promise<string | null> {
  const chosen = await open({ directory: true, multiple: false, title: "Open a project folder" });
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
