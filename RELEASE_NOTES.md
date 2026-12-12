## What's New in Velt v2.0.0

Velt 2.0 is a major architectural, security, and feature release turning Velt into a full modular Windows toolkit.

### Reliability & Security
- **Reversible Tweaks (Essential & Advanced – CAUTION):** Original registry and power plan values are backed up to `tweak-backups.json` before applying, with one-click **Restore** buttons next to every tweak.
- **Persistent Logging & Diagnostics:** All console output is written to `velt.log` in `userData`, with **Open Log Folder** and **Copy Diagnostics** (app version, Windows build, winget version, last 200 log lines).
- **Winget Startup Health Check:** Automatically checks `winget.exe` availability and version at startup with a one-click **Repair Winget** button.
- **Visual Task Queue:** Clicks are no longer lost while a command is running — tasks queue cleanly with removable queue pills.
- **Download Checksum Verification:** Fail-closed SHA256 verification for Velt auto-updates plus SHA256 logging for Vencord & Spicetify downloads.

### Package Management
- **Per-Package Upgrades & Exclusions:** Scan updatable Winget apps, exclude packages you want to skip (`ignored-updates.json`), and update only selected items.
- **Winget Export & Import:** Save and restore your installed package list as JSON across PCs.
- **Machine Setup Profiles (`winget configure`):** Apply or export YAML profiles for **Gaming PC**, **Developer Machine**, and **Home Server**.
- **Optional Scoop & Chocolatey Support:** Check, install, and manage packages via Scoop or Chocolatey alongside Winget.

### Games Launcher
- **Steam Local Cover Art:** Loads local Steam library covers automatically for richer game cards.
- **Favorites, Tags & Recently Played:** Pin favorite games (`★`), assign custom tags (e.g. `Racing`, `Tank`), and sort by last played timestamp.
- **Pre-Launch Profiles & Mod Folders:** Assign a quick **Mod Folder** shortcut and optional pre-launch actions (Ultimate Power Plan, close background browsers) per game.

### System, Disk, Network & Hardware
- **Disk Usage Analyzer:** Estimates Windows Update cache, Brave/Chrome/Edge browser caches, and user folders.
- **Scheduled Weekly Temp Cleanup:** One-click Windows Task Scheduler job (`VeltWeeklyTempClean`).
- **Network Tools:** One-click DNS Switcher (Cloudflare `1.1.1.1`, Google `8.8.8.8`, Automatic DHCP), IP Info, Ping, Tracert, and Network Adapter restart.
- **Hardware Info & WMI Temperature:** Live CPU, RAM, Disk, GPU, OS, and WMI thermal zone overview.
- **Windows Update Controls:** Pause updates (7/35 days), defer feature updates (365 days), or block automatic driver updates (all reversible).

### UI, UX & Developer Architecture
- **Command Palette (`Ctrl+K`):** Instant search across tabs, actions, curated apps, and games.
- **Light & Dark Theme + 5 Accent Colors:** Emerald, Gold (`#baa868`), Blue, Purple, and Red.
- **System Tray & Toast Notifications:** Optional minimize-to-tray with quick menu (Clean Temp, Updates, Favorite Games) and Windows toast notifications on long tasks.
- **Modular Codebase & Strict CSP:** Split into `index.html`, `styles.css`, `renderer/app.js`, `lib/core-utils.js`, and external `locales/en.json` + `locales/hu.json` — zero `'unsafe-inline'` in `script-src`!
- **Automated Unit Tests (`npm test`):** Node 20 `node:test` suite running automatically in GitHub Actions before every build.

### Downloads
- **`Velt-Setup.exe`** — Windows x64 installer
- **`Velt-Setup.exe.sha256`** — SHA256 checksum for integrity verification

> **Note:** The installer is currently unsigned (`CSC_IDENTITY_AUTO_DISCOVERY: false`), so Windows SmartScreen may show a warning on first run (*More info → Run anyway*).
