# Changelog

All notable changes to Kestrel Desktop are in this file. It follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **About in Settings**: the version of the app and of the Kestrel in it, updates, what is new, and where to report a problem. Updates were in **General** before. An update names what it would stop.
- **Disconnect GitHub**, or change the account, in **Settings > Integrations**. Disconnecting signs you out of GitHub's program `gh` in your terminal too, and Kestrel says so first.
- **GitLab** in **Settings > Integrations**: connect gitlab.com and servers of your own, change the account, or disconnect. It uses GitLab's program `glab`.
- **Your own skills** in **Settings > Skills**: add them from GitHub, another Git address or a folder, for all projects or only one, and delete them. You see what a skill says before you add it. The page shows where each skill comes from, and the list that `/` opens marks skills.
- **A question before the app closes** while Kestrel works in a session, or a command runs. On macOS that is so for Cmd+Q too. Cmd+W first closes a dialog, or a tab beside the conversation.

### Changed
- **Simpler permissions page**: it starts with what Kestrel may do without asking, then the internet, and your saved commands. Each setting says what it does, lists are edited entry by entry, and what few people need is under **Advanced**. The mode for new sessions moved here from **General**.

### Fixed
- **Messages that you have not sent** are still there after the app was closed.
- **A plugin that you switch off** stops in open sessions too, with their next message. So does **Cost history**.
- **The dot at a project that waits for you** also shows for its sessions in worktrees.

## [0.4.0] - 2027-01-01

Built on [Kestrel 0.14.0](https://github.com/kunemi-group/kestrel/releases/tag/v0.14.0).

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.4.0_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.4.0_x64.dmg` |
| Windows | `Kestrel_0.4.0_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

### Added
- **Notifications of the system**: when Kestrel is done or needs your answer while you are in another program, macOS, Windows or Linux tells you, with the name of the project. A click brings Kestrel to the front. You can switch them off in the settings of your system.
- **Projects in WSL**: on Windows, the first screen and **Open folder** ask whether a project is on this computer or in one of your Linux systems, such as Ubuntu. There, Kestrel works with the Git, shell and programs of that Linux, also in worktrees and the terminal. New sessions stay in the system of their project, and the project list says which that is. Every Linux has its own keys and settings.
- **All projects in Settings**: the new section **Projects** lists every project with its system and its extra folders. You can add a folder to any of them, not only to the open one. The folders were in **Permissions** before.
- **Built-in interactive terminal (`TerminalView`)**: added a panel that runs commands in Bash, with tabs (`+`/close/switch), a history, input for a command that waits for it, buttons to clear and to stop, and colors. The folder stays after `cd`, also after `cd src && ls`, and a command that failed or was stopped says so. It is not a full terminal: programs such as `vim` or `top` do not work in it, and variables do not stay for the next command.
- **Command palette (`Cmd/Ctrl+K`), per-file undo, prompt editing, quick export, and completion toasts**: added a keyboard-driven `CommandPalette` across actions, sessions, workspaces, and files; wired `session.undo_file` per-file revert buttons into `TurnChangesCard` and `DiffView`; added inline edit-and-resend on user prompts; added one-click Markdown export in `SessionHeader`; and added dismissible `ToastStack` notifications when background tasks or sub-agents finish.
- **Project Files explorer & `Backgrounds` inspector**: added right-panel file tree browsing (`FilesView` / `FileView`), where folders stay open while you look at a file, with clickable `file:line` / `file:start-end` links (supporting Next.js/SvelteKit brackets and Windows paths), and renamed Tasks to **Backgrounds** showing Active and Finished sub-agent / background process inputs and outputs.
- **Reusable `@kestrel-code/ui` components & 40+ language syntax highlighting**: built shared `MarkdownView`, `CodeBlock`, `AnsiOutput`, `TraceView`, `Select`, `ChoicePromptCard`, `PlanCard`, `TurnChangesCard`, `QueuedMessagesCard`, and `WorkspaceSwitcher` components with syntax highlighting across 40+ languages.
- **Workspace switcher & collapsible Queued Messages stack**: upgraded the project switcher with hover-swap `✓`/`×` indicators, parent path disambiguation, and branch context; added a collapsible `Queued Messages` stack above the composer with send-now (steer), edit, and remove controls.
- **Automatic OpenRouter default model selection**: connecting OpenRouter automatically selects and renders a default model in the model picker.

### Changed
- **Auto is the default permission** for new sessions: Kestrel edits files and runs commands in the project without asking, and asks before a command uses the network. Before, it was **Manual**. A choice of your own in **Settings > General** stays, and so do saved sessions that are stricter.
- A missing or unreadable API key is explained in one or two short sentences, without commands for a terminal.
- **Clearer names for permissions**: **Work in project** is now **Auto** and **Ask first** is **Manual**. Between them is the new **Accept edits**, which edits files in the project without asking and asks before commands. **Read only** is no longer in the menu. A session that is read-only, for example while it plans, still says so. `/mode` understands these names too. How much the model thinks says **Default** instead of **Auto**, so that the two are not mixed up.
- **Interleaved collapsed chat streaming (`ChatView` & `TraceView`)**:
  - Right-aligned user prompt bubbles and left-aligned assistant replies with the animated Kestrel bird logo on live thinking/working states.
  - Collapsed tool/edit/plan execution traces into quiet `Worked for … ›` rows interleaved between assistant summaries, paired with an inline `N/M steps` step-list toggle (removing duplicate plan cards).
  - Compact collapsed `TurnChangesCard` (`N files changed +A -R ›`) with a pill-rounded **Review** button, icon-only turn footer, and arrow-only scroll-to-bottom button.
  - Unified `QuestionCard` and `ApprovalCard` on `ChoicePromptCard` with numbered rows, `↑`/`↓`/`1`–`9`/`Enter`/`Esc` keyboard controls, `(Recommended)` badges, sequential multi-question support, and clean Q&A summaries (`AnsweredQuestionsCard`).
- **A calmer look**: the surfaces are neutral, in light and in dark, instead of blue. Labels are plain words, lists and cards have fewer lines around them, and the text is a little larger. The title bar of Windows has the theme that you choose for Kestrel.
- **Backgrounds** shows each command as a card that opens in its place, with the command and all that it wrote. A tail as that of a kestrel says how long it runs: a thin bar for each minute, and the wide band is now. What is over is behind one line, which says how many failed. **Stop all commands** stops them together. Sub-agents are such cards too, with their task, steps and report. The bird beats its wings while one works, and its tail has a bar for each step.
- **Projects** in Settings shows each project as a card with **Add folder** beside its name. The dialog starts next to the project, and Kestrel says so if a folder is in the list already.
- **Settings** have a title for each group, and the theme is chosen from pictures of the window. **Models** has one choice, the model for new sessions, and the providers. **Small tasks** and **Fallbacks** are only in the settings file now, and still work.
- **The list of models** has the name of each provider in bold above its models.
- **The side panel starts closed**, and without tabs. Open it when you need it, and choose Changes, Files, Terminal or Backgrounds. Links to files and **Review** still open it.

### Fixed
- **An OpenAI key and ChatGPT side by side**: **Models** in Settings lets you choose which one is used. The other one stays saved, and what is not there yet is set up with the same click. Each is removed on its own. Before, a saved key hid the sign-in, and **Remove** took both.
- **Saved keys after an update on a Mac**: macOS asks again whether Kestrel may use them, and Kestrel now lets it. All keys are in one entry of the Keychain, so macOS asks for them together. Each key that is there already is moved when it is needed, for which macOS asks one last time. Older versions of Kestrel cannot read keys that were moved, so update the terminal version too. Mostly, the question never came, and requests failed as if your password were wrong. If you say no, **Models** in Settings says **Key not readable** instead of **Connected**, and macOS does not ask again until your next message.
- **“1 file changed”** is there only once the file is changed. It was there while Kestrel still asked whether it may make the edit.
- **The shortcut for the terminal on a Mac** is now Control and the backtick key. With Command it did nothing, as macOS takes that to go to the next window of an app.
- **The models to choose from** are those that your providers say your account has, as in the terminal and in editors. Models for sound and pictures, retired ones and old ones are left out. You can still type the name of one.
- **Signing in with ChatGPT** works for requests. OpenAI refused each one with “Store must be set to false”. With a free account, Kestrel starts with a model that it has. If you have an API key for OpenAI too, the one chosen last is used.
- **The window fits the screen**: with a scaling such as 150%, the window opened larger than the screen, so its right side and the message field could lie outside it or behind the taskbar. Now it opens in the middle, and no larger than the space there is.
- **No more terminal windows on Windows**: each program that Kestrel started, such as Git, curl or a command, opened a terminal window for a moment. Built on Kestrel 0.14.0, which starts them without one.
- **The terminal of a project on Windows** started WSL if `PATH` had an empty entry and Kestrel was started from the folder of Windows. Now only folders with a full path count.
- **Output of tools** is shown as a whole as soon as it is there. It ended after 180 characters until the session was opened again.
- **Cells of Excel** and formatted text of Word are pasted as text, and no longer as a picture.
- **What Kestrel does right now**: with several commands in a row, the line names the one that runs, and not the last one. Its time is that of the command, without the wait for your approval. While Kestrel waits for you, it says so, and also while the sandbox gets a large project ready for the first command. Until the model answers, it says “Working” instead of the name of the model.
- **Not enough credit** is now one short sentence.
- **Backgrounds** says what will be there while it is empty.
- **Projects directly under `C:\`**, such as `C:\dev\app`, work if they are yours. Before, every command was refused.
- **The built-in browser** gets up to a minute to start, for computers that are busy or slow.
- **Stop on Windows**: a model on your computer, such as with Ollama or LM Studio, sometimes worked on after you had stopped it. Now it is always told.
- **The time next to what Kestrel does** is now that of this step, such as a sub-agent or the preparation of the sandbox. It was often that of the whole turn.
- **Manual stays Manual**: when a setting changed, such as a folder that you added, open sessions went from **Manual** to **Auto** without saying so, unless you had chosen a mode. Also a saved session that was stricter than your default now stays so.
- **Worked for** and the time below an answer count the whole work, also while the model thinks and writes. Before, they only counted the commands. The time in which Kestrel waits for you is left out.
- **Continue** after a limit goes away once the conversation went on. Before, it could be clicked again after the work was done.
- **Edit, copy and go back** are below your message, and no longer in front of it.
- **Keys no longer approve a command by accident**: while Kestrel asked for approval, Enter allowed the command also if another button or a dialog had the focus, even on **Skip**. Now keys count only on the card itself, or if nothing has the focus, and Enter does nothing in the first half second. Esc that closes the command palette no longer denies, and the arrows stay in a message that you are writing.
- **Discard asks first**: one click on **Discard** deleted the worktree of a session with everything that was not merged.
- **Nested sub-agents**: a sub-agent that another one started showed the task and the report of the other. Now each has its own, and **Backgrounds** shows it below the one that started it.
- **Queued messages keep their images** when you edit them.
- **Accented and other special characters** are no longer broken now and then in long output of the terminal.
- **The terminal on Windows** uses the Bash of Git and no longer starts WSL by accident, if both are there.
- **Worktree sessions stay in their worktree**: after a restart, a fork, or going back to an earlier message, a session continued in the project folder without saying so. Now it stays in its worktree, and a fork gets one of its own, with the same files. If the worktree is gone, the session says so and goes on in the project.
- **Worktree sessions and changed settings**: adding an MCP server or a folder no longer stops an open worktree session from sending, or saves its history in the wrong place.
- **Changed MCP servers** reach sessions that are open, also if only an argument, a header or the key is another one.
- **Edit and resend** puts your text back into the message field if it cannot be sent.
- **Stop and Quit** no longer hang after pasting a lot into a program in the terminal that does not read it.
- **After merging a worktree**, the message no longer recommends `/undo`, which does nothing there, or `git checkout`, which can also discard your own changes.
- **Long replies with many `*` or `_`** no longer freeze the chat for seconds.
- **`SHA256SUMS.txt`** lists only file names, so that `sha256sum --check` finds the downloads.
- **Merge and Discard** no longer take a worktree away from another session that works in it, and afterwards its sessions open in the project.

### Security
- **Patched `zbus` / `zvariant` advisories**: updated `zbus` (`5.19.2`), `zvariant` (`5.15.2`), and `zvariant_utils` (`4.2.1`) in `Cargo.lock` to resolve `RUSTSEC-2026-0740` and `RUSTSEC-2026-0741`.

## [0.3.0] - 2026-12-29

Built on [Kestrel 0.13.0](https://github.com/kunemi-group/kestrel/releases/tag/v0.13.0).

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.3.0_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.3.0_x64.dmg` |
| Windows | `Kestrel_0.3.0_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

### Added
- **Worktree lifecycle & `history_root` tracking**: separated `history_root` from active `workspace` so worktree sessions remain listed under their project and survive reload/fork, with a branch badge and one-click **Merge** / **Discard** controls in `SessionHeader`.
- **Approval risk badges & composer draft safety**: classified approval prompts with risk, network, and target-path badges on `ApprovalCard`, and stopped `Composer` from turning unsent drafts into approval denials.
- **Provider usage-limit Continue recovery**: added a **Continue** button on provider rate/usage/quota/credit/overload error notices in `ChatView` so you can switch models in the composer and resume seamlessly without overwriting any unsent draft.
- **Two-step auto-updater confirmation with release notes**: clicking update now displays release notes and asks for explicit confirmation before installing and restarting.
- **Built-in Kestrel `0.13.0` harness**: includes interactive Plan Mode, automatic post-edit LSP diagnostics, workspace config & sandbox hardening, `/btw`, `/commit`, `session.undo_file`, and no default spending limit unless explicitly set.

### Changed
- **Inspector, responsive layout, and streaming performance**: guarded `readInspector` against stale session races, aligned `contextLeft` with `compactAt`, added dynamic `<1120px` side-panel scrim/close/`Esc` and keyboard-focusable tab close, cached Git filter configuration per `.git/config` mtime, and memoized `ChatView` streaming components (`Steps`, `Step`, `Reply`).

### Security
- **CI dependency audits and patched dependencies**: added `pnpm audit` and `cargo audit` CI checks, pinned `vite ^6.4.6`, upgraded `zbus` to `5.19.1` (`RUSTSEC-2026-0724`), and updated `release.yml` to verify all four version manifests.

## [0.2.2] - 2026-12-28

Built on [Kestrel 0.12](https://github.com/kunemi-group/kestrel/releases/tag/v0.12.1) with signed automatic in-app updates.

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.2.2_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.2.2_x64.dmg` |
| Windows | `Kestrel_0.2.2_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

### Added
- **Signed Automatic Updates**: Kestrel Desktop now checks cryptographically verified GitHub Releases (`latest.json` + `minisign` signatures) with zero telemetry, surfaces a quiet one-click update button in the sidebar when idle, and provides **Check for updates automatically** and manual **Check now** / **Update & restart** controls under **Settings → General → Updates**.

## [0.2.1] - 2026-12-28

Built on [Kestrel 0.12](https://github.com/kunemi-group/kestrel/releases/tag/v0.12.1) with the upgraded **Sky & Kestrel** visual system.

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.2.1_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.2.1_x64.dmg` |
| Windows | `Kestrel_0.2.1_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

### Changed
- **Sky & Kestrel Visual System (`@kestrel-code/ui` & Desktop)**: refreshed the daylight-first light palette and deep dusk dark palette with Inter/SF Pro display typography, crisp translucent surfaces, warm composer focus halo, elevated active sidebar/tab states, and a redesigned Welcome & empty-session canvas with structured starter cards while keeping WCAG AA contrast (`>= 4.5:1` text, `>= 3.0:1` borders) enforced by automated tests.
- **Page-by-Page & Component-by-Component Polish**: upgraded every Desktop view and overlay—including an animated `<Working>` session startup state, actionable 1-click **New worktree** button inside the concurrent-sessions sidebar nudge, rounded floating `Latest` jump pill, framed queued-message cards and image thumbnails, **Manage providers & custom models** shortcut inside `ModelPicker`, icon-backed empty states for Changes & Tasks, loading/error framing in `FileView` and `PageView`, sticky Settings header border & consistent `Connected` badges, and destructive styling for **Delete** in `SessionMenu`.
- **Open-Source README & Release Polish**: refreshed `README.md` for MIT open source and fixed checksum upload in `release.yml`.

## [0.2.0] - 2026-12-28

Built on [Kestrel 0.12.0](https://github.com/kunemi-group/kestrel/releases/tag/v0.12.0).

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.2.0_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.2.0_x64.dmg` |
| Windows | `Kestrel_0.2.0_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

### Security
- **Honored `keep_out_of_files` in project file reads and hardened release supply chain**: `read_project_file` enforces project and managed `keep_out_of_files` rules, Dependabot and `pnpm` overrides keep frontend/Rust dependencies patched, and `.github/workflows/release.yml` signs Tauri auto-updater bundles via `TAURI_SIGNING_PRIVATE_KEY` (full Apple notarization and Windows Authenticode signing are planned once signing certificates are provisioned).

### Added
- **Isolated worktree sessions and whole-session diffs**: one-click worktree session creation from the sidebar (with a nudge when opening a second concurrent session on the same folder) and cumulative session-wide diffs in the Inspector via `changes_of_session`.
- **OpenAI / ChatGPT OAuth 2.1 sign-in**: direct *"Sign in with ChatGPT"* flow in Settings → Models alongside API-key management.
- **Deny-with-note approvals, risk badges, and background task notices**: decline an approval while typing alternative instructions in one step (`DenyWithNote`), inspect command risk/network/path metadata directly on `ApprovalCard`, receive reactive chat notices when background commands finish, and configure daily/monthly spend caps (`max_cost_usd_per_day`, `max_cost_usd_per_month`) and `pre_compact` in Settings.

### Fixed
- **Event sequencing, in-place settings, and spending-limit steering**: `SessionEventBuffer` assigns sequence numbers atomically under lock; settings updates apply in place via `HeadlessHarness::apply_settings` without dropping live state; steered messages survive `SpendingLimit`/`StepLimit` pauses; session persistence serializes snapshots outside mutex locks with poison recovery; `active_turn` lifecycle is scoped per session; and folders with identical basenames display disambiguating parent paths.

## [0.1.0] - 2026-12-27

The first release, with [Kestrel 0.11.0](https://github.com/kunemi-group/kestrel/releases/tag/v0.11.0) built in. You need nothing else on macOS and Linux. On Windows, commands need the shell of [Git for Windows](https://git-scm.com/download/win).

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Kestrel_0.1.0_aarch64.dmg` |
| Mac with an Intel chip | `Kestrel_0.1.0_x64.dmg` |
| Windows | `Kestrel_0.1.0_x64-setup.exe`, or the `.msi` |
| Linux | `.AppImage` for most, `.deb` for Debian and Ubuntu, `.rpm` for Fedora |

The files are not signed with a certificate of Apple or Microsoft, so your computer warns you the first time:

- **macOS**: open the app once, then go to System Settings, Privacy & Security, and choose Open Anyway.
- **Windows**: choose More info, then Run anyway.

### Added
- **Several sessions at once**, each with its own project, model and permissions. The sidebar shows which of them work, and which wait for your answer. They are the same sessions as in the terminal.
- **It asks first**: new sessions ask before they change files or run commands.
- **A side panel with tabs** for the changes, files of the project, web pages such as those of your development server, and commands in the background.
- **Go back** to before any of your messages, with or without the files that changed since then.
- **All commands of the terminal** with `/`, files with `@`, and images.
- **The models of every provider that you connect**, with a key or a sign-in, or on your own computer.
- **Settings** for providers, GitHub, MCP servers, plugins, skills, permissions, memory and limits.
- **Your data stays on your computer.** Only what the model has to read goes to the provider that you chose.
