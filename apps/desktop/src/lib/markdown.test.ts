import { describe, expect, it } from "vitest";
import { renderSafeMarkdown } from "./markdown";

const html = (...lines: string[]) => renderSafeMarkdown(lines.join("\n")).replace(/\n/g, "");

describe("renderSafeMarkdown", () => {
  it("shows HTML as text, wherever it is", () => {
    for (const text of [
      "<script>alert(1)</script>",
      "`<img src=x onerror=alert(1)>`",
      "```<b>\n<script>\n```",
      '[a](https://x.y/"onclick="alert(1))',
      '[<img src=x>](https://x.y "a")',
      "| <i> |\n|---|\n| <script> |",
      "- <script>",
      "\u00000\u0000 `<b>`",
    ]) {
      const made = renderSafeMarkdown(text);
      const tags = [...made.matchAll(/<\/?([a-z0-9]+)/gi)].map((m) => m[1]);
      const own = "p code pre a em strong table thead tbody tr th td div ul li".split(" ");
      expect(tags.filter((tag) => !own.includes(tag)), text).toEqual([]);
      expect(made, text).not.toMatch(/<[^>]*\son\w+=/i);
    }
    expect(html("[a](javascript:alert(1))")).not.toContain("href");
  });

  it("leaves code as it is", () => {
    expect(html("Use `a*b*c` and `__init__`, not **bold `x*y`**")).toBe(
      "<p>Use <code>a*b*c</code> and <code>__init__</code>, not <strong>bold <code>x*y</code></strong></p>",
    );
    expect(html("``a`b``")).toBe("<p><code>a`b</code></p>");
    expect(html("```rust", "fn main() {}", "", "# no heading", "```", "after")).toBe(
      '<pre><code data-lang="rust">fn main() {}# no heading</code></pre><p>after</p>',
    );
    expect(html("````md", "```js", "x", "```", "````")).toBe(
      '<pre><code data-lang="md">```jsx```</code></pre>',
    );
    // The model is still writing.
    expect(html("```js", "let a")).toBe('<pre><code data-lang="js">let a</code></pre>');
  });

  it("does not take names and sums for emphasis", () => {
    expect(html("snake_case_name and 2*3*4 and a * b * c")).toBe(
      "<p>snake_case_name and 2*3*4 and a * b * c</p>",
    );
    expect(html("*yes* and _yes_ and ~~no~~ and \\*stars\\*")).toBe(
      "<p><em>yes</em> and <em>yes</em> and <del>no</del> and *stars*</p>",
    );
  });

  it("keeps numbered, nested and task lists", () => {
    expect(html("1. one", "2. two", "   - a", "   - b", "3. three")).toBe(
      "<ol><li>one</li><li>two<ul><li>a</li><li>b</li></ul></li><li>three</li></ol>",
    );
    expect(html("3. three", "", "4. four")).toBe('<ol start="3"><li>three</li><li>four</li></ol>');
    expect(html("- [x] done", "- [ ] open")).toContain('<input type="checkbox" disabled checked> done');
    expect(html("1. Run:", "", "   ```sh", "   ls", "   ```", "", "2. Look")).toBe(
      '<ol><li>Run:<pre><code data-lang="sh">ls</code></pre></li><li>Look</li></ol>',
    );
    expect(html("Text", "- a", "- b", "", "More")).toBe("<p>Text</p><ul><li>a</li><li>b</li></ul><p>More</p>");
    expect(html("- a", "  - b", "    - c", "- d")).toBe(
      "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>",
    );
    expect(html("It was built in", "1998. That is long ago.")).toBe(
      "<p>It was built in1998. That is long ago.</p>",
    );
  });

  it("shows tables, headings, quotes and lines", () => {
    expect(html("| A | B |", "|:--|--:|", "| `x|y` | 1 \\| 2 |", "| only |")).toBe(
      '<div class="k-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>' +
        "<tr><td><code>x|y</code></td><td>1 | 2</td></tr><tr><td>only</td><td></td></tr>" +
        "</tbody></table></div>",
    );
    expect(html("#### Four", "---", "> a", "> b", "Done")).toBe(
      "<h4>Four</h4><hr><blockquote><p>ab</p></blockquote><p>Done</p>",
    );
  });

  it("links to pages, with or without words", () => {
    expect(html("[Rust (book)](https://a.b/c_(d)_e)")).toBe(
      '<p><a href="https://a.b/c_(d)_e" rel="noreferrer">Rust (book)</a></p>',
    );
    expect(html("See (https://a.b/c), or https://d.e.")).toBe(
      '<p>See (<a href="https://a.b/c" rel="noreferrer">https://a.b/c</a>), or <a href="https://d.e" rel="noreferrer">https://d.e</a>.</p>',
    );
    expect(html("[`run`](https://a.b)")).toContain("<code>run</code></a>");
  });

  it("is quick with long and strange text", () => {
    for (const piece of ["*a ", "`", "[", "_x", "- x ", "- ", "> ", "|", "**a", "1. a\n", "[a](", "\\"]) {
      const before = performance.now();
      renderSafeMarkdown(piece.repeat(5000));
      expect(performance.now() - before, JSON.stringify(piece)).toBeLessThan(500);
    }
  });
});
