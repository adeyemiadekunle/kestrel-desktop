import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { type DeskAction, EMPTY_DESK, reduceDesk } from "./desk";
import { draftsToKeep, loadDrafts, saveDrafts } from "./drafts";
import { errorText } from "./names";
import { api, subscribe } from "./tauri";

/** How often the screen follows a model that writes, in milliseconds. */
const FRAME = 30;

/** The state of the interface, connected to the backend. `onReady` runs once events come in. */
export function useDesk(onReady: () => void) {
  const [state, update] = useReducer(reduceDesk, EMPTY_DESK, (desk) => ({
    ...desk,
    drafts: loadDrafts(),
  }));
  useEffect(() => {
    const timer = window.setTimeout(() => saveDrafts(draftsToKeep(state)), 300);
    return () => window.clearTimeout(timer);
    // A session that gets its first message is no longer a new one.
  }, [state.drafts, state.sessions]);
  const waiting = useRef<DeskAction[]>([]);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (waiting.current.length === 0) return;
    update({ type: "many", actions: waiting.current });
    waiting.current = [];
  }, []);

  /** For what the user does: at once, and after the events that came before. */
  const dispatch = useCallback(
    (action: DeskAction) => {
      waiting.current.push(action);
      flush();
    },
    [flush],
  );

  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    let ended = false;
    let end = () => {};
    const take = (action: DeskAction) => {
      if (ended) return;
      waiting.current.push(action);
      timer.current ??= window.setTimeout(flush, FRAME);
    };
    subscribe(take)
      .then(async (stop) => {
        if (ended) return stop();
        end = stop;
        // Sessions may already wait for an answer, if only the window is new.
        take({ type: "asked", ...(await api.openInteractions()), at: Date.now() });
        ready.current();
      })
      .catch((error) => dispatch({ type: "failed", text: errorText(error) }));
    return () => {
      ended = true;
      end();
      flush();
    };
  }, [dispatch, flush]);

  /** Does something, and shows it if that fails. Returns nothing then. */
  const attempt = useCallback(
    async <T>(work: Promise<T>): Promise<T | undefined> => {
      try {
        return await work;
      } catch (error) {
        dispatch({ type: "failed", text: errorText(error) });
        return undefined;
      }
    },
    [dispatch],
  );

  return useMemo(() => ({ state, dispatch, attempt }), [state, dispatch, attempt]);
}
