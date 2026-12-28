# Velt v2.6.8 (Windows + CachyOS / Arch Linux)

A lightweight, modular, open-source Windows 10/11 desktop utility for fresh PC setup, package management, reversible tweaks, game launching, and system/network diagnostics.

- **Website:** [velt.hu](https://velt.hu)
- **Discord:** [dc.velt.hu](https://dc.velt.hu)
- **GitHub:** [github.com/dopontmy/Velt](https://github.com/dopontmy/Velt)
- **Latest Download:** [Velt-Setup.exe (Releases)](https://github.com/dopontmy/Velt/releases/latest)

---

## Features

### 1. Quick Setup & Machine Profiles
- **First-Time PC Packs:** Ready-made software bundles (*Fresh PC Essentials*, *Gamer Starter Pack*, *Developer & Server Pack*, *Creator & Media Pack*) for one-click bulk installation or customization.
- **Machine Setup Profiles (`winget configure`):** Apply or export YAML-based Windows DSC configuration profiles for **Gaming PC**, **Developer Machine** (enables Windows Developer Mode), and **Home Server**.
- **Essential Windows Runtimes:** One-click installation for Visual C++ Redistributable (x64 & x86), .NET 8 Desktop Runtime, and DirectX Runtime.
- **Everyday Diagnostics:** System Restore Point creation (automatically enables System Protection on `C:\` and bypasses the 24-hour frequency limit), Network Repair (`flushdns` + `winsock reset`), `sfc /scannow`, Disk Cleanup (`cleanmgr`), and quick Windows Settings shortcuts.

### 2. Package Manager (Winget, Scoop & Chocolatey)
- **Per-Package Upgrades & Exclusions:** Scan outdated apps, exclude specific packages from updates (`ignored-updates.json`), and upgrade only selected items.
- **Winget Export & Import:** Save and restore your installed app list as JSON across PCs.
- **Universal App Store Search:** Search and install 10,000+ packages from the official Winget and Microsoft Store catalogs.
- **Curated App Library:** Multi-select bulk installer and one-click uninstaller for 27 essential apps across Browsers, Gaming, Media, Utilities, and Developer Tools, plus safe removal of common Windows Store bloatware. Includes **Bitdefender complete removal**: official uninstaller first, then leftover services, tasks, drivers, firewall rules, registry keys and folders are cleaned with restore point and log; tamper protection is not bypassed.
- **Optional Scoop & Chocolatey Support:** Check, install, and manage Scoop or Chocolatey packages right alongside Winget.

### 3. Reversible Tweaks & Privacy
- **Automatic Registry & Power Backup:** Before applying any tweak, Velt saves the original Windows value to `tweak-backups.json` so you can revert it anytime with one click.
- **Essential Tweaks:** Ultimate Performance Power Plan, disable 5x Shift Sticky Keys hotkey, disable Windows Start menu & lockscreen ads, and verified Vencord CLI installation.
- **Advanced — CAUTION & Windows Update Control:** System-level Telemetry reduction, pause Windows Updates (7 or 35 days), defer feature updates (365 days), and block automatic driver updates.

### 4. Spicetify Manager
- **One-Click Actions:** Run `spicetify.exe update`, `backup apply`, `upgrade`, `restore`, or launch Spotify directly.
- **Verified Installation:** Downloads the official `spicetify.app` CLI and Marketplace scripts, logs their SHA256 checksums, and installs them automatically.

### 5. Games Launcher
- **Multi-Platform Auto-Detection:** Automatically finds installed games from **Steam** (including local library cover art), **Epic Games**, **Ubisoft Connect**, **GOG Galaxy**, **EA App**, **Battle.net**, and **Riot Games**, plus custom `.exe` titles.
- **Favorites, Tags & Recently Played:** Pin favorite games (`★`), organize with custom tags (e.g., `Racing`, `Tank`, `FPS`), and filter by recently played.
- **Pre-Launch Profiles & Mod Folders:** Assign a one-click **Mod Folder** shortcut and optional pre-launch actions (activate Ultimate Power Plan, close background browsers) per game.

### 6. System, Disk & Scheduled Cleanup
- **Temp & Prefetch Cleaner:** Native scanner and cleaner for `%TEMP%`, `C:\Windows\Temp`, and `C:\Windows\Prefetch` with automatic MB/GB formatting.
- **Disk Usage Analyzer:** Estimates the size of Windows Update cache, Brave/Chrome/Edge browser caches, and user folders.
- **Scheduled Weekly Cleanup:** One-click Windows Task Scheduler job (`VeltWeeklyTempClean`) that cleans Temp automatically every week even when Velt is closed.

### 7. Network Tools & Hardware Monitor
- **DNS Switcher:** Switch active adapter DNS to Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), or Automatic (DHCP), or restart the active network adapter.
- **Network Diagnostics:** Built-in IP Info (`ipconfig /all`), Ping, and Tracert runner.
- **Hardware Overview:** Live CPU load/model, RAM usage, `C:` disk space, GPU, OS build, and WMI thermal sensor readout.

### 8. Interface, Reliability & Security
- **Command Palette (`Ctrl+K`):** Quickly search and trigger any tab, action, curated app, or game from the keyboard.
- **Settings, 7 Themes & Custom Accent Colors:** Dedicated **Settings** tab with 7 themes (Velt Dark, OLED Pitch Black, Midnight Navy, Nordic Frost, Cyber Violet, Carbon Warm, Clean Light), 8 accent presets, custom hex color picker with auto-contrast, and external JSON localization (`EN` / `HU`).
- **System Tray & Toast Notifications:** Optional minimize-to-tray with a quick menu (Temp clean, Updates, Favorite games) and Windows toast notifications on completed tasks.
- **Visual Task Queue & Persistent Logs:** Queues commands cleanly while tasks are running, logs all output to `velt.log`, and provides a one-click **Copy Diagnostics** report.
- **Fail-Closed SHA256 Auto-Updater:** Verifies `Velt-Setup.exe.sha256` from GitHub Releases before launching any update installer, with zero embedded tokens.

### 9. Setup Templates & Live Changelog (New in v2.1.0)
- **Custom Setup Templates:** Build, save, edit, and execute reusable setup templates combining curated Winget apps and reversible Windows tweaks.
- **Import / Export (`velt.hu` Compatible):** Import custom template JSON files created on [velt.hu](https://velt.hu) or export your own templates to share across machines.
- **In-App Release Changelog:** View live formatted GitHub Release notes directly inside Velt without leaving the app.

---

## Installation & SmartScreen Note

1. Download **`Velt-Setup.exe`** from the [Latest Release](https://github.com/dopontmy/Velt/releases/latest) page or [velt.hu](https://velt.hu).
2. Run the installer. Because the executable is not signed with a commercial code-signing certificate, Windows SmartScreen may display a warning on first launch (*More info → Run anyway*).

## License

MIT
