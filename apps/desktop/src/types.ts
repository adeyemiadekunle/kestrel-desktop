export interface SessionListItem {
  id: string;
  title: string;
  model: string;
  turns: number;
  isCopy: boolean;
}

export interface WorkspaceSummary {
  path: string;
  name: string;
  branch: string | null;
  sessions: SessionListItem[];
}

export interface SessionSnapshot {
  sessionId: string;
  workspace: string;
  model: string;
  permissionMode: "read-only" | "workspace-write" | "interactive" | string;
  thinkingLevel: string | null;
  contextWindow: number;
  usedTokens: number;
  totalCostUsd: number;
  turnsCompleted: number;
  running: boolean;
  queuedCount: number;
  mcpProblems: string[];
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

export interface McpSummary {
  name: string;
  target: string;
}

export interface ContextPartSummary {
  name: string;
  tokens: number;
}

export interface InspectorSnapshot {
  diff: string;
  usedTokens: number;
  contextWindow: number;
  totalCostUsd: number;
  contextParts: ContextPartSummary[];
  skills: SkillSummary[];
  plugins: PluginSummary[];
  commands: CommandSummary[];
  mcpServers: McpSummary[];
  mcpProblems: string[];
}

export interface ResumedSessionPayload {
  snapshot: SessionSnapshot;
  messages: Array<{
    id: string;
    role: "user" | "assistant" | "system" | "error";
    text: string;
    thinking: string | null;
    tools: ToolActivity[];
    images: PromptImageInput[];
  }>;
}

export interface CompactionSummary {
  beforeTokens: number;
  afterTokens: number;
  snapshot: SessionSnapshot;
}

export interface UsageRow {
  name: string;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd?: number;
  turns?: number;
}

export interface UsageReportData {
  days: number;
  sessions: number;
  total: {
    input_tokens?: number;
    output_tokens?: number;
    cost_usd?: number;
    turns?: number;
  };
  by_model: UsageRow[];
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

export interface PromptImageInput {
  mediaType: string;
  dataBase64: string;
  name?: string;
}

export interface ApprovalRequest {
  requestId: number;
  sessionId: string;
  actionSummary: string;
}

export interface QuestionRequest {
  requestId: number;
  sessionId: string;
  text: string;
  options: string[];
  server: string | null;
  url: string | null;
}

export interface ToolActivity {
  id: string;
  name: string;
  argumentsText: string;
  outputText?: string;
  status: "running" | "ok" | "error";
  durationMs?: number;
}

export interface SubagentActivity {
  id: number;
  role: string;
  steps: string[];
}

export interface ChatTurnItem {
  id: string;
  role: "user" | "assistant" | "system" | "error";
  text: string;
  thinking?: string;
  tools?: ToolActivity[];
  subagents?: SubagentActivity[];
  images?: PromptImageInput[];
  streaming?: boolean;
}
