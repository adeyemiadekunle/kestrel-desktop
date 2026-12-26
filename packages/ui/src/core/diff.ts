export interface DiffLine {
  kind: "add" | "del" | "ctx" | "hunk";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface DiffSummary {
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Parses standard unified diff output (`git diff` or Kestrel checkpoint diffs) into structured
 * file blocks with line numbers and addition/deletion counts.
 */
export function parseUnifiedDiff(raw: string): DiffSummary {
  const files: DiffFile[] = [];
  if (!raw.trim()) {
    return { files, totalAdditions: 0, totalDeletions: 0 };
  }

  let current: DiffFile | null = null;
  let oldLn = 0;
  let newLn = 0;

  const startFile = (path: string): DiffFile => {
    const file: DiffFile = { path, additions: 0, deletions: 0, lines: [] };
    files.push(file);
    return file;
  };

  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      current = startFile(match ? match[2] : line.slice("diff --git ".length).trim());
      continue;
    }
    if (line.startsWith("+++ ")) {
      const path = line.slice(4).trim().replace(/^b\//, "");
      if (!current) {
        current = startFile(path);
      } else if (path && path !== "/dev/null") {
        current.path = path;
      }
      continue;
    }
    if (
      line.startsWith("--- ") ||
      line.startsWith("index ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("old mode") ||
      line.startsWith("new mode")
    ) {
      continue;
    }

    const hunk = line.match(HUNK_RE);
    if (hunk) {
      if (!current) current = startFile("changes");
      oldLn = Number(hunk[1]);
      newLn = Number(hunk[2]);
      current.lines.push({ kind: "hunk", text: line });
      continue;
    }

    if (!current) continue;

    if (line.startsWith("+")) {
      current.additions += 1;
      current.lines.push({ kind: "add", newLine: newLn++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      current.deletions += 1;
      current.lines.push({ kind: "del", oldLine: oldLn++, text: line.slice(1) });
    } else if (line.startsWith(" ")) {
      current.lines.push({
        kind: "ctx",
        oldLine: oldLn++,
        newLine: newLn++,
        text: line.slice(1),
      });
    } else if (line === "\\ No newline at end of file") {
      current.lines.push({ kind: "hunk", text: line });
    }
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const f of files) {
    totalAdditions += f.additions;
    totalDeletions += f.deletions;
  }

  return { files, totalAdditions, totalDeletions };
}
