import { formatTokenCount, formatUsd } from "@kestrel-code/ui/core";
import { Button, ContextMeter } from "@kestrel-code/ui/react";
import React, { useEffect, useRef, useState } from "react";
import { errorText, modelName } from "../lib/names";
import type { InspectorSnapshot, SessionSnapshot, UsageReport } from "../types";

export interface ContextPopoverProps {
  snapshot: SessionSnapshot;
  parts: InspectorSnapshot["contextParts"];
  onCompact: () => void;
  onLoadUsage: () => Promise<UsageReport>;
}

/** What fills the context of a session, and what it costs, above the ring that opens it. */
export function ContextPopover({ snapshot, parts, onCompact, onLoadUsage }: ContextPopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  // So that Esc and the arrows are for it.
  useEffect(() => box.current?.focus(), []);
  const [usage, setUsage] = useState<UsageReport | string | null>(null);
  useEffect(() => {
    if (snapshot.running) return;
    let isLate = false;
    onLoadUsage().then(
      (report) => !isLate && setUsage(report),
      (error) => !isLate && setUsage(errorText(error)),
    );
    return () => {
      isLate = true;
    };
  }, [snapshot.running, onLoadUsage]);

  const filled = parts.filter((part) => part.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Context"
      tabIndex={-1}
      className="k-popover k-scroll right-0 bottom-full mb-2 flex max-h-[min(420px,50vh)] w-[300px] flex-col gap-3 overflow-y-auto px-[12px]! py-[8px]! outline-none"
    >
      <section aria-label="What fills it">
        <div className="flex items-center justify-between pb-1.5">
          <span className="font-medium tabular-nums">
            {formatTokenCount(snapshot.usedTokens)} of {formatTokenCount(snapshot.contextWindow)} tokens
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="-mr-[9px]"
            disabled={snapshot.running || snapshot.turnsCompleted === 0}
            onClick={onCompact}
            title="Makes room, best before you start on something else"
          >
            Summarize now
          </Button>
        </div>
        <ContextMeter
          usedTokens={snapshot.usedTokens}
          limitTokens={snapshot.contextWindow}
          compactAt={snapshot.compactAt}
        />
        <dl className="pt-1">
          {filled.map((part) => (
            <Amount
              key={part.name}
              name={part.name[0].toUpperCase() + part.name.slice(1)}
              amount={formatTokenCount(part.tokens)}
            />
          ))}
        </dl>
        <p className="pt-1 text-k-small text-k-muted">
          Older messages are summarized at {formatTokenCount(snapshot.compactAt)}.
        </p>
      </section>
      <section aria-label="Cost" className="border-t border-k-border pt-2.5">
        <h3 className="pb-1 text-[11px] font-semibold tracking-[0.04em] text-k-subtle uppercase">Cost</h3>
        <dl>
          <Amount name="This session" amount={formatUsd(snapshot.totalCostUsd)} />
          {usage && typeof usage === "object" && (
            <>
              <Amount
                name={`All projects, last ${usage.days} days`}
                amount={formatUsd(usage.total.cost_usd ?? 0)}
              />
              {usage.by_model.slice(0, 6).map((row) => (
                <Amount
                  key={row.name}
                  isQuiet
                  name={modelName(row.name)}
                  title={row.name}
                  amount={formatUsd(row.cost_usd ?? 0)}
                />
              ))}
            </>
          )}
        </dl>
        {typeof usage === "string" && <p className="text-k-muted">{usage}</p>}
      </section>
    </div>
  );
}

interface AmountProps {
  name: string;
  amount: string;
  title?: string;
  isQuiet?: boolean;
}

function Amount({ name, amount, title, isQuiet }: AmountProps) {
  return (
    <div className={`flex min-h-[24px] items-center gap-3 ${isQuiet ? "pl-4 text-k-small text-k-muted" : ""}`}>
      <dt className="min-w-0 flex-1 truncate" title={title}>
        {name}
      </dt>
      <dd className="shrink-0 text-k-small text-k-muted tabular-nums">{amount}</dd>
    </div>
  );
}
