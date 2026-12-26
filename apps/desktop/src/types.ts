/** What the backend sends. The same as in `src-tauri/src/backend/types.rs`. */

export interface SessionListItem {
  id: string;
  title: string;
  model: string;
  turns: number;
  isCopy: boolean;
  /** Seconds since 1970 */
  modifiedAt: number;
}

export interface WorkspaceSummary {
  path: string;
  name: string;
  branch: string | null;
  sessions: SessionListItem[];
}

export interface QueuedMessage {
  id: number;
  text: string;
  imageCount: number;
}

export type PermissionMode = "read-only" | "workspace-write" | "interactive";

export interface SessionSnapshot {
  sessionId: string;
  revision: number;
  workspace: string;
  title: string | null;
  model: string;
  needsModel: boolean;
  nextModel: string | null;
  permissionMode: PermissionMode;
  thinkingLevel: string | null;
  thinkingLevels: string[];
  contextWindow: number;
  usedTokens: number;
  compactAt: number;
  totalCostUsd: number;
  turnsCompleted: number;
  running: boolean;
  stopping: boolean;
  queue: QueuedMessage[];
  mcpProblems: string[];
  notes: string[];
  untrustedSettings: string[];
}

export interface HydratedMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  thinking: string | null;
  tools: Array<{
    id: string;
    name: string;
    arguments: unknown;
    outputText: string | null;
    status: "ok" | "error";
  }>;
  images: PromptImage[];
}

export interface OpenedSession {
  snapshot: SessionSnapshot;
  messages: HydratedMessage[];
}

export type Delivery = "started" | "steered" | "queued";

export interface UndoneTurn {
  files: string[];
  note: string | null;
}

export interface SkillSummary {
  name: string;
  description: string;
  source: string;
}

export interface PluginSummary {
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  trust: string;
}

export interface CommandSummary {
  name: string;
  description: string;
  source: string;
}

export interface InspectorSnapshot {
  diff: string;
  diffNote: string | null;
  contextParts: Array<{ name: string; tokens: number }>;
  skills: SkillSummary[];
  plugins: PluginSummary[];
  commands: CommandSummary[];
  mcpServers: Array<{ name: string; target: string }>;
  mcpProblems: string[];
}

export interface UsageReport {
  days: number;
  sessions: number;
  total: { input_tokens?: number; output_tokens?: number; cost_usd?: number };
  by_model: Array<{ name: string; cost_usd?: number }>;
}

export interface ModelCatalogItem {
  spec: string;
  provider: string;
  contextWindow: number;
  supportsVision: boolean;
  supportsThinking: boolean;
  hasCredentials: boolean;
  notes: string;
}

export interface ProviderAuthStatus {
  provider: string;
  hasCredentials: boolean;
  savedLocation: string | null;
  defaultBaseUrl: string | null;
}

export interface PromptImage {
  mediaType: string;
  dataBase64: string;
}

export interface ApprovalRequest {
  requestId: number;
  sessionId: string;
  actionSummary: string;
  alwaysLabel: string;
  saveLabel: string | null;
}

export interface QuestionRequest {
  requestId: number;
  sessionId: string;
  text: string;
  options: string[];
  server: string | null;
  url: string | null;
}

export interface OpenInteractions {
  approvals: ApprovalRequest[];
  questions: QuestionRequest[];
}

/** An event of Kestrel. Its fields depend on its type. */
export type HarnessEvent = { type: string } & Record<string, unknown>;
