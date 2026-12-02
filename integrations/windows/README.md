# Onboarder for Windows

The Windows desktop package (`Onboarder-0.2.0-DEVELOPMENT-x64.exe`, with an optional `arm64` build) installs per user without administrator privileges (`%LOCALAPPDATA%\Programs\Onboarder`). Download the Windows artifact from the **Windows desktop preview** GitHub Actions workflow, extract it, and run **Onboarder-0.2.0-DEVELOPMENT-x64.exe**. Each build includes `SHA256SUMS`, `BUILD-STATUS.json`, and a CycloneDX `sbom.json`. In PowerShell, verify the installer before running it:

```powershell
Get-FileHash .\Onboarder-0.2.0-DEVELOPMENT-x64.exe
```

Unsigned development installers trigger Windows SmartScreen prompts until Authenticode code signing or Microsoft Store submission completes. All Rust binaries link the MSVC C runtime statically (`+crt-static`), embed application manifests, icons, and `VERSIONINFO` metadata, and are scanned with Windows Defender (`MpCmdRun.exe`) in CI.

## Installer & Distribution Channels

- **Direct `.exe` installer (Primary channel)**: Built with Inno Setup `WizardStyle=modern dynamic` (light/dark artwork and MIT license screen), per-user install under `%LOCALAPPDATA%\Programs\Onboarder`, optional Desktop shortcut, **Add `onboarder` CLI to my user PATH**, **Open with Onboarder** File Explorer folder context menus, Start Menu **Onboarder Web** shortcut, and an optional uninstall prompt to clean `%APPDATA%\Onboarder` / `%LOCALAPPDATA%\Onboarder`.
- **In-app auto-update (`.exe` installs)**: Settings checks GitHub Releases for Windows installers matching the current architecture (`x64` or `arm64`), downloads and SHA-256 verifies the installer, and hands off a silent zero-lock upgrade to `Onboarder.exe --apply-update` upon quitting.
- **Microsoft Store (`MSIX` channel)**: Packaged via `msix.mjs` (`makeappx.exe`) with `runFullTrust` and a visible Onboarder CLI Start entry that supports the `onboarder.exe` and `codebase-onboarder.exe` execution aliases. When running inside a Store container (`process.windowsStore`), in-app `.exe` self-updates are automatically disabled in favor of Store updates (Policy 10.8 compliance). The Store identity in `integrations/windows/version.json` matches the reserved Onboarder listing in Partner Center.

## Using Onboarder on Windows

- **Desktop Workspace**: Launch **Onboarder** from Start or right-click any folder (**Open with Onboarder**). Open a local folder, drag and drop a repository, reopen a recent workspace, try the bundled demo, or clone a repository. Each workspace runs in an isolated window and private localhost backend service.
- **Native Windows Chrome**: Uses `titleBarOverlay` synced dynamically with light (`#f7f4ed`) and dark (`#211e19`) surfaces, Snap Layouts, Windows Jump List recent tasks, and minimized-window restore.
- **Integrated Terminal (`Ctrl+` `` ` ``)**:
  - Dynamically discovers installed shells: **PowerShell 7** (`pwsh`), **Windows PowerShell 5.1**, **Command Prompt** (`cmd`), **Git Bash** (`CHERE_INVOKING=1 --login -i`), **Developer PowerShell** (when Visual Studio is installed), and installed **WSL** distributions (`wsl:<distro>`).
  - Supports in-terminal search (`Ctrl+Shift+F`), clickable web URLs and `file:line` references (opening directly in the Code viewer), `Ctrl+Shift+C` / `Ctrl+Shift+V` plus smart `Ctrl+C` (copies when text is selected), right-click copy/paste, tab Clear / Restart controls, and launching the active shell externally in **Windows Terminal** (`wt.exe`).
  - Backed by a per-tab Rust ConPTY worker (`terminal.exe`) inside a Windows Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so descendant processes exit cleanly when a tab closes.
- **CLI & Web Mode**:
  - `onboarder.exe` and `codebase-onboarder.exe` strip conflicting Electron environment variables and forward Unicode arguments cleanly to the bundled workspace CLI.
  - **Onboarder Web** (`onboarder-web.exe`) runs console-free with a system tray icon (Open Browser, Copy URL, Quit), single-instance mutex, and direct browser launch.
- **Settings**: Includes theme/appearance, sidebar placement, encrypted AI provider keys (`safeStorage`), lazy Telegram bot connection, and channel-aware update controls.

## Architecture Overview

| Area | Implementation | Verification Scope |
| --- | --- | --- |
| Desktop & Web UI | Shared Electron renderer, 2.1.0 analyzer, 14 views, Monaco editor, Change Stack, Intelligence, Review, and Triage paired with Windows titlebar overlay and shortcuts. | Tested in Windows Server CI via headless Electron + Playwright smoke & performance suites. |
| Native Rust Binaries | Static-CRT Rust workspace (`desktop.rs`, `onboarder.rs`, `terminal.rs`, `onboarder-web.rs`) with `version.json`-synced `build.rs` resources, path normalization, SHA-256, and framed ConPTY IPC. | Verified with `cargo fmt`, `cargo clippy -D warnings`, `cargo test --locked`, `dumpbin /dependents`, and `MpCmdRun.exe`. |
| Dual Packaging | Inno Setup `.exe` installer with silent upgrade handoff (`--apply-update`) + MSIX generator (`msix.mjs`) for x64 and ARM64 cross-builds. | x64 `.exe` install, CLI, Web tray, update handoff, performance budget, MSIX sideloading, and uninstall verified in CI; ARM64 compiled & packaged in CI. |

Targets Windows 10 build 19041 or later and Windows 11 (x64 and ARM64). Windows Server CI verifies build, security/CRT hygiene, installation, Web tray launch, updater handoff, MSIX packaging, and UI smoke checks. Physical Windows 10/11 hardware remains required for DPI scaling, IME input, screen readers, sleep/resume, SmartScreen reputation, and Partner Center Store certification.

## Virtual Testing via GitHub Actions

Use the **Windows virtual session** workflow (`workflow_dispatch` in `.github/workflows/windows-virtual-session.yml`) to launch the built Windows application remotely on a `windows-2025` runner without installing a local VM:

- **`snapshot-only`** (no secrets required): Installs the latest verified build, opens the workspace (or an optional `https://` `project_url`), and uploads `1440×900` screenshots to `Onboarder-Virtual-Preview`.
- **`rdp-and-web`** or **`web-only`** (private Tailscale access): Set `TAILSCALE_AUTHKEY` (or `TS_OAUTH_CLIENT_ID` + `TS_OAUTH_SECRET`), `RDP_PASSWORD` (12+ chars with mixed classes), and optional `WEB_ACCESS_KEY` under **Repository Settings -> Secrets and variables -> Actions**. The runner locks RDP (`3389`) and Onboarder Web (`4310`) strictly to Tailscale CGNAT (`100.64.0.0/10`) and launches Onboarder automatically upon RDP sign-in (`onboarder`).
