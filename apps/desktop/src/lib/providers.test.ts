import { describe, expect, it } from "vitest";
import type { ModelCatalogItem } from "../types";
import { providerName, withOthers } from "./providers";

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
    const known = [model("grok/grok-4.7", "Fast"), model("openai/a")];
    const others = [model("grok/grok-4.7"), model("grok/grok-mini")];
    const all = withOthers(known, others);
    expect(all.map((m) => m.spec)).toEqual(["grok/grok-4.7", "openai/a", "grok/grok-mini"]);
    expect(all[0].notes).toBe("Fast");
  });

  it("has names for people", () => {
    expect(providerName("grok")).toBe("xAI");
    expect(providerName("new-one")).toBe("new-one");
  });
});
