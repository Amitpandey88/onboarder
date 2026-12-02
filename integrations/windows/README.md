# Onboarder for Windows

The x64 preview installs per user. Download the Windows artifact from the successful
**Windows desktop preview** GitHub Actions run, extract it, and open
**Onboarder-0.1.0-DEVELOPMENT-x64.exe**. The archive includes SHA256SUMS. In
PowerShell, use `Get-FileHash .\Onboarder-0.1.0-DEVELOPMENT-x64.exe` to
compare the installer with that file. This test installer is unsigned.

## Using the preview

- Open **Onboarder** from Start. Open a folder, drop a project, reopen a recent
  project, try the bundled demo, or clone a repository. Each project has a
  separate window and private service.
- Press **Ctrl+backtick** in an open project. Choose **PowerShell**, **Command
  Prompt**, or **Git Bash**, then **+ Shell**. **+ Chat** runs Onboarder Chat.
  Opening the panel starts the last selected shell. Hiding the panel retains
  running tabs. Closing the project prompts before stopping them.
- The PowerShell profile prefers a standard PowerShell 7 installation and falls
  back to Windows PowerShell. The Command Prompt profile uses the system
  cmd.exe. Git Bash uses the standard system or per-user Git for Windows
  installation. Git operations, GitHub CLI sign-in, external analyzers and
  live AI integrations have the same external requirements as on macOS.
- The integrated shells include bundled Node, npm, and the Rust-backed
  `onboarder` and `codebase-onboarder` commands. External terminals can call
  `%LOCALAPPDATA%\Programs\Onboarder\runtime\resources\workspace\desktop-bin\onboarder.exe`.
- Open **Onboarder Web** from Start to open the standalone browser workspace.
  The console owns a newly started server. The first launch defaults to a
  loopback listener. Existing standalone server settings apply. The browser
  has its own settings and does not expose desktop terminal controls.
- Settings includes appearance, sidebar placement, AI connections, Telegram
  and updates. Remembered provider keys use Electron's Windows encrypted
  storage. Update discovery selects Windows-specific release assets. A newer
  installer can be downloaded, checksum verified and revealed in Explorer for
  installation.

## Windows port plan and architecture

| Area | Implementation | Acceptance check |
| --- | --- | --- |
| Desktop and web design | Share the macOS Electron renderer, browser assets, map, editor, Intelligence, Review, Change Stack, Triage and analysis engine. Use native Windows window chrome, dialogs and shortcuts. | Open a local project, switch views, inspect code, change appearance and open the same project in the browser. |
| Native Windows code | Rust desktop launcher forwards a project directory as a single argument. A console executable forwards Unicode arguments and process exit codes to the bundled CLI. | Launch the installed application and open a folder with spaces and Unicode through its public entry point. |
| Interactive terminals | A Rust worker per tab uses ConPTY, typed input and resize frames, and a Windows job object to own descendants. xterm renders the terminal inside the shared workspace. | Open each shell, resize, send input and read computed output. Close a tab and verify its processes end. |
| Desktop services | Reuse private token-protected services, native storage, optional Git cloning and local AI settings. The standalone web entry honors its own server configuration. | Scan offline, exercise encrypted storage, and check standalone browser startup. |
| Delivery | Compile with locked Cargo dependencies on a hosted Windows runner. Stage bundled Node, package Electron and produce a per-user Inno Setup installer. Run installed-product checks before uploading the installer and checksum. | Download the artifact from the same successful source revision and compare SHA-256. |

The target is x64 Windows 10 build 19041 or later and Windows 11. Windows
Server CI covers installation and smoke tests. Physical Windows 10/11 testing
covers display scaling, keyboard layouts, IME input, assistive technology,
sleep/resume, corporate policies and optional tools with real credentials.
The preview uses the existing TypeScript analyzer and renderer with Rust for
Windows-specific launch and terminal behavior.
