## What's New in Velt v2.1.1

### New Features
- **One-Click PowerShell Utility (`License & OS Check`):**
  - Added a new one-click PowerShell command button under **System & Disk → Basic Windows Utilities** that runs `slmgr.vbs /dli` and queries Windows OS build & uptime, streaming the results live into the Velt console.

### Included from v2.1.0
- **Setup Templates & Custom Profile Builder** (`Templates` tab) with `velt.hu` JSON import/export.
- **Built-in Release Changelog** (`Changelog` tab) synced live with GitHub Releases.

### Downloads
- **`Velt-Setup.exe`** — Windows x64 installer
- **`Velt-Setup.exe.sha256`** — SHA256 checksum for integrity verification

> **Note:** The installer is currently unsigned (`CSC_IDENTITY_AUTO_DISCOVERY: false`), so Windows SmartScreen may show a warning on first run (*More info → Run anyway*).
