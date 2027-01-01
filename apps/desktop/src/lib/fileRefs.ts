/**
 * Parses workspace-relative file references such as `src/server.ts`, `package.json`,
 * `src/server.ts:12`, or `src/server.ts:12-20` inside Markdown inline code spans.
 */

export interface FileRef {
  path: string;
  line?: number;
  endLine?: number;
}

const KNOWN_ROOT_FILES = new Set([
  // JS / TS
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "tailwind.config.ts",
  "tailwind.config.js",
  "pnpm-workspace.yaml",
  // Rust
  "cargo.toml",
  "cargo.lock",
  // Go
  "go.mod",
  "go.sum",
  // Python
  "pyproject.toml",
  "requirements.txt",
  "setup.py",
  "setup.cfg",
  "pipfile",
  // JVM
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  // Ruby / PHP / Elixir / Dart / C / C++
  "gemfile",
  "rakefile",
  "composer.json",
  "pubspec.yaml",
  "mix.exs",
  "cmakelists.txt",
  // General / Infra
  "readme.md",
  "changelog.md",
  "license",
  "makefile",
  "justfile",
  "dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "procfile",
  "kestrel.toml",
  ".gitignore",
  ".env",
  ".env.example",
  ".editorconfig",
]);

// Matches workspace paths (including Next.js `[id]`/`(group)`, SvelteKit `+page.svelte`, and `@scope`),
// optionally followed by `:line`, `:start-end`, or `#L12-L20`.
const SEGMENT = "[A-Za-z0-9_.@+\\[\\]()-]+";
const REF_RE = new RegExp(
  `^(${SEGMENT}(?:\\/${SEGMENT})*)(?::(\\d+)(?:-(\\d+))?|#L(\\d+)(?:-L?(\\d+))?)?$`,
);

export function parseFileRef(raw: string): FileRef | null {
  const normalized = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized || normalized.length > 240) return null;
  if (normalized.includes("://") || normalized.startsWith("mailto:") || /\s/.test(normalized)) {
    return null;
  }

  const match = normalized.match(REF_RE);
  if (!match) return null;

  const path = match[1];
  if (path.startsWith("..") || path.includes("/../") || path.endsWith("/..")) return null;

  const hasSlash = path.includes("/");
  const base = path.split("/").pop() ?? "";
  // Avoid treating function calls like `startServer(port)` as a bare filename.
  if (/[()[\]]/.test(base) && !hasSlash) return null;

  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";

  const isKnownFile = KNOWN_ROOT_FILES.has(base.toLowerCase());
  // Require either a path segment with an extension (e.g. `src/server.ts`), a known root file,
  // or an explicit `:line` suffix on a dotted filename (`server.ts:12`).
  const hasValidExt = ext.length >= 1 && ext.length <= 10 && /^[a-z0-9]+$/.test(ext);
  // Avoid false positives on domain-like strings (`example.com`, `v1.2.3`) or method calls (`obj.prop`).
  const looksLikeVersion = /^v?\d+(?:\.\d+)+$/i.test(path);
  const looksLikeDomain = !hasSlash && /^(?:com|org|net|io|dev|ai|app|gov|edu)$/i.test(ext);
  if (looksLikeVersion || looksLikeDomain) return null;

  const lineStr = match[2] ?? match[4];
  const endStr = match[3] ?? match[5];
  const hasLine = Boolean(lineStr);

  if (!isKnownFile && !(hasSlash && hasValidExt) && !(hasLine && hasValidExt)) {
    return null;
  }

  const line = lineStr ? Number.parseInt(lineStr, 10) : undefined;
  const endLine = endStr ? Number.parseInt(endStr, 10) : undefined;
  if (line !== undefined && (!Number.isFinite(line) || line < 1)) return null;

  return {
    path,
    ...(line !== undefined ? { line } : {}),
    ...(endLine !== undefined && line !== undefined && endLine >= line ? { endLine } : {}),
  };
}
