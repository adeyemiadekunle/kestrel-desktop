/** What the backend sends. The same as in `src-tauri/src/backend/types.rs`. */

export interface SessionListItem {
  id: string;
  title: string;
  model: string;
  turns: number;
  isCopy: boolean;
  isPinned: boolean;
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

export type PermissionMode = "read-only" | "workspace-write" | "accept-edits" | "interactive";

export interface SessionSnapshot {
  sessionId: string;
  revision: number;
  workspace: string;
  historyRoot?: string;
  worktreeId?: string | null;
  worktreeBranch?: string | null;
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
  /** The folders it works in besides the project. */
  folders: Array<{ path: string; ofSession: boolean }>;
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

/** An entry in a workspace directory for the file explorer. */
export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

/** A shell available for the built-in side-panel terminal. */
export interface TerminalShell {
  id: string;
  label: string;
}

export interface TerminalRunResult {
  runId: number;
  cwd: string;
  immediateExit: boolean;
}

export interface TerminalOutputEvent {
  terminalId: string;
  runId: number;
  stream: "stdout" | "stderr";
  text: string;
}

export interface TerminalExitEvent {
  terminalId: string;
  runId: number;
  exitCode: number | null;
  cwd: string;
  stopped: boolean;
}

/** A file of the project, as it can be shown. */
export type ShownFile =
  | { kind: "text"; text: string }
  | { kind: "image"; mediaType: string; dataBase64: string }
  | { kind: "binary" | "tooLarge" };

/** A message of the user that the conversation can go back to. */
export interface EarlierMessage {
  text: string;
  imageCount: number;
}

export interface WentBack {
  opened: OpenedSession;
  /** The files that were put back. */
  files: string[];
  notes: string[];
}

/** A command that goes on beside the conversation, such as a server. */
export interface BackgroundTask {
  id: string;
  label: string | null;
  command: string;
  state: "running" | "ended" | "stopped";
  exitCode: number | null;
  /** Seconds since 1970 */
  startedAt: number;
  finishedAt: number | null;
  /** The end of what it wrote. */
  output: string;
}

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
  isSkill?: boolean;
}

export interface InspectorSnapshot {
  diff: string;
  diffNote: string | null;
  /** Whether a turn changed files that can be put back. */
  canUndo: boolean;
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
  /** What to choose it by. */
  choice: string;
  provider: string;
  contextWindow: number;
  supportsVision: boolean;
  supportsThinking: boolean;
  hasCredentials: boolean;
  notes: string;
}

/** A key or a sign-in that Kestrel saved. */
export interface SavedAccess {
  /** `chatgpt` for that sign-in, or else the provider that the key is for. */
  name: string;
  location: string;
  /** Not if another one is used, or a key from the environment. */
  isUsed: boolean;
}

export interface ProviderAuthStatus {
  provider: string;
  hasCredentials: boolean;
  /** Where the key or the sign-in comes from. */
  source: string | null;
  /** What Kestrel saved, and can remove. For OpenAI, this can be a key and a sign-in. */
  saved: SavedAccess[];
  /** Why the key could not be read when it was last needed. */
  keyProblem: string | null;
  /** Where the user's models are, such as in which region. */
  place: { variable: string; value: string | null; isFixed: boolean } | null;
}

/** What would stop if the app closed. */
export interface AtWork {
  sessions: number;
  commands: number;
}

export type GitHubStatus =
  | { state: "missing" }
  | { state: "signedOut" }
  | { state: "signedIn"; name: string };

export interface GitLabAccount {
  host: string;
  /** Empty if the server could not be asked. */
  name: string;
}

export type GitLabStatus = { state: "missing" } | { state: "installed"; accounts: GitLabAccount[] };

/** What the user types in on a page to sign in. */
export interface PageCode {
  code: string;
  page: string;
}

/** A session in which something was said that the user looks for. */
export interface FoundInSession {
  id: string;
  excerpt: string;
}

export type SettingContent = string | number | boolean | string[] | null;

/** What the settings are. The same as in `src-tauri/src/backend/settings.rs`. */
export interface SettingsView {
  file: string;
  /** What the user's file says, what Kestrel does without it, and what holds in this project. */
  values: Record<string, { own: SettingContent; usual: SettingContent; now: SettingContent }>;
  servers: Array<{ name: string; target: string; isRemote: boolean; isOwn: boolean }>;
  rules: Array<{
    command: string;
    action: RuleAction;
    network: boolean;
    everywhere: boolean;
    isOwn: boolean;
  }>;
  /** Those that sessions work in besides the project. */
  folders: Array<{ path: string; everywhere: boolean; isOwn: boolean }>;
  skills: Array<{
    name: string;
    description: string;
    origin: "user" | "project" | "plugin" | "builtIn";
    /** The folder, plugin or server it comes from, if `origin` does not say it all. */
    source: string | null;
    /** Whether it can be deleted here. */
    isOwn: boolean;
    isOn: boolean;
    isFixed: boolean;
  }>;
  plugins: Array<{
    name: string;
    version: string;
    description: string;
    folder: string;
    everywhere: boolean;
    isOn: boolean;
    runs: string[];
    needsTrust: boolean;
    digest: string;
  }>;
  memories: Array<{ id: string; text: string; everywhere: boolean }>;
  models: Array<{ alias: string; spec: string; address: string | null; isOwn: boolean }>;
  others: Array<{ kind: "hook" | "tool" | "helper"; name: string; about: string }>;
  administrator: string[];
  sandboxAvailable: boolean;
  sandboxNote: string | null;
}

/** What could be added from a folder or an address. */
export interface FoundSkills {
  skills: Array<{
    name: string;
    description: string;
    text: string;
    files: string[];
    digest: string;
  }>;
  problems: string[];
}

export type RuleAction = "allow" | "ask" | "deny";

export type SettingsChange =
  | { type: "set"; name: string; value: SettingContent }
  | {
      type: "addServer";
      name: string;
      target: string;
      env: Record<string, string>;
      keyVariable: string | null;
    }
  | { type: "removeServer"; name: string }
  | { type: "signOut"; name: string }
  | {
      type: "addRule";
      command: string;
      action: RuleAction;
      network: boolean;
      everywhere: boolean;
    }
  | { type: "removeRule"; command: string }
  | { type: "addFolder"; folder: string }
  | { type: "removeFolder"; folder: string; everywhere: boolean }
  | { type: "turnSkill"; name: string; on: boolean }
  | { type: "addSkills"; source: string; chosen: Record<string, string>; everywhere: boolean }
  | { type: "removeSkill"; name: string; everywhere: boolean }
  | { type: "installPlugin"; source: string }
  | { type: "turnPlugin"; name: string; on: boolean }
  | { type: "trustPlugin"; name: string; digest: string }
  | { type: "removePlugin"; name: string }
  | { type: "addMemory"; text: string; everywhere: boolean }
  | { type: "removeMemory"; id: string }
  | {
      type: "addModel";
      alias: string;
      spec: string;
      address: string | null;
      key: string | null;
    }
  | { type: "removeModel"; alias: string };

export interface PromptImage {
  mediaType: string;
  dataBase64: string;
}

export interface WorktreeMergeResult {
  merged: boolean;
  cleanedUp: boolean;
  summary: string;
  conflicts: string[];
}

export interface ApprovalRequest {
  requestId: number;
  sessionId: string;
  actionSummary: string;
  alwaysLabel: string;
  saveLabel: string | null;
  risk?: string | null;
  usesNetwork?: boolean;
  targetPath?: string | null;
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
