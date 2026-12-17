## What's New in Velt v2.6.7

### Critical Updater & Packaging Fixes
- **Anti-Downgrade Binary Version Verification (`main.js` & `lib/security-helpers.js`):**
  - Before launching a downloaded Windows update (`Velt-Setup.exe`), Velt now inspects the installer's embedded Windows PE `ProductVersion` / `FileVersion` and refuses to run if the binary is older than the installed version or does not match the GitHub Release tag (prevents stale `2.6.0` installers from overwriting newer releases).
- **CI Build Verification (`.github/workflows/build.yml`):**
  - Added an automated post-build check ensuring `dist/Velt-Setup.exe` embeds the exact `package.json` version (`2.6.7`) before generating `.sha256` checksums and uploading artifacts.
- **Linux Packaging Metadata Fixed (`package.json`):**
  - Added `"homepage": "https://github.com/dopontmy/velt"`, `"repository"`, `"license": "MIT"`, and valid `"maintainer": "Domy <contact@velt.hu>"` so Linux `.pacman` and `.AppImage` builds succeed cleanly in Docker and GitHub Actions.
- **Full Version Sync (`2.6.7`):**
  - Synchronized `package.json`, `package-lock.json`, `index.html`, `README.md`, `RELEASE_NOTES.md`, and `CHANGELOG.md` to `2.6.7`.

### Included Highlights
- **Official Auth Domain (`https://auth.velt.hu`)** & reliable browser GitHub OAuth sign-in.
- **Custom Interval Scheduled Cleanup (Min. 4 Hours)** with per-file age check and legacy task migration.
- **Full Security Hardening (V1–V30 / K1–K12)** & version badge update-check fix.

### Downloads
- **Windows:** `Velt-Setup.exe` (+ `.sha256`)
- **CachyOS / Arch Linux:** `Velt-CachyOS.pacman` (+ `.sha256`)
- **Linux Portable:** `Velt-Linux.AppImage` (+ `.sha256`)
