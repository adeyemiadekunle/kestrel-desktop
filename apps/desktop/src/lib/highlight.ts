/**
 * Fast, zero-dependency syntax highlighter for ChatView, FileView, and Backgrounds.
 * Escapes all input text before emitting only `<span class="k-tok-*">` tags.
 */

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const EXT_TO_LANG: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  mts: "ts",
  cts: "ts",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  rs: "rust",
  py: "python",
  go: "go",
  json: "json",
  jsonc: "json",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
  md: "markdown",
  mdx: "markdown",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  css: "css",
  scss: "css",
  html: "html",
  htm: "html",
  xml: "xml",
  svg: "xml",
  sql: "sql",
  diff: "diff",
  patch: "diff",
};

const ALIASES: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  rs: "rust",
  py: "python",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  ps1: "powershell",
  pwsh: "powershell",
  yml: "yaml",
  md: "markdown",
  htm: "html",
  svg: "xml",
  patch: "diff",
  jsonc: "json",
};

export function normalizeLang(lang?: string): string {
  if (!lang) return "";
  const clean = lang.trim().toLowerCase().replace(/^\./, "");
  return ALIASES[clean] ?? clean;
}

export function langFromPath(path?: string): string {
  if (!path) return "";
  const base = path.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  if (base === "dockerfile") return "bash";
  if (base === "makefile") return "bash";
  const dot = base.lastIndexOf(".");
  if (dot < 0) return "";
  return EXT_TO_LANG[base.slice(dot + 1)] ?? "";
}

export function displayLang(lang?: string): string {
  const norm = normalizeLang(lang);
  const labels: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TSX",
    js: "JavaScript",
    jsx: "JSX",
    rust: "Rust",
    python: "Python",
    go: "Go",
    json: "JSON",
    toml: "TOML",
    yaml: "YAML",
    markdown: "Markdown",
    bash: "Shell",
    powershell: "PowerShell",
    css: "CSS",
    html: "HTML",
    xml: "XML",
    sql: "SQL",
    diff: "Diff",
  };
  return labels[norm] ?? norm;
}

type TokenRule = { kind: string; pattern: string };

const KEYWORDS: Record<string, string> = {
  ts: "abstract|as|async|await|break|case|catch|class|const|continue|debugger|declare|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|infer|instanceof|interface|is|keyof|let|module|namespace|never|new|null|of|override|private|protected|public|readonly|return|satisfies|set|static|super|switch|this|throw|true|try|type|typeof|undefined|unknown|var|void|while|with|yield",
  tsx: "abstract|as|async|await|break|case|catch|class|const|continue|declare|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|infer|instanceof|interface|is|keyof|let|module|namespace|never|new|null|of|override|private|protected|public|readonly|return|satisfies|set|static|super|switch|this|throw|true|try|type|typeof|undefined|unknown|var|void|while|with|yield",
  js: "async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|get|if|import|in|instanceof|let|new|null|of|return|set|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|with|yield",
  jsx: "async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|get|if|import|in|instanceof|let|new|null|of|return|set|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|with|yield",
  rust: "as|async|await|break|const|continue|crate|dyn|else|enum|extern|false|fn|for|if|impl|in|let|loop|match|mod|move|mut|pub|ref|return|self|Self|static|struct|super|trait|true|type|unsafe|use|where|while",
  python: "and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield",
  go: "break|case|chan|const|continue|default|defer|else|fallthrough|false|for|func|go|goto|if|import|interface|iota|map|nil|package|range|return|select|struct|switch|true|type|var",
  bash: "case|do|done|elif|else|esac|export|fi|for|function|if|in|local|return|select|set|then|unset|until|while|true|false",
  powershell: "begin|break|catch|class|continue|do|else|elseif|end|exit|filter|finally|for|foreach|function|if|in|param|process|return|switch|throw|trap|try|until|while",
  sql: "SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|ASC|DESC|LIMIT|OFFSET|HAVING|AS|AND|OR|NOT|NULL|IS|IN|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|DEFAULT|TRUE|FALSE",
};

const COMPILED = new Map<string, { regex: RegExp; kinds: string[] }>();

function rulesFor(lang: string): TokenRule[] | null {
  switch (lang) {
    case "json":
      return [
        { kind: "cmt", pattern: "//[^\\n]*|/\\*[\\s\\S]*?\\*/" },
        { kind: "prop", pattern: '"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:)' },
        { kind: "str", pattern: '"(?:\\\\.|[^"\\\\\\n])*"' },
        { kind: "kw", pattern: "\\b(?:true|false|null)\\b" },
        { kind: "num", pattern: "-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b" },
      ];
    case "toml":
      return [
        { kind: "cmt", pattern: "#[^\\n]*" },
        { kind: "heading", pattern: "^\\s*\\[\\[?[^\\]\\n]+\\]\\]?" },
        { kind: "str", pattern: '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|"(?:\\\\.|[^"\\\\\\n])*"|\'[^\'\\n]*\'' },
        { kind: "prop", pattern: "^\\s*[A-Za-z0-9_.-]+(?=\\s*=)" },
        { kind: "kw", pattern: "\\b(?:true|false)\\b" },
        { kind: "num", pattern: "\\b\\d+(?:\\.\\d+)?\\b" },
      ];
    case "yaml":
      return [
        { kind: "cmt", pattern: "#[^\\n]*" },
        { kind: "str", pattern: '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:[^\'\\n]|\'\')*\'' },
        { kind: "prop", pattern: "^\\s*-?\\s*[A-Za-z0-9_.-]+(?=\\s*:)" },
        { kind: "kw", pattern: "\\b(?:true|false|null|yes|no)\\b" },
        { kind: "num", pattern: "\\b\\d+(?:\\.\\d+)?\\b" },
      ];
    case "markdown":
      return [
        { kind: "heading", pattern: "^#{1,6}\\s+[^\\n]*" },
        { kind: "str", pattern: "`[^`\\n]+`" },
        { kind: "fn", pattern: "\\[[^\\]\\n]+\\]\\([^)\\n]+\\)" },
        { kind: "kw", pattern: "\\*\\*[^*\\n]+\\*\\*" },
        { kind: "cmt", pattern: "^>[^\\n]*" },
      ];
    case "diff":
      return [
        { kind: "heading", pattern: "^(?:diff --git|@@[^\\n]*@@|--- |\\+\\+\\+ )[^\\n]*" },
        { kind: "add", pattern: "^\\+[^\\n]*" },
        { kind: "del", pattern: "^-[^\\n]*" },
      ];
    case "css":
      return [
        { kind: "cmt", pattern: "/\\*[\\s\\S]*?\\*/" },
        { kind: "str", pattern: '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'' },
        { kind: "kw", pattern: "@[a-zA-Z-]+" },
        { kind: "prop", pattern: "[a-zA-Z-]+(?=\\s*:)" },
        { kind: "num", pattern: "#[0-9a-fA-F]{3,8}\\b|\\b\\d+(?:\\.\\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg|ch)?\\b" },
        { kind: "type", pattern: "\\.[a-zA-Z_][a-zA-Z0-9_-]*" },
      ];
    case "html":
    case "xml":
      return [
        { kind: "cmt", pattern: "<!--[\\s\\S]*?-->" },
        { kind: "str", pattern: '"[^"]*"|\'[^\']*\'' },
        { kind: "tag", pattern: "</?[A-Za-z][A-Za-z0-9:-]*" },
        { kind: "attr", pattern: "\\b[a-zA-Z_:][a-zA-Z0-9_.:-]*(?=\\s*=)" },
      ];
    case "ts":
    case "tsx":
    case "js":
    case "jsx":
    case "rust":
    case "python":
    case "go":
    case "bash":
    case "powershell":
    case "sql": {
      const kw = KEYWORDS[lang];
      const isHashComment = lang === "python" || lang === "bash" || lang === "powershell";
      const isSql = lang === "sql";
      const rules: TokenRule[] = [
        {
          kind: "cmt",
          pattern: isSql
            ? "--[^\\n]*|/\\*[\\s\\S]*?\\*/"
            : isHashComment
              ? "#[^\\n]*"
              : "//[^\\n]*|/\\*[\\s\\S]*?\\*/",
        },
        {
          kind: "str",
          pattern:
            lang === "rust"
              ? 'r#*"[\\s\\S]*?"#*|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\])?\''
              : '`(?:\\\\.|[^`\\\\])*`|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'',
        },
      ];
      if (lang === "rust") {
        rules.push({ kind: "attr", pattern: "#!?\\[[^\\]]+\\]" });
        rules.push({ kind: "fn", pattern: "\\b[a-zA-Z_][a-zA-Z0-9_]*!" });
      }
      if (lang === "bash" || lang === "powershell") {
        rules.push({ kind: "prop", pattern: "\\$\\{?[A-Za-z_][A-Za-z0-9_]*\\}?" });
      }
      if (kw) {
        rules.push({ kind: "kw", pattern: `\\b(?:${kw})\\b` });
      }
      if (!isSql && !isHashComment) {
        rules.push({ kind: "type", pattern: "\\b[A-Z][A-Za-z0-9_]*\\b" });
      }
      rules.push({ kind: "fn", pattern: "\\b[a-zA-Z_][a-zA-Z0-9_]*(?=\\s*\\()" });
      rules.push({ kind: "num", pattern: "\\b(?:0x[0-9a-fA-F_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?)\\b" });
      return rules;
    }
    default:
      return null;
  }
}

function getMatcher(lang: string): { regex: RegExp; kinds: string[] } | null {
  if (COMPILED.has(lang)) return COMPILED.get(lang)!;
  const rules = rulesFor(lang);
  if (!rules) return null;
  const flags = lang === "sql" ? "gmi" : "gm";
  const regex = new RegExp(rules.map((r) => `(${r.pattern})`).join("|"), flags);
  const compiled = { regex, kinds: rules.map((r) => r.kind) };
  COMPILED.set(lang, compiled);
  return compiled;
}

/** Highlights `code` into safe HTML containing only escaped text and `<span class="k-tok-*">`. */
export function highlightCode(code: string, lang?: string): string {
  const norm = normalizeLang(lang);
  if (!norm || !code) return escapeHtml(code);
  const matcher = getMatcher(norm);
  if (!matcher) return escapeHtml(code);

  matcher.regex.lastIndex = 0;
  let out = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = matcher.regex.exec(code)) !== null) {
    if (match[0].length === 0) {
      matcher.regex.lastIndex += 1;
      continue;
    }
    if (match.index > last) {
      out += escapeHtml(code.slice(last, match.index));
    }
    let kind = "";
    for (let i = 1; i < match.length; i++) {
      if (match[i] !== undefined) {
        kind = matcher.kinds[i - 1];
        break;
      }
    }
    out += kind
      ? `<span class="k-tok-${kind}">${escapeHtml(match[0])}</span>`
      : escapeHtml(match[0]);
    last = match.index + match[0].length;
  }
  if (last < code.length) {
    out += escapeHtml(code.slice(last));
  }
  return out;
}

const NUMBERED_LINE = /^\s*(\d+)\s*\|\s?(.*)$/;

export interface NumberedRow {
  line: string;
  text: string;
}

/**
 * Parses `read_file` style output (`  1 | code`) into gutter line numbers and code text.
 * Returns `null` if the output is not line-numbered.
 */
export function parseNumberedOutput(raw: string): NumberedRow[] | null {
  const lines = raw.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  if (lines.length === 0) return null;
  const rows: NumberedRow[] = [];
  let matched = 0;
  for (const line of lines) {
    const m = line.match(NUMBERED_LINE);
    if (m) {
      matched += 1;
      rows.push({ line: m[1], text: m[2] });
    } else if (!line.trim()) {
      rows.push({ line: "", text: "" });
    } else {
      return null;
    }
  }
  return matched > 0 ? rows : null;
}
