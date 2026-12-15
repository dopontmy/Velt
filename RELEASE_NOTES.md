## What's New in Velt v2.5.2

### Critical Fixes
- **Fixed Startup Crash (`main.js` SyntaxError):**
  - Fixed a broken newline escape in the Linux autostart writer (`main.js:495`) that caused Velt v2.5.1 to crash immediately on startup on both Windows and CachyOS/Linux.
- **CachyOS / Wayland Launch Reliability:**
  - Added automatic `ozone-platform-hint=auto` flag on Linux and explicit `executableName: "velt"` for `.pacman` builds.
- **CI Syntax Guard:**
  - `npm test` now runs `node --check` on every JavaScript file (`main.js`, `preload.js`, `renderer/app.js`, etc.) before packaging.

### Downloads
- **Windows:** `Velt-Setup.exe` (+ `.sha256`)
- **CachyOS / Arch Linux:** `Velt-CachyOS.pacman` (+ `.sha256`)
- **Linux Portable:** `Velt-Linux.AppImage` (+ `.sha256`)
