import type { ApprovalChoice } from "@kestrel-code/ui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  ApprovalRequest,
  CompactionSummary,
  InspectorSnapshot,
  ModelCatalogItem,
  PromptImageInput,
  ProviderAuthStatus,
  QuestionRequest,
  ResumedSessionPayload,
  SessionSnapshot,
  UsageReportData,
  WorkspaceSummary,
} from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return window.prompt("Enter workspace path:", "/Users/dev/project");
  }
  const selected = await open({ directory: true, multiple: false, title: "Open Project Folder" });
  return typeof selected === "string" ? selected : null;
}

export const kestrelApi = {
  openWorkspace: (path: string) => invoke<WorkspaceSummary>("open_workspace", { path }),
  createSession: (workspace: string, model?: string, permissionMode?: string) =>
    invoke<SessionSnapshot>("create_session", {
      workspace,
      model: model ?? null,
      permissionMode: permissionMode ?? null,
    }),
  resumeSession: (workspace: string, sessionId: string) =>
    invoke<ResumedSessionPayload>("resume_session", { workspace, sessionId }),
  forkSession: (sessionId: string) =>
    invoke<ResumedSessionPayload>("fork_session", { sessionId }),
  renameSession: (sessionId: string, name: string) =>
    invoke<string>("rename_session", { sessionId, name }),
  compactSession: (sessionId: string, focus?: string) =>
    invoke<CompactionSummary>("compact_session", { sessionId, focus: focus ?? null }),
  exportSessionMarkdown: (sessionId: string) =>
    invoke<string>("export_session_markdown", { sessionId }),
  getUsageReport: (sessionId: string, days = 30, onlyHere = false) =>
    invoke<UsageReportData>("get_usage_report", { sessionId, days, onlyHere }),
  sessionSnapshot: (sessionId: string) =>
    invoke<SessionSnapshot>("session_snapshot", { sessionId }),
  sendPrompt: (sessionId: string, prompt: string, images: PromptImageInput[] = []) =>
    invoke<void>("send_prompt", { sessionId, prompt, images }),
  steerTurn: (sessionId: string, message: string) =>
    invoke<boolean>("steer_turn", { sessionId, message }),
  queueMessage: (sessionId: string, message: string, images: PromptImageInput[] = []) =>
    invoke<number>("queue_message", { sessionId, message, images }),
  stopTurn: (sessionId: string) => invoke<boolean>("stop_turn", { sessionId }),
  switchModel: (sessionId: string, model: string) =>
    invoke<SessionSnapshot>("switch_model", { sessionId, model }),
  setPermissionMode: (sessionId: string, mode: string) =>
    invoke<SessionSnapshot>("set_permission_mode", { sessionId, mode }),
  setThinkingLevel: (sessionId: string, level: string | null) =>
    invoke<SessionSnapshot>("set_thinking_level", { sessionId, level }),
  undoTurn: (sessionId: string) => invoke<string[]>("undo_turn", { sessionId }),
  getInspector: (sessionId: string) => invoke<InspectorSnapshot>("get_inspector", { sessionId }),
  listModels: (sessionId?: string) =>
    invoke<ModelCatalogItem[]>("list_models", { sessionId: sessionId ?? null }),
  listWorkspaceFiles: (workspace: string, query: string) =>
    invoke<string[]>("list_workspace_files", { workspace, query }),
  answerApproval: (requestId: number, choice: ApprovalChoice) =>
    invoke<boolean>("answer_approval", { requestId, choice }),
  answerQuestion: (requestId: number, answer: string | null) =>
    invoke<boolean>("answer_question", { requestId, answer }),
  authStatus: () => invoke<ProviderAuthStatus[]>("auth_status"),
  authSave: (provider: string, apiKey: string, baseUrl?: string) =>
    invoke<string>("auth_save", { provider, apiKey, baseUrl: baseUrl ?? null }),
  authRemove: (provider: string, baseUrl?: string) =>
    invoke<number>("auth_remove", { provider, baseUrl: baseUrl ?? null }),
};

export interface DesktopEventHandlers {
  onHarnessEvent: (sessionId: string, event: Record<string, unknown>) => void;
  onTurnError: (sessionId: string, error: string) => void;
  onApprovalRequest: (req: ApprovalRequest) => void;
  onQuestionRequest: (req: QuestionRequest) => void;
}

export async function subscribeDesktopEvents(handlers: DesktopEventHandlers): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlisteners = await Promise.all([
    listen<{ sessionId: string; event: Record<string, unknown> }>("kestrel://harness-event", (e) =>
      handlers.onHarnessEvent(e.payload.sessionId, e.payload.event),
    ),
    listen<{ sessionId: string; error: string }>("kestrel://turn-error", (e) =>
      handlers.onTurnError(e.payload.sessionId, e.payload.error),
    ),
    listen<ApprovalRequest>("kestrel://approval-request", (e) =>
      handlers.onApprovalRequest(e.payload),
    ),
    listen<QuestionRequest>("kestrel://question-request", (e) =>
      handlers.onQuestionRequest(e.payload),
    ),
  ]);
  return () => {
    for (const u of unlisteners) u();
  };
}
