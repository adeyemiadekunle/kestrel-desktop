import { describe, expect, it } from "vitest";
import type { ModelCatalogItem } from "../types";
import { modelsOf, providerName } from "./providers";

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
  it("shows the models that Kestrel knows first, and each one once", () => {
    const known = [model("grok/grok-4.7"), model("openai/a")];
    const live = [model("grok/grok-4.7"), model("grok/grok-mini")];
    expect(modelsOf("grok", known, live, "").map((m) => m.spec)).toEqual([
      "grok/grok-4.7",
      "grok/grok-mini",
    ]);
  });

  it("finds models by provider, name and description", () => {
    const known = [model("grok/grok-4.7", "Fast"), model("grok/other")];
    expect(modelsOf("grok", known, [], "xai 4.7")).toHaveLength(1);
    expect(modelsOf("grok", known, [], "fast")).toHaveLength(1);
    expect(modelsOf("grok", known, [], "xAI")).toHaveLength(2);
    expect(modelsOf("grok", known, [], "claude")).toHaveLength(0);
  });

  it("has names for people", () => {
    expect(providerName("grok")).toBe("xAI");
    expect(providerName("new-one")).toBe("new-one");
  });
});
