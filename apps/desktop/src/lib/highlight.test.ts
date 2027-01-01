import { describe, expect, it } from "vitest";
import { displayLang, highlightCode, langFromPath, parseNumberedOutput } from "./highlight";

describe("highlight", () => {
  it("detects languages from file paths across backend, frontend, mobile, and infra stacks", () => {
    expect(langFromPath("package.json")).toBe("json");
    expect(langFromPath("src/components/App.tsx")).toBe("tsx");
    expect(langFromPath("src-tauri/src/main.rs")).toBe("rust");
    expect(langFromPath("README.md")).toBe("markdown");
    expect(langFromPath("src/Main.java")).toBe("java");
    expect(langFromPath("app/User.kt")).toBe("kotlin");
    expect(langFromPath("Program.cs")).toBe("csharp");
    expect(langFromPath("index.php")).toBe("php");
    expect(langFromPath("Gemfile")).toBe("ruby");
    expect(langFromPath("lib/app.dart")).toBe("dart");
    expect(langFromPath("Sources/App.swift")).toBe("swift");
    expect(langFromPath("src/App.vue")).toBe("vue");
    expect(langFromPath("src/routes/+page.svelte")).toBe("svelte");
    expect(langFromPath("schema.graphql")).toBe("graphql");
    expect(langFromPath("prisma/schema.prisma")).toBe("prisma");
    expect(langFromPath("infra/main.tf")).toBe("hcl");
    expect(langFromPath("Dockerfile")).toBe("dockerfile");
    expect(langFromPath(".env.local")).toBe("ini");
    expect(langFromPath("CMakeLists.txt")).toBe("cmake");
    expect(displayLang("tsx")).toBe("TSX");
    expect(displayLang("csharp")).toBe("C#");
    expect(displayLang("hcl")).toBe("Terraform");
  });

  it("highlights backend, frontend, and config languages safely", () => {
    const javaOut = highlightCode("@Override\npublic class User { return 42; }", "java");
    expect(javaOut).toContain('<span class="k-tok-attr">@Override</span>');
    expect(javaOut).toContain('<span class="k-tok-kw">class</span>');
    expect(javaOut).toContain('<span class="k-tok-num">42</span>');

    const pyOut = highlightCode("def greet(name):\n    return f'hi {name}'", "python");
    expect(pyOut).toContain('<span class="k-tok-kw">def</span>');

    const tfOut = highlightCode('resource "aws_s3_bucket" "data" {}', "terraform");
    expect(tfOut).toContain('<span class="k-tok-kw">resource</span>');
    expect(tfOut).toContain('<span class="k-tok-str">&quot;aws_s3_bucket&quot;</span>');

    const envOut = highlightCode("PORT=8080\n# comment\nDEBUG=true", "env");
    expect(envOut).toContain('<span class="k-tok-prop">PORT</span>');
    expect(envOut).toContain('<span class="k-tok-cmt"># comment</span>');
  });

  it("highlights JSON keys, strings, booleans, and numbers safely", () => {
    const out = highlightCode('{"name": "kunemi", "private": true, "n": 42}', "json");
    expect(out).toContain('<span class="k-tok-prop">&quot;name&quot;</span>');
    expect(out).toContain('<span class="k-tok-str">&quot;kunemi&quot;</span>');
    expect(out).toContain('<span class="k-tok-kw">true</span>');
    expect(out).toContain('<span class="k-tok-num">42</span>');
  });

  it("escapes HTML inside code before highlighting", () => {
    const out = highlightCode('const x = "<script>alert(1)</script>";', "ts");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain('<span class="k-tok-kw">const</span>');
  });

  it("parses line-numbered tool output into rows", () => {
    const rows = parseNumberedOutput('  1 | {\n  2 |   "name": "kunemi"\n  3 | }\n');
    expect(rows).toEqual([
      { line: "1", text: "{" },
      { line: "2", text: '  "name": "kunemi"' },
      { line: "3", text: "}" },
    ]);
    expect(parseNumberedOutput("plain output without numbers")).toBeNull();
  });
});
