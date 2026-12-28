## What's New in Velt v2.6.8

### Bitdefender Complete Removal (Windows)
- **New removal action:** Find **Bitdefender — Complete Removal** in the Windows bloatware/removal panel.
- **Official uninstaller first:** Velt detects installed Bitdefender products, services and folders, attempts a system restore point, then runs the official Bitdefender uninstaller before touching leftovers.
- **Leftover cleanup:** After the official uninstall, Velt cleans remaining Bitdefender services, scheduled tasks, driver services, network bindings, firewall rules, registry/startup entries and exact `Bitdefender` folders under Program Files, ProgramData and user AppData.
- **Logged and verified:** Every step is logged under `%ProgramData%\Velt`. Windows Defender status is checked afterwards, and Velt asks for a Windows restart when drivers or remnants need a second pass after reboot.
- **Administrator required:** Restart Velt as Admin before running the removal.
- **Tamper protection is not bypassed:** If Bitdefender asks for an uninstall password or blocks removal with tamper protection, complete that confirmation in Bitdefender or disable that protection in Bitdefender settings, restart Windows, then run the Velt action again.

### Version Sync
- Synchronized `package.json`, `package-lock.json`, `index.html`, `README.md`, `RELEASE_NOTES.md`, and `CHANGELOG.md` to `2.6.8`.

### Downloads
- **Windows:** `Velt-Setup.exe` (+ `.sha256`)
- **CachyOS / Arch Linux:** `Velt-CachyOS.pacman` (+ `.sha256`)
- **Linux Portable:** `Velt-Linux.AppImage` (+ `.sha256`)
