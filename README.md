# Kestrel Desktop

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/kunemi-group/kestrel-desktop/blob/main/LICENSE)
[![CI](https://github.com/kunemi-group/kestrel-desktop/actions/workflows/ci.yml/badge.svg)](https://github.com/kunemi-group/kestrel-desktop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/kunemi-group/kestrel-desktop)](https://github.com/kunemi-group/kestrel-desktop/releases/latest)
[![Kestrel Core](https://img.shields.io/crates/v/kestrel-code?label=kestrel-code)](https://crates.io/crates/kestrel-code)

The **MIT open-source** native desktop app for [Kestrel](https://github.com/kunemi-group/kestrel)—a local-first coding agent that runs on macOS, Windows, and Linux with zero telemetry and Kestrel built in.

**[Download Latest Release](https://github.com/kunemi-group/kestrel-desktop/releases/latest)** · **[Website & Browser Demo](https://kunemi-group.github.io/kestrel/)** · **[Kestrel CLI & SDKs](https://github.com/kunemi-group/kestrel)**

## What it does

- **Several sessions at once—with 1-click Git worktrees.** Kestrel can work in one session while you read another, or spin up an isolated Git worktree session so parallel tasks never step on each other. The sidebar shows which sessions are working and which wait for your answer.
- **Messages while it works.** `Enter` passes a message on for Kestrel's next step, `Tab` keeps it for after this turn, and `Esc` stops. If you stop or hit a spending/step limit, unseen steered messages are preserved cleanly.
- **Safe approvals with `DenyWithNote`.** New sessions ask before they change files or run commands, with risk and network badges. Allow once, scope to a command family, or decline and tell Kestrel what to do instead in one step.
- **All steps are shown**, with their input and output, reactive background-task completion notices, and what helpers of the agent do.
- **A side panel with tabs**, as in a browser: cumulative whole-session diffs (`changes_of_session`) with undo, project files (honoring `keep_out_of_files`), web pages such as your development server, and background commands. Drag its edge to resize and tabs to reorder (`⌘T` / `Ctrl+T` opens a new tab).
- **Go back** to before any of your messages, change it, and send it again. File changes can roll back too while preserving the original conversation as a copy.
- **Several folders at once**, such as a website and the service behind it: add one to a session, or to all sessions of a project.
- **The context**, with a click on the ring under the message box: what fills it, when Kestrel summarizes older messages, and what it all costs.
- **Settings** (`⌘,`): every provider with its API key or **ChatGPT OAuth sign-in**, GitHub, MCP servers and plugins, skills, permissions, memory, daily/monthly spending caps, and `pre_compact`—all applied in place to open sessions.
- Type `/` for commands and `@` for files. The commands are those of the terminal, such as `/review`, `/compact`, `/undo` and `/redo`, together with your skills and those of your project. Paste or drop images. `⌘K` (`Ctrl+K`) finds a model of the providers that you have connected, `⌘N` starts a session, `⌘B` hides the sidebar or shows it, and `⌘O` opens a folder.
- **A menu for each session**, with a right click or its `⋯` button: pin, rename, fork, add a folder, move it to another project, export it as Markdown, archive or delete it. Archived sessions are in the settings, under Data, where you can restore them. A session also remembers how much the model should think.
- Sessions are the same ones as in the terminal, and so are the settings and API keys. You can find them by what was said in them.
- **Your data stays on your computer.** Projects, sessions, memories and settings are files there, and keys are in the credential store of the system. Only what the model has to read goes to the provider of your model.

Web pages in the side panel cannot use anything of the app, save files, or reach your camera and microphone. They keep their own sign-ins, apart from your browser.

If a project comes with settings that could run programs, the app names them and leaves them out until you trust them.

## Install it

Download the file for your computer from the [latest release](https://github.com/kunemi-group/kestrel-desktop/releases/latest): `.dmg` for macOS, `.exe` for Windows, and `.AppImage`, `.deb` or `.rpm` for Linux.

The files are not signed with a certificate of Apple or Microsoft, so your computer warns you the first time. On macOS, open the app once, then go to System Settings, Privacy & Security, and choose Open Anyway. On Windows, choose More info, then Run anyway. There, commands also need the shell of [Git for Windows](https://git-scm.com/download/win).

### Projects in Linux on Windows

If you have [WSL](https://learn.microsoft.com/windows/wsl/install), **Open folder** asks where the project is: on this computer, or in one of your Linux systems, such as Ubuntu. In Linux, Kestrel uses the Git, the shell and the programs there, also for worktrees and the terminal.

- Kestrel puts a small program into that Linux, at `~/.local/share/kestrel-desktop`. It ends with the app.
- Each Linux has its own settings, keys and sign-ins, so you connect a model there once.
- For the sandbox, install `bubblewrap` there. It needs WSL 2.

## Build it

You need [Rust](https://rustup.rs), Node 22, pnpm, and on Linux [what Tauri needs](https://tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm --filter @kestrel-code/ui build
pnpm tauri:dev
```

`pnpm tauri:build` makes the installers. For projects in WSL, the one for Windows also needs the helper for Linux: see the job `linux-helper` in [ci.yml](.github/workflows/ci.yml), and [tauri.wsl.conf.json](apps/desktop/src-tauri/tauri.wsl.conf.json).

| Folder | |
|---|---|
| `packages/ui` | [`@kestrel-code/ui`](packages/ui/README.md), the design system: colors, type and components |
| `apps/desktop/src` | The interface, in React. `lib/desk.ts` holds its state, and how each event changes it |
| `apps/desktop/src-tauri` | The window, in Rust |
| `apps/desktop/src-tauri/engine` | What is behind it. `backend/session.rs` runs the turns of a session, and `environments.rs` finds the Linux that a project is in |

The tests need no API key, as a small server stands in for the model:

```bash
pnpm build && pnpm test && pnpm typecheck
cd apps/desktop/src-tauri && cargo test --workspace
```

To try changes to Kestrel itself, point `kestrel-code`, `kestrel-code-core` and `kestrel-sdk` to your copy with a `[patch.crates-io]` in `.cargo/config.toml`.

## Open Source & Contributing

Kestrel Desktop and `@kestrel-code/ui` are **100% open source under the [MIT License](LICENSE)**, developed in public by [Kunemi Technology Limited](https://kunemi.com) and community contributors.

- **Verify any installer**: Every release ships `SHA256SUMS.txt` and signed GitHub build provenance attestations (`gh attestation verify <installer> --repo kunemi-group/kestrel-desktop`).
- **Pull requests & issues**: `main` is protected—open a PR with passing frontend & Rust tests. See [CHANGELOG.md](CHANGELOG.md) for release history, [SECURITY.md](SECURITY.md) for vulnerability reporting and our code signing policy, and [kunemi-group/kestrel](https://github.com/kunemi-group/kestrel) for the core Rust agent engine.

## Code Signing Policy

Free Windows code signing is provided by [SignPath.io](https://signpath.io/), with certificates issued by the [SignPath Foundation](https://signpath.org/) (enrolled for upcoming Windows releases; macOS notarization is tracked separately).

- **Scope:** Official Windows release installers (`.exe` / `.msi`) built transparently from tagged commits via public GitHub Actions workflows in `.github/workflows/release.yml`.
- **Roles:** Committers, reviewers, and release approvers are the maintainers of [`kunemi-group/kestrel-desktop`](https://github.com/kunemi-group/kestrel-desktop) (`@adeyemiadekunle`), all with GitHub MFA enabled.
- **Privacy:** Kestrel Desktop collects **zero telemetry** and sends no analytics or tracking data. Only the project context you explicitly work on is sent to the AI model provider you configure.
- **Verification:** Right-click a signed Windows installer → **Properties** → **Digital Signatures** and verify the signer is **SignPath Foundation**, or verify GitHub build provenance via `gh attestation verify`.
