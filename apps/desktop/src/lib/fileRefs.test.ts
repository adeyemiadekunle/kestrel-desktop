import { describe, expect, it } from "vitest";
import { parseFileRef } from "./fileRefs";

describe("parseFileRef", () => {
  it("parses workspace file paths with optional line and range", () => {
    expect(parseFileRef("src/server.ts")).toEqual({ path: "src/server.ts" });
    expect(parseFileRef("./src/server.ts:12")).toEqual({ path: "src/server.ts", line: 12 });
    expect(parseFileRef("src/server.ts:10-24")).toEqual({
      path: "src/server.ts",
      line: 10,
      endLine: 24,
    });
    expect(parseFileRef("src/lib/desk.ts#L5-L9")).toEqual({
      path: "src/lib/desk.ts",
      line: 5,
      endLine: 9,
    });
    expect(parseFileRef("package.json")).toEqual({ path: "package.json" });
    expect(parseFileRef("README.md")).toEqual({ path: "README.md" });
    // Multi-stack root files, frontend dynamic routes, and Windows paths
    expect(parseFileRef("go.mod")).toEqual({ path: "go.mod" });
    expect(parseFileRef("pyproject.toml")).toEqual({ path: "pyproject.toml" });
    expect(parseFileRef("pom.xml")).toEqual({ path: "pom.xml" });
    expect(parseFileRef("docker-compose.yml")).toEqual({ path: "docker-compose.yml" });
    expect(parseFileRef("app/users/[id]/page.tsx:18")).toEqual({
      path: "app/users/[id]/page.tsx",
      line: 18,
    });
    expect(parseFileRef("app/(auth)/login/page.tsx")).toEqual({
      path: "app/(auth)/login/page.tsx",
    });
    expect(parseFileRef("src/routes/+page.svelte:4-9")).toEqual({
      path: "src/routes/+page.svelte",
      line: 4,
      endLine: 9,
    });
    expect(parseFileRef("src\\Controllers\\AuthController.cs:42")).toEqual({
      path: "src/Controllers/AuthController.cs",
      line: 42,
    });
  });

  it("ignores URLs, versions, domains, traversal, and plain identifiers", () => {
    for (const raw of [
      "https://example.com/a.ts",
      "example.com",
      "v0.13.0",
      "foo.bar",
      "../secret.txt",
      "startServer(port)",
      "PORT",
      "",
    ]) {
      expect(parseFileRef(raw), raw).toBeNull();
    }
  });
});
