# Security Policy

## Supported Versions

Security fixes are released for the latest minor version of Kestrel Desktop and the bundled `kestrel-code` core harness.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities in public GitHub issues.

Report vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/kunemi-group/kestrel-desktop/security/advisories/new) on this repository. Include reproduction steps, affected version, and impact if known. We aim to acknowledge reports within 48 hours and publish coordinated fixes promptly.

## Build Integrity & Code Signing Policy

- **Public CI builds**: All official installers and auto-updater bundles are compiled transparently in public GitHub Actions workflows (`.github/workflows/release.yml`) directly from protected, tagged commits on `main`.
- **Checksums & Provenance**: Every release publishes `SHA256SUMS.txt` and SLSA build provenance attestations verifiable with:
  ```bash
  gh attestation verify <installer-file> --repo kunemi-group/kestrel-desktop
  ```
- **Auto-Updater Signatures**: In-app update archives (`latest.json` and `.sig` files) are cryptographically verified by the Tauri updater (`minisign`) before any update is installed.
- **Windows Code Signing (SignPath Foundation)**:
  - Free Windows code signing is provided by [SignPath.io](https://signpath.io/), with certificates issued by the [SignPath Foundation](https://signpath.org/).
  - **Team Roles**:
    - *Committers / Reviewers / Approvers*: `@adeyemiadekunle` (repository maintainer, GitHub MFA enforced).
  - **Signing Scope**: Official Windows installers (`Kestrel_*_x64-setup.exe`, `Kestrel_*_x64_en-US.msi`) built from tagged releases via `.github/workflows/release.yml`.
  - **Privacy**: Kestrel Desktop ships with zero telemetry, zero crash-reporting beacons, and zero user tracking. Credentials stay in the OS keychain and project data only goes to the LLM provider configured by the user.
