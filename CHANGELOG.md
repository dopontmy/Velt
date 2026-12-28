# Changelog

All notable changes to **Velt** are documented in this file.

## [2.7.1] - 2026-12-28
### Added
- **Bitdefender Complete Removal (Windows):** New action in the bloatware/removal panel. Velt detects installed Bitdefender products, services and folders, attempts a system restore point, runs the official Bitdefender uninstaller first, then cleans leftover Bitdefender services, scheduled tasks, driver services, network bindings, firewall rules, registry/startup entries and exact `Bitdefender` folders. Every step is logged under `%ProgramData%\Velt`, Windows Defender status is verified afterwards, and a restart is requested when drivers or remnants need a second pass.
- **Tamper-Protection Guard:** Velt does not bypass Bitdefender tamper protection or an uninstall password. If the official uninstaller cannot finish, Velt stops and tells the user to disable that protection in Bitdefender, restart Windows, and run the action again.
- **Version Sync (`2.7.1`):** Synchronized `package.json`, `package-lock.json`, `index.html`, `README.md`, `RELEASE_NOTES.md`, and `CHANGELOG.md` to `2.7.1`.

## [2.6.7] - 2026-12-17
### Fixed
- **Anti-Downgrade PE Version Check (`main.js`, `lib/security-helpers.js`):** Added fail-closed embedded PE `ProductVersion` / `FileVersion` verification before launching `Velt-Setup.exe`, blocking stale or downgraded installers (e.g. a `2.6.0` binary attached to a newer release tag).
- **CI Post-Build Binary Version Check (`.github/workflows/build.yml`):** Verifies the compiled `dist/Velt-Setup.exe` embedded version matches `package.json` before publishing.
- **Linux Build Metadata (`package.json`):** Added `"homepage": "https://github.com/dopontmy/velt"`, `"repository"`, `"license": "MIT"`, and valid `"maintainer": "Domy <contact@velt.hu>"` for clean `.pacman` / `.AppImage` packaging.
- **Version Sync (`2.6.7`):** Synced `package.json` and `package-lock.json` to `2.6.7`.

## [2.6.6] - 2026-12-17
### Fixed
- **Installer Version Sync (`package.json` & `package-lock.json`):** Synced all release version metadata to `2.6.6` so `Velt-Setup.exe` and Linux builds embed the current release version instead of `2.6.0`.
- **Startup Crash & Windows IPC Frame Check (`main.js`):** Fixed `FALLBACK_OFFICIAL_TEMPLATES` TDZ error on startup and case-insensitive Windows `file:///` URL verification.
- **Cross-Platform Security Helper (`lib/security-helpers.js`):** Fixed `isSensitiveSystemBinary()` basename parsing for Windows paths when running tests on Linux CI (`ubuntu-latest`).

## [2.6.3] - 2026-12-16
### Fixed
- **Version Button State Bug (`renderer/app.js`):** Stored the real application version separately (`appVersionLabel`), guarded concurrent update checks, and cleared stale reset timers so rapid clicks on the top-left version badge never get stuck on *"Up to date"*.

## [2.6.2] - 2026-12-16
### Added
- **Custom Scheduled Cleanup Interval:** Added configurable cleanup intervals (**4–23 hours** or **1–90 days**) with quick presets (`4h`, `6h`, `12h`, `1d`, `3d`, `7d`) and optional Recycle Bin / Trash cleanup across Windows Task Scheduler and Linux `systemd` user timers.
- **Hard 4-Hour Minimum Guard:** Strictly enforced `>= 4 hours` minimum in both the renderer UI and main-process validator (`validateCleanupSchedule`) with unit tests in `tests/core.test.js`.

## [2.6.1] - 2026-12-16
### Fixed
- **GitHub OAuth Desktop Sign-In:** Fixed browser sign-in getting stuck on *"Waiting for browser..."* by adding request timeouts (`AbortSignal.timeout`), explicit `5xx` / network error reporting, and matching custom-domain CORS support with `https://auth.velt.hu`.
- **Privacy Cleanup (`main.js`):** Removed hardcoded personal `*.workers.dev` endpoint and switched to `https://auth.velt.hu` (with `VELT_WORKER_BASE` / `update-config.json` override support).

## [2.6.0] - 2026-12-15
### Security
- **K1 — Template Trust:** Added fail-closed schema validation (`validateAndNormalizeTemplate`), main-process preview dialog before running any template, per-command approval for untrusted community/imported templates, and newline/shell escaping in exported `.ps1`/`.sh` scripts.
- **K2 — External Downloads:** Replaced unverified `irm | iex` and download-and-execute flows with HTTPS host-allowlisted downloads into private `0o700` temp directories and main-process SHA256 confirmation.
- **K3 — AUR Confirmation:** Separated official repo vs. AUR packages on CachyOS/Arch with mandatory confirmation listing AUR packages before building.
- **K4 — Linux Spicetify Permissions:** Replaced world-writable `chmod a+wr /opt/spotify` with user-only POSIX ACL (`setfacl`) or user ownership + `go-w`.
- **K5 — Auto-Updater:** Added SemVer 2.0.0 prerelease/downgrade protection, private `mkdtemp` download dir, 250 MB size cap, timeouts, strict GitHub host allowlists, exact `.sha256` filename verification (no fallback), and atomic AppImage swap with rollback.
- **K6 — OAuth Token Storage:** Removed plaintext/base64 token fallback on disk; keeps session in memory if `safeStorage` is unavailable and clears unreadable tokens.
- **K7 — IPC & XSS:** Enforced `mainWindow.webContents` sender checks on all IPC handlers, `sandbox: true`, `will-navigate` / `setWindowOpenHandler` lockdowns, HTTPS domain allowlist on `open-external`, and `escapeHtml` on all renderer `innerHTML` sinks.
- **K8–K12 — Queue, Destructive Guards & Payload Validation:** Added single-finish job guard, job timeouts with process-tree termination, main-process confirmations for destructive actions and scheduled cleanup, shell-free `ping`/`tracert` argv spawn, `admin-helper.js` flag allowlist + UAC wait, and strict allowlist schemas for `games-update-meta`, custom games, and `settings-set`.

## [2.5.2] - 2026-12-15
### Fixed
- Fixed startup `SyntaxError` in `main.js` Linux autostart writer.
- Added Linux `ozone-platform-hint=auto` and CI `node --check` guard in `npm test`.

<!-- CI rerun for v2.7.1 release build -->
