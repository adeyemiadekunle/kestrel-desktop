const KEY = "kestrel-desktop-sidebar";

/** Whether the user left the sidebar open. */
export function loadSidebar(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}

export function saveSidebar(isOpen: boolean): void {
  try {
    window.localStorage.setItem(KEY, isOpen ? "open" : "hidden");
  } catch {
    // Without storage, it is for this window only.
  }
}
