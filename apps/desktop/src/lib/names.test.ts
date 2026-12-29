import { describe, expect, it } from "vitest";
import type { SessionSnapshot } from "../types";
import { contextLeft } from "./names";

function snap(usedTokens: number, contextWindow: number, compactAt: number): SessionSnapshot {
  return {
    sessionId: "s1",
    revision: 1,
    workspace: "/tmp/p",
    title: null,
    model: "openai/gpt-5",
    needsModel: false,
    nextModel: null,
    permissionMode: "interactive",
    thinkingLevel: null,
    thinkingLevels: [],
    contextWindow,
    usedTokens,
    compactAt,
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

describe("contextLeft", () => {
  it("uses compactAt as the effective denominator when positive", () => {
    expect(contextLeft(snap(50_000, 200_000, 100_000))).toBe(50);
    expect(contextLeft(snap(100_000, 200_000, 100_000))).toBe(0);
  });

  it("falls back to contextWindow when compactAt is zero", () => {
    expect(contextLeft(snap(50_000, 200_000, 0))).toBe(75);
  });
});
