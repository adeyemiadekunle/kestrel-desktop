/**
 * Which message of the user a line in the chat is, for going back to it.
 *
 * Kestrel counts the messages it still has in full. The chat can show more, such as one that is part
 * of a summary by now, or that never arrived. So both lists are matched from either end, and only a
 * message that is the same from both sides is certain.
 */
import type { EarlierMessage } from "../types";
import type { ChatItem } from "./desk";

type Own = Extract<ChatItem, { kind: "user" }>;

/** The number of the message, where 1 is the last one, or null if it cannot be told. */
export function messageNumber(
  items: ChatItem[],
  id: number,
  earlier: EarlierMessage[],
): number | null {
  const shown = items.filter((item): item is Own => item.kind === "user" && !item.steer);
  // `earlier` has the last message first.
  const fromEnd = pair([...shown].reverse(), earlier);
  const fromStart = pair(shown, [...earlier].reverse());
  const at = fromEnd?.findIndex((item) => item.id === id) ?? -1;
  if (at < 0 || fromStart?.[earlier.length - 1 - at].id !== id) return null;
  return at + 1;
}

/** The first line in the chat for each message, in this order, or null if one has none. */
function pair(shown: Own[], messages: EarlierMessage[]): Own[] | null {
  let next = 0;
  const pairs: Own[] = [];
  for (const { text, imageCount } of messages) {
    while (
      next < shown.length &&
      (shown[next].text !== text || shown[next].images.length !== imageCount)
    ) {
      next++;
    }
    if (next === shown.length) return null;
    pairs.push(shown[next++]);
  }
  return pairs;
}
