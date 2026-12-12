const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { verifyInstaller } = require('./updater-verify');
const { isAdmin, relaunchAsAdmin } = require('./admin-helper');

// Egyetlen példány zárolása
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (process.platform === 'win32') {
  app.setAppUserModelId('hu.velt.app');
}

const APP_LINKS = {
  github: 'https://github.com/dopontmy',
  website: 'https://velt.hu',
  support: 'https://github.com/dopontmy',
  spicetifyDocs: 'https://spicetify.app/docs/getting-started',
  spotifyDownload: 'https://www.spotify.com/download/windows/'
};

// Ninite-stílusú, kategóriákba rendezett App Library (winget ID-k)
const CURATED_APPS = [
  // Web Browsers
  { id: 'Brave.Brave', name: 'Brave Browser', category: 'browser', descEn: 'Fast, privacy-focused Chromium browser', descHu: 'Gyors, reklámblokkolós böngésző' },
  { id: 'Mozilla.Firefox', name: 'Firefox', category: 'browser', descEn: 'Open-source web browser', descHu: 'Nyílt forráskódú böngésző' },
  { id: 'Google.Chrome', name: 'Google Chrome', category: 'browser', descEn: 'Standard Chromium web browser', descHu: 'Népszerű Chromium böngésző' },

  // Gaming & Messaging
  { id: 'Discord.Discord', name: 'Discord', category: 'gaming', descEn: 'Voice, video, and community chat', descHu: 'Hang-, videó- és közösségi chat' },
  { id: 'Valve.Steam', name: 'Steam', category: 'gaming', descEn: 'PC gaming platform and launcher', descHu: 'PC-s játékplatform és indító' },
  { id: 'EpicGames.EpicGamesLauncher', name: 'Epic Games', category: 'gaming', descEn: 'Epic Games Store & launcher', descHu: 'Epic Games áruház és indító' },

  // Media & Creative
  { id: 'Spotify.Spotify', name: 'Spotify', category: 'media', descEn: 'Classic desktop Spotify (Spicetify ready)', descHu: 'Klasszikus asztali Spotify (Spicetify kompatibilis)' },
  { id: 'OBSProject.OBSStudio', name: 'OBS Studio', category: 'media', descEn: 'Streaming and screen recording', descHu: 'Streamelés és képernyőfelvétel' },
  { id: 'VideoLAN.VLC', name: 'VLC Media Player', category: 'media', descEn: 'Lightweight video & audio player', descHu: 'Mindent lejátszó médialejátszó' },
  { id: 'Audacity.Audacity', name: 'Audacity', category: 'media', descEn: 'Free multi-track audio editor & recorder', descHu: 'Ingyenes hangszerkesztő és hangrögzítő' },
  { id: 'GIMP.GIMP.3', name: 'GIMP', category: 'media', descEn: 'Open-source image & photo editor', descHu: 'Ingyenes képszerkesztő (Photoshop alternatíva)' },

  // Compression, Cleaning & Utilities
  { id: 'RARLab.WinRAR', name: 'WinRAR', category: 'utility', descEn: 'Popular RAR & ZIP archive manager', descHu: 'Népszerű RAR és ZIP tömörítő' },
  { id: '7zip.7zip', name: '7-Zip', category: 'utility', descEn: 'Fast open-source archiver (ZIP, 7z, RAR)', descHu: 'Gyors nyílt forráskódú tömörítő' },
  { id: 'Piriform.CCleaner', name: 'CCleaner', category: 'utility', descEn: 'PC cleaner and registry maintenance tool', descHu: 'Rendszertisztító és karbantartó' },
  { id: 'voidtools.Everything', name: 'Everything', category: 'utility', descEn: 'Instant Windows file search', descHu: 'Azonnali Windows fájlkereső' },
  { id: 'Microsoft.PowerToys', name: 'PowerToys', category: 'utility', descEn: 'Official Microsoft power-user tools', descHu: 'Hivatalos Microsoft kiegészítő eszközök' },
  { id: 'qBittorrent.qBittorrent', name: 'qBittorrent', category: 'utility', descEn: 'Lightweight ad-free torrent client', descHu: 'Könnyű, reklámmentes torrent kliens' },

  // Developer & Server Tools
  { id: 'Microsoft.VisualStudio.2022.Community', name: 'Visual Studio 2022', category: 'dev', descEn: 'Full Microsoft IDE (C#, C++, .NET, Web)', descHu: 'Teljes Microsoft IDE (C#, C++, .NET, Web)' },
  { id: 'Microsoft.VisualStudioCode', name: 'VS Code', category: 'dev', descEn: 'Lightweight modern code editor', descHu: 'Gyors, modern kódszerkesztő' },
  { id: 'Notepad++.Notepad++', name: 'Notepad++', category: 'dev', descEn: 'Fast code and text editor', descHu: 'Gyors kód- és szövegszerkesztő' },
  { id: 'ApacheFriends.Xampp.8.2', name: 'XAMPP 8.2', category: 'dev', descEn: 'Local Apache, PHP & MariaDB web server', descHu: 'Helyi Apache, PHP és MySQL/MariaDB szerver' },
  { id: 'WinSCP.WinSCP', name: 'WinSCP', category: 'dev', descEn: 'SFTP, FTP & SCP file manager for servers', descHu: 'SFTP / FTP fájlkezelő szerverekhez' },
  { id: 'TimKosse.FileZilla.Client', name: 'FileZilla', category: 'dev', descEn: 'Cross-platform FTP / SFTP client', descHu: 'Népszerű FTP / SFTP kliens' },
  { id: 'Git.Git', name: 'Git', category: 'dev', descEn: 'Version control system for developers', descHu: 'Verziókezelő rendszer fejlesztőknek' },
  { id: 'GitHub.cli', name: 'GitHub CLI (gh)', category: 'dev', descEn: 'Official GitHub command-line tool (gh)', descHu: 'Hivatalos GitHub parancssori eszköz (gh)' },
  { id: 'OpenJS.NodeJS.LTS', name: 'Node.js LTS', category: 'dev', descEn: 'JavaScript runtime (LTS release)', descHu: 'JavaScript futtatókörnyezet (LTS)' },
  { id: 'Python.Python.3.12', name: 'Python 3.12', category: 'dev', descEn: 'Python programming language', descHu: 'Python programozási nyelv' }
];

const ALLOWED_WINGET_IDS = new Set(CURATED_APPS.map((a) => a.id));

// Első telepítéshez előre összeállított csomagok (Presets)
const SETUP_PRESETS = [
  {
    id: 'essentials',
    nameEn: 'Fresh PC Essentials',
    nameHu: 'Alap Windows csomag',
    descEn: 'Brave, 7-Zip, WinRAR, VLC, Everything, CCleaner',
    descHu: 'Brave, 7-Zip, WinRAR, VLC, Everything, CCleaner',
    apps: ['Brave.Brave', '7zip.7zip', 'RARLab.WinRAR', 'VideoLAN.VLC', 'voidtools.Everything', 'Piriform.CCleaner']
  },
  {
    id: 'gamer',
    nameEn: 'Gamer Starter Pack',
    nameHu: 'Gamer kezdőcsomag',
    descEn: 'Steam, Discord, Brave, OBS Studio, 7-Zip, Spotify',
    descHu: 'Steam, Discord, Brave, OBS Studio, 7-Zip, Spotify',
    apps: ['Valve.Steam', 'Discord.Discord', 'Brave.Brave', 'OBSProject.OBSStudio', '7zip.7zip', 'Spotify.Spotify']
  },
  {
    id: 'dev',
    nameEn: 'Developer & Server Pack',
    nameHu: 'Fejlesztői & Szerver csomag',
    descEn: 'VS Code, Git, GitHub CLI (gh), Node.js, Python, XAMPP, WinSCP, FileZilla',
    descHu: 'VS Code, Git, GitHub CLI (gh), Node.js, Python, XAMPP, WinSCP, FileZilla',
    apps: ['Microsoft.VisualStudioCode', 'Git.Git', 'GitHub.cli', 'OpenJS.NodeJS.LTS', 'Python.Python.3.12', 'ApacheFriends.Xampp.8.2', 'WinSCP.WinSCP', 'TimKosse.FileZilla.Client']
  },
  {
    id: 'creator',
    nameEn: 'Creator & Media Pack',
    nameHu: 'Tartalomgyártó csomag',
    descEn: 'OBS Studio, Audacity, GIMP, VLC, Spotify',
    descHu: 'OBS Studio, Audacity, GIMP, VLC, Spotify',
    apps: ['OBSProject.OBSStudio', 'Audacity.Audacity', 'GIMP.GIMP.3', 'VideoLAN.VLC', 'Spotify.Spotify']
  }
];

const ALLOWED_SYSTEM_URIS = new Set([
  'ms-settings:startupapps',
  'ms-settings:appsfeatures',
  'ms-settings:windowsupdate'
]);

// Moduláris PowerShell parancsok
const ACTIONS = {
  // Spicetify
  spicetify_update: {
    command: 'spicetify.exe update',
    autoAnswer: null
  },
  spicetify_backup_apply: {
    command: 'spicetify.exe backup apply',
    autoAnswer: null
  },
  spicetify_upgrade: {
    command: 'spicetify.exe upgrade',
    autoAnswer: null
  },
  spicetify_restore: {
    command: 'spicetify.exe restore',
    autoAnswer: null
  },
  spicetify_install_cli: {
    command: 'iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 | iex',
    autoAnswer: 'y\r\n'
  },
  spicetify_install_marketplace: {
    command: 'iwr -useb https://raw.githubusercontent.com/spicetify/marketplace/main/resources/install.ps1 | iex',
    autoAnswer: null
  },

  // First-time setup & Runtimes & Everyday helpers
  setup_upgrade_all: {
    command: 'winget upgrade --all --include-unknown --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_vcredist: {
    command: 'Write-Output "Installing Visual C++ Redistributable (x64 & x86)..."; winget install --id Microsoft.VCRedist.2015+.x64 -e --accept-package-agreements --accept-source-agreements; winget install --id Microsoft.VCRedist.2015+.x86 -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_dotnet: {
    command: 'Write-Output "Installing .NET 8 Desktop Runtime..."; winget install --id Microsoft.DotNet.DesktopRuntime.8 -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_directx: {
    command: 'Write-Output "Installing DirectX End-User Runtime..."; winget install --id Microsoft.DirectX -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_restore_point: {
    command: '$isAdm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator); if (-not $isAdm) { [Console]::Error.WriteLine("Administrator privileges required. Click Restart as Admin first."); exit 1 }; try { $sysDrive = ($env:SystemDrive.TrimEnd("\\") + "\\"); Enable-ComputerRestore -Drive $sysDrive -ErrorAction SilentlyContinue; $srReg = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore"; if (Test-Path $srReg) { Set-ItemProperty -Path $srReg -Name "SystemRestorePointCreationFrequency" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue }; Start-Service -Name "VSS" -ErrorAction SilentlyContinue; Checkpoint-Computer -Description "Velt Restore Point" -RestorePointType "MODIFY_SETTINGS" -ErrorAction Stop; Write-Output "System Restore Point created successfully on $sysDrive" } catch { [Console]::Error.WriteLine("Failed to create restore point: " + $_.Exception.Message); exit 1 }',
    autoAnswer: null
  },
  setup_sfc_scan: {
    command: 'sfc /scannow',
    autoAnswer: null
  },
  setup_network_repair: {
    command: 'ipconfig /flushdns; netsh winsock reset; Write-Output "DNS flushed and Winsock reset completed. A reboot may be needed for full effect."',
    autoAnswer: null
  },
  setup_disk_cleanup: {
    command: 'Start-Process cleanmgr.exe; Write-Output "Windows Disk Cleanup launched."',
    autoAnswer: null
  },

  // System & Temp
  sys_flush_dns: {
    command: 'ipconfig /flushdns',
    autoAnswer: null
  },
  sys_empty_bin: {
    command: 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue; Write-Output "Recycle Bin cleared."',
    autoAnswer: null
  },
  sys_restart_explorer: {
    command: 'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 400; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }; Write-Output "Windows Explorer restarted."',
    autoAnswer: null
  },
  sys_reboot_uefi: {
    command: 'shutdown /r /fw /t 3 /c "Velt: Rebooting to UEFI/BIOS..."',
    autoAnswer: null
  },
  sys_stop_pc: {
    command: 'shutdown /s /f /t 0 /c "Velt: Stopping PC..."',
    autoAnswer: null
  },

  // Gaming & Privacy
  gaming_ultimate_power: {
    command: '$out = powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61 2>&1; if ($out -match "([0-9a-fA-F-]{36})") { powercfg -setactive $Matches[1]; Write-Output "Ultimate Performance power plan enabled and activated." } else { powercfg -setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c; Write-Output "High Performance power plan activated." }',
    autoAnswer: null
  },
  gaming_disable_sticky_keys: {
    command: 'Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -Name "Flags" -Value "506" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -Name "Flags" -Value "58" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -Name "Flags" -Value "122" -Force; Write-Output "Sticky Keys, Toggle Keys, and Filter Keys hotkeys disabled."',
    autoAnswer: null
  },
  gaming_install_vencord: {
    command: '$url = "https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli.exe"; $exe = Join-Path $env:TEMP "VencordInstallerCli.exe"; Write-Output "Downloading Vencord Installer..."; iwr -useb $url -OutFile $exe; & $exe -install -branch stable; Write-Output "Vencord installer finished."',
    autoAnswer: null
  },
  privacy_disable_ads: {
    command: '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @("SubscribedContent-338388Enabled","SubscribedContent-338389Enabled","SubscribedContent-338393Enabled","SubscribedContent-353694Enabled","SubscribedContent-353696Enabled","SystemPaneSuggestionsEnabled","SoftLandingEnabled","RotatingLockScreenOverlayEnabled") | ForEach-Object { Set-ItemProperty -Path $p -Name $_ -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue }; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -Name "Enabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows ads and Start menu suggestions disabled."',
    autoAnswer: null
  },
  privacy_disable_telemetry: {
    command: 'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name "TailoredExperiencesWithDiagnosticDataEnabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\InputPersonalization" -Name "RestrictImplicitTextCollection" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\InputPersonalization" -Name "RestrictImplicitInkCollection" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; try { Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name "AllowTelemetry" -Value 0 -Type DWord -Force -ErrorAction Stop; Write-Output "Telemetry disabled (User + System)." } catch { Write-Output "User telemetry disabled. Run Velt as Administrator to also apply system-wide telemetry policy." }',
    autoAnswer: null
  },

  // Bloatware removal
  bloat_bing: {
    command: 'Get-AppxPackage *BingNews* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *BingWeather* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Bing News & Weather removed."',
    autoAnswer: null
  },
  bloat_clipchamp: {
    command: 'Get-AppxPackage *Clipchamp* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Clipchamp removed."',
    autoAnswer: null
  },
  bloat_solitaire: {
    command: 'Get-AppxPackage *MicrosoftSolitaireCollection* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Microsoft Solitaire Collection removed."',
    autoAnswer: null
  },
  bloat_teams: {
    command: 'Get-AppxPackage *MicrosoftTeams* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *MSTeams* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Microsoft Teams removed."',
    autoAnswer: null
  },
  bloat_feedback: {
    command: 'Get-AppxPackage *WindowsFeedbackHub* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *Getstarted* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Feedback Hub & Tips removed."',
    autoAnswer: null
  },
  bloat_cortana: {
    command: 'Get-AppxPackage *Microsoft.549981C3F5F10* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *Microsoft.Copilot* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Cortana & Copilot app removed."',
    autoAnswer: null
  }
};

let mainWindow = null;
let activeChild = null;

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
}

function formatSizeLabel(bytes) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(2)} MB`;
}

function sendToUI(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function runPowerShellQuick(command, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { windowsHide: true }
    );
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      resolve({ ok: false, stdout: out.trim(), stderr: 'Timeout' });
    }, timeoutMs);

    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout: '', stderr: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0,
        code,
        stdout: stripAnsi(out).trim(),
        stderr: stripAnsi(err).trim()
      });
    });
  });
}

async function checkEnvironment() {
  const localSpicetifyExe = path.join(process.env.LOCALAPPDATA || '', 'spicetify', 'spicetify.exe');
  const spicetifyCmd = fs.existsSync(localSpicetifyExe)
    ? `& '${localSpicetifyExe.replace(/'/g, "''")}' --version`
    : 'spicetify.exe --version';

  const [spicetifyRes, spotifyProcRes] = await Promise.all([
    runPowerShellQuick(spicetifyCmd),
    runPowerShellQuick('(Get-Process -Name Spotify -ErrorAction SilentlyContinue | Measure-Object).Count')
  ]);

  const spicetifyInstalled = spicetifyRes.ok && Boolean(spicetifyRes.stdout);
  const spicetifyVersion = spicetifyInstalled ? spicetifyRes.stdout.split(/\r?\n/)[0].trim() : null;
  const spotifyRunning = spotifyProcRes.ok && parseInt(spotifyProcRes.stdout, 10) > 0;

  return { spicetifyInstalled, spicetifyVersion, spotifyRunning };
}

/* ================= NATÍV TEMP & PREFETCH SCANNER / CLEANER ================= */
function getTempDirs() {
  const dirs = new Set();
  if (os.tmpdir()) dirs.add(path.resolve(os.tmpdir()));
  if (process.env.TEMP) dirs.add(path.resolve(process.env.TEMP));
  const winTemp = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
  if (fs.existsSync(winTemp)) dirs.add(path.resolve(winTemp));
  return Array.from(dirs).filter((d) => fs.existsSync(d));
}

function getPrefetchDir() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'Prefetch');
}

async function scanDirStats(dirPath, depth = 0) {
  let bytes = 0;
  let files = 0;
  let accessDenied = false;
  if (depth > 6) return { bytes, files, accessDenied };

  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      accessDenied = true;
    }
    return { bytes, files, accessDenied };
  }

  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    try {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const sub = await scanDirStats(full, depth + 1);
        bytes += sub.bytes;
        files += sub.files;
      } else if (entry.isFile()) {
        const st = await fs.promises.stat(full);
        bytes += st.size;
        files += 1;
      }
    } catch {}
  }
  return { bytes, files, accessDenied };
}

async function scanTempFolders() {
  const dirs = getTempDirs();
  let totalBytes = 0;
  let totalFiles = 0;
  for (const d of dirs) {
    const res = await scanDirStats(d, 0);
    totalBytes += res.bytes;
    totalFiles += res.files;
  }
  return { ok: true, bytes: totalBytes, files: totalFiles, dirs };
}

async function scanPrefetchFolder() {
  const dir = getPrefetchDir();
  if (!fs.existsSync(dir)) {
    return { ok: true, bytes: 0, files: 0, accessDenied: false, dir };
  }
  const res = await scanDirStats(dir, 0);
  return { ok: true, bytes: res.bytes, files: res.files, accessDenied: res.accessDenied, dir };
}

async function cleanFolderList(dirs, label) {
  let freedBytes = 0;
  let removedItems = 0;
  let skippedItems = 0;
  let accessDenied = false;

  sendToUI('runner-output', { stream: 'meta', text: `Cleaning ${label}: ${dirs.join(', ')}` });

  for (const dir of dirs) {
    let entries = [];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
        accessDenied = true;
      }
      continue;
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        if (entry.isSymbolicLink()) continue;
        let itemSize = 0;
        if (entry.isDirectory()) {
          const st = await scanDirStats(full, 0);
          itemSize = st.bytes;
          await fs.promises.rm(full, { recursive: true, force: true });
        } else {
          const st = await fs.promises.stat(full);
          itemSize = st.size;
          await fs.promises.unlink(full);
        }
        freedBytes += itemSize;
        removedItems += 1;
      } catch {
        skippedItems += 1;
      }
    }
  }

  if (accessDenied && removedItems === 0) {
    sendToUI('runner-output', {
      stream: 'stderr',
      text: `Access denied for ${label}. Run Velt as Administrator to clean C:\\Windows\\Prefetch.`
    });
  } else {
    sendToUI('runner-output', {
      stream: 'ok',
      text: `${label} cleanup finished: ${removedItems} items removed (${formatSizeLabel(freedBytes)} freed), ${skippedItems} skipped.`
    });
  }

  return { ok: !accessDenied || removedItems > 0, freedBytes, removedItems, skippedItems, accessDenied };
}

/* ================= STREAMING POWERSHELL RUNNER ================= */
function runRawPowerShellStreaming(command, actionId, autoAnswer = null) {
  if (activeChild) {
    return { ok: false, error: 'A task is already running.' };
  }

  const startedAt = Date.now();
  sendToUI('runner-status', { running: true, actionId, command });
  sendToUI('runner-output', { stream: 'meta', text: `PS> ${command}` });

  const psScript = [
    '$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    command
  ].join('; ');

  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript];
  if (!autoAnswer) {
    args.unshift('-NonInteractive');
  }

  try {
    const child = spawn('powershell.exe', args, { windowsHide: true });
    activeChild = child;

    if (autoAnswer && child.stdin) {
      setTimeout(() => {
        try {
          if (activeChild === child && !child.killed) {
            child.stdin.write(autoAnswer);
            child.stdin.end();
          }
        } catch {}
      }, 1500);
    }

    const emitLines = (chunk, streamType) => {
      const cleaned = stripAnsi(chunk.toString('utf8'));
      const lines = cleaned.split(/\r?\n/);
      for (const line of lines) {
        if (line.trim().length > 0) {
          sendToUI('runner-output', { stream: streamType, text: line });
        }
      }
    };

    child.stdout.on('data', (chunk) => emitLines(chunk, 'stdout'));
    child.stderr.on('data', (chunk) => emitLines(chunk, 'stderr'));

    child.on('error', (err) => {
      activeChild = null;
      sendToUI('runner-output', { stream: 'stderr', text: err.message });
      sendToUI('runner-status', {
        running: false,
        actionId,
        success: false,
        code: -1,
        durationMs: Date.now() - startedAt
      });
    });

    child.on('close', (code) => {
      const durationMs = Date.now() - startedAt;
      activeChild = null;
      sendToUI('runner-status', {
        running: false,
        actionId,
        success: code === 0,
        code: typeof code === 'number' ? code : -1,
        durationMs
      });
    });

    return { ok: true };
  } catch (err) {
    activeChild = null;
    return { ok: false, error: err.message || 'Failed to start PowerShell.' };
  }
}

function runStreamingAction(actionId) {
  const action = ACTIONS[actionId];
  if (!action) return { ok: false, error: 'Unknown action.' };
  return runRawPowerShellStreaming(action.command, actionId, action.autoAnswer);
}

const WINGET_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._+-]{1,120}$/;

function isValidWingetId(id) {
  return typeof id === 'string' && WINGET_ID_REGEX.test(id);
}

function parseWingetSearchOutput(rawOutput) {
  const cleaned = stripAnsi(rawOutput || '');
  const rawLines = cleaned.split(/\n/);
  const lines = rawLines.map((line) => {
    const parts = line.split('\r');
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].trim().length > 0) return parts[i];
    }
    return '';
  });

  // Find the dashed separator line below the column headers (works in EN, HU, DE, any Windows language)
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*-{10,}\s*$/.test(lines[i])) {
      sepIdx = i;
      break;
    }
  }
  if (sepIdx <= 0) return [];

  const headerLine = lines[sepIdx - 1];
  const colMatches = [...headerLine.matchAll(/\S+/g)];
  const colStarts = colMatches.map((m) => m.index);

  const results = [];
  const seen = new Set();

  for (let i = sepIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    if (/^\s*-{5,}/.test(line)) continue;

    let name = '';
    let id = '';
    let version = '';
    let source = '';

    if (colStarts.length >= 3) {
      const s0 = colStarts[0];
      const s1 = colStarts[1];
      const s2 = colStarts[2];
      const s3 = colStarts.length >= 4 ? colStarts[3] : line.length;
      const sLast = colStarts.length >= 5 ? colStarts[4] : s3;

      name = line.slice(s0, s1).trim();
      id = line.slice(s1, s2).trim();
      version = line.slice(s2, s3).trim();
      if (colStarts.length >= 4) {
        const tail = line.slice(sLast).trim();
        const tailParts = tail.split(/\s+/);
        source = tailParts[tailParts.length - 1] || '';
      }
    }

    // Fallback when wide/truncated characters shift column offsets
    if (!isValidWingetId(id)) {
      const tokens = line.trim().split(/\s{2,}/);
      if (tokens.length >= 2) {
        const idIdx = tokens.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok.trim()));
        if (idIdx > 0) {
          name = tokens.slice(0, idIdx).join(' ').trim();
          id = tokens[idIdx].trim();
          version = (tokens[idIdx + 1] || '').trim();
          source = (tokens[tokens.length - 1] || '').trim();
          if (source === version || source === id) source = '';
        }
      }
    }

    // Clean up truncated ellipsis from ID if winget truncated it
    if (!name || !isValidWingetId(id) || seen.has(id)) continue;
    seen.add(id);

    results.push({
      name,
      id,
      version: version || 'latest',
      source: source || 'winget'
    });

    if (results.length >= 40) break;
  }

  return results;
}

function searchWingetCatalog(rawQuery) {
  const cleanQuery = String(rawQuery || '')
    .replace(/[^A-Za-z0-9 ._+#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanQuery.length < 2) {
    return Promise.resolve({ ok: false, error: 'Enter at least 2 characters.', results: [] });
  }

  return new Promise((resolve) => {
    const child = spawn(
      'winget.exe',
      ['search', cleanQuery, '--accept-source-agreements', '--disable-interactivity'],
      { windowsHide: true }
    );

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      resolve({ ok: false, error: 'Search timed out.', results: [] });
    }, 20000);

    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message || 'winget.exe not found.', results: [] });
    });

    child.on('close', () => {
      clearTimeout(timer);
      const parsed = parseWingetSearchOutput(stdout);
      resolve({
        ok: true,
        query: cleanQuery,
        results: parsed,
        stderr: stripAnsi(stderr).trim()
      });
    });
  });
}

function runWingetApp(mode, wingetId) {
  if (!isValidWingetId(wingetId)) {
    return { ok: false, error: 'Invalid package ID.' };
  }
  if (mode === 'install') {
    const cmd = `winget install --id ${wingetId} -e --accept-package-agreements --accept-source-agreements`;
    return runRawPowerShellStreaming(cmd, `winget_install_${wingetId}`);
  }
  if (mode === 'uninstall') {
    const cmd = `winget uninstall --id ${wingetId} -e`;
    return runRawPowerShellStreaming(cmd, `winget_uninstall_${wingetId}`);
  }
  return { ok: false, error: 'Invalid mode.' };
}

function runWingetBatch(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return { ok: false, error: 'No apps selected.' };
  }
  const validIds = ids.filter((id) => isValidWingetId(id));
  if (validIds.length === 0) {
    return { ok: false, error: 'No valid apps selected.' };
  }
  const parts = validIds.map(
    (id) => `Write-Output "=== Installing ${id} ==="; winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`
  );
  const cmd = parts.join('; ');
  return runRawPowerShellStreaming(cmd, `winget_batch_${validIds.length}`);
}

function cancelActiveAction() {
  if (!activeChild) return { ok: false };
  try {
    const pid = activeChild.pid;
    if (process.platform === 'win32' && pid) {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    } else {
      activeChild.kill();
    }
    sendToUI('runner-output', { stream: 'stderr', text: 'Process terminated by user.' });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/* ================= GITHUB AUTO-UPDATER (KÖZVETLEN VELT-SETUP.EXE TELEPÍTŐ) ================= */
const GITHUB_API = 'https://api.github.com';
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function loadUpdateConfig() {
  const fallback = { owner: 'dopontmy', repo: 'velt' };
  try {
    const cfgPath = path.join(__dirname, 'update-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || fallback.owner,
        repo: parsed.repo || fallback.repo
      };
    }
  } catch {}
  return fallback;
}

function cleanupOldUpdateFiles() {
  const tmp = os.tmpdir();
  const leftovers = [
    path.join(tmp, 'Velt-Setup-update.exe'),
    path.join(tmp, 'velt-setup-updater.bat')
  ];
  setTimeout(() => {
    for (const filePath of leftovers) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
    }
  }, 4000);
}

const UPDATE_CONFIG = loadUpdateConfig();
let requiredUpdateInfo = null;
let isDownloadingUpdate = false;

function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function getGithubHeaders(accept = 'application/vnd.github+json') {
  return {
    Accept: accept,
    'User-Agent': 'Velt-Updater/1.2',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

async function checkForUpdates(isManual = false) {
  const currentVersion = app.getVersion();
  if (!UPDATE_CONFIG.owner || !UPDATE_CONFIG.repo) {
    return { ok: false, currentVersion, error: 'Missing update configuration.' };
  }

  try {
    const res = await fetch(
      `${GITHUB_API}/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases/latest`,
      { headers: getGithubHeaders() }
    );

    if (res.status === 404) {
      return {
        ok: false,
        currentVersion,
        error: 'No published GitHub Release found yet (repository must be public).'
      };
    }
    if (!res.ok) {
      return { ok: false, currentVersion, error: `GitHub API error (HTTP ${res.status})` };
    }

    const release = await res.json();
    const latestVersion = String(release.tag_name || '').replace(/^v/i, '').trim();
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const setupAsset =
      assets.find((a) => String(a.name || '').toLowerCase() === 'velt-setup.exe') ||
      assets.find((a) => String(a.name || '').toLowerCase().includes('setup') && String(a.name || '').toLowerCase().endsWith('.exe')) ||
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));

    if (!latestVersion || !setupAsset) {
      return { ok: true, updateAvailable: false, currentVersion };
    }

    if (compareVersions(latestVersion, currentVersion) > 0) {
      requiredUpdateInfo = {
        currentVersion,
        latestVersion,
        tagName: release.tag_name,
        title: release.name || `Velt v${latestVersion}`,
        notes: (release.body || '').trim(),
        assetUrl: setupAsset.url,
        assetName: setupAsset.name,
        assetSize: setupAsset.size || 0
      };
      sendToUI('update-required', requiredUpdateInfo);
      return { ok: true, updateAvailable: true, info: requiredUpdateInfo };
    }

    return { ok: true, updateAvailable: false, currentVersion, latestVersion, isManual };
  } catch (err) {
    return { ok: false, currentVersion, error: err.message || 'Network error while checking updates.' };
  }
}

async function downloadAndInstallUpdate() {
  if (!requiredUpdateInfo) return { ok: false, error: 'No pending update.' };
  if (isDownloadingUpdate) return { ok: false, error: 'Update download already in progress.' };
  if (!app.isPackaged) return { ok: false, error: 'Self-update is only available in packaged builds.' };

  const tmpDir = os.tmpdir();
  const setupPath = path.join(tmpDir, 'Velt-Setup-update.exe');

  isDownloadingUpdate = true;
  sendToUI('update-progress', {
    stage: 'connecting',
    percent: 0,
    downloaded: 0,
    total: requiredUpdateInfo.assetSize || 0
  });

  try {
    const apiRes = await fetch(requiredUpdateInfo.assetUrl, {
      headers: getGithubHeaders('application/octet-stream'),
      redirect: 'manual'
    });

    let downloadRes = apiRes;
    if ([301, 302, 303, 307, 308].includes(apiRes.status)) {
      const redirectUrl = apiRes.headers.get('location');
      if (!redirectUrl) throw new Error('Missing redirect location from GitHub.');
      downloadRes = await fetch(redirectUrl);
    }

    if (!downloadRes.ok || !downloadRes.body) {
      throw new Error(`Download failed (HTTP ${downloadRes.status})`);
    }

    const totalBytes = Number(downloadRes.headers.get('content-length')) || requiredUpdateInfo.assetSize || 0;
    const reader = downloadRes.body.getReader();
    const writeStream = fs.createWriteStream(setupPath);

    let downloadedBytes = 0;
    let lastEmit = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!writeStream.write(value)) {
        await new Promise((resolve) => writeStream.once('drain', resolve));
      }
      downloadedBytes += value.byteLength;
      const now = Date.now();
      if (now - lastEmit > 120 || downloadedBytes === totalBytes) {
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
        sendToUI('update-progress', {
          stage: 'downloading',
          percent,
          downloaded: downloadedBytes,
          total: totalBytes
        });
      }
    }

    await new Promise((resolve, reject) => {
      writeStream.end();
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });

    const stat = fs.statSync(setupPath);
    const fd = fs.openSync(setupPath, 'r');
    const headerBuf = Buffer.alloc(2);
    fs.readSync(fd, headerBuf, 0, 2, 0);
    fs.closeSync(fd);

    if (stat.size < 5 * 1024 * 1024 || headerBuf.toString('ascii') !== 'MZ') {
      fs.unlinkSync(setupPath);
      throw new Error('Downloaded installer is corrupted or not a valid Windows .exe.');
    }

    sendToUI('update-progress', {
      stage: 'verifying',
      percent: 100,
      downloaded: stat.size,
      total: stat.size
    });

    // Fail-closed SHA256 verification against release checksum asset
    await verifyInstaller(setupPath, requiredUpdateInfo, UPDATE_CONFIG, getGithubHeaders());

    sendToUI('update-progress', {
      stage: 'installing',
      percent: 100,
      downloaded: stat.size,
      total: stat.size
    });

    if (activeChild) cancelActiveAction();

    // Közvetlen Velt-Setup.exe telepítő indítása (nincs cmd.exe, nincs .bat, nincs ping)
    const openErr = await shell.openPath(setupPath);
    if (openErr) {
      throw new Error(`Nem sikerült elindítani a telepítőt: ${openErr}`);
    }

    setTimeout(() => {
      app.exit(0);
    }, 300);

    return { ok: true };
  } catch (err) {
    isDownloadingUpdate = false;
    try {
      if (fs.existsSync(setupPath)) fs.unlinkSync(setupPath);
    } catch {}
    sendToUI('update-error', err.message || 'Unknown error during update.');
    return { ok: false, error: err.message || 'Unknown error during update.' };
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1060,
    height: 700,
    minWidth: 840,
    minHeight: 580,
    show: false,
    frame: false,
    backgroundColor: '#0f1115',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: true
    }
  });

  mainWindow.setMenu(null);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile('index.html');
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});


/* ================= GAME LAUNCHER & AUTO-DETECTOR ================= */
function getCustomGamesPath() {
  return path.join(app.getPath('userData'), 'custom-games.json');
}

function loadCustomGames() {
  try {
    const p = getCustomGamesPath();
    if (!fs.existsSync(p)) return [];
    const raw = fs.readFileSync(p, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomGames(list) {
  const p = getCustomGamesPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(list, null, 2), 'utf8');
}

async function detectSteamGames() {
  const games = [];
  const seenIds = new Set();
  const steamRoots = new Set();

  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam')
  ];

  // Also check Windows Registry for custom Steam install path
  try {
    const reg = await runPowerShellQuick('(Get-ItemProperty -Path "HKCU:\\Software\\Valve\\Steam" -ErrorAction SilentlyContinue).SteamPath', 3000);
    if (reg.ok && reg.stdout) {
      candidates.push(reg.stdout.replace(/\//g, '\\'));
    }
  } catch {}

  for (const c of candidates) {
    if (c && fs.existsSync(c)) steamRoots.add(path.resolve(c));
  }

  const libraryFolders = new Set();
  for (const root of steamRoots) {
    libraryFolders.add(root);
    const vdfPath = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(vdfPath)) {
      try {
        const content = fs.readFileSync(vdfPath, 'utf8');
        const matches = content.matchAll(/"path"\s+"([^"]+)"/gi);
        for (const m of matches) {
          const libPath = m[1].replace(/\\\\/g, '\\');
          if (fs.existsSync(libPath)) libraryFolders.add(path.resolve(libPath));
        }
      } catch {}
    }
  }

  const ignoreSteamIds = new Set(['228980', '1070560', '1391110', '1628350', '1493710']); // Redistributables / Proton

  for (const lib of libraryFolders) {
    const appsDir = path.join(lib, 'steamapps');
    if (!fs.existsSync(appsDir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch { continue; }

    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(appsDir, file), 'utf8');
        const appidMatch = raw.match(/"appid"\s+"(\d+)"/i);
        const nameMatch = raw.match(/"name"\s+"([^"]+)"/i);
        const dirMatch = raw.match(/"installdir"\s+"([^"]+)"/i);
        if (!appidMatch || !nameMatch) continue;

        const appid = appidMatch[1];
        const name = nameMatch[1].trim();
        if (seenIds.has(appid) || ignoreSteamIds.has(appid)) continue;
        if (/^(Proton |Steam Linux Runtime|Steamworks Common)/i.test(name)) continue;

        seenIds.add(appid);
        const installDir = dirMatch ? path.join(appsDir, 'common', dirMatch[1]) : appsDir;
        games.push({
          id: `steam_${appid}`,
          name,
          platform: 'steam',
          platformLabel: 'Steam',
          launchUri: `steam://rungameid/${appid}`,
          installDir: fs.existsSync(installDir) ? installDir : appsDir
        });
      } catch {}
    }
  }

  return games;
}

function detectEpicGames() {
  const games = [];
  const seen = new Set();
  const manifestsDir = path.join(
    process.env.ProgramData || 'C:\\ProgramData',
    'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'
  );
  if (!fs.existsSync(manifestsDir)) return games;

  let files = [];
  try {
    files = fs.readdirSync(manifestsDir).filter((f) => f.toLowerCase().endsWith('.item'));
  } catch {
    return games;
  }

  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(manifestsDir, file), 'utf8').replace(/^\uFEFF/, '');
      const data = JSON.parse(raw);
      if (!data || !data.DisplayName || !data.AppName) continue;
      if (data.bIsIncompleteInstall) continue;
      if (data.MainGameAppName && data.MainGameAppName !== data.AppName) continue; // skip DLCs

      const key = `${data.CatalogNamespace}:${data.CatalogItemId}:${data.AppName}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const launchUri = `com.epicgames.launcher://apps/${encodeURIComponent(data.CatalogNamespace || '')}%3A${encodeURIComponent(data.CatalogItemId || '')}%3A${encodeURIComponent(data.AppName)}?action=launch&silent=true`;
      games.push({
        id: `epic_${data.AppName}`,
        name: String(data.DisplayName).trim(),
        platform: 'epic',
        platformLabel: 'Epic Games',
        launchUri,
        installDir: data.InstallLocation || ''
      });
    } catch {}
  }

  return games;
}

async function detectRegistryLauncherGames() {
  const games = [];
  const psScript = `
$res = @()

# Ubisoft Connect
$ubiPaths = @("HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\*", "HKLM:\\SOFTWARE\\Ubisoft\\Launcher\\Installs\\*")
foreach ($p in $ubiPaths) {
  Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.InstallDir) {
      $id = $_.PSChildName
      $folderName = Split-Path ($_.InstallDir.TrimEnd('\\','/')) -Leaf
      $res += [PSCustomObject]@{ platform='ubisoft'; id=$id; name=$folderName; dir=$_.InstallDir; exe=''; uri="uplay://launch/$id/0" }
    }
  }
}

# GOG Galaxy
Get-ItemProperty -Path "HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\*" -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.gameName -and $_.exe) {
    $res += [PSCustomObject]@{ platform='gog'; id=$_.gameID; name=$_.gameName; dir=$_.path; exe=$_.exe; uri='' }
  }
}

# EA App / Blizzard (from Uninstall registry)
$uninst = @("HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*")
foreach ($u in $uninst) {
  Get-ItemProperty -Path $u -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.DisplayName -and $_.InstallLocation) {
      if ($_.Publisher -match "Blizzard Entertainment" -and $_.DisplayName -notmatch "Battle\\.net") {
        $res += [PSCustomObject]@{ platform='battlenet'; id=$_.PSChildName; name=$_.DisplayName; dir=$_.InstallLocation; exe=''; uri='battlenet://' }
      } elseif ($_.Publisher -match "Electronic Arts" -and $_.DisplayName -notmatch "^EA app$|^Origin$") {
        $res += [PSCustomObject]@{ platform='ea'; id=$_.PSChildName; name=$_.DisplayName; dir=$_.InstallLocation; exe=''; uri='origin2://game/launch' }
      }
    }
  }
}

$res | ConvertTo-Json -Compress
`;

  try {
    const out = await runPowerShellQuick(psScript, 6000);
    if (!out.ok || !out.stdout) return games;
    const parsed = JSON.parse(out.stdout);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const seen = new Set();

    for (const item of arr) {
      if (!item || !item.name) continue;
      const key = `${item.platform}_${item.id || item.name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const labels = { ubisoft: 'Ubisoft', gog: 'GOG', battlenet: 'Battle.net', ea: 'EA App' };
      games.push({
        id: key,
        name: String(item.name).trim(),
        platform: item.platform,
        platformLabel: labels[item.platform] || item.platform,
        launchUri: item.uri || '',
        exePath: item.exe || '',
        installDir: item.dir || ''
      });
    }
  } catch {}

  return games;
}

function detectRiotGames() {
  const games = [];
  const riotInstallsPath = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'RiotClientInstalls.json');
  if (!fs.existsSync(riotInstallsPath)) return games;

  let riotClientExe = '';
  try {
    const data = JSON.parse(fs.readFileSync(riotInstallsPath, 'utf8'));
    riotClientExe = data.rc_live || data.rc_default || '';
  } catch {
    return games;
  }
  if (!riotClientExe || !fs.existsSync(riotClientExe)) return games;

  const metaDir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'Metadata');
  const known = [
    { key: 'valorant.live', product: 'valorant', name: 'VALORANT' },
    { key: 'league_of_legends.live', product: 'league_of_legends', name: 'League of Legends' }
  ];

  for (const k of known) {
    if (fs.existsSync(path.join(metaDir, k.key))) {
      games.push({
        id: `riot_${k.product}`,
        name: k.name,
        platform: 'riot',
        platformLabel: 'Riot Games',
        exePath: riotClientExe,
        args: `--launch-product=${k.product} --launch-patchline=live`,
        installDir: path.dirname(riotClientExe)
      });
    }
  }

  return games;
}

const ALLOWED_GAME_URI_SCHEMES = new Set([
  'steam:',
  'com.epicgames.launcher:',
  'uplay:',
  'goggalaxy:',
  'origin2:',
  'battlenet:'
]);

let cachedGamesMap = new Map();

function isAllowedGameLaunchUri(uriStr) {
  if (typeof uriStr !== 'string' || !uriStr.trim()) return false;
  try {
    const u = new URL(uriStr.trim());
    return ALLOWED_GAME_URI_SCHEMES.has(u.protocol.toLowerCase());
  } catch {
    return false;
  }
}

function resolveKnownGameById(gameId) {
  if (typeof gameId !== 'string' || !gameId.trim()) return null;
  const id = gameId.trim();
  if (cachedGamesMap.has(id)) {
    return cachedGamesMap.get(id);
  }
  // Fallback to custom-games.json in case custom game was added or cache is cold
  const custom = loadCustomGames().find((g) => g.id === id);
  if (custom) {
    const normalized = { ...custom, platform: 'custom', platformLabel: 'Custom' };
    cachedGamesMap.set(id, normalized);
    return normalized;
  }
  return null;
}

async function scanAllGames() {
  const [steam, regGames] = await Promise.all([
    detectSteamGames(),
    detectRegistryLauncherGames()
  ]);
  const epic = detectEpicGames();
  const riot = detectRiotGames();
  const custom = loadCustomGames().map((g) => ({
    ...g,
    platform: 'custom',
    platformLabel: 'Custom'
  }));

  const all = [...custom, ...steam, ...epic, ...regGames, ...riot];
  all.sort((a, b) => {
    if (a.platform === 'custom' && b.platform !== 'custom') return -1;
    if (a.platform !== 'custom' && b.platform === 'custom') return 1;
    return a.name.localeCompare(b.name);
  });

  cachedGamesMap = new Map(all.map((g) => [g.id, g]));
  return { ok: true, games: all };
}

function splitArgs(argStr) {
  if (!argStr || typeof argStr !== 'string') return [];
  const matches = argStr.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  return matches.map((m) => m.replace(/^"|"$/g, ''));
}

async function launchGameById(gameId) {
  const game = resolveKnownGameById(gameId);
  if (!game) {
    return { ok: false, error: 'Unknown game ID.' };
  }

  // 1. Direct EXE launch (Custom, GOG, Riot)
  if (game.exePath) {
    if (!fs.existsSync(game.exePath)) {
      return { ok: false, error: `Executable not found: ${game.exePath}` };
    }
    try {
      const argList = splitArgs(game.args || '');
      if (argList.length > 0) {
        const child = spawn(game.exePath, argList, {
          cwd: path.dirname(game.exePath),
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
      } else {
        const err = await shell.openPath(game.exePath);
        if (err) return { ok: false, error: err };
      }
      sendToUI('runner-output', { stream: 'ok', text: `Launched game: ${game.name}` });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || 'Failed to launch executable.' };
    }
  }

  // 2. Launcher URI (Steam, Epic, Ubisoft, GOG, EA, Battle.net - strictly scheme-filtered)
  if (game.launchUri) {
    if (!isAllowedGameLaunchUri(game.launchUri)) {
      return { ok: false, error: 'Blocked unsupported game launcher URI scheme.' };
    }
    try {
      await shell.openExternal(game.launchUri);
      sendToUI('runner-output', { stream: 'ok', text: `Launched via ${game.platformLabel || 'launcher'}: ${game.name}` });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || 'Failed to open game launcher URI.' };
    }
  }

  return { ok: false, error: 'No launch method available for this game.' };
}

/* ================= IPC ================= */
ipcMain.on('win-minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});
ipcMain.on('win-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('win-close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.handle('app-meta', () => ({
  version: app.getVersion(),
  links: APP_LINKS,
  apps: CURATED_APPS,
  presets: SETUP_PRESETS
}));
ipcMain.handle('env-check', () => checkEnvironment());
ipcMain.handle('run-action', (_, actionId) => runStreamingAction(actionId));
ipcMain.handle('winget-app', (_, { mode, id }) => runWingetApp(mode, id));
ipcMain.handle('winget-batch', (_, ids) => runWingetBatch(ids));
ipcMain.handle('winget-search', (_, query) => searchWingetCatalog(query));
ipcMain.handle('cancel-action', () => cancelActiveAction());

ipcMain.handle('games-scan', () => scanAllGames());

ipcMain.handle('games-pick-exe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Game Executable',
    properties: ['openFile'],
    filters: [
      { name: 'Executables', extensions: ['exe', 'lnk', 'bat'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) {
    return { ok: false, canceled: true };
  }
  const exePath = res.filePaths[0];
  const suggestedName = path.basename(exePath, path.extname(exePath));
  return { ok: true, exePath, suggestedName };
});

ipcMain.handle('games-add-custom', (_, payload) => {
  const name = String((payload && payload.name) || '').trim();
  const exePath = String((payload && payload.exePath) || '').trim();
  const args = String((payload && payload.args) || '').trim();
  if (!name || !exePath) return { ok: false, error: 'Name and executable path are required.' };

  const list = loadCustomGames();
  const entry = {
    id: `custom_${Date.now()}`,
    name,
    exePath,
    args,
    installDir: path.dirname(exePath),
    addedAt: new Date().toISOString()
  };
  list.push(entry);
  saveCustomGames(list);
  return { ok: true, game: entry };
});

ipcMain.handle('games-update-custom', (_, payload) => {
  const id = String((payload && payload.id) || '');
  const name = String((payload && payload.name) || '').trim();
  const exePath = String((payload && payload.exePath) || '').trim();
  const args = String((payload && payload.args) || '').trim();
  if (!id || !name || !exePath) return { ok: false, error: 'Missing required fields.' };

  const list = loadCustomGames();
  const idx = list.findIndex((g) => g.id === id);
  if (idx === -1) return { ok: false, error: 'Game not found.' };

  list[idx] = {
    ...list[idx],
    name,
    exePath,
    args,
    installDir: path.dirname(exePath)
  };
  saveCustomGames(list);
  return { ok: true, game: list[idx] };
});

ipcMain.handle('games-remove-custom', (_, id) => {
  const list = loadCustomGames().filter((g) => g.id !== id);
  saveCustomGames(list);
  if (typeof id === 'string') cachedGamesMap.delete(id);
  return { ok: true };
});

ipcMain.handle('app-is-admin', () => isAdmin());
ipcMain.handle('app-relaunch-admin', () => relaunchAsAdmin(app));

ipcMain.handle('games-launch', (_, gameId) => launchGameById(gameId));

ipcMain.handle('games-open-folder', (_, gameId) => {
  const game = resolveKnownGameById(gameId);
  if (!game || !game.installDir) {
    return { ok: false, error: 'Unknown game ID or install folder not available.' };
  }
  if (fs.existsSync(game.installDir)) {
    shell.openPath(game.installDir);
    return { ok: true };
  }
  return { ok: false, error: 'Folder not found.' };
});

ipcMain.handle('app-check-update', () => checkForUpdates(true));
ipcMain.handle('app-install-update', () => downloadAndInstallUpdate());

ipcMain.handle('temp-scan', () => scanTempFolders());
ipcMain.handle('temp-clean', () => cleanFolderList(getTempDirs(), 'Temp'));
ipcMain.handle('open-temp-folder', () => {
  shell.openPath(os.tmpdir());
  return { ok: true };
});

ipcMain.handle('prefetch-scan', () => scanPrefetchFolder());
ipcMain.handle('prefetch-clean', () => cleanFolderList([getPrefetchDir()], 'Prefetch'));
ipcMain.handle('open-prefetch-folder', () => {
  shell.openPath(getPrefetchDir());
  return { ok: true };
});

ipcMain.handle('open-spotify', () => {
  shell.openExternal('spotify:');
  return { ok: true };
});
ipcMain.handle('open-system-uri', (_, uri) => {
  if (ALLOWED_SYSTEM_URIS.has(uri)) {
    shell.openExternal(uri);
    return { ok: true };
  }
  return { ok: false };
});
ipcMain.handle('open-external', (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
  return { ok: true };
});

app.whenReady().then(() => {
  cleanupOldUpdateFiles();
  createWindow();

  setTimeout(() => checkForUpdates(false), 1500);
  setInterval(() => {
    if (!requiredUpdateInfo) checkForUpdates(false);
  }, UPDATE_CHECK_INTERVAL_MS);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (activeChild) cancelActiveAction();
  if (process.platform !== 'darwin') app.quit();
});
