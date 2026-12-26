const KEY = "kestrel-desktop-recent-workspaces";

/** The folders that the user has opened, the last one first. */
export function loadProjects(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}

export function saveProjects(paths: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(paths.slice(0, 30)));
  } catch {
    // Without storage, the list is for this window only.
  }
}
