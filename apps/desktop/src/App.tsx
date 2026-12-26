import { applyTheme, readStoredTheme, type ThemeMode } from "@kestrel-code/ui/core";
import { type ApprovalChoice, Badge, Button } from "@kestrel-code/ui/react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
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
  SessionSnapshot,
  WorkspaceSummary,
} from "./types";

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
      const snap = await kestrelApi.getInspector(sessionId);
      setInspector(snap);
    } catch {
      // Ignore transient lock while busy.
    }
  }, []);

  useEffect(() => {
    void refreshAuthAndModels();
  }, [refreshAuthAndModels]);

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
              return { ...last, tools: [...(last.tools ?? [])] };
            }
            const fresh: ChatTurnItem = {
              id: uid(),
              role: "assistant",
              text: "",
              thinking: "",
              tools: [],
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
          } else if (kind === "notice") {
            list.push({ id: uid(), role: "system", text: String(ev.text ?? "") });
          } else if (kind === "turn_finished") {
            if (list.length > 0 && list[list.length - 1].role === "assistant") {
              list[list.length - 1] = { ...list[list.length - 1], streaming: false };
            }
            setStatusDetail("");
            void kestrelApi.sessionSnapshot(sessionId).then(setSession).catch(() => {});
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
  }, [refreshInspector]);

  const handleOpenFolder = async () => {
    const path = await pickWorkspaceFolder();
    if (!path || !isTauriRuntime()) return;
    const summary = await kestrelApi.openWorkspace(path);
    setWorkspaces((prev) => {
      const rest = prev.filter((w) => w.path !== summary.path);
      return [summary, ...rest];
    });
    setActiveWorkspacePath(summary.path);
    const snap = await kestrelApi.createSession(summary.path);
    setSession(snap);
    await Promise.all([refreshAuthAndModels(snap.sessionId), refreshInspector(snap.sessionId)]);
  };

  const handleSelectWorkspace = async (path: string) => {
    setActiveWorkspacePath(path);
    if (!isTauriRuntime()) return;
    const summary = await kestrelApi.openWorkspace(path);
    setWorkspaces((prev) => prev.map((w) => (w.path === summary.path ? summary : w)));
    const snap = await kestrelApi.createSession(summary.path);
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
    const snap = await kestrelApi.resumeSession(activeWorkspacePath, sessionId);
    setSession(snap);
    await refreshInspector(snap.sessionId);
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
        {/* Top workspace bar */}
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setInspectorOpen((v) => !v)}
            title="Toggle Inspector"
          >
            {inspectorOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          </Button>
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
          onRefresh={() => {
            if (session) void refreshInspector(session.sessionId);
          }}
          onUndo={() => void handleUndo()}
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
