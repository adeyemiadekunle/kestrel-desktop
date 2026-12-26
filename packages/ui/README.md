# `@kestrel-code/ui`

Shared design system for **Kestrel Desktop** and the **Kestrel Browser Demo** (`examples/wasm-vite`).

## Two-Layer Architecture

1. **Framework-agnostic Core** (zero React dependency — ideal for `examples/wasm-vite` and vanilla TS/WebViews):
   - `@kestrel-code/ui/tokens.css` — Kestrel slate-sky & warm terracotta tokens (`light`, `dark`, `system`), plus compatibility aliases (`--sky`, `--back`, `--accent`, etc.).
   - `@kestrel-code/ui/tailwind.css` — Tailwind CSS v4 `@theme` mapping (`bg-k-surface`, `text-k-accent`, `border-k-border`, `rounded-k-md`, `shadow-k-lg`, etc.).
   - `@kestrel-code/ui/components.css` — Shared styles for buttons, badges, cards, tool/thinking blocks, unified diffs, context meters, and the animated Kestrel bird mark.
   - `@kestrel-code/ui/core` — Unified diff parser (`parseUnifiedDiff`), theme controller (`applyTheme`, `readStoredTheme`), brand constants, and `kestrelBirdSvg()`.

2. **React Primitives** (`@kestrel-code/ui/react`, optional peer dependency `react >= 18`):
   - `KestrelMark`, `Button`, `Badge`, `ToolCard`, `ThinkingBlock`, `DiffView`, `ContextMeter`, `ApprovalCard`, `QuestionCard`, `ThemeToggle`.
