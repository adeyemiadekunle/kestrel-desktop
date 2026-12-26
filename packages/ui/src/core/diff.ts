export interface DiffLine {
  kind: "add" | "del" | "ctx" | "hunk" | "note";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface DiffFile {
  path: string;
  /** Where the file was before, if it was moved. */
  oldPath?: string;
  status: "changed" | "new" | "deleted" | "moved";
  binary: boolean;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface DiffSummary {
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 };

/** Git puts names with special characters in quotes, with bytes such as `\303`. */
function unquote(name: string): string {
  if (!name.startsWith('"') || !name.endsWith('"')) return name;
  const bytes: number[] = [];
  const inner = name.slice(1, -1);
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] !== "\\") {
      const char = String.fromCodePoint(inner.codePointAt(i) ?? 0);
      bytes.push(...new TextEncoder().encode(char));
      i += char.length - 1;
      continue;
    }
    const octal = inner.slice(i + 1, i + 4);
    if (/^[0-7]{3}$/.test(octal)) {
      bytes.push(Number.parseInt(octal, 8));
      i += 3;
    } else {
      i += 1;
      bytes.push(ESCAPES[inner[i]] ?? inner.charCodeAt(i));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** The path in a `---` or `+++` line, or nothing for `/dev/null`. */
function headerPath(rest: string): string | undefined {
  // Git ends names that have a space with a tab.
  const name = unquote(rest.replace(/\t.*$/, ""));
  return name === "/dev/null" ? undefined : name.replace(/^[ab]\//, "");
}

/** `a/x b/x`. Names can have spaces, but both are the same unless a later line says otherwise. */
function gitPath(rest: string): string {
  if (rest.startsWith('"') || rest.endsWith('"')) {
    const last = rest.match(/ ("b\/.*"|b\/\S*)$/);
    if (last) return unquote(last[1]).replace(/^b\//, "");
  }
  const half = rest.slice(0, (rest.length - 1) / 2);
  if (rest === `${half} b/${half.slice(2)}`) return half.slice(2);
  const at = rest.lastIndexOf(" b/");
  return at < 0 ? rest : rest.slice(at + 3);
}

/** Reads a unified diff, such as the output of `git diff`. */
export function parseUnifiedDiff(raw: string): DiffSummary {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let [oldLine, newLine] = [0, 0];
  // How many lines of the hunk are left. Only these are content, whatever they look like.
  let [oldLeft, newLeft] = [0, 0];
  let inGitHeader = false;

  const start = (path: string): DiffFile => {
    const next: DiffFile = {
      path,
      status: "changed",
      binary: false,
      additions: 0,
      deletions: 0,
      lines: [],
    };
    files.push(next);
    return next;
  };

  const lines = raw.split("\n");
  for (const [index, full] of lines.entries()) {
    const line = full.replace(/\r$/, "");
    if (file && (oldLeft > 0 || newLeft > 0)) {
      const text = line.slice(1);
      if (line.startsWith("+")) {
        file.additions += 1;
        newLeft -= 1;
        file.lines.push({ kind: "add", newLine: newLine++, text });
        continue;
      }
      if (line.startsWith("-")) {
        file.deletions += 1;
        oldLeft -= 1;
        file.lines.push({ kind: "del", oldLine: oldLine++, text });
        continue;
      }
      // Some tools leave out the space of an empty line.
      if (line.startsWith(" ") || (line === "" && index < lines.length - 1)) {
        oldLeft -= 1;
        newLeft -= 1;
        file.lines.push({ kind: "ctx", oldLine: oldLine++, newLine: newLine++, text });
        continue;
      }
      if (!line.startsWith("\\")) [oldLeft, newLeft] = [0, 0];
    }
    if (line.startsWith("\\")) {
      file?.lines.push({ kind: "note", text: line.replace(/^\\ /, "") });
    } else if (line.startsWith("diff --git ")) {
      file = start(gitPath(line.slice("diff --git ".length)));
      inGitHeader = true;
    } else if (line.startsWith("--- ")) {
      if (!inGitHeader) file = start("");
      const path = headerPath(line.slice(4));
      if (!path && file) file.status = "new";
      if (path && file && !file.path) file.path = path;
    } else if (line.startsWith("+++ ") && file) {
      const path = headerPath(line.slice(4));
      if (path) file.path = path;
      else file.status = "deleted";
      inGitHeader = false;
    } else if (file && line.startsWith("new file mode")) {
      file.status = "new";
    } else if (file && line.startsWith("deleted file mode")) {
      file.status = "deleted";
    } else if (file && line.startsWith("rename from ")) {
      file.oldPath = unquote(line.slice("rename from ".length));
      file.status = "moved";
    } else if (file && line.startsWith("rename to ")) {
      file.path = unquote(line.slice("rename to ".length));
    } else if (file && /^(Binary files .* differ|GIT binary patch)$/.test(line)) {
      file.binary = true;
    } else {
      const hunk = line.match(HUNK);
      if (!hunk) continue;
      file ??= start("changes");
      oldLine = Number(hunk[1]);
      oldLeft = Number(hunk[2] ?? 1);
      newLine = Number(hunk[3]);
      newLeft = Number(hunk[4] ?? 1);
      inGitHeader = false;
      file.lines.push({ kind: "hunk", text: line });
    }
  }

  const sum = (of: (f: DiffFile) => number) => files.reduce((total, f) => total + of(f), 0);
  return {
    files,
    totalAdditions: sum((f) => f.additions),
    totalDeletions: sum((f) => f.deletions),
  };
}
