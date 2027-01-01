import type { DeskState, Draft } from "./desk";

const KEY = "kestrel-desktop-drafts";
const MOST = 50;

/** A session that nothing was said in is not saved, so its draft is for the next one there. */
export function newDraftKey(workspace: string): string {
  return `new:${workspace}`;
}

export function isBlank({ text, images }: Draft): boolean {
  return !text.trim() && images.length === 0;
}

/** What the user has not sent yet, for the next time that the app starts. */
export function draftsToKeep(state: DeskState): Record<string, Draft> {
  const kept: Record<string, Draft> = {};
  for (const [id, draft] of Object.entries(state.drafts)) {
    if (isBlank(draft)) continue;
    const view = state.sessions[id];
    const isNew =
      view && view.items.length === 0 && !view.snapshot.running && view.snapshot.turnsCompleted === 0;
    kept[isNew ? newDraftKey(view.snapshot.workspace) : id] = draft;
  }
  return Object.fromEntries(Object.entries(kept).slice(-MOST));
}

export function loadDrafts(storage?: Pick<Storage, "getItem">): Record<string, Draft> {
  try {
    const saved: unknown = JSON.parse((storage ?? window.localStorage).getItem(KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    const all = Object.entries(saved as Record<string, Partial<Draft>>);
    return Object.fromEntries(
      all.map(([id, draft]) => [
        id,
        {
          text: typeof draft?.text === "string" ? draft.text : "",
          images: Array.isArray(draft?.images) ? draft.images : [],
        },
      ]),
    );
  } catch {
    return {};
  }
}

export function saveDrafts(
  drafts: Record<string, Draft>,
  storage?: Pick<Storage, "setItem">,
): void {
  const save = (all: Record<string, Draft>) =>
    (storage ?? window.localStorage).setItem(KEY, JSON.stringify(all));
  try {
    save(drafts);
  } catch {
    // There is little room, and pictures are large. The words are what matters most.
    const words = Object.entries(drafts).filter(([, draft]) => draft.text.trim());
    try {
      save(Object.fromEntries(words.map(([id, { text }]) => [id, { text, images: [] }])));
    } catch {
      // Then they last as long as the app is open.
    }
  }
}
