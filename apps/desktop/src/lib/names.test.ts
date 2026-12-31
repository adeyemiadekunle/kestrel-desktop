import { describe, expect, it } from "vitest";
import type { SessionSnapshot } from "../types";
import { contextLeft, isUsageLimit, MODE_DESCRIPTIONS, MODES, modeNamed, modesWith } from "./names";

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

describe("permission modes", () => {
  it("names each one after what it does", () => {
    const names = Object.fromEntries(MODES.map(({ value, label }) => [value, label]));
    expect(names).toEqual({
      "workspace-write": "Auto",
      "accept-edits": "Accept edits",
      interactive: "Manual",
    });
    expect(MODE_DESCRIPTIONS["accept-edits"]).toMatch(/without asking.*Ask before running commands/);
  });

  it("shows read-only only while a session is", () => {
    for (const { value } of MODES) expect(modesWith(value)).toEqual(MODES);
    expect(modesWith("read-only").at(-1)).toEqual({ value: "read-only", label: "Read only" });
    expect(modeNamed("read-only")).toBeUndefined();
  });

  it("knows them by either name", () => {
    expect(modeNamed("auto")).toBe("workspace-write");
    expect(modeNamed("Accept edits")).toBe("accept-edits");
    expect(modeNamed("accept-edits")).toBe("accept-edits");
    expect(modeNamed("manual")).toBe("interactive");
    expect(modeNamed("interactive")).toBe("interactive");
    expect(modeNamed("everything")).toBeUndefined();
    expect(modeNamed("")).toBeUndefined();
  });
});

describe("contextLeft", () => {
  it("uses compactAt as the effective denominator when positive", () => {
    expect(contextLeft(snap(50_000, 200_000, 100_000))).toBe(50);
    expect(contextLeft(snap(100_000, 200_000, 100_000))).toBe(0);
  });

  it("falls back to contextWindow when compactAt is zero", () => {
    expect(contextLeft(snap(50_000, 200_000, 0))).toBe(75);
  });
});

describe("isUsageLimit", () => {
  it("matches provider rate, quota, credit, and overload errors", () => {
    expect(isUsageLimit("You hit a usage or rate limit at anthropic.")).toBe(true);
    expect(isUsageLimit("HTTP 429 Too Many Requests")).toBe(true);
    expect(isUsageLimit("insufficient_quota: check billing")).toBe(true);
    expect(isUsageLimit("Your account at openai has no credit left.")).toBe(true);
    expect(isUsageLimit("Not enough credit at openrouter for this request.")).toBe(true);
    expect(isUsageLimit("HTTP 529 overloaded_error")).toBe(true);
  });

  it("ignores auth and generic errors", () => {
    expect(isUsageLimit("HTTP 401 unauthorized: invalid API key")).toBe(false);
    expect(isUsageLimit("Connection reset by peer")).toBe(false);
  });
});
