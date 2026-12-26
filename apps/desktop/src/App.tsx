import { applyTheme, readStoredTheme, type ThemeMode } from "@kestrel-code/ui/core";
import { type ApprovalChoice, Badge, Button } from "@kestrel-code/ui/react";
import { Download, GitFork, PanelRightClose, PanelRightOpen } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { AuthModal } from "./components/AuthModal";
import { ChatView } from "./components/ChatView";
import { CommandPalette } from "./components/CommandPalette";
import { Composer } from "./components/Composer";
import { Inspector } from "./components/Inspector";
import { Sidebar } from "./components/Sidebar";
import { isTauriRuntime, kestrelApi, pickWorkspaceFolder, subscribeDesktopEvents } from "./lib/tauri";
import type {
  ApprovalRequest,
  ChatTurnItem,
  InspectorSnapshot,
  ModelCatalogItem,
  PromptImageInput,
  ProviderAuthStatus,
  QuestionRequest,
  ResumedSessionPayload,
  SessionSnapshot,
  UsageReportData,
  WorkspaceSummary,
} from "./types";

const WORKSPACES_STORAGE_KEY = "kestrel-desktop-recent-workspaces";

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadSavedWorkspacePaths(): string[] {
  try {
    const raw = window.localStorage.getItem(WORKSPACES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveWorkspacePaths(paths: string[]): void {
  try {
    window.localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(paths.slice(0, 12)));
  } catch {
    // Ignore storage errors.
  }
}

function summarizeSubagentEvent(ev: Record<string, unknown>): string | null {
  const kind = String(ev.type ?? "");
  if (kind === "tool_call_requested") return `call ${String(ev.name ?? "tool")}`;
  if (kind === "tool_call_completed") {
    return `${String(ev.name ?? "tool")} (${ev.is_error ? "error" : "ok"}, ${Number(ev.duration_ms ?? 0)}ms)`;
  }
  if (kind === "status" && ev.detail) return String(ev.detail);
  if (kind === "turn_finished") return `finished in ${Number(ev.steps ?? 0)} step(s)`;
  return null;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspacePath, setActiveWorkspacePath] = useState<string | null>(null);
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [chatBySession, setChatBySession] = useState<Record<string, ChatTurnItem[]>>({});
  const [statusDetail, setStatusDetail] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspector, setInspector] = useState<InspectorSnapshot | null>(null);
  const [usage, setUsage] = useState<UsageReportData | null>(null);
  const [compacting, setCompacting] = useState(false);
  const [models, setModels] = useState<ModelCatalogItem[]>([]);
  const [providers, setProviders] = useState<ProviderAuthStatus[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<QuestionRequest | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Global Cmd/Ctrl+K shortcut for unified Model & Command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refreshAuthAndModels = useCallback(async (sessionId?: string) => {
    if (!isTauriRuntime()) return;
    try {
      const [auth, catalog] = await Promise.all([
        kestrelApi.authStatus(),
        kestrelApi.listModels(sessionId),
      ]);
      setProviders(auth);
      setModels(catalog);
    } catch {
      // Non-fatal in preview environments.
    }
  }, []);

  const refreshInspector = useCallback(async (sessionId: string) => {
    if (!isTauriRuntime()) return;
    try {
      const [snap, report] = await Promise.all([
        kestrelApi.getInspector(sessionId),
        kestrelApi.getUsageReport(sessionId, 30, false).catch(() => null),
      ]);
      setInspector(snap);
      if (report) setUsage(report);
    } catch {
      // Ignore transient lock while busy.
    }
  }, []);

  const refreshWorkspaceList = useCallback(async (path: string) => {
    if (!isTauriRuntime()) return;
    try {
      const summary = await kestrelApi.openWorkspace(path);
      setWorkspaces((prev) => {
        const next = [summary, ...prev.filter((w) => w.path !== summary.path)];
        saveWorkspacePaths(next.map((w) => w.path));
        return next;
      });
    } catch {
      // Folder may have been moved or deleted.
    }
  }, []);

  // Restore saved recent workspaces on startup.
  useEffect(() => {
    void refreshAuthAndModels();
    if (!isTauriRuntime()) return;
    const saved = loadSavedWorkspacePaths();
    if (saved.length === 0) return;
    void (async () => {
      const loaded: WorkspaceSummary[] = [];
      for (const p of saved) {
        try {
          loaded.push(await kestrelApi.openWorkspace(p));
        } catch {
          // Drop stale folders silently.
        }
      }
      if (loaded.length > 0) {
        setWorkspaces(loaded);
        saveWorkspacePaths(loaded.map((w) => w.path));
        setActiveWorkspacePath(loaded[0].path);
        const snap = await kestrelApi.createSession(loaded[0].path);
        setSession(snap);
        await Promise.all([refreshAuthAndModels(snap.sessionId), refreshInspector(snap.sessionId)]);
      }
    })();
  }, [refreshAuthAndModels, refreshInspector]);

  // Subscribe to streaming Kestrel backend events.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeDesktopEvents({
      onHarnessEvent: (sessionId, ev) => {
        const kind = String(ev.type ?? "");
        setChatBySession((prev) => {
          const list = [...(prev[sessionId] ?? [])];
          const ensureAssistant = () => {
            const last = list[list.length - 1];
            if (last && last.role === "assistant" && last.streaming) {
              return {
                ...last,
                tools: [...(last.tools ?? [])],
                subagents: [...(last.subagents ?? [])],
              };
            }
            const fresh: ChatTurnItem = {
              id: uid(),
              role: "assistant",
              text: "",
              thinking: "",
              tools: [],
              subagents: [],
              streaming: true,
            };
            list.push(fresh);
            return fresh;
          };

          const updateLastAssistant = (mut: (a: ChatTurnItem) => void) => {
            const cur = ensureAssistant();
            mut(cur);
            list[list.length - 1] = cur;
          };

          if (kind === "text_delta") {
            updateLastAssistant((a) => {
              a.text += String(ev.text ?? "");
            });
          } else if (kind === "thinking_delta") {
            updateLastAssistant((a) => {
              a.thinking = (a.thinking ?? "") + String(ev.text ?? "");
            });
          } else if (kind === "reply_discarded") {
            updateLastAssistant((a) => {
              a.text = "";
            });
          } else if (kind === "status") {
            setStatusDetail(String(ev.detail ?? ""));
          } else if (kind === "tool_call_requested") {
            updateLastAssistant((a) => {
              a.tools = [
                ...(a.tools ?? []),
                {
                  id: String(ev.id ?? uid()),
                  name: String(ev.name ?? "tool"),
                  argumentsText: JSON.stringify(ev.arguments ?? {}, null, 2),
                  status: "running",
                },
              ];
            });
          } else if (kind === "tool_call_completed") {
            updateLastAssistant((a) => {
              const id = String(ev.id ?? "");
              a.tools = (a.tools ?? []).map((t) =>
                t.id === id
                  ? {
                      ...t,
                      status: ev.is_error ? "error" : "ok",
                      outputText: String(ev.preview ?? ""),
                      durationMs: Number(ev.duration_ms ?? 0),
                    }
                  : t,
              );
            });
          } else if (kind === "subagent") {
            const saId = Number(ev.id ?? 0);
            const role = String(ev.role ?? "subagent");
            const innerEv = (ev.event ?? {}) as Record<string, unknown>;
            const summary = summarizeSubagentEvent(innerEv);
            if (summary) {
              updateLastAssistant((a) => {
                const existing = [...(a.subagents ?? [])];
                const idx = existing.findIndex((s) => s.id === saId);
                if (idx >= 0) {
                  existing[idx] = { ...existing[idx], steps: [...existing[idx].steps, summary] };
                } else {
                  existing.push({ id: saId, role, steps: [summary] });
                }
                a.subagents = existing;
              });
            }
          } else if (kind === "edits_checked") {
            const passed = Boolean(ev.passed);
            list.push({
              id: uid(),
              role: "system",
              text: passed
                ? "Verified edited code: checks passed."
                : `Verification reported issues:\n${String(ev.report ?? "").slice(0, 300)}`,
            });
          } else if (kind === "context_compacted") {
            list.push({
              id: uid(),
              role: "system",
              text: `Compacted context (${Number(ev.before_est_tokens ?? 0)} → ${Number(ev.after_est_tokens ?? 0)} tokens).`,
            });
          } else if (kind === "model_failover") {
            list.push({
              id: uid(),
              role: "system",
              text: `Switched from ${String(ev.from ?? "")} to ${String(ev.to ?? "")}: ${String(ev.reason ?? "")}`,
            });
          } else if (kind === "turn_stopped") {
            list.push({ id: uid(), role: "system", text: "Turn stopped." });
          } else if (kind === "notice") {
            list.push({ id: uid(), role: "system", text: String(ev.text ?? "") });
          } else if (kind === "turn_finished") {
            if (list.length > 0 && list[list.length - 1].role === "assistant") {
              list[list.length - 1] = { ...list[list.length - 1], streaming: false };
            }
            setStatusDetail("");
            void kestrelApi
              .sessionSnapshot(sessionId)
              .then((snap) => {
                setSession(snap);
                void refreshWorkspaceList(snap.workspace);
              })
              .catch(() => {});
            void refreshInspector(sessionId);
          }

          return { ...prev, [sessionId]: list };
        });
      },
      onTurnError: (sessionId, error) => {
        setStatusDetail("");
        setChatBySession((prev) => ({
          ...prev,
          [sessionId]: [...(prev[sessionId] ?? []), { id: uid(), role: "error", text: error }],
        }));
        void kestrelApi.sessionSnapshot(sessionId).then(setSession).catch(() => {});
      },
      onApprovalRequest: (req) => setPendingApproval(req),
      onQuestionRequest: (req) => setPendingQuestion(req),
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [refreshInspector, refreshWorkspaceList]);

  const applyHydratedPayload = useCallback(
    async (resumed: ResumedSessionPayload) => {
      setSession(resumed.snapshot);
      setChatBySession((prev) => ({
        ...prev,
        [resumed.snapshot.sessionId]: resumed.messages.map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          thinking: m.thinking ?? undefined,
          tools: m.tools,
          images: m.images,
          streaming: false,
        })),
      }));
      await refreshInspector(resumed.snapshot.sessionId);
    },
    [refreshInspector],
  );

  const handleOpenFolder = async () => {
    const path = await pickWorkspaceFolder();
    if (!path || !isTauriRuntime()) return;
    const summary = await kestrelApi.openWorkspace(path);
    setWorkspaces((prev) => {
      const next = [summary, ...prev.filter((w) => w.path !== summary.path)];
      saveWorkspacePaths(next.map((w) => w.path));
      return next;
    });
    setActiveWorkspacePath(summary.path);
    const snap = await kestrelApi.createSession(summary.path);
    setSession(snap);
    await Promise.all([refreshAuthAndModels(snap.sessionId), refreshInspector(snap.sessionId)]);
  };

  const handleSelectWorkspace = async (path: string) => {
    setActiveWorkspacePath(path);
    if (!isTauriRuntime()) return;
    await refreshWorkspaceList(path);
    const snap = await kestrelApi.createSession(path);
    setSession(snap);
    await refreshInspector(snap.sessionId);
  };

  const handleNewSession = async () => {
    if (!activeWorkspacePath || !isTauriRuntime()) return;
    const snap = await kestrelApi.createSession(activeWorkspacePath);
    setSession(snap);
    await refreshInspector(snap.sessionId);
  };

  const handleResumeSession = async (sessionId: string) => {
    if (!activeWorkspacePath || !isTauriRuntime()) return;
    const resumed = await kestrelApi.resumeSession(activeWorkspacePath, sessionId);
    await applyHydratedPayload(resumed);
  };

  const handleForkSession = async () => {
    if (!session || !isTauriRuntime()) return;
    const forked = await kestrelApi.forkSession(session.sessionId);
    await applyHydratedPayload(forked);
    if (activeWorkspacePath) await refreshWorkspaceList(activeWorkspacePath);
  };

  const handleExportMarkdown = async () => {
    if (!session || !isTauriRuntime()) return;
    const md = await kestrelApi.exportSessionMarkdown(session.sessionId);
    await navigator.clipboard.writeText(md);
    setChatBySession((prev) => ({
      ...prev,
      [session.sessionId]: [
        ...(prev[session.sessionId] ?? []),
        { id: uid(), role: "system", text: "Copied full session Markdown to clipboard." },
      ],
    }));
  };

  const handleCompact = async () => {
    if (!session || !isTauriRuntime()) return;
    setCompacting(true);
    try {
      const res = await kestrelApi.compactSession(session.sessionId);
      setSession(res.snapshot);
      setChatBySession((prev) => ({
        ...prev,
        [session.sessionId]: [
          ...(prev[session.sessionId] ?? []),
          {
            id: uid(),
            role: "system",
            text: `Compacted conversation: ${res.beforeTokens.toLocaleString()} → ${res.afterTokens.toLocaleString()} tokens.`,
          },
        ],
      }));
      await refreshInspector(session.sessionId);
    } finally {
      setCompacting(false);
    }
  };

  const activeItems = session ? (chatBySession[session.sessionId] ?? []) : [];

  const handleSend = async (prompt: string, images: PromptImageInput[]) => {
    if (!session) return;
    setChatBySession((prev) => ({
      ...prev,
      [session.sessionId]: [
        ...(prev[session.sessionId] ?? []),
        { id: uid(), role: "user", text: prompt, images },
      ],
    }));
    setSession((s) => (s ? { ...s, running: true } : s));
    await kestrelApi.sendPrompt(session.sessionId, prompt, images);
  };

  const handleSteer = async (message: string) => {
    if (!session) return;
    setChatBySession((prev) => ({
      ...prev,
      [session.sessionId]: [
        ...(prev[session.sessionId] ?? []),
        { id: uid(), role: "system", text: `Steered: ${message}` },
      ],
    }));
    await kestrelApi.steerTurn(session.sessionId, message);
  };

  const handleQueue = async (message: string, images: PromptImageInput[]) => {
    if (!session) return;
    const queuedCount = await kestrelApi.queueMessage(session.sessionId, message, images);
    setSession((s) => (s ? { ...s, queuedCount } : s));
  };

  const handleStop = async () => {
    if (!session) return;
    await kestrelApi.stopTurn(session.sessionId);
  };

  const handleDecideApproval = async (requestId: number, choice: ApprovalChoice) => {
    setPendingApproval(null);
    await kestrelApi.answerApproval(requestId, choice);
  };

  const handleAnswerQuestion = async (requestId: number, answer: string | null) => {
    setPendingQuestion(null);
    await kestrelApi.answerQuestion(requestId, answer);
  };

  const handleSwitchModel = async (spec: string) => {
    if (!session) return;
    const snap = await kestrelApi.switchModel(session.sessionId, spec);
    setSession(snap);
  };

  const handleModeChange = async (mode: string) => {
    if (!session) return;
    const snap = await kestrelApi.setPermissionMode(session.sessionId, mode);
    setSession(snap);
  };

  const handleThinkingChange = async (level: string | null) => {
    if (!session) return;
    const snap = await kestrelApi.setThinkingLevel(session.sessionId, level);
    setSession(snap);
  };

  const handleUndo = async () => {
    if (!session) return;
    const restored = await kestrelApi.undoTurn(session.sessionId);
    setChatBySession((prev) => ({
      ...prev,
      [session.sessionId]: [
        ...(prev[session.sessionId] ?? []),
        {
          id: uid(),
          role: "system",
          text:
            restored.length > 0
              ? `Reverted ${restored.length} file(s): ${restored.join(", ")}`
              : "Nothing to undo.",
        },
      ],
    }));
    await refreshInspector(session.sessionId);
  };

  const lookupFiles = useCallback(
    async (query: string) => {
      if (!activeWorkspacePath || !isTauriRuntime()) return [];
      return kestrelApi.listWorkspaceFiles(activeWorkspacePath, query);
    },
    [activeWorkspacePath],
  );

  return (
    <div className="flex h-full w-full overflow-hidden">
      <Sidebar
        workspaces={workspaces}
        activeWorkspacePath={activeWorkspacePath}
        activeSessionId={session?.sessionId ?? null}
        running={Boolean(session?.running)}
        theme={theme}
        onThemeChange={setTheme}
        onOpenFolder={() => void handleOpenFolder()}
        onSelectWorkspace={(p) => void handleSelectWorkspace(p)}
        onNewSession={() => void handleNewSession()}
        onResumeSession={(id) => void handleResumeSession(id)}
        onOpenAuth={() => setAuthOpen(true)}
      />

      <main className="flex-1 min-w-0 flex flex-col h-full">
        <header
          data-tauri-drag-region
          className="flex items-center justify-between px-5 pt-3 pb-2.5 shrink-0 border-b border-k-border bg-k-surface"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-sm truncate">
              {workspaces.find((w) => w.path === activeWorkspacePath)?.name ?? "Kestrel Desktop"}
            </span>
            {session && <Badge tone="accent">{session.permissionMode}</Badge>}
            {session && <Badge>{session.turnsCompleted} turns</Badge>}
          </div>
          <div className="flex items-center gap-1">
            {session && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleForkSession()}
                  title="Fork session into a copy"
                >
                  <GitFork size={13} />
                  <span>Fork</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleExportMarkdown()}
                  title="Copy full session Markdown"
                >
                  <Download size={13} />
                  <span>Export</span>
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setInspectorOpen((v) => !v)}
              title="Toggle Inspector"
            >
              {inspectorOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
            </Button>
          </div>
        </header>

        <ChatView
          items={activeItems}
          running={Boolean(session?.running)}
          statusDetail={statusDetail}
          pendingApproval={pendingApproval}
          pendingQuestion={pendingQuestion}
          onDecideApproval={(id, choice) => void handleDecideApproval(id, choice)}
          onAnswerQuestion={(id, ans) => void handleAnswerQuestion(id, ans)}
          hasWorkspace={Boolean(activeWorkspacePath)}
          onOpenFolder={() => void handleOpenFolder()}
        />

        <Composer
          session={session}
          commands={inspector?.commands ?? []}
          onLookupFiles={lookupFiles}
          onSend={(p, imgs) => void handleSend(p, imgs)}
          onSteer={(m) => void handleSteer(m)}
          onQueue={(m, imgs) => void handleQueue(m, imgs)}
          onStop={() => void handleStop()}
          onModeChange={(m) => void handleModeChange(m)}
          onThinkingChange={(l) => void handleThinkingChange(l)}
          onOpenPalette={() => setPaletteOpen(true)}
        />
      </main>

      {inspectorOpen && (
        <Inspector
          data={inspector}
          usage={usage}
          compacting={compacting}
          onRefresh={() => {
            if (session) void refreshInspector(session.sessionId);
          }}
          onUndo={() => void handleUndo()}
          onCompact={() => void handleCompact()}
        />
      )}

      <AuthModal
        open={authOpen}
        providers={providers}
        onClose={() => setAuthOpen(false)}
        onSaveKey={async (provider, key) => {
          await kestrelApi.authSave(provider, key);
          await refreshAuthAndModels(session?.sessionId);
        }}
        onRemoveKey={async (provider) => {
          await kestrelApi.authRemove(provider);
          await refreshAuthAndModels(session?.sessionId);
        }}
      />

      <CommandPalette
        open={paletteOpen}
        models={models}
        commands={inspector?.commands ?? []}
        activeModel={session?.model ?? null}
        onClose={() => setPaletteOpen(false)}
        onSelectModel={(spec) => void handleSwitchModel(spec)}
        onSelectCommand={(name) => void handleSend(`/${name}`, [])}
      />
    </div>
  );
}
