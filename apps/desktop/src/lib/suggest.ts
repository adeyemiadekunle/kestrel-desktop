/** What the user is typing right now that can be completed. */
export interface Typing {
  kind: "command" | "file";
  query: string;
  /** The part of the text that a suggestion replaces. */
  start: number;
  end: number;
}

export function typingAt(text: string, caret: number): Typing | null {
  const before = text.slice(0, caret);
  // A command is the first word of the message.
  const command = before.match(/^\/(\S*)$/);
  if (command) return { kind: "command", query: command[1], start: 0, end: caret };
  const file = before.match(/(?:^|[\s([])@([^\s@]*)$/);
  if (file) return { kind: "file", query: file[1], start: caret - file[1].length - 1, end: caret };
  return null;
}

/** The text with the suggestion in it, and where the caret goes. */
export function complete(text: string, typing: Typing, choice: string): [string, number] {
  const word = `${typing.kind === "command" ? "/" : "@"}${choice}`;
  const rest = text.slice(typing.end);
  const space = /^\s/.test(rest) ? "" : " ";
  return [text.slice(0, typing.start) + word + space + rest, typing.start + word.length + 1];
}

/** The text with the sign that makes suggestions come up, and where the caret goes. */
export function startTyping(text: string, caret: number, kind: Typing["kind"]): [string, number] {
  if (kind === "command") return ["/", 1];
  const before = text.slice(0, caret);
  const sign = before === "" || /\s$/.test(before) ? "@" : " @";
  return [before + sign + text.slice(caret), caret + sign.length];
}

/** Those that match, and the ones whose name starts with the query first. */
export function rank<T>(items: T[], query: string, texts: (item: T) => string[]): T[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return items;
  const score = (item: T) => {
    const [name, ...others] = texts(item).map((text) => text.toLowerCase());
    if (name.startsWith(wanted)) return 0;
    if (name.includes(wanted)) return 1;
    return others.some((text) => text.includes(wanted)) ? 2 : 3;
  };
  return items
    .map((item, at) => ({ item, at, score: score(item) }))
    .filter((entry) => entry.score < 3)
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .map((entry) => entry.item);
}
