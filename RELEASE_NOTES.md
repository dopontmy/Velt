## What's New in Velt v1.2.2

### Fixes & Improvements
- **Fixed System Restore Point creation:** Automatically enables System Protection on the system drive (`C:\`), bypasses the 24-hour Windows restore point frequency limit, ensures the Volume Shadow Copy (`VSS`) service is running, and displays clean error messages instead of raw PowerShell stack traces.
- **Automated Release Notes:** GitHub Releases now automatically use `RELEASE_NOTES.md` on every build.

### Security & Stability (included since v1.2.1)
- **Fail-Closed SHA256 Auto-Updater:** Downloads and verifies `Velt-Setup.exe.sha256` before launching any update installer.
- **Zero-Token Public Builds:** Removed `UPDATE_TOKEN` from packaged files (`update-config.json` only stores `{ owner, repo }`).
- **Administrator Elevation Helper:** Non-intrusive warning banners with one-click **Restart as Admin** (UAC) for Restore Point, SFC, Telemetry, and Prefetch cleanup.
- **Hardened Games Launcher:** Launches games and opens install folders strictly by server-resolved game ID with URI scheme whitelisting.
- **Strict Content Security Policy (CSP)** enabled in the renderer window.

### Downloads
- **`Velt-Setup.exe`** — Windows x64 installer
- **`Velt-Setup.exe.sha256`** — SHA256 checksum for integrity verification

> **Note:** Since the installer is not code-signed, Windows SmartScreen may show a warning on first run (*More info → Run anyway*).
