export type ThemeMode = "system" | "light" | "dark";

const STORAGE_KEY = "kestrel-ui-theme";

export function readStoredTheme(storageKey = STORAGE_KEY): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === "light" || raw === "dark" || raw === "system") {
      return raw;
    }
  } catch {
    // Ignore restricted storage contexts.
  }
  return "system";
}

export function applyTheme(mode: ThemeMode, storageKey = STORAGE_KEY): void {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (mode === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", mode);
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(storageKey, mode);
    } catch {
      // Ignore storage errors.
    }
  }
}

export function nextThemeMode(current: ThemeMode): ThemeMode {
  if (current === "system") return "dark";
  if (current === "dark") return "light";
  return "system";
}
