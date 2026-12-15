## What's New in Velt v2.5.0

### Full CachyOS & Arch Linux Support!
Velt is now natively cross-platform for both **Windows 10/11** and **CachyOS / Arch Linux**:
- **Native Package Management (`pacman` + `paru`/`yay` + `Flatpak`):**
  - Full curated app mapping to native CachyOS/Arch & AUR packages (Brave, Discord, Steam, Heroic, OBS, VS Code, etc.).
  - Live `pacman`/`paru` catalog search, per-package upgrade manager, and JSON export/import.
  - Polkit (`pkexec`) GUI elevation per privileged command — no need to run the whole app as root!
- **CachyOS Quick Setup & Profiles:**
  - One-click `cachyos-gaming-meta`, Wine/Proton/Vulkan/MangoHud runtimes, Snapper/Timeshift system snapshots, and `cachyos-rate-mirrors`.
- **Reversible Linux Tweaks & Maintenance:**
  - `powerprofilesctl` Performance mode, `fstrim.timer` (SSD TRIM), `ananicy-cpp`, `gamemoded`, KDE/GNOME telemetry & Sticky Keys toggles, Pacman cache cleaner (`paccache -rk2`), systemd weekly cleanup timer, and native NetworkManager (`nmcli`) DNS switching.
- **Linux Games Launcher:**
  - Auto-detects **Steam** (native & Flatpak with cover art), **Heroic Games Launcher** (Epic & GOG), **Lutris**, and custom executables.
- **Native Linux Hardware Monitor & Spicetify:**
  - Live CPU load (`/proc/stat`), Linux `hwmon` CPU temperature (`k10temp`/`coretemp`), GPU (`lspci`), disk space, plus native Linux Spicetify & Vencord CLI installers.

### Downloads
- **Windows:** `Velt-Setup.exe` (+ `.sha256`)
- **CachyOS / Arch Linux (Native Package):** `Velt-CachyOS.pacman` (+ `.sha256`) — install via `sudo pacman -U Velt-CachyOS.pacman`
- **Linux Portable:** `Velt-Linux.AppImage` (+ `.sha256`) — run via `chmod +x Velt-Linux.AppImage && ./Velt-Linux.AppImage`
