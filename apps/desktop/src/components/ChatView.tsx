import {
  ApprovalCard,
  type ApprovalChoice,
  Badge,
  Button,
  KestrelMark,
  QuestionCard,
  ThinkingBlock,
  ToolCard,
} from "@kestrel-code/ui/react";
import { Bot, Check, Copy } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { renderSafeMarkdown } from "../lib/markdown";
import type { ApprovalRequest, ChatTurnItem, QuestionRequest } from "../types";

export interface ChatViewProps {
  items: ChatTurnItem[];
  running: boolean;
  statusDetail: string;
  pendingApproval: ApprovalRequest | null;
  pendingQuestion: QuestionRequest | null;
  onDecideApproval: (requestId: number, choice: ApprovalChoice) => void;
  onAnswerQuestion: (requestId: number, answer: string | null) => void;
  hasWorkspace: boolean;
  onOpenFolder: () => void;
}

export function ChatView({
  items,
  running,
  statusDetail,
  pendingApproval,
  pendingQuestion,
  onDecideApproval,
  onAnswerQuestion,
  hasWorkspace,
  onOpenFolder,
}: ChatViewProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [items, pendingApproval, pendingQuestion, statusDetail]);

  const copyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // Clipboard unavailable.
    }
  };

  if (!hasWorkspace) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
        <KestrelMark size={44} className="text-k-accent" />
        <div className="max-w-md space-y-2">
          <h1 className="text-xl font-semibold tracking-tight">Welcome to Kestrel Desktop</h1>
          <p className="text-sm text-k-muted">
            Open a project folder to code with Claude, GPT, Gemini, Grok, DeepSeek, NVIDIA, Meta,
            or Ollama — powered directly by Kestrel&apos;s Rust engine.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={onOpenFolder}>
          Open Project Folder
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto k-scroll px-6 py-5">
      <div className="max-w-3xl mx-auto flex flex-col gap-4">
        {items.length === 0 && (
          <div className="py-16 text-center flex flex-col items-center gap-3">
            <KestrelMark size={34} className="text-k-accent" />
            <div className="text-sm font-medium">Ready to work in this project</div>
            <div className="text-xs max-w-md text-k-muted">
              Type a task below, use <code className="font-mono">/review</code>,{" "}
              <code className="font-mono">/fix</code>, <code className="font-mono">@file</code>, or
              press <code className="font-mono">⌘K</code> to switch models and commands.
            </div>
          </div>
        )}

        {items.map((item) => {
          if (item.role === "user") {
            return (
              <div key={item.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-k-md px-3.5 py-2.5 text-[13.5px] whitespace-pre-wrap bg-k-accent-soft border border-k-accent/30">
                  {item.images && item.images.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {item.images.map((img, i) => (
                        <img
                          key={i}
                          src={`data:${img.mediaType};base64,${img.dataBase64}`}
                          alt={img.name ?? "attachment"}
                          className="max-h-28 rounded border border-k-border"
                        />
                      ))}
                    </div>
                  )}
                  {item.text}
                </div>
              </div>
            );
          }

          if (item.role === "error") {
            return (
              <div
                key={item.id}
                className="rounded-k-sm px-3.5 py-2.5 text-xs font-mono whitespace-pre-wrap bg-k-bad-soft text-k-bad border border-k-bad/30"
              >
                {item.text}
              </div>
            );
          }

          if (item.role === "system") {
            return (
              <div key={item.id} className="flex items-center gap-2 text-xs text-k-subtle">
                <Badge tone="neutral">Note</Badge>
                <span>{item.text}</span>
              </div>
            );
          }

          return (
            <div key={item.id} className="group flex flex-col gap-2.5">
              {item.thinking && (
                <ThinkingBlock text={item.thinking} streaming={Boolean(item.streaming)} />
              )}
              {item.tools && item.tools.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {item.tools.map((t) => (
                    <ToolCard
                      key={t.id}
                      name={t.name}
                      status={t.status}
                      durationMs={t.durationMs}
                      argumentsText={t.argumentsText}
                      outputText={t.outputText}
                    />
                  ))}
                </div>
              )}
              {item.subagents && item.subagents.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {item.subagents.map((sa) => (
                    <div
                      key={sa.id}
                      className="rounded-k-sm border border-k-border bg-k-surface-subtle px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 font-medium text-k-accent mb-1">
                        <Bot size={13} />
                        <span>Subagent: {sa.role}</span>
                      </div>
                      <div className="flex flex-col gap-0.5 font-mono text-[11px] text-k-muted">
                        {sa.steps.slice(-6).map((s, idx) => (
                          <div key={idx} className="truncate">
                            · {s}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {item.text && (
                <div className="relative">
                  <div
                    className="k-prose"
                    dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(item.text) }}
                  />
                  {!item.streaming && (
                    <div className="mt-1 opacity-0 group-hover:opacity-100 transition-opacity flex">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void copyReply(item.id, item.text)}
                        title="Copy reply as Markdown"
                      >
                        {copiedId === item.id ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedId === item.id ? "Copied" : "Copy"}</span>
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {pendingApproval && (
          <ApprovalCard
            actionSummary={pendingApproval.actionSummary}
            onDecide={(choice) => onDecideApproval(pendingApproval.requestId, choice)}
          />
        )}

        {pendingQuestion && (
          <QuestionCard
            text={pendingQuestion.text}
            options={pendingQuestion.options}
            server={pendingQuestion.server ?? undefined}
            onAnswer={(ans) => onAnswerQuestion(pendingQuestion.requestId, ans)}
          />
        )}

        {running && (
          <div className="flex items-center gap-2 text-xs py-1 text-k-muted">
            <KestrelMark size={16} working className="text-k-accent" />
            <span>{statusDetail || "Working…"}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
