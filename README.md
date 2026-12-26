# Kestrel Desktop

Native cross-platform desktop application for **[Kestrel](https://github.com/adeyemiadekunle/kestrel)** — built with **Tauri v2**, **React + TypeScript + Tailwind CSS**, an embedded **`kestrel-sdk`** Rust engine behind a pluggable `EngineBackend` trait, and a reusable **`@kestrel-code/ui`** design system shared with the Kestrel browser demo (`examples/wasm-vite`).

## Monorepo Layout

| Path | Description |
|---|---|
| `packages/ui` (`@kestrel-code/ui`) | Two-layer Kestrel design system: framework-agnostic CSS tokens/components + TS core utilities (for `examples/wasm-vite`) and React primitives (for Desktop) |
| `apps/desktop` | Tauri v2 desktop app (`src/` React UI + `src-tauri/` Rust backend embedding `kestrel-sdk`) |

## Key Features (`v0.1.0`)

- **Multi-Workspace & Sessions**: Open multiple project folders, track Git branches, create/resume/search saved Kestrel sessions.
- **Full Streaming Coding Agent**: Safe Markdown rendering, collapsible Reasoning (`ThinkingBlock`), live Tool Call cards, image drag-and-drop/paste, `/command` and `@file` autocomplete, and mid-turn **Steer (`Enter`) / Queue (`Tab`) / Stop (`Esc`)**.
- **Interactive Security Controls**: Non-blocking permission approval cards (`Allow once`, `Always for session`, `Deny`) and `ask_user` structured/free-text question cards.
- **Right Inspector**: Live unified diff viewer with one-click **Undo**, context window meter & USD cost telemetry, and Skills / Plugins / MCP server status.
- **OS Keychain Auth & Unified Palette**: Manage provider API keys directly in Kestrel's OS Keychain (`API Keys`), and press `⌘K` / `Ctrl+K` to switch models or run slash commands & MCP prompts.

## Development

```bash
pnpm install
pnpm build
pnpm test
pnpm tauri:dev
```

For local co-development against a sibling `../coding-agent-harness` checkout, add a `.cargo/config.toml` patch override pointing `kestrel-code` and `kestrel-sdk` to the local path.
