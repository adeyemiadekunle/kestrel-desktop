import { formatTokenCount, formatUsd } from "@kestrel-code/ui/core";
import { Badge, Button, ContextMeter, DiffView } from "@kestrel-code/ui/react";
import { Minimize2, RefreshCw, Undo2 } from "lucide-react";
import React, { useState } from "react";
import type { InspectorSnapshot, UsageReportData } from "../types";

export interface InspectorProps {
  data: InspectorSnapshot | null;
  usage: UsageReportData | null;
  compacting: boolean;
  onRefresh: () => void;
  onUndo: () => void;
  onCompact: () => void;
}

type Tab = "diff" | "context" | "extensions";

export function Inspector({
  data,
  usage,
  compacting,
  onRefresh,
  onUndo,
  onCompact,
}: InspectorProps) {
  const [tab, setTab] = useState<Tab>("diff");

  const maxPartTokens = Math.max(
    ...(data?.contextParts.map((p) => p.tokens) ?? [1]),
    1,
  );

  return (
    <aside className="flex flex-col h-full w-[340px] shrink-0 bg-k-surface border-l border-k-border">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-k-border">
        <div className="flex items-center gap-1">
          {(["diff", "context", "extensions"] as const).map((t) => (
            <Button
              key={t}
              variant={tab === t ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setTab(t)}
            >
              {t === "diff" ? "Diff" : t === "context" ? "Context" : "Skills & MCP"}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={onRefresh} title="Refresh inspector">
          <RefreshCw size={13} />
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto k-scroll p-3.5">
        {!data ? (
          <div className="text-xs text-k-subtle">
            Open a session to inspect file diffs, context usage, skills, and MCP servers.
          </div>
        ) : tab === "diff" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-k-muted">Workspace changes</span>
              <Button variant="secondary" size="sm" onClick={onUndo} title="Undo last turn edits">
                <Undo2 size={12} />
                <span>Undo turn</span>
              </Button>
            </div>
            <DiffView diff={data.diff} emptyLabel="No uncommitted changes yet." />
          </div>
        ) : tab === "context" ? (
          <div className="flex flex-col gap-4">
            <div className="k-card p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Context & Cost</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={compacting}
                  onClick={onCompact}
                  title="Summarize older turns to free context"
                >
                  <Minimize2 size={12} />
                  <span>{compacting ? "Compacting…" : "Compact"}</span>
                </Button>
              </div>
              <ContextMeter
                usedTokens={data.usedTokens}
                limitTokens={data.contextWindow}
                costUsd={data.totalCostUsd}
              />
            </div>

            {data.contextParts.length > 0 && (
              <div className="k-card p-3 flex flex-col gap-2">
                <div className="text-xs font-semibold">Context Breakdown</div>
                <div className="flex flex-col gap-2">
                  {data.contextParts.map((part) => (
                    <div key={part.name} className="flex flex-col gap-1">
                      <div className="flex justify-between text-[11.5px]">
                        <span className="text-k-muted truncate">{part.name}</span>
                        <span className="font-mono text-k-subtle">
                          {formatTokenCount(part.tokens)}
                        </span>
                      </div>
                      <div className="k-meter-track">
                        <div
                          className="k-meter-fill"
                          style={{ width: `${Math.max(4, Math.round((part.tokens / maxPartTokens) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {usage && (
              <div className="k-card p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">Last {usage.days} Days</span>
                  <span className="font-mono text-k-accent">
                    {formatUsd(usage.total.cost_usd ?? 0)}
                  </span>
                </div>
                <div className="text-[11px] text-k-subtle">
                  {usage.sessions} session{usage.sessions === 1 ? "" : "s"} ·{" "}
                  {formatTokenCount(
                    (usage.total.input_tokens ?? 0) + (usage.total.output_tokens ?? 0),
                  )}{" "}
                  tokens
                </div>
                {usage.by_model.slice(0, 6).map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center justify-between gap-2 text-[11.5px] pt-1 border-t border-k-border/60"
                  >
                    <span className="font-mono truncate text-k-muted">{row.name}</span>
                    <span className="font-mono shrink-0 text-k-subtle">
                      {formatUsd(row.cost_usd ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4 text-xs">
            <div>
              <div className="font-semibold mb-1.5">MCP Servers ({data.mcpServers.length})</div>
              {data.mcpServers.length === 0 ? (
                <div className="text-k-subtle">None configured in kestrel.toml.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {data.mcpServers.map((m) => (
                    <div key={m.name} className="k-card px-2.5 py-2">
                      <div className="font-mono font-medium">{m.name}</div>
                      <div className="truncate text-k-subtle">{m.target}</div>
                    </div>
                  ))}
                </div>
              )}
              {data.mcpProblems.map((p, i) => (
                <div key={i} className="mt-1.5 text-[11px] text-k-warn">
                  {p}
                </div>
              ))}
            </div>

            <div>
              <div className="font-semibold mb-1.5">Skills ({data.skills.length})</div>
              <div className="flex flex-col gap-1">
                {data.skills.map((s) => (
                  <div key={s.name} className="flex items-start justify-between gap-2 py-1">
                    <div className="min-w-0">
                      <div className="font-mono font-medium truncate">{s.name}</div>
                      <div className="truncate text-k-subtle">{s.description}</div>
                    </div>
                    <Badge>{s.source}</Badge>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="font-semibold mb-1.5">Plugins ({data.plugins.length})</div>
              {data.plugins.length === 0 ? (
                <div className="text-k-subtle">No plugins installed.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {data.plugins.map((p) => (
                    <div
                      key={p.name}
                      className="k-card px-2.5 py-2 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono font-medium">
                          {p.name} <span className="text-k-subtle">v{p.version}</span>
                        </div>
                        <div className="text-k-subtle">{p.description}</div>
                      </div>
                      <Badge tone={p.enabled ? "good" : "neutral"}>{p.trust}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
