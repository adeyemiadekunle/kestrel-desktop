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
  pyi: "python",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  rake: "ruby",
  swift: "swift",
  dart: "dart",
  ex: "elixir",
  exs: "elixir",
  scala: "scala",
  sc: "scala",
  lua: "lua",
  zig: "zig",
  r: "r",
  pl: "perl",
  pm: "perl",
  vue: "vue",
  svelte: "svelte",
  astro: "astro",
  graphql: "graphql",
  gql: "graphql",
  prisma: "prisma",
  proto: "proto",
  tf: "hcl",
  tfvars: "hcl",
  hcl: "hcl",
  nix: "nix",
  cmake: "cmake",
  dockerfile: "dockerfile",
  json: "json",
  jsonc: "json",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
  ini: "ini",
  env: "ini",
  cfg: "ini",
  conf: "ini",
  properties: "ini",
  md: "markdown",
  mdx: "markdown",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  psm1: "powershell",
  css: "css",
  scss: "css",
  sass: "css",
  less: "css",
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
  golang: "go",
  kt: "kotlin",
  "c++": "cpp",
  cxx: "cpp",
  cc: "cpp",
  "c#": "csharp",
  cs: "csharp",
  dotnet: "csharp",
  rb: "ruby",
  ex: "elixir",
  exs: "elixir",
  gql: "graphql",
  protobuf: "proto",
  terraform: "hcl",
  tf: "hcl",
  docker: "dockerfile",
  dotenv: "ini",
  env: "ini",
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
  scss: "css",
  less: "css",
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
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return "dockerfile";
  if (base === "makefile" || base === "gnumakefile" || base === "justfile") return "bash";
  if (base === "cmakelists.txt") return "cmake";
  if (base === "gemfile" || base === "rakefile") return "ruby";
  if (base === "go.mod" || base === "go.sum") return "go";
  if (base === ".env" || base.startsWith(".env.")) return "ini";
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
    java: "Java",
    kotlin: "Kotlin",
    c: "C",
    cpp: "C++",
    csharp: "C#",
    php: "PHP",
    ruby: "Ruby",
    swift: "Swift",
    dart: "Dart",
    elixir: "Elixir",
    scala: "Scala",
    lua: "Lua",
    zig: "Zig",
    r: "R",
    perl: "Perl",
    vue: "Vue",
    svelte: "Svelte",
    astro: "Astro",
    graphql: "GraphQL",
    prisma: "Prisma",
    proto: "Protobuf",
    hcl: "Terraform",
    nix: "Nix",
    cmake: "CMake",
    dockerfile: "Dockerfile",
    json: "JSON",
    toml: "TOML",
    yaml: "YAML",
    ini: "INI",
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
  java: "abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|false|final|finally|float|for|if|implements|import|instanceof|int|interface|long|native|new|null|package|private|protected|public|record|return|sealed|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|var|void|volatile|while|yield",
  kotlin: "abstract|actual|annotation|as|break|by|catch|class|companion|const|constructor|continue|crossinline|data|do|else|enum|expect|external|false|final|finally|for|fun|if|import|in|infix|init|inline|inner|interface|internal|is|lateinit|noinline|null|object|open|operator|out|override|package|private|protected|public|reified|return|sealed|super|suspend|tailrec|this|throw|true|try|typealias|val|var|vararg|when|where|while",
  c: "auto|break|case|char|const|continue|default|do|double|else|enum|extern|float|for|goto|if|inline|int|long|register|restrict|return|short|signed|sizeof|static|struct|switch|typedef|union|unsigned|void|volatile|while|NULL|true|false",
  cpp: "alignas|alignof|auto|bool|break|case|catch|char|class|concept|const|consteval|constexpr|constinit|continue|co_await|co_return|co_yield|decltype|default|delete|do|double|else|enum|explicit|export|extern|false|float|for|friend|goto|if|inline|int|long|mutable|namespace|new|noexcept|nullptr|operator|override|private|protected|public|requires|return|short|signed|sizeof|static|struct|switch|template|this|throw|true|try|typedef|typename|union|unsigned|using|virtual|void|volatile|while",
  csharp: "abstract|as|async|await|base|bool|break|byte|case|catch|char|checked|class|const|continue|decimal|default|delegate|do|double|else|enum|event|explicit|extern|false|finally|fixed|float|for|foreach|goto|if|implicit|in|int|interface|internal|is|lock|long|namespace|new|null|object|operator|out|override|params|private|protected|public|readonly|record|ref|return|sbyte|sealed|short|sizeof|stackalloc|static|string|struct|switch|this|throw|true|try|typeof|uint|ulong|unchecked|unsafe|ushort|using|var|virtual|void|volatile|while|yield",
  php: "abstract|and|array|as|break|callable|case|catch|class|clone|const|continue|declare|default|do|echo|else|elseif|empty|endfor|endforeach|endif|endswitch|endwhile|enum|extends|false|final|finally|fn|for|foreach|function|global|goto|if|implements|include|include_once|instanceof|interface|isset|list|match|namespace|new|null|or|print|private|protected|public|readonly|require|require_once|return|static|switch|throw|trait|true|try|unset|use|var|while|xor|yield",
  ruby: "alias|and|begin|break|case|class|def|defined|do|else|elsif|end|ensure|false|for|if|in|module|next|nil|not|or|redo|rescue|retry|return|self|super|then|true|undef|unless|until|when|while|yield|require|require_relative|attr_reader|attr_writer|attr_accessor",
  swift: "actor|as|associatedtype|async|await|break|case|catch|class|continue|default|defer|deinit|do|else|enum|extension|fallthrough|false|fileprivate|for|func|guard|if|import|in|init|inout|internal|is|let|mutating|nil|nonmutating|open|operator|override|private|protocol|public|repeat|rethrows|return|self|Self|some|static|struct|subscript|super|switch|throw|throws|true|try|typealias|var|where|while",
  dart: "abstract|as|assert|async|await|base|break|case|catch|class|const|continue|covariant|default|deferred|do|dynamic|else|enum|export|extends|extension|external|factory|false|final|finally|for|Function|get|hide|if|implements|import|in|interface|is|late|library|mixin|new|null|on|operator|part|required|rethrow|return|sealed|set|show|static|super|switch|sync|this|throw|true|try|typedef|var|void|when|while|with|yield",
  elixir: "after|and|case|catch|cond|def|defdelegate|defexception|defguard|defimpl|defmacro|defmodule|defp|defprotocol|defstruct|do|else|end|false|fn|for|if|import|in|nil|not|or|quote|raise|receive|require|rescue|true|try|unless|unquote|use|when|with",
  scala: "abstract|case|catch|class|def|do|else|enum|export|extends|false|final|finally|for|given|if|implicit|import|lazy|match|new|null|object|override|package|private|protected|return|sealed|super|then|this|throw|trait|true|try|type|using|val|var|while|with|yield",
  lua: "and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while",
  zig: "addrspace|align|allowzero|and|anyframe|anytype|asm|async|await|break|callconv|catch|comptime|const|continue|defer|else|enum|errdefer|error|export|extern|false|fn|for|if|inline|linksection|noalias|noinline|nosuspend|null|opaque|or|orelse|packed|pub|resume|return|struct|suspend|switch|test|threadlocal|true|try|undefined|union|unreachable|var|volatile|while",
  r: "break|else|FALSE|for|function|if|in|Inf|NA|NaN|next|NULL|repeat|TRUE|while",
  perl: "continue|do|else|elsif|for|foreach|goto|if|last|local|my|next|no|our|package|redo|require|return|state|sub|unless|until|use|while",
  graphql: "directive|enum|extend|false|fragment|implements|input|interface|mutation|null|on|query|repeatable|scalar|schema|subscription|true|type|union",
  prisma: "datasource|enum|generator|model|type|view|true|false|null",
  proto: "bool|bytes|double|enum|extend|extensions|false|fixed32|fixed64|float|import|int32|int64|map|message|oneof|option|optional|package|public|repeated|reserved|returns|rpc|service|sfixed32|sfixed64|sint32|sint64|string|syntax|to|true|uint32|uint64",
  hcl: "data|dynamic|false|for|for_each|in|locals|module|null|output|provider|resource|terraform|true|variable",
  nix: "assert|else|false|if|in|inherit|let|null|or|rec|then|true|with",
  cmake: "add_custom_command|add_custom_target|add_executable|add_library|add_subdirectory|cmake_minimum_required|else|elseif|endif|endforeach|endfunction|endmacro|endwhile|fetchcontent_declare|find_package|foreach|function|if|include|install|macro|message|option|project|return|set|target_include_directories|target_link_libraries|while",
  dockerfile: "ADD|ARG|CMD|COPY|ENTRYPOINT|ENV|EXPOSE|FROM|HEALTHCHECK|LABEL|MAINTAINER|ONBUILD|RUN|SHELL|STOPSIGNAL|USER|VOLUME|WORKDIR|AS",
  bash: "case|do|done|elif|else|esac|export|fi|for|function|if|in|local|return|select|set|then|unset|until|while|true|false",
  powershell: "begin|break|catch|class|continue|do|else|elseif|end|exit|filter|finally|for|foreach|function|if|in|param|process|return|switch|throw|trap|try|until|while",
  sql: "SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|ASC|DESC|LIMIT|OFFSET|HAVING|AS|AND|OR|NOT|NULL|IS|IN|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|DEFAULT|TRUE|FALSE",
};

const HASH_COMMENT_LANGS = new Set([
  "python",
  "ruby",
  "elixir",
  "r",
  "perl",
  "bash",
  "powershell",
  "graphql",
  "hcl",
  "nix",
  "cmake",
  "dockerfile",
]);

const CODE_LANGS = new Set(Object.keys(KEYWORDS));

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
    case "ini":
      return [
        { kind: "cmt", pattern: "^\\s*[#;][^\\n]*" },
        { kind: "heading", pattern: "^\\s*\\[[^\\]\\n]+\\]" },
        { kind: "str", pattern: '"(?:\\\\.|[^"\\\\\\n])*"|\'[^\'\\n]*\'' },
        { kind: "prop", pattern: "^\\s*(?:export\\s+)?[A-Za-z0-9_.-]+(?=\\s*=)" },
        { kind: "kw", pattern: "\\b(?:true|false|yes|no)\\b" },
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
        { kind: "cmt", pattern: "/\\*[\\s\\S]*?\\*/|//[^\\n]*" },
        { kind: "str", pattern: '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'' },
        { kind: "kw", pattern: "@[a-zA-Z-]+" },
        { kind: "prop", pattern: "[a-zA-Z-]+(?=\\s*:)" },
        { kind: "num", pattern: "#[0-9a-fA-F]{3,8}\\b|\\b\\d+(?:\\.\\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg|ch)?\\b" },
        { kind: "type", pattern: "\\.[a-zA-Z_][a-zA-Z0-9_-]*" },
      ];
    case "html":
    case "xml":
    case "vue":
    case "svelte":
    case "astro":
      return [
        { kind: "cmt", pattern: "<!--[\\s\\S]*?-->" },
        { kind: "str", pattern: '"[^"]*"|\'[^\']*\'' },
        { kind: "tag", pattern: "</?[A-Za-z][A-Za-z0-9:._-]*" },
        { kind: "attr", pattern: "\\b[@:v-]?[a-zA-Z_][a-zA-Z0-9_.:-]*(?=\\s*=)" },
      ];
    default: {
      if (!CODE_LANGS.has(lang)) return null;
      const kw = KEYWORDS[lang];
      const isHash = HASH_COMMENT_LANGS.has(lang);
      const isDash = lang === "sql" || lang === "lua";
      const commentPattern =
        lang === "lua"
          ? "--\\[\\[[\\s\\S]*?\\]\\]|--[^\\n]*"
          : isDash
            ? "--[^\\n]*|/\\*[\\s\\S]*?\\*/"
            : lang === "hcl" || lang === "php"
              ? "//[^\\n]*|#[^\\n]*|/\\*[\\s\\S]*?\\*/"
              : isHash
                ? "#[^\\n]*"
                : "//[^\\n]*|/\\*[\\s\\S]*?\\*/";

      const strPattern =
        lang === "rust"
          ? 'r#*"[\\s\\S]*?"#*|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\])?\''
          : '`(?:\\\\.|[^`\\\\])*`|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'';

      const rules: TokenRule[] = [
        { kind: "cmt", pattern: commentPattern },
        { kind: "str", pattern: strPattern },
      ];

      if (lang === "rust") {
        rules.push({ kind: "attr", pattern: "#!?\\[[^\\]]+\\]" });
        rules.push({ kind: "fn", pattern: "\\b[a-zA-Z_][a-zA-Z0-9_]*!" });
      }
      if (lang === "c" || lang === "cpp") {
        rules.push({ kind: "attr", pattern: "^\\s*#[a-zA-Z_]+" });
      }
      if (
        lang === "java" ||
        lang === "kotlin" ||
        lang === "python" ||
        lang === "ts" ||
        lang === "tsx" ||
        lang === "dart" ||
        lang === "swift" ||
        lang === "prisma"
      ) {
        rules.push({ kind: "attr", pattern: "@[A-Za-z_][A-Za-z0-9_.]*" });
      }
      if (lang === "bash" || lang === "powershell" || lang === "php" || lang === "perl") {
        rules.push({ kind: "prop", pattern: "\\$\\{?[A-Za-z_][A-Za-z0-9_]*\\}?" });
      }
      if (kw) {
        rules.push({ kind: "kw", pattern: `\\b(?:${kw})\\b` });
      }
      if (!isDash && !isHash) {
        rules.push({ kind: "type", pattern: "\\b[A-Z][A-Za-z0-9_]*\\b" });
      }
      rules.push({ kind: "fn", pattern: "\\b[a-zA-Z_][a-zA-Z0-9_]*(?=\\s*\\()" });
      rules.push({ kind: "num", pattern: "\\b(?:0x[0-9a-fA-F_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?)\\b" });
      return rules;
    }
  }
}

function getMatcher(lang: string): { regex: RegExp; kinds: string[] } | null {
  if (COMPILED.has(lang)) return COMPILED.get(lang)!;
  const rules = rulesFor(lang);
  if (!rules) return null;
  const flags = lang === "sql" || lang === "cmake" || lang === "dockerfile" ? "gmi" : "gm";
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
