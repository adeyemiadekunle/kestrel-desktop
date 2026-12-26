import { describe, expect, it } from "vitest";
import { renderSafeMarkdown } from "./markdown";

describe("renderSafeMarkdown", () => {
  it("escapes raw HTML while rendering fenced code and inline formatting", () => {
    const html = renderSafeMarkdown(
      "Hello **Kestrel** <script>alert(1)</script>\n\n```rust\nfn main() {}\n```",
    );
    expect(html).toContain("<strong>Kestrel</strong>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('data-lang="rust"');
  });
});
