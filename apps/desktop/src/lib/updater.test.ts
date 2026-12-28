import { describe, expect, it } from "vitest";
import { downloadPercent, loadAutoUpdate, saveAutoUpdate, updaterSummary } from "./updater";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("updater preferences and formatting", () => {
  it("defaults automatic update checks to on and persists changes", () => {
    const store = memoryStorage();
    expect(loadAutoUpdate(store)).toBe(true);
    saveAutoUpdate(false, store);
    expect(loadAutoUpdate(store)).toBe(false);
    saveAutoUpdate(true, store);
    expect(loadAutoUpdate(store)).toBe(true);
  });

  it("clamps download progress percentages and handles unknown totals", () => {
    expect(downloadPercent(0, undefined)).toBeNull();
    expect(downloadPercent(50, 0)).toBeNull();
    expect(downloadPercent(25, 100)).toBe(25);
    expect(downloadPercent(150, 100)).toBe(100);
  });

  it("describes each updater state clearly", () => {
    expect(
      updaterSummary({ status: "idle", version: null, notes: null, progress: null, error: null }),
    ).toBe("Checks signed releases on GitHub.");
    expect(
      updaterSummary({
        status: "available",
        version: "0.2.2",
        notes: null,
        progress: null,
        error: null,
      }),
    ).toBe("Version 0.2.2 is ready to install.");
    expect(
      updaterSummary({
        status: "downloading",
        version: "0.2.2",
        notes: null,
        progress: 42,
        error: null,
      }),
    ).toBe("Downloading update (42%)…");
    expect(
      updaterSummary({
        status: "upToDate",
        version: null,
        notes: null,
        progress: null,
        error: null,
      }),
    ).toBe("You’re on the latest version.");
  });
});
