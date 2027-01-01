/**
 * In-browser preview bridge used ONLY when the Vite app is opened directly in a web browser
 * (outside the Tauri desktop runtime). Lets developers and reviewers render, test, and inspect
 * every screen—including OpenRouter connection + automatic default model selection, Files tree,
 * FileView, Terminal CLI, Changes diff, Settings, and Composer—without native Tauri IPC.
 */

import type { ApprovalChoice } from "@kestrel-code/ui/react";
import type {
  BackgroundTask,
  Delivery,
  DirEntry,
  EarlierMessage,
  FoundInSession,
  FoundSkills,
  GitHubStatus,
  GitLabAccount,
  GitLabStatus,
  PageCode,
  HarnessEvent,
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
  UsageReport,
  WentBack,
  WorkspaceSummary,
  WorktreeMergeResult,
} from "../types";
import type { DeskAction } from "./desk";
import { OPENROUTER_DEFAULT_MODEL } from "./providers";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** When the page was opened, so that the times go on. */
const DEMO_START = Date.now();

export const DEMO_WORKSPACE = "/workspace/kestrel-demo";

/** What the preview adds, as a page cannot ask for a folder. */
export const DEMO_FOLDER = "/workspace/shared-library";

const DEMO_FILES: Record<string, string> = {
  "README.md": `# Kestrel Demo Project\n\nA sample TypeScript + Rust project for previewing Kestrel Desktop on the web.\n\n## Features\n- Local-first coding agent\n- Interactive Terminal & File Explorer\n- OpenRouter default model auto-selection\n`,
  "package.json": `{\n  "name": "kestrel-demo",\n  "version": "1.0.0",\n  "private": true,\n  "scripts": {\n    "dev": "vite",\n    "test": "vitest run",\n    "build": "tsc && vite build"\n  }\n}\n`,
  "src/index.ts": `import { startServer } from "./server";\n\nconst port = Number(process.env.PORT ?? 3000);\nstartServer(port);\n`,
  "src/server.ts": `export function startServer(port: number) {\n  console.log(\`Listening on http://localhost:\${port}\`);\n  return { port, ok: true };\n}\n`,
  "src/components/App.tsx": `import React from "react";\n\nexport function App() {\n  return <main>Hello from Kestrel Demo</main>;\n}\n`,
  "kestrel.toml": `default_model = "${OPENROUTER_DEFAULT_MODEL}"\ndefault_mode = "interactive"\n`,
};

const DEMO_DIFF = `diff --git a/src/server.ts b/src/server.ts
index 1234567..89abcdef 100644
--- a/src/server.ts
+++ b/src/server.ts
@@ -1,4 +1,5 @@
 export function startServer(port: number) {
+  // Ready for local requests
   console.log(\`Listening on http://localhost:\${port}\`);
   return { port, ok: true };
 }
`;

interface PendingPreviewQuestion {
  sessionId: string;
  question: string;
  followUp?: {
    text: string;
    question: string;
    options: string[];
  };
}

interface PreviewState {
  skills: SettingsView["skills"];
  folders: SettingsView["folders"];
  connectedProviders: Set<string>;
  defaultModel: string;
  sessions: Record<string, OpenedSession>;
  github: GitHubStatus;
  gitlab: GitLabAccount[];
  /** The server that the user signs in to. */
  gitlabHost: string;
  deskListeners: Set<(action: DeskAction) => void>;
  terminalOutputListeners: Set<(e: TerminalOutputEvent) => void>;
  terminalExitListeners: Set<(e: TerminalExitEvent) => void>;
  nextSession: number;
  nextRunId: number;
  nextQuestionId: number;
  pendingQuestions: Record<number, PendingPreviewQuestion>;
  memories: Array<{ id: string; text: string; everywhere: boolean }>;
}

const DEMO_SKILLS: FoundSkills = {
  skills: [
    {
      name: "deploy",
      description: "Put the site online, and check that it works",
      text: "---\nname: deploy\ndescription: Put the site online\n---\n\nRun `scripts/deploy.sh`, then open the site.\n",
      files: ["scripts/deploy.sh"],
      digest: "1",
    },
    { name: "release-notes", description: "Write what is new for users", text: "# Release notes\n", files: [], digest: "2" },
  ],
  problems: ["skills/old: its SKILL.md is not text"],
};

function demoSkill(name: string, description: string, origin: SettingsView["skills"][number]["origin"]) {
  const isOwn = origin === "user" || origin === "project";
  return { name, description, origin, source: null as string | null, isOwn, isOn: true, isFixed: false };
}

const preview: PreviewState = {
  skills: [
    demoSkill("code-review", "Review a change, branch or pull request for bugs", "builtIn"),
    demoSkill("frontend-design", "Design pages that do not look like every other page", "builtIn"),
  ],
  folders: [],
  connectedProviders: new Set(["openrouter"]),
  defaultModel: OPENROUTER_DEFAULT_MODEL,
  sessions: {},
  github: { state: "signedOut" },
  gitlab: [],
  gitlabHost: "",
  deskListeners: new Set(),
  terminalOutputListeners: new Set(),
  terminalExitListeners: new Set(),
  nextSession: 1,
  nextRunId: 1,
  nextQuestionId: 1,
  pendingQuestions: {},
  memories: [
    {
      id: "mem-ws-1",
      text: "Run pnpm test before pushing to staging",
      everywhere: false,
    },
    {
      id: "mem-global-1",
      text: "Keep UI components reusable and minimal without extra helper text",
      everywhere: true,
    },
  ],
};

// Seed localStorage with the demo project when running in web preview with no saved projects.
if (typeof window !== "undefined" && !isTauriRuntime()) {
  try {
    const existing = window.localStorage.getItem("kestrel-desktop-recent-workspaces");
    if (!existing || existing === "[]") {
      window.localStorage.setItem(
        "kestrel-desktop-recent-workspaces",
        JSON.stringify([DEMO_WORKSPACE]),
      );
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function emitDesk(action: DeskAction) {
  const timed = { at: Date.now(), ...action };
  for (const listener of preview.deskListeners) listener(timed);
}

function buildModels(): ModelCatalogItem[] {
  const isReady = (p: string) => preview.connectedProviders.has(p);
  return [
    {
      spec: OPENROUTER_DEFAULT_MODEL,
      choice: OPENROUTER_DEFAULT_MODEL,
      provider: "openrouter",
      contextWindow: 1_000_000,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("openrouter"),
      notes: "Free with a daily limit; default starter model for OpenRouter",
    },
    {
      spec: "openrouter/z-ai/glm-5.4",
      choice: "openrouter/z-ai/glm-5.4",
      provider: "openrouter",
      contextWindow: 1_048_576,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("openrouter"),
      notes: "Z.ai flagship for coding",
    },
    {
      spec: "openrouter/anthropic/claude-opus-5.6",
      choice: "openrouter/anthropic/claude-opus-5.6",
      provider: "openrouter",
      contextWindow: 1_000_000,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("openrouter"),
      notes: "Claude via OpenRouter",
    },
    {
      spec: "anthropic/claude-sonnet-5-6",
      choice: "anthropic/claude-sonnet-5-6",
      provider: "anthropic",
      contextWindow: 1_000_000,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("anthropic"),
      notes: "Best mix of speed and intelligence",
    },
    {
      spec: "openai/gpt-6.2-sol",
      choice: "openai/gpt-6.2-sol",
      provider: "openai",
      contextWindow: 922_000,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("openai"),
      notes: "OpenAI flagship coding model",
    },
    {
      spec: "gemini/gemini-4-neon",
      choice: "gemini/gemini-4-neon",
      provider: "gemini",
      contextWindow: 1_000_000,
      supportsVision: true,
      supportsThinking: true,
      hasCredentials: isReady("gemini"),
      notes: "Google Gemini coding model",
    },
  ];
}

function makeSnapshot(id: string, workspace: string, title: string | null): SessionSnapshot {
  const model = preview.defaultModel;
  return {
    sessionId: id,
    revision: 1,
    workspace,
    historyRoot: workspace,
    worktreeId: null,
    worktreeBranch: null,
    title,
    model,
    needsModel: model === "none",
    nextModel: null,
    permissionMode: "interactive",
    thinkingLevel: null,
    thinkingLevels: ["low", "medium", "high"],
    contextWindow: 1_000_000,
    usedTokens: 3200,
    compactAt: 800_000,
    totalCostUsd: 0,
    turnsCompleted: 0,
    running: false,
    stopping: false,
    queue: [],
    mcpProblems: [],
    notes: [],
    folders: [],
    untrustedSettings: [],
  };
}

function ensureSession(id: string): OpenedSession {
  const found = preview.sessions[id];
  if (!found) throw new Error("Session not found");
  return found;
}

function sessionList(): SessionListItem[] {
  const now = Math.floor(Date.now() / 1000);
  return Object.values(preview.sessions)
    .filter((s) => s.messages.length > 0)
    .map((s) => ({
      id: s.snapshot.sessionId,
      title: s.snapshot.title ?? "New session",
      model: s.snapshot.model,
      turns: s.snapshot.turnsCompleted,
      isCopy: false,
      isPinned: false,
      modifiedAt: now,
    }));
}

export const webPreviewApi = {
  openWorkspace: async (path: string): Promise<WorkspaceSummary> => {
    const clean = path || DEMO_WORKSPACE;
    const name = clean.split("/").filter(Boolean).pop() ?? "kestrel-demo";
    return {
      path: clean,
      name,
      branch: "main",
      sessions: sessionList(),
    };
  },
  trustWorkspace: async (sessionId: string): Promise<OpenedSession> => ensureSession(sessionId),
  createSession: async (workspace: string): Promise<OpenedSession> => {
    const id = `preview-${preview.nextSession++}`;
    const opened: OpenedSession = {
      snapshot: makeSnapshot(id, workspace || DEMO_WORKSPACE, null),
      messages: [],
    };
    preview.sessions[id] = opened;
    return opened;
  },
  createWorktreeSession: async (workspace: string, label: string | null = null): Promise<OpenedSession> => {
    const opened = await webPreviewApi.createSession(workspace);
    opened.snapshot.worktreeId = `wt-${preview.nextSession}`;
    opened.snapshot.worktreeBranch = `kestrel/${label || "worktree"}`;
    return opened;
  },
  mergeWorktree: async (_sessionId: string, _commit = false): Promise<WorktreeMergeResult> => ({
    merged: true,
    cleanedUp: true,
    summary: "Merged worktree changes.",
    conflicts: [],
  }),
  removeWorktree: async (_sessionId: string): Promise<void> => {},
  openSession: async (_workspace: string, sessionId: string): Promise<OpenedSession> =>
    ensureSession(sessionId),
  forkSession: async (sessionId: string): Promise<OpenedSession> => {
    const src = ensureSession(sessionId);
    const id = `preview-${preview.nextSession++}`;
    const copy: OpenedSession = {
      snapshot: { ...src.snapshot, sessionId: id, title: `${src.snapshot.title ?? "Session"} (copy)` },
      messages: [...src.messages],
    };
    preview.sessions[id] = copy;
    return copy;
  },
  renameSession: async (_workspace: string, sessionId: string, name: string): Promise<void> => {
    if (preview.sessions[sessionId]) preview.sessions[sessionId].snapshot.title = name;
  },
  pinSession: async (): Promise<void> => {},
  archiveSession: async (): Promise<void> => {},
  archivedSessions: async (): Promise<SessionListItem[]> => [],
  deleteSession: async (_workspace: string, sessionId: string): Promise<void> => {
    delete preview.sessions[sessionId];
  },
  moveSession: async (_workspace: string, _sessionId: string, to: string): Promise<string> => to,
  addFolder: async (sessionId: string, folder: string, forProject: boolean): Promise<SessionSnapshot> => {
    const s = ensureSession(sessionId);
    s.snapshot.folders = [...s.snapshot.folders, { path: folder, ofSession: !forProject }];
    s.snapshot.revision += 1;
    return { ...s.snapshot };
  },
  removeFolder: async (sessionId: string, folder: string): Promise<SessionSnapshot> => {
    const s = ensureSession(sessionId);
    s.snapshot.folders = s.snapshot.folders.filter((f) => f.path !== folder);
    s.snapshot.revision += 1;
    return { ...s.snapshot };
  },
  compactSession: async (): Promise<void> => {},
  exportSession: async (): Promise<void> => {},
  getUsageReport: async (days: number): Promise<UsageReport> => ({
    days,
    sessions: Object.keys(preview.sessions).length,
    total: { input_tokens: 4200, output_tokens: 960, cost_usd: 0 },
    by_model: [{ name: preview.defaultModel, cost_usd: 0 }],
  }),
  sendMessage: async (
    sessionId: string,
    text: string,
    images: PromptImage[],
    _steer: boolean,
  ): Promise<Delivery> => {
    const s = ensureSession(sessionId);
    if (!s.snapshot.title) s.snapshot.title = text;
    s.snapshot.running = true;
    s.snapshot.revision += 1;
    s.messages.push({
      id: `u-${Date.now()}`,
      role: "user",
      text,
      thinking: null,
      tools: [],
      images,
    });
    emitDesk({
      type: "started",
      at: Date.now(),
      sessionId,
      text,
      images,
    });
    emitDesk({ type: "snapshot", snapshot: { ...s.snapshot } });
    window.setTimeout(async () => {
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "thinking_delta",
          text: "Inspecting `package.json`, `README.md`, and running tests before summarizing.\n- Check scripts and entry points\n- Delegate architecture scan to a sub-agent",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-pkg",
          name: "read_file",
          arguments: { path: `${DEMO_WORKSPACE}/package.json` },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-pkg",
          name: "read_file",
          is_error: false,
          duration_ms: 14,
          preview: DEMO_FILES["package.json"]
            .trimEnd()
            .split("\n")
            .map((line, i) => `  ${i + 1} | ${line}`)
            .join("\n"),
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-readme",
          name: "read_file",
          arguments: { path: `${DEMO_WORKSPACE}/README.md` },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-readme",
          name: "read_file",
          is_error: false,
          duration_ms: 11,
          preview: DEMO_FILES["README.md"]
            .trimEnd()
            .split("\n")
            .map((line, i) => `  ${i + 1} | ${line}`)
            .join("\n"),
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-bash",
          name: "bash",
          arguments: { command: "pnpm test" },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-bash",
          name: "bash",
          is_error: false,
          duration_ms: 482,
          preview:
            "\x1b[32m✓\x1b[0m src/server.test.ts (3 tests) \x1b[90m42ms\x1b[0m\n\x1b[1;32mTest Files  1 passed (1)\x1b[0m\n",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "text_delta",
          text: "Checked `package.json`, `README.md`, and the test suite; next scanning architecture and updating `src/server.ts`.",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-sub",
          name: "subagent",
          arguments: {
            role: "Codebase Researcher",
            prompt: "Inspect `src/index.ts` and `src/server.ts` and report the startup flow.",
          },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "subagent",
          id: 1,
          role: "Codebase Researcher",
          event: { type: "step_started", step: 1, max_steps: 10, model: s.snapshot.model },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "subagent",
          id: 1,
          role: "Codebase Researcher",
          event: {
            type: "tool_call_requested",
            id: "sub-1",
            name: "read_file",
            arguments: { path: `${DEMO_WORKSPACE}/src/server.ts` },
          },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "subagent",
          id: 1,
          role: "Codebase Researcher",
          event: {
            type: "tool_call_completed",
            id: "sub-1",
            name: "read_file",
            is_error: false,
            duration_ms: 19,
            preview: DEMO_FILES["src/server.ts"]
              .trimEnd()
              .split("\n")
              .map((line, i) => `  ${i + 1} | ${line}`)
              .join("\n"),
          },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "subagent",
          id: 1,
          role: "Codebase Researcher",
          event: {
            type: "text_delta",
            text: "Found entry point in `src/index.ts` calling `startServer(port)` in `src/server.ts`.\n\n```ts\nexport function startServer(port: number) {\n  return { port, ok: true };\n}\n```",
          },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "subagent",
          id: 1,
          role: "Codebase Researcher",
          event: { type: "turn_finished", steps: 1, cost_usd: 0, outcome: "completed" },
        } as HarnessEvent,
      });
      const reviewer = (event: Record<string, unknown>) =>
        emitDesk({
          type: "harness",
          sessionId,
          event: { type: "subagent", id: 2, role: "Reviewer", event } as HarnessEvent,
        });
      reviewer({ type: "step_started", step: 1, max_steps: 10, model: s.snapshot.model });
      for (const [index, path] of ["src/index.ts", "src/server.ts", "package.json"].entries()) {
        const call = { id: `review-${index}`, name: "read_file" };
        reviewer({ type: "tool_call_requested", ...call, arguments: { path } });
        // Long enough to see it work.
        if (index === 2) await new Promise((resolve) => window.setTimeout(resolve, 4000));
        const preview = DEMO_FILES[path] ?? "";
        reviewer({ type: "tool_call_completed", ...call, is_error: false, duration_ms: 12, preview });
      }
      reviewer({ type: "text_delta", text: "Both files are small and clear. Nothing to change." });
      reviewer({ type: "turn_finished", steps: 1, cost_usd: 0, outcome: "completed" });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-sub",
          name: "subagent",
          is_error: false,
          duration_ms: 610,
          preview: "Found entry point in `src/index.ts` calling `startServer(port)`.",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-plan",
          name: "task_plan",
          arguments: {
            steps: [
              { title: "Inspect package.json and README.md", status: "done" },
              { title: "Run test suite and sub-agent architecture scan", status: "done" },
              { title: "Add startup logging note to src/server.ts", status: "in_progress" },
              { title: "Confirm deployment target with user", status: "pending" },
            ],
          },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-plan",
          name: "task_plan",
          is_error: false,
          duration_ms: 4,
          preview: "Updated plan (4 steps).",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: "call-edit",
          name: "edit_file",
          arguments: {
            path: `${DEMO_WORKSPACE}/src/server.ts`,
            old_string: 'export function startServer(port: number) {\n  console.log(`Listening on http://localhost:${port}`);',
            new_string:
              'export function startServer(port: number) {\n  // Ready for local requests\n  console.log(`Listening on http://localhost:${port}`);',
          },
        } as HarnessEvent,
      });
      DEMO_FILES["src/server.ts"] =
        'export function startServer(port: number) {\n  // Ready for local requests\n  console.log(`Listening on http://localhost:${port}`);\n  return { port, ok: true };\n}\n';
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: "call-edit",
          name: "edit_file",
          is_error: false,
          duration_ms: 18,
          preview: "Edited src/server.ts (+1 line)",
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "text_delta",
          text: `Updated \`src/server.ts:2\` with a startup logging note and verified the entry flow from \`src/index.ts:3\` into \`startServer(port)\` (\`src/server.ts:1-4\`) using \`${s.snapshot.model}\`.`,
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: { type: "turn_finished", steps: 4, cost_usd: 0, outcome: "completed" } as HarnessEvent,
      });
      s.snapshot.running = false;
      s.snapshot.turnsCompleted += 1;
      s.snapshot.usedTokens += 640;
      s.snapshot.revision += 1;
      emitDesk({ type: "snapshot", snapshot: { ...s.snapshot } });

      // Show a live 2-question interview demo on the first turn so reviewers can test sequential Q&A.
      if (s.snapshot.turnsCompleted === 1) {
        const requestId = preview.nextQuestionId++;
        const q1 = "How should `src/server.ts:1` bind the server host for deployment?";
        const q2 = "How should startup logs be formatted in production?";
        preview.pendingQuestions[requestId] = {
          sessionId,
          question: q1,
          followUp: {
            text: `[2/2] ${q2}`,
            question: q2,
            options: [
              "(Recommended) Structured JSON logs",
              "Human-readable plain text logs",
              "Log only warnings and errors",
            ],
          },
        };
        emitDesk({
          type: "asked",
          approvals: [],
          questions: [
            {
              requestId,
              sessionId,
              text: `[1/2] ${q1}`,
              options: [
                "(Recommended) Bind to 127.0.0.1 locally and 0.0.0.0 in production",
                "Always bind to 127.0.0.1 (localhost only)",
                "Make host configurable via HOST env variable",
              ],
              server: null,
              url: null,
            },
          ],
        });
      }
    }, 250);
    return "started";
  },
  unqueueMessage: async (
    sessionId: string,
    messageId: number,
  ): Promise<{ text: string; images: PromptImage[] } | null> => {
    const s = preview.sessions[sessionId];
    const message = s?.snapshot.queue.find((m) => m.id === messageId);
    if (!s || !message) return null;
    s.snapshot.queue = s.snapshot.queue.filter((m) => m.id !== messageId);
    s.snapshot.revision += 1;
    emitDesk({ type: "snapshot", snapshot: { ...s.snapshot } });
    return { text: message.text, images: [] };
  },
  stopTurn: async (sessionId: string): Promise<boolean> => {
    const s = preview.sessions[sessionId];
    if (s) {
      s.snapshot.running = false;
      s.snapshot.revision += 1;
      emitDesk({ type: "snapshot", snapshot: { ...s.snapshot } });
    }
    return true;
  },
  switchModel: async (sessionId: string, model: string): Promise<SessionSnapshot> => {
    const s = ensureSession(sessionId);
    s.snapshot.model = model;
    s.snapshot.needsModel = model === "none";
    s.snapshot.revision += 1;
    return { ...s.snapshot };
  },
  setPermissionMode: async (sessionId: string, mode: PermissionMode): Promise<SessionSnapshot> => {
    const s = ensureSession(sessionId);
    s.snapshot.permissionMode = mode;
    s.snapshot.revision += 1;
    return { ...s.snapshot };
  },
  setThinkingLevel: async (sessionId: string, level: string | null): Promise<SessionSnapshot> => {
    const s = ensureSession(sessionId);
    s.snapshot.thinkingLevel = level;
    s.snapshot.revision += 1;
    return { ...s.snapshot };
  },
  redoTurn: async (): Promise<string[]> => [],
  undoTurn: async (): Promise<UndoneTurn> => ({ files: [], note: null }),
  undoFile: async (_sessionId: string, path: string): Promise<UndoneTurn> => ({
    files: [path],
    note: null,
  }),
  earlierMessages: async (): Promise<EarlierMessage[]> => [],
  goBack: async (sessionId: string): Promise<WentBack> => ({
    opened: ensureSession(sessionId),
    files: [],
    notes: [],
  }),
  setWindowTheme: async (): Promise<void> => {},
  backgroundTasks: async (): Promise<BackgroundTask[]> => [
    {
      id: "bg-dev-server",
      label: "Start Kestrel Desktop Vite dev server",
      command: "pnpm --filter kestrel-desktop dev",
      state: "running",
      exitCode: null,
      startedAt: Math.floor(DEMO_START / 1000) - 42,
      finishedAt: null,
      output: "\x1b[32mVITE v8.4.6\x1b[0m  ready in 320 ms\n  ➜  Local:   http://localhost:1420/\n",
    },
    {
      id: "bg-tests",
      label: "Run the whole test suite and write a coverage report",
      command: "pnpm -r test -- --coverage",
      state: "running",
      exitCode: null,
      startedAt: Math.floor(DEMO_START / 1000) - 17 * 60 - 25,
      finishedAt: null,
      output: "RUN  v5.1.2\n \x1b[32m✓\x1b[0m src/server.test.ts (8 tests)\n \x1b[32m✓\x1b[0m src/index.test.ts (3 tests)\n",
    },
    {
      id: "bg-build",
      label: "Build the app",
      command: "pnpm build",
      state: "ended",
      exitCode: 0,
      startedAt: Math.floor(DEMO_START / 1000) - 600,
      finishedAt: Math.floor(DEMO_START / 1000) - 570,
      output: "✓ built in 1.92s\n",
    },
    {
      id: "bg-lint",
      label: null,
      command: "pnpm lint --max-warnings 0",
      state: "ended",
      exitCode: 1,
      startedAt: Math.floor(DEMO_START / 1000) - 500,
      finishedAt: Math.floor(DEMO_START / 1000) - 490,
      output: "src/server.ts\n  2:3  \x1b[31merror\x1b[0m  Unexpected console statement\n",
    },
  ],
  stopTask: async (): Promise<BackgroundTask[]> => [],
  getInspector: async (): Promise<InspectorSnapshot> => ({
    diff: DEMO_DIFF,
    diffNote: null,
    canUndo: true,
    contextParts: [
      { name: "System prompt", tokens: 2100 },
      { name: "Tools", tokens: 1100 },
    ],
    skills: [{ name: "code-review", description: "Review diffs for bugs", source: "built-in" }],
    plugins: [],
    commands: [
      { name: "review", description: "Review uncommitted changes", source: "built-in" },
      { name: "test", description: "Run tests and fix failures", source: "built-in" },
    ],
    mcpServers: [],
    mcpProblems: [],
  }),
  listModels: async (): Promise<ModelCatalogItem[]> => buildModels(),
  listFiles: async (_workspace: string, query: string): Promise<string[]> => {
    const q = query.trim().toLowerCase();
    return Object.keys(DEMO_FILES).filter((p) => !q || p.toLowerCase().includes(q));
  },
  listDirectory: async (_workspace: string, dir: string): Promise<DirEntry[]> => {
    const prefix = dir ? `${dir.replace(/\/+$/, "")}/` : "";
    const dirs = new Set<string>();
    const files: DirEntry[] = [];
    for (const full of Object.keys(DEMO_FILES)) {
      if (!full.startsWith(prefix)) continue;
      const rest = full.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash >= 0) {
        dirs.add(rest.slice(0, slash));
      } else {
        files.push({ name: rest, path: full, isDir: false });
      }
    }
    const dirEntries: DirEntry[] = [...dirs]
      .sort()
      .map((name) => ({ name, path: `${prefix}${name}`, isDir: true }));
    files.sort((a, b) => a.name.localeCompare(b.name));
    return [...dirEntries, ...files];
  },
  readFile: async (_workspace: string, file: string): Promise<ShownFile> => {
    const text = DEMO_FILES[file];
    if (text === undefined) throw new Error(`${file} is not there any more`);
    return { kind: "text", text };
  },
  terminalShells: async (): Promise<TerminalShell[]> => [
    { id: "bash", label: "Bash" },
  ],
  terminalRun: async (
    terminalId: string,
    workspace: string,
    cwd: string | null,
    command: string,
    _shell: string | null,
  ): Promise<TerminalRunResult> => {
    const runId = preview.nextRunId++;
    const current = cwd || workspace;
    const trimmed = command.trim();
    const out = (text: string, stream: "stdout" | "stderr" = "stdout") => {
      for (const fn of preview.terminalOutputListeners) {
        fn({ terminalId, runId, stream, text });
      }
    };
    const done = (exitCode: number, nextCwd = current) => {
      for (const fn of preview.terminalExitListeners) {
        fn({ terminalId, runId, exitCode, cwd: nextCwd, stopped: false });
      }
    };

    if (trimmed === "cd" || trimmed.startsWith("cd ")) {
      const target = trimmed.slice(2).trim();
      const nextCwd = !target ? workspace : target === ".." ? workspace : `${current}/${target}`;
      window.setTimeout(() => done(0, nextCwd), 10);
      return { runId, cwd: nextCwd, immediateExit: true };
    }

    window.setTimeout(() => {
      if (trimmed === "git status") {
        out("\x1b[32mOn branch main\x1b[0m\nChanges not staged for commit:\n  \x1b[31mmodified:   src/server.ts\x1b[0m\n");
      } else if (trimmed === "kestrel --version") {
        out("kestrel 0.13.0\n");
      } else {
        out(`\x1b[36m[web preview]\x1b[0m Executed: ${trimmed}\n`);
      }
      done(0, current);
    }, 60);
    return { runId, cwd: current, immediateExit: false };
  },
  terminalInput: async (): Promise<boolean> => true,
  terminalKill: async (): Promise<boolean> => true,
  openInteractions: async (): Promise<OpenInteractions> => ({ approvals: [], questions: [] }),
  answerApproval: async (_requestId: number, _choice: ApprovalChoice, _note?: string): Promise<boolean> => true,
  answerQuestion: async (requestId: number, answer: string | null): Promise<boolean> => {
    const pending = preview.pendingQuestions[requestId];
    delete preview.pendingQuestions[requestId];
    emitDesk({ type: "answered", requestId });
    if (pending) {
      const { sessionId, question, followUp } = pending;
      const callId = `call-ask-${requestId}`;
      const formatted = answer
        ? `Question: ${question}\nThe user answered: ${answer}`
        : `Question: ${question}\nThe user gave no answer.`;
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_requested",
          id: callId,
          name: "ask_user",
          arguments: { question },
        } as HarnessEvent,
      });
      emitDesk({
        type: "harness",
        sessionId,
        event: {
          type: "tool_call_completed",
          id: callId,
          name: "ask_user",
          is_error: false,
          duration_ms: 4,
          preview: formatted,
        } as HarnessEvent,
      });

      if (followUp) {
        const nextId = preview.nextQuestionId++;
        preview.pendingQuestions[nextId] = {
          sessionId,
          question: followUp.question,
        };
        emitDesk({
          type: "asked",
          approvals: [],
          questions: [
            {
              requestId: nextId,
              sessionId,
              text: followUp.text,
              options: followUp.options,
              server: null,
              url: null,
            },
          ],
        });
      } else {
        emitDesk({
          type: "harness",
          sessionId,
          event: {
            type: "tool_call_requested",
            id: `call-plan-done-${requestId}`,
            name: "task_plan",
            arguments: {
              steps: [
                { title: "Inspect package.json and README.md", status: "done" },
                { title: "Run test suite and sub-agent architecture scan", status: "done" },
                { title: "Add startup logging note to src/server.ts", status: "done" },
                { title: "Confirm deployment target with user", status: "done" },
              ],
            },
          } as HarnessEvent,
        });
        emitDesk({
          type: "harness",
          sessionId,
          event: {
            type: "tool_call_completed",
            id: `call-plan-done-${requestId}`,
            name: "task_plan",
            is_error: false,
            duration_ms: 3,
            preview: "All 4 steps completed.",
          } as HarnessEvent,
        });
      }
    }
    return true;
  },
  searchSessions: async (): Promise<FoundInSession[]> => [],
  renewSession: async (sessionId: string): Promise<OpenedSession> => ensureSession(sessionId),
  getSettings: async (): Promise<SettingsView> => ({
    file: "~/.config/kestrel/kestrel.toml",
    values: {
      default_model: { own: preview.defaultModel, usual: "none", now: preview.defaultModel },
      default_mode: { own: "interactive", usual: "workspace-write", now: "interactive" },
      thinking_level: { own: null, usual: null, now: null },
      max_steps: { own: 50, usual: 50, now: 50 },
      max_cost_usd: { own: 5, usual: null, now: 5 },
      max_cost_usd_per_day: { own: null, usual: null, now: null },
      max_cost_usd_per_month: { own: null, usual: null, now: null },
      verify: { own: true, usual: true, now: true },
      verify_command: { own: null, usual: null, now: null },
      compact_at_tokens: { own: null, usual: null, now: null },
      pre_compact: { own: true, usual: true, now: true },
      cached_summaries: { own: true, usual: true, now: true },
      long_cache: { own: false, usual: false, now: false },
      sandbox_mode: { own: "auto", usual: "auto", now: "auto" },
      sandbox_localhost: { own: false, usual: false, now: false },
      sandbox_writable: { own: [], usual: [], now: [] },
      sandbox_readable: { own: [], usual: [], now: [] },
      "router.fast_model": { own: null, usual: null, now: null },
      "router.fallback_models": { own: [], usual: [], now: [] },
      web: { own: true, usual: false, now: true },
      web_search: { own: "auto", usual: "auto", now: "auto" },
      web_hosts: { own: ["docs.rs"], usual: [], now: ["docs.rs"] },
      browser: { own: true, usual: true, now: true },
      builtin_skills: { own: true, usual: true, now: true },
      usage_log: { own: true, usual: true, now: true },
      notify: { own: "on", usual: "on", now: "on" },
    },
    servers: [],
    rules: [
      { command: "npm install *", action: "allow", network: true, everywhere: false, isOwn: true },
      { command: "git push --force *", action: "deny", network: false, everywhere: true, isOwn: true },
    ],
    folders: preview.folders,
    skills: [...preview.skills],
    plugins: [],
    memories: [...preview.memories],
    models: [],
    others: [],
    administrator: [],
    sandboxAvailable: true,
    sandboxNote: null,
  }),
  changeSettings: async (_workspace: string, change: SettingsChange): Promise<SettingsView> => {
    if (change.type === "set" && change.name === "default_model" && typeof change.value === "string") {
      preview.defaultModel = change.value || "none";
    } else if (change.type === "addMemory") {
      const text = change.text.trim();
      if (text) {
        preview.memories.unshift({
          id: `mem-${Date.now()}`,
          text,
          everywhere: change.everywhere,
        });
      }
    } else if (change.type === "turnSkill") {
      preview.skills = preview.skills.map((s) => (s.name === change.name ? { ...s, isOn: change.on } : s));
    } else if (change.type === "removeSkill") {
      preview.skills = preview.skills.filter((s) => s.name !== change.name);
    } else if (change.type === "addSkills") {
      const found = DEMO_SKILLS.skills.filter((s) => s.name in change.chosen);
      const added = found.map((s) => demoSkill(s.name, s.description, change.everywhere ? "user" : "project"));
      preview.skills = [...preview.skills.filter((s) => !(s.name in change.chosen)), ...added];
    } else if (change.type === "removeMemory") {
      preview.memories = preview.memories.filter((m) => m.id !== change.id);
    } else if (change.type === "addFolder") {
      const { folder } = change;
      if (!preview.folders.some(({ path }) => path === folder)) {
        preview.folders = [...preview.folders, { path: folder, everywhere: false, isOwn: true }];
      }
    } else if (change.type === "removeFolder") {
      preview.folders = preview.folders.filter(({ path }) => path !== change.folder);
    }
    return webPreviewApi.getSettings();
  },
  findSkills: async (_workspace: string, source: string): Promise<FoundSkills> => {
    if (source === "nothing") throw new Error("there is no folder with a SKILL.md in nothing");
    return DEMO_SKILLS;
  },
  showInFolder: async (): Promise<void> => {},
  signInToServer: async (): Promise<void> => {},
  tryServer: async (): Promise<string[]> => [],
  authStatus: async (): Promise<ProviderAuthStatus[]> =>
    ["openrouter", "anthropic", "openai", "gemini", "grok", "deepseek", "ollama"].map((provider) => ({
      provider,
      hasCredentials: preview.connectedProviders.has(provider),
      source: preview.connectedProviders.has(provider) ? "your system keychain" : null,
      saved: preview.connectedProviders.has(provider)
        ? [{ name: provider, location: "your system keychain", isUsed: true }]
        : [],
      keyProblem: null,
      place: null,
    })),
  authSave: async (provider: string): Promise<void> => {
    preview.connectedProviders.add(provider);
    if (preview.defaultModel === "none") {
      const next =
        provider === "openrouter"
          ? OPENROUTER_DEFAULT_MODEL
          : buildModels().find((m) => m.provider === provider)?.spec;
      if (next) preview.defaultModel = next;
    }
  },
  authRemove: async (provider: string): Promise<void> => {
    preview.connectedProviders.delete(provider);
  },
  authUse: async (): Promise<void> => {},
  providerSignIn: async (provider: string): Promise<void> => {
    await webPreviewApi.authSave(provider);
  },
  setProviderPlace: async (): Promise<void> => {},
  providerModels: async (): Promise<ModelCatalogItem[]> => [],
  versions: async () => ({ app: "0.4.0", kestrel: "0.14.0" }),
  atWork: async () => ({ sessions: 0, commands: 0 }),
  closeWindow: async (): Promise<void> => {},
  githubStatus: async (): Promise<GitHubStatus> => preview.github,
  githubSignOut: async (): Promise<GitHubStatus> => (preview.github = { state: "signedOut" }),
  githubStart: async (): Promise<PageCode> => ({
    code: "ABCD-1234",
    page: "https://github.com/login/device",
  }),
  githubFinish: async (): Promise<GitHubStatus> =>
    (preview.github = { state: "signedIn", name: "preview" }),
  githubCancel: async (): Promise<void> => {},
  gitlabStatus: async (): Promise<GitLabStatus> => ({ state: "installed", accounts: preview.gitlab }),
  gitlabStart: async (_workspace: string, host: string): Promise<PageCode> => {
    preview.gitlabHost = host;
    return { code: "0A44L90H", page: `https://${host}/oauth/device` };
  },
  gitlabFinish: async (): Promise<GitLabStatus> => {
    await new Promise((done) => setTimeout(done, 3000));
    const others = preview.gitlab.filter((account) => account.host !== preview.gitlabHost);
    preview.gitlab = [...others, { host: preview.gitlabHost, name: "preview" }];
    return { state: "installed", accounts: preview.gitlab };
  },
  gitlabCancel: async (): Promise<void> => {},
  gitlabSignOut: async (_workspace: string, host: string): Promise<GitLabStatus> => {
    preview.gitlab = preview.gitlab.filter((account) => account.host !== host);
    return { state: "installed", accounts: preview.gitlab };
  },
};

export function subscribeWebPreview(take: (action: DeskAction) => void): () => void {
  preview.deskListeners.add(take);
  return () => preview.deskListeners.delete(take);
}

export function subscribeWebPreviewTerminal(
  onOutput: (e: TerminalOutputEvent) => void,
  onExit: (e: TerminalExitEvent) => void,
): () => void {
  preview.terminalOutputListeners.add(onOutput);
  preview.terminalExitListeners.add(onExit);
  return () => {
    preview.terminalOutputListeners.delete(onOutput);
    preview.terminalExitListeners.delete(onExit);
  };
}
