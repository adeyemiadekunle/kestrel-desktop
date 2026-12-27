import type { SessionListItem, SessionSnapshot } from "../types";
import type { DeskState } from "./desk";

export interface SessionRow {
  id: string;
  title: string;
  model: string;
  modifiedAt: number;
  isPinned: boolean;
  /** Whether it is saved, and not only open. */
  isSaved: boolean;
}

export interface SessionGroup {
  label: string;
  rows: SessionRow[];
}

export function titleOf(snapshot: SessionSnapshot): string {
  return snapshot.title?.trim() || "New session";
}

/** The saved sessions of a project, with those that are open but not saved yet: pinned, then by age. */
export function sessionGroups(
  saved: SessionListItem[],
  state: DeskState,
  workspace: string,
  query: string,
  now = new Date(),
): SessionGroup[] {
  const rows: SessionRow[] = saved.map((item) => {
    const open = state.sessions[item.id]?.snapshot.title?.trim();
    return { ...item, title: open || item.title || "Untitled session", isSaved: true };
  });
  const known = new Set(rows.map((row) => row.id));
  for (const { snapshot, items } of Object.values(state.sessions)) {
    const { sessionId: id, model } = snapshot;
    // One without a word in it is only worth a row while it is on the screen.
    const isShown = items.length > 0 || state.activeId === id;
    if (known.has(id) || snapshot.workspace !== workspace || !isShown) continue;
    const title = titleOf(snapshot);
    rows.push({ id, model, title, modifiedAt: now.getTime() / 1000, isPinned: false, isSaved: false });
  }
  const wanted = query.trim().toLowerCase();
  const found = rows
    .filter((row) => row.title.toLowerCase().includes(wanted))
    .sort((a, b) => b.modifiedAt - a.modifiedAt);

  const dayStart = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime() / 1000;
  const ages: Array<[string, number]> = [
    ["Today", dayStart(0)],
    ["Yesterday", dayStart(1)],
    ["Last 7 days", dayStart(7)],
    ["Older", Number.NEGATIVE_INFINITY],
  ];
  const pinned: SessionGroup = { label: "Pinned", rows: found.filter((row) => row.isPinned) };
  const groups = ages.map(([label]) => ({ label, rows: [] as SessionRow[] }));
  for (const row of found) {
    if (!row.isPinned) groups[ages.findIndex(([, start]) => row.modifiedAt >= start)].rows.push(row);
  }
  return [pinned, ...groups].filter((group) => group.rows.length > 0);
}
