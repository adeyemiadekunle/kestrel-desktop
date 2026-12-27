# Changelog

All notable changes to Kestrel Desktop are in this file. It follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
