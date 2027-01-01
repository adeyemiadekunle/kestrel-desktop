import { describe, expect, it } from "vitest";
import type { ModelCatalogItem, SavedAccess } from "../types";
import {
  choicesOf,
  defaultModelFor,
  modelsToChoose,
  OPENROUTER_DEFAULT_MODEL,
  providerDefaultModel,
  providerName,
  withOthers,
} from "./providers";

const model = (spec: string, notes = ""): ModelCatalogItem => ({
  spec,
  choice: spec,
  provider: spec.split("/")[0],
  contextWindow: 1000,
  supportsVision: false,
  supportsThinking: false,
  hasCredentials: true,
  notes,
});

describe("providers", () => {
  it("lets a key for OpenAI and ChatGPT be there together", () => {
    const saved = (name: string, isUsed: boolean): SavedAccess => ({ name, isUsed, location: "x" });
    const choices = (provider: string, source: string | null, ...all: SavedAccess[]) => {
      const base = { provider, hasCredentials: true, keyProblem: null, place: null };
      const found = choicesOf({ ...base, source, saved: all });
      return [found.otherSource, found.canSwitch, found.canAddKey, found.canSignIn];
    };
    expect(choices("openai", null)).toEqual([null, false, true, true]);
    expect(choices("openai", "x", saved("openai", true))).toEqual([null, false, false, true]);
    expect(choices("openai", "x", saved("chatgpt", true))).toEqual([null, false, true, false]);
    const both = [saved("openai", false), saved("chatgpt", true)];
    expect(choices("openai", "x", ...both)).toEqual([null, true, false, false]);
    // A key from the environment comes before both, so nothing here would change what is used.
    const unused = [saved("openai", false), saved("chatgpt", false)];
    expect(choices("openai", "env", ...unused)).toEqual(["env", false, false, false]);
    expect(choices("openai", "env")).toEqual(["env", false, false, false]);

    expect(choices("openrouter", null)).toEqual([null, false, true, true]);
    expect(choices("anthropic", null)).toEqual([null, false, true, false]);
    expect(choices("anthropic", "x", saved("anthropic", true))).toEqual([null, false, false, false]);
    expect(choices("bedrock", "AWS")).toEqual(["AWS", false, true, false]);
    expect(choices("ollama", null)).toEqual([null, false, false, false]);
  });

  it("shows the models that Kestrel knows first, and each one once", () => {
    const known = [model("grok/grok-4.7", "Fast"), model("openai/a")];
    const others = [model("grok/grok-4.7"), model("grok/grok-mini")];
    const all = withOthers(known, others);
    expect(all.map((m) => m.spec)).toEqual(["grok/grok-4.7", "openai/a", "grok/grok-mini"]);
    expect(all[0].notes).toBe("Fast");
  });

  it("offers only what is connected, by provider", () => {
    const known = [
      model("openai/a"),
      { ...model("grok/grok-4.7"), hasCredentials: false },
      model("gemini/g"),
      model("openai/b"),
    ];
    const others = { openai: [model("openai/new-b")], ollama: [model("ollama/mine")] };
    const specs = (query: string) => modelsToChoose(known, others, query).map((m) => m.spec);
    expect(specs("")).toEqual(["openai/a", "openai/b", "gemini/g", "ollama/mine"]);
    expect(specs("b")).toEqual(["openai/b", "openai/new-b"]);
    expect(specs("grok")).toEqual([]);
    expect(specs("openai/unheard-of")).toEqual(["openai/unheard-of"]);
    expect(specs("grok/unheard-of")).toEqual([]);
  });

  it("has names for people", () => {
    expect(providerName("grok")).toBe("xAI");
    expect(providerName("new-one")).toBe("new-one");
  });

  it("picks the OpenRouter default model automatically when connected", () => {
    const catalog = [
      { ...model("anthropic/claude-sonnet-5-6"), hasCredentials: false },
      model("openrouter/z-ai/glm-5.4"),
      model(OPENROUTER_DEFAULT_MODEL),
    ];
    expect(providerDefaultModel(catalog, "openrouter")?.spec).toBe(OPENROUTER_DEFAULT_MODEL);
    expect(defaultModelFor(catalog)?.spec).toBe(OPENROUTER_DEFAULT_MODEL);
  });

  it("takes the first that can be used of several providers", () => {
    const catalog = [
      { ...model("anthropic/claude-sonnet-5-6"), hasCredentials: false },
      model("gemini/gemini-4-neon"),
      model(OPENROUTER_DEFAULT_MODEL),
    ];
    expect(defaultModelFor(catalog)?.spec).toBe("gemini/gemini-4-neon");
  });
});
