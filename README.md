# Kestrel Desktop

The desktop app of [Kestrel](https://github.com/kunemi-group/kestrel), a coding agent that works in a folder of yours. It runs on macOS, Windows and Linux, with Kestrel built in.

## What it does

- **Several sessions at once.** Kestrel can work in one while you read another. The sidebar shows which of them work, and which wait for your answer.
- **Messages while it works.** `Enter` passes a message on for Kestrel's next step, `Tab` keeps it for after this turn, and `Esc` stops. If you stop, messages that the model has not seen yet come back into the box.
- **It asks first.** New sessions ask before they change files or run commands. You allow something once, for the session, or for good.
- **All steps are shown**, with their input and output, and what helpers of the agent do.
- **A side panel with tabs**, as in a browser: the changes with a button to undo the last turn, files of the project, web pages such as what your development server shows, and commands in the background. Drag its edge to make it wider, and its tabs to order them. `⌘T` (`Ctrl+T`) opens a new one.
- **Go back** to before any of your messages, change it, and send it again. What Kestrel changed in files since then can go too, and the conversation as it was stays as a copy.
- **Several folders at once**, such as a website and the service behind it: add one to a session, or to all sessions of a project. Their changes show beside those of the project.
- **Commands in the background**, such as a development server: what they write, a button to stop them, and one to open the pages that they serve. Click one in the list to see its script and output.
- **The context**, with a click on the ring under the message box: what fills it, when Kestrel summarizes older messages, and what it all costs.
- **Settings** (`⌘,`): every provider with its key or sign-in, GitHub, MCP servers and plugins, skills, permissions, memory, and limits. Open sessions follow a change.
- Type `/` for commands and `@` for files. The commands are those of the terminal, such as `/review`, `/compact`, `/undo` and `/redo`, together with your skills and those of your project. Paste or drop images. `⌘K` (`Ctrl+K`) finds a model of the providers that you have connected, `⌘N` starts a session, `⌘B` hides the sidebar or shows it, and `⌘O` opens a folder.
- **A menu for each session**, with a right click or its `⋯` button: pin, rename, fork, add a folder, move it to another project, export it as Markdown, archive or delete it. Archived sessions are in the settings, under Data, where you can restore them. A session also remembers how much the model should think.
- Sessions are the same ones as in the terminal, and so are the settings and API keys. You can find them by what was said in them.
- **Your data stays on your computer.** Projects, sessions, memories and settings are files there, and keys are in the credential store of the system. Only what the model has to read goes to the provider of your model.

Web pages in the side panel cannot use anything of the app, save files, or reach your camera and microphone. They keep their own sign-ins, apart from your browser.

If a project comes with settings that could run programs, the app names them and leaves them out until you trust them.

## Install it

Download the file for your computer from the [latest release](https://github.com/kunemi-group/kestrel-desktop/releases/latest): `.dmg` for macOS, `.exe` for Windows, and `.AppImage`, `.deb` or `.rpm` for Linux.

The files are not signed with a certificate of Apple or Microsoft, so your computer warns you the first time. On macOS, open the app once, then go to System Settings, Privacy & Security, and choose Open Anyway. On Windows, choose More info, then Run anyway. There, commands also need the shell of [Git for Windows](https://git-scm.com/download/win).

## Build it

You need [Rust](https://rustup.rs), Node 22, pnpm, and on Linux [what Tauri needs](https://tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm --filter @kestrel-code/ui build
pnpm tauri:dev
```

`pnpm tauri:build` makes the installers.

| Folder | |
|---|---|
| `packages/ui` | [`@kestrel-code/ui`](packages/ui/README.md), the design system: colors, type and components |
| `apps/desktop/src` | The interface, in React. `lib/desk.ts` holds its state, and how each event changes it |
| `apps/desktop/src-tauri` | The backend, in Rust. `backend/session.rs` runs the turns of a session |

The tests need no API key, as a small server stands in for the model:

```bash
pnpm build && pnpm test && pnpm typecheck
cd apps/desktop/src-tauri && cargo test
```

To try changes to Kestrel itself, point `kestrel-code`, `kestrel-code-core` and `kestrel-sdk` to your copy with a `[patch.crates-io]` in `.cargo/config.toml`.
