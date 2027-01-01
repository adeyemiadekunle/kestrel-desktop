import { describe, expect, it } from "vitest";
import type { ModelCatalogItem, SavedAccess } from "../types";
import {
  choicesOf,
  defaultModelFor,
  modelsToChoose,
  OPENROUTER_DEFAULT_MODEL,
  providerDefaultModel,
  providerName,
  shownError,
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
  it("offers a choice between ChatGPT and a key for OpenAI", () => {
    const saved = (name: string, isUsed: boolean): SavedAccess => ({ name, isUsed, location: "x" });
    const offers = (source: string | null, all: SavedAccess[], picked?: string, provider = "openai") => {
      const base = { provider, hasCredentials: true, keyProblem: null, place: null };
      const found = choicesOf({ ...base, source, saved: all }, picked);
      const shown = found.shown.map((one) => one.name);
      return [found.chosen, shown, found.canAddKey, found.canSignIn];
    };
    // Nothing yet: what the user clicks on is set up.
    expect(offers(null, [])).toEqual([null, [], false, false]);
    expect(offers(null, [], "openai")).toEqual(["openai", [], true, false]);
    expect(offers(null, [], "chatgpt")).toEqual(["chatgpt", [], false, true]);

    const key = [saved("openai", true)];
    expect(offers("x", key)).toEqual(["openai", ["openai"], false, false]);
    expect(offers("x", key, "chatgpt")).toEqual(["chatgpt", [], false, true]);
    const both = [saved("openai", false), saved("chatgpt", true)];
    expect(offers("x", both)).toEqual(["chatgpt", ["chatgpt"], false, false]);
    expect(offers("x", both, "openai")).toEqual(["openai", ["openai"], false, false]);

    // A key from the environment comes before both, so there is nothing to choose.
    const unused = [saved("openai", false), saved("chatgpt", false)];
    expect(offers("env", unused)).toEqual([null, ["openai", "chatgpt"], false, false]);
    expect(offers("env", [])).toEqual([null, [], false, false]);

    expect(offers(null, [], undefined, "openrouter")).toEqual([null, [], true, true]);
    expect(offers(null, [], undefined, "anthropic")).toEqual([null, [], true, false]);
    const other = [saved("anthropic", true)];
    expect(offers("x", other, undefined, "anthropic")).toEqual([null, ["anthropic"], false, false]);
    expect(offers("AWS", [], undefined, "bedrock")).toEqual([null, [], true, false]);
    expect(offers(null, [], undefined, "ollama")).toEqual([null, [], false, false]);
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

describe("shownError", () => {
  const error = (problem = "") =>
    `The request to openai failed: missing authentication credentials: no API key for openai-responses${problem}. Run \`kestrel auth login openai\`, or set OPENAI_API_KEY`;

  it("says in short why there is no key", () => {
    const locked = " (could not read the saved key from macOS Keychain: macOS did not get your permission; try again and choose Always Allow)";
    expect(shownError(error(locked))).toBe(
      "Kestrel couldn't read your saved OpenAI key because macOS didn't get your permission. Send the message again and choose Always Allow.",
    );
    expect(shownError(error())).toBe("There is no API key for OpenAI yet. Add one in Models.");
    const broken = " (could not read the saved key from macOS Keychain: it is damaged (-25300). Try later)";
    expect(shownError(error(broken))).toBe(
      "Kestrel couldn't read your saved OpenAI key: macOS Keychain: it is damaged (-25300). Try later",
    );
  });

  it("leaves other errors as they are", () => {
    expect(shownError("HTTP 401 unauthorized")).toBe("HTTP 401 unauthorized");
  });
});
