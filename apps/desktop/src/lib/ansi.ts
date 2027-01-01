/**
 * Lightweight ANSI SGR parser for rendering colored CLI output in the built-in terminal.
 * Strips non-SGR control sequences (cursor movement, OSC titles, etc.) while preserving
 * foreground colors, bold, and dim styles.
 */

export interface AnsiSegment {
  text: string;
  color?: string;
  bold?: boolean;
  dim?: boolean;
}

const STANDARD_COLORS: Record<number, string> = {
  30: "var(--k-text-subtle)",
  31: "var(--k-bad)",
  32: "var(--k-good)",
  33: "var(--k-warn)",
  34: "var(--k-slate)",
  35: "#c084fc",
  36: "#22d3ee",
  37: "var(--k-text)",
  90: "var(--k-text-muted)",
  91: "var(--k-bad)",
  92: "var(--k-good)",
  93: "var(--k-warn)",
  94: "#60a5fa",
  95: "#d8b4fe",
  96: "#67e8f9",
  97: "var(--k-text)",
};

// Matches CSI sequences (\x1b[...letter) and OSC sequences (\x1b]...BEL or ST).
const ESC_RE = /\x1b(?:\[([0-9;?]*)([A-Za-z])|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;

export function parseAnsi(input: string): AnsiSegment[] {
  // Normalize Windows CRLF and strip stray carriage returns used for inline spinners.
  const cleaned = input.replace(/\r\n/g, "\n").replace(/\r/g, "");
  const segments: AnsiSegment[] = [];
  let color: string | undefined;
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  for (const match of cleaned.matchAll(ESC_RE)) {
    const at = match.index ?? 0;
    if (at > lastIndex) {
      pushSegment(segments, cleaned.slice(lastIndex, at), color, bold, dim);
    }
    lastIndex = at + match[0].length;

    const params = match[1];
    const kind = match[2];
    if (kind !== "m") continue;

    const codes = params === "" ? [0] : params.split(";").map((n) => Number.parseInt(n || "0", 10));
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) {
        color = undefined;
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        color = undefined;
      } else if (code in STANDARD_COLORS) {
        color = STANDARD_COLORS[code];
      } else if (code === 38 && codes[i + 1] === 2 && i + 4 < codes.length) {
        color = `rgb(${codes[i + 2]}, ${codes[i + 3]}, ${codes[i + 4]})`;
        i += 4;
      } else if (code === 38 && codes[i + 1] === 5 && i + 2 < codes.length) {
        i += 2;
      }
    }
  }

  if (lastIndex < cleaned.length) {
    pushSegment(segments, cleaned.slice(lastIndex), color, bold, dim);
  }
  return segments;
}

function pushSegment(
  out: AnsiSegment[],
  text: string,
  color: string | undefined,
  bold: boolean,
  dim: boolean,
) {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.color === color && Boolean(prev.bold) === bold && Boolean(prev.dim) === dim) {
    prev.text += text;
  } else {
    out.push({
      text,
      ...(color ? { color } : {}),
      ...(bold ? { bold: true } : {}),
      ...(dim ? { dim: true } : {}),
    });
  }
}
