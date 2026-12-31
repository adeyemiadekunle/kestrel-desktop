/**
 * Turns the Markdown of a model into HTML.
 *
 * A model can write anything, so its text is escaped first, and the only tags are those made here.
 */
export function renderSafeMarkdown(markdown: string): string {
  return blocks(markdown.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FENCE = /^( *)(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:( +)(.*)|\s*)$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const TABLE_LINE = /^ *\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?\|? *$/;

/** Quotes and lists in each other. Nobody means more than this. */
const DEEPEST = 12;

function blocks(lines: string[], depth = 0): string {
  if (depth > DEEPEST) return `<p>${escapeHtml(lines.join("\n"))}</p>`;
  const out: string[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) out.push(`<p>${paragraph.map(inline).join("\n")}</p>`);
    paragraph = [];
  };
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    const fence = line.match(FENCE);
    if (fence) {
      endParagraph();
      const [, indent, marks, info] = fence;
      const isEnd = (text: string) => {
        const end = text.trim();
        return end.length >= marks.length && [...end].every((mark) => mark === marks[0]);
      };
      const code: string[] = [];
      // Without an end, as while the model still writes, the rest is code.
      for (at++; at < lines.length && !isEnd(lines[at]); at++) {
        code.push(lines[at].replace(new RegExp(`^ {0,${indent.length}}`), ""));
      }
      at++;
      const language = info.trim().split(/\s+/)[0];
      const attribute = language ? ` data-lang="${escapeHtml(language)}"` : "";
      out.push(`<pre><code${attribute}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (!line.trim()) {
      endParagraph();
      at++;
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      endParagraph();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      at++;
      continue;
    }
    if (RULE.test(line)) {
      endParagraph();
      out.push("<hr>");
      at++;
      continue;
    }
    if (QUOTE.test(line)) {
      endParagraph();
      const quoted: string[] = [];
      for (; at < lines.length; at++) {
        const quote = lines[at].match(QUOTE);
        if (!quote) break;
        quoted.push(quote[1]);
      }
      out.push(`<blockquote>${blocks(quoted, depth + 1)}</blockquote>`);
      continue;
    }
    if (line.includes("|") && TABLE_LINE.test(lines[at + 1] ?? "")) {
      endParagraph();
      const rows = [cells(line)];
      for (at += 2; at < lines.length && lines[at].includes("|"); at++) rows.push(cells(lines[at]));
      out.push(table(rows));
      continue;
    }
    // A number in the middle of a sentence is no list, unless it is the first.
    const item = line.match(ITEM);
    if (item && (paragraph.length === 0 || /^([-*+]|1[.)])$/.test(item[2]))) {
      endParagraph();
      at = list(lines, at, out, depth + 1);
      continue;
    }
    paragraph.push(line.trim());
    at++;
  }
  endParagraph();
  return out.join("\n");
}

/** Reads the list that starts at `at`, and returns where it ends. */
function list(lines: string[], at: number, out: string[], depth: number): number {
  const [, indent, firstMark] = lines[at].match(ITEM)!;
  const ordered = /\d/.test(firstMark);
  const sameList = (mark: string) =>
    ordered ? /\d/.test(mark) && mark.at(-1) === firstMark.at(-1) : mark === firstMark;
  const items: string[] = [];
  while (at < lines.length) {
    const item = lines[at].match(ITEM);
    if (!item || item[1].length > indent.length + 3 || !sameList(item[2])) break;
    const width = item[1].length + item[2].length + Math.min(item[3]?.length ?? 1, 4);
    const content = [item[4] ?? ""];
    let loose = false;
    for (at++; at < lines.length; at++) {
      const line = lines[at];
      if (!line.trim()) {
        // It goes on after an empty line only with what is indented.
        const next = lines.slice(at).find((other) => other.trim());
        if (!next || next.search(/\S/) < Math.min(width, item[1].length + 2)) break;
        loose = true;
        content.push("");
        continue;
      }
      const indented = line.search(/\S/);
      const nested = line.match(ITEM);
      if (indented <= item[1].length + (nested && width > 2 ? 1 : 0)) {
        // Text that follows without an empty line belongs to the item, too.
        const isText = !nested && !loose && ![FENCE, HEADING, RULE, QUOTE].some((r) => r.test(line));
        if (!isText) break;
      }
      content.push(line.slice(Math.min(indented, width)));
    }
    items.push(listItem(content, depth));
    // Empty lines between the items of one list.
    let next = at;
    while (next < lines.length && !lines[next].trim()) next++;
    const following = lines[next]?.match(ITEM);
    if (following && sameList(following[2]) && following[1].length <= indent.length + 3) at = next;
  }
  const start = Number.parseInt(firstMark, 10);
  const open = ordered ? (start === 1 ? "<ol>" : `<ol start="${start}">`) : "<ul>";
  out.push(`${open}${items.join("")}${ordered ? "</ol>" : "</ul>"}`);
  return at;
}

function listItem(content: string[], depth: number): string {
  const task = content[0].match(/^\[([ xX])\] (.*)$/);
  if (task) content[0] = task[2];
  // A single line needs no paragraph around it.
  const html = blocks(content, depth).replace(/^<p>((?:(?!<p>)[\s\S])*?)<\/p>/, "$1");
  if (!task) return `<li>${html}</li>`;
  const done = task[1] !== " ";
  return `<li class="k-task"><input type="checkbox" disabled${done ? " checked" : ""}> ${html}</li>`;
}

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
  // A bar in code or after a backslash does not end a cell.
  return (inner.match(/(?:\\.|`[^`]*`|[^|])+|(?<=\|)(?=\|)/g) ?? [""]).map((cell) =>
    cell.trim().replace(/\\\|/g, "|"),
  );
}

function table([head, ...rows]: string[][]): string {
  const row = (texts: string[], tag: string) =>
    `<tr>${head.map((_, at) => `<${tag}>${inline(texts[at] ?? "")}</${tag}>`).join("")}</tr>`;
  const body = rows.map((texts) => row(texts, "td")).join("");
  return `<div class="k-table"><table><thead>${row(head, "th")}</thead><tbody>${body}</tbody></table></div>`;
}

/**
 * Code first, so that nothing in it is changed. Finished pieces wait in `kept`, with a mark in the
 * text that no input can hold.
 */
function inline(raw: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  const link = (label: string, url: string) =>
    keep(`<a href="${url}" rel="noreferrer">${label}</a>`);

  let text = raw.replace(/\u0000/g, "");
  text = text.replace(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, (_, _marks, code: string) =>
    keep(`<code>${escapeHtml(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code)}</code>`),
  );
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, (_, char: string) => keep(escapeHtml(char)));
  text = escapeHtml(text);
  text = text.replace(
    /\[((?:[^[\]]|\[[^\]]*\])+)\]\(((?:https?:\/\/|mailto:)(?:[^\s()]|\([^\s()]*\))+)(?:\s+&quot;[^)]*&quot;)?\)/g,
    (_, label: string, url: string) => link(emphasis(label), url),
  );
  text = text.replace(/\bhttps?:\/\/(?:(?!&(?:lt|gt|quot|#39);)[^\s\u0000])+/g, (url) => {
    const [, address, end] = url.match(/^(.*?)([.,:;!?*_~]*)$/)!;
    // A bracket at the end belongs to the text, unless the address opened it.
    if (address.endsWith(")") && !address.includes("(")) return `${link(address.slice(0, -1), address.slice(0, -1))})${end}`;
    return link(address, address) + end;
  });
  text = emphasis(text);
  // A link can hold code, so there can be one piece in another.
  while (/\u0000\d+\u0000/.test(text)) {
    text = text.replace(/\u0000(\d+)\u0000/g, (_, at: string) => kept[Number(at)]);
  }
  return text;
}

/** What starts and what ends each emphasis. They are places in the text, so they can overlap. */
const EMPHASIS: [mark: string, tag: string, starts: RegExp, ends: RegExp][] = [
  ["**", "strong", /(?=\*\*\S)/g, /(?<=\S)(?=\*\*)/g],
  ["__", "strong", /(?<![\p{L}\p{N}_])(?=__\S)/gu, /(?<=\S)(?=__(?![\p{L}\p{N}_]))/gu],
  ["*", "em", /(?<![\p{L}\p{N}*])(?=\*[^\s*])/gu, /(?<=[^\s*])(?=\*(?![\p{L}\p{N}*]))/gu],
  ["_", "em", /(?<![\p{L}\p{N}_])(?=_[^\s_])/gu, /(?<=[^\s_])(?=_(?![\p{L}\p{N}_]))/gu],
  ["~~", "del", /(?=~~\S)/g, /(?<=\S)(?=~~)/g],
];

/**
 * Each mark goes with the next one that can end it. One pattern for both would read the rest of
 * the text again for every mark without an end.
 */
function emphasis(text: string): string {
  for (const [mark, tag, starts, ends] of EMPHASIS) {
    if (!text.includes(mark)) continue;
    const places = [...text.matchAll(ends)].map(({ index }) => index);
    let out = "";
    let at = 0;
    let next = 0;
    for (const { index: start } of text.matchAll(starts)) {
      if (start < at) continue;
      const inside = start + mark.length;
      while (next < places.length && places[next] <= inside) next++;
      if (next === places.length) break;
      out += `${text.slice(at, start)}<${tag}>${text.slice(inside, places[next])}</${tag}>`;
      at = places[next] + mark.length;
    }
    text = out + text.slice(at);
  }
  return text;
}
