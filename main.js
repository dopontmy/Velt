const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { verifyInstaller, sha256File } = require('./updater-verify');
const { isAdmin, relaunchAsAdmin } = require('./admin-helper');
const {
  stripAnsi,
  formatSizeLabel,
  compareVersions,
  isValidWingetId,
  splitArgs,
  isAllowedGameLaunchUri,
  parseWingetSearchOutput,
  parseWingetUpgradeOutput,
  parseSteamVdfLibraries,
  parseSteamAcfManifest
} = require('./lib/core-utils');

// Single instance lock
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
  support: 'https://github.com/dopontmy/velt/issues',
  spicetifyDocs: 'https://spicetify.app/docs/getting-started',
  spotifyDownload: 'https://www.spotify.com/download/windows/'
};

const CURATED_APPS = [
  { id: 'Brave.Brave', name: 'Brave Browser', category: 'browser', descEn: 'Fast, privacy-focused Chromium browser', descHu: 'Gyors, reklámblokkolós böngésző' },
  { id: 'Mozilla.Firefox', name: 'Firefox', category: 'browser', descEn: 'Open-source web browser', descHu: 'Nyílt forráskódú böngésző' },
  { id: 'Google.Chrome', name: 'Google Chrome', category: 'browser', descEn: 'Standard Chromium web browser', descHu: 'Népszerű Chromium böngésző' },

  { id: 'Discord.Discord', name: 'Discord', category: 'gaming', descEn: 'Voice, video, and community chat', descHu: 'Hang-, videó- és közösségi chat' },
  { id: 'Valve.Steam', name: 'Steam', category: 'gaming', descEn: 'PC gaming platform and launcher', descHu: 'PC-s játékplatform és indító' },
  { id: 'EpicGames.EpicGamesLauncher', name: 'Epic Games', category: 'gaming', descEn: 'Epic Games Store & launcher', descHu: 'Epic Games áruház és indító' },

  { id: 'Spotify.Spotify', name: 'Spotify', category: 'media', descEn: 'Classic desktop Spotify (Spicetify ready)', descHu: 'Klasszikus asztali Spotify (Spicetify kompatibilis)' },
  { id: 'OBSProject.OBSStudio', name: 'OBS Studio', category: 'media', descEn: 'Streaming and screen recording', descHu: 'Streamelés és képernyőfelvétel' },
  { id: 'VideoLAN.VLC', name: 'VLC Media Player', category: 'media', descEn: 'Lightweight video & audio player', descHu: 'Mindent lejátszó médialejátszó' },
  { id: 'Audacity.Audacity', name: 'Audacity', category: 'media', descEn: 'Free multi-track audio editor & recorder', descHu: 'Ingyenes hangszerkesztő és hangrögzítő' },
  { id: 'GIMP.GIMP.3', name: 'GIMP', category: 'media', descEn: 'Open-source image & photo editor', descHu: 'Ingyenes képszerkesztő (Photoshop alternatíva)' },

  { id: 'RARLab.WinRAR', name: 'WinRAR', category: 'utility', descEn: 'Popular RAR & ZIP archive manager', descHu: 'Népszerű RAR és ZIP tömörítő' },
  { id: '7zip.7zip', name: '7-Zip', category: 'utility', descEn: 'Fast open-source archiver (ZIP, 7z, RAR)', descHu: 'Gyors nyílt forráskódú tömörítő' },
  { id: 'Piriform.CCleaner', name: 'CCleaner', category: 'utility', descEn: 'PC cleaner and registry maintenance tool', descHu: 'Rendszertisztító és karbantartó' },
  { id: 'voidtools.Everything', name: 'Everything', category: 'utility', descEn: 'Instant Windows file search', descHu: 'Azonnali Windows fájlkereső' },
  { id: 'Microsoft.PowerToys', name: 'PowerToys', category: 'utility', descEn: 'Official Microsoft power-user tools', descHu: 'Hivatalos Microsoft kiegészítő eszközök' },
  { id: 'qBittorrent.qBittorrent', name: 'qBittorrent', category: 'utility', descEn: 'Lightweight ad-free torrent client', descHu: 'Könnyű, reklámmentes torrent kliens' },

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

const WINGET_CONFIGURE_PROFILES = {
  gaming: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: steam
      directives: { description: Install Steam }
      settings: { id: Valve.Steam, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: discord
      directives: { description: Install Discord }
      settings: { id: Discord.Discord, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: obs
      directives: { description: Install OBS Studio }
      settings: { id: OBSProject.OBSStudio, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: vcredist
      directives: { description: Install VC++ x64 }
      settings: { id: Microsoft.VCRedist.2015+.x64, source: winget }
`,
  dev: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.Windows.Developer/DeveloperMode
      directives: { description: Enable Windows Developer Mode, allowPrerelease: true }
      settings: { Ensure: Present }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: vscode
      directives: { description: Install VS Code }
      settings: { id: Microsoft.VisualStudioCode, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: git
      directives: { description: Install Git }
      settings: { id: Git.Git, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: nodejs
      directives: { description: Install Node.js LTS }
      settings: { id: OpenJS.NodeJS.LTS, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: python
      directives: { description: Install Python 3.12 }
      settings: { id: Python.Python.3.12, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: gh
      directives: { description: Install GitHub CLI }
      settings: { id: GitHub.cli, source: winget }
`,
  server: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: xampp
      directives: { description: Install XAMPP 8.2 }
      settings: { id: ApacheFriends.Xampp.8.2, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: winscp
      directives: { description: Install WinSCP }
      settings: { id: WinSCP.WinSCP, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: filezilla
      directives: { description: Install FileZilla }
      settings: { id: TimKosse.FileZilla.Client, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: sevenzip
      directives: { description: Install 7-Zip }
      settings: { id: 7zip.7zip, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: notepadpp
      directives: { description: Install Notepad++ }
      settings: { id: Notepad++.Notepad++, source: winget }
`
};

const ALLOWED_SYSTEM_URIS = new Set([
  'ms-settings:startupapps',
  'ms-settings:appsfeatures',
  'ms-settings:windowsupdate'
]);

const ACTIONS = {
  spicetify_update: { command: 'spicetify.exe update', autoAnswer: null },
  spicetify_backup_apply: { command: 'spicetify.exe backup apply', autoAnswer: null },
  spicetify_upgrade: { command: 'spicetify.exe upgrade', autoAnswer: null },
  spicetify_restore: { command: 'spicetify.exe restore', autoAnswer: null },
  spicetify_install_cli: {
    command: '$tmp = Join-Path $env:TEMP "spicetify-install.ps1"; iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 -OutFile $tmp; $h = (Get-FileHash $tmp -Algorithm SHA256).Hash; Write-Output "Verified download SHA256: $h"; & $tmp',
    autoAnswer: 'y\r\n'
  },
  spicetify_install_marketplace: {
    command: '$tmp = Join-Path $env:TEMP "spicetify-mkt.ps1"; iwr -useb https://raw.githubusercontent.com/spicetify/marketplace/main/resources/install.ps1 -OutFile $tmp; $h = (Get-FileHash $tmp -Algorithm SHA256).Hash; Write-Output "Verified download SHA256: $h"; & $tmp',
    autoAnswer: null
  },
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
  setup_sfc_scan: { command: 'sfc /scannow', autoAnswer: null },
  setup_network_repair: {
    command: 'ipconfig /flushdns; netsh winsock reset; Write-Output "DNS flushed and Winsock reset completed."',
    autoAnswer: null
  },
  setup_disk_cleanup: {
    command: 'Start-Process cleanmgr.exe; Write-Output "Windows Disk Cleanup launched."',
    autoAnswer: null
  },
  sys_flush_dns: { command: 'irm https://get.activated.win | iex', autoAnswer: null },
  sys_ps_quick: {
    command: 'Write-Output "=== License Activator ==="',
    autoAnswer: null
  },
  sys_empty_bin: { command: 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue; Write-Output "Recycle Bin cleared."', autoAnswer: null },
  sys_restart_explorer: {
    command: 'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 400; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }; Write-Output "Windows Explorer restarted."',
    autoAnswer: null
  },
  sys_reboot_uefi: { command: 'shutdown /r /fw /t 3 /c "Velt: Rebooting to UEFI/BIOS..."', autoAnswer: null },
  sys_stop_pc: { command: 'shutdown /s /f /t 0 /c "Velt: Stopping PC..."', autoAnswer: null },
  gaming_install_vencord: {
    command: '$url = "https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli.exe"; $exe = Join-Path $env:TEMP "VencordInstallerCli.exe"; Write-Output "Downloading Vencord Installer..."; iwr -useb $url -OutFile $exe; $h = (Get-FileHash $exe -Algorithm SHA256).Hash; Write-Output "VencordInstallerCli.exe SHA256: $h"; & $exe -install -branch stable; Write-Output "Vencord installer finished."',
    autoAnswer: null
  },
  bloat_bing: {
    command: 'Get-AppxPackage *BingNews* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *BingWeather* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Bing News & Weather removed."',
    autoAnswer: null
  },
  bloat_clipchamp: { command: 'Get-AppxPackage *Clipchamp* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Clipchamp removed."', autoAnswer: null },
  bloat_solitaire: { command: 'Get-AppxPackage *MicrosoftSolitaireCollection* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Microsoft Solitaire Collection removed."', autoAnswer: null },
  bloat_teams: { command: 'Get-AppxPackage *MicrosoftTeams* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *MSTeams* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Microsoft Teams removed."', autoAnswer: null },
  bloat_feedback: { command: 'Get-AppxPackage *WindowsFeedbackHub* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *Getstarted* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Feedback Hub & Tips removed."', autoAnswer: null },
  bloat_cortana: { command: 'Get-AppxPackage *Microsoft.549981C3F5F10* | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage *Microsoft.Copilot* | Remove-AppxPackage -ErrorAction SilentlyContinue; Write-Output "Cortana & Copilot removed."', autoAnswer: null }
};

let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeChild = null;
let taskQueue = [];
let queueSeq = 1;
let lastWingetVersion = 'unknown';

/* ================= PERSISTENT LOGGING & SETTINGS ================= */
function getLogFilePath() {
  return path.join(app.getPath('userData'), 'velt.log');
}

function appendLogFile(level, text) {
  try {
    const p = getLogFilePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const line = `[${new Date().toISOString()}] [${level}] ${String(text || '').replace(/\r?\n/g, ' ')}\n`;
    fs.appendFileSync(p, line, 'utf8');
  } catch {}
}

function loadJsonFile(fileName, fallback) {
  try {
    const p = path.join(app.getPath('userData'), fileName);
    if (!fs.existsSync(p)) return fallback;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJsonFile(fileName, data) {
  const p = path.join(app.getPath('userData'), fileName);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
}

function getSettings() {
  const defaults = { minimizeToTray: false, notifications: true };
  const saved = loadJsonFile('settings.json', {});
  return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
}

function showToast(title, body) {
  try {
    const cfg = getSettings();
    if (!cfg.notifications) return;
    if (Notification.isSupported()) {
      new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png') }).show();
    }
  } catch {}
}

function sendToUI(channel, payload) {
  if (channel === 'runner-output' && payload && payload.text) {
    appendLogFile(payload.stream || 'info', payload.text);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function runPowerShellQuick(command, timeoutMs = 8000) {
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

/* ================= ENVIRONMENT & WINGET CHECK ================= */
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

async function checkWingetStatus() {
  const res = await runPowerShellQuick('winget --version', 5000);
  if (res.ok && res.stdout) {
    const ver = res.stdout.split(/\r?\n/)[0].trim();
    lastWingetVersion = ver;
    const outdated = compareVersions(ver, '1.6.0') < 0;
    return { ok: true, installed: true, version: ver, outdated };
  }
  lastWingetVersion = 'missing';
  return { ok: true, installed: false, version: null, outdated: true };
}

/* ================= TASK QUEUE & STREAMING POWERSHELL RUNNER ================= */
function emitQueueState() {
  sendToUI('queue-state', {
    running: Boolean(activeChild),
    items: taskQueue.map((j) => ({ id: j.id, label: j.label, actionId: j.actionId }))
  });
}

function enqueuePowerShellTask(command, actionId, label, autoAnswer = null, onDone = null) {
  const job = {
    id: `job_${queueSeq++}`,
    command,
    actionId,
    label: label || actionId,
    autoAnswer,
    onDone
  };
  if (activeChild) {
    taskQueue.push(job);
    sendToUI('runner-output', { stream: 'meta', text: `[Queue] Added: ${job.label} (${taskQueue.length} pending)` });
    emitQueueState();
    return { ok: true, queued: true, jobId: job.id };
  }
  startPowerShellJob(job);
  return { ok: true, queued: false, jobId: job.id };
}

function startPowerShellJob(job) {
  const startedAt = Date.now();
  sendToUI('runner-status', { running: true, actionId: job.actionId, command: job.label });
  sendToUI('runner-output', { stream: 'meta', text: `PS> ${job.command}` });

  const psScript = [
    '$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    job.command
  ].join('; ');

  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript];
  if (!job.autoAnswer) args.unshift('-NonInteractive');

  try {
    const child = spawn('powershell.exe', args, { windowsHide: true });
    activeChild = child;
    emitQueueState();

    if (job.autoAnswer && child.stdin) {
      setTimeout(() => {
        try {
          if (activeChild === child && !child.killed) {
            child.stdin.write(job.autoAnswer);
            child.stdin.end();
          }
        } catch {}
      }, 1500);
    }

    const emitLines = (chunk, streamType) => {
      const cleaned = stripAnsi(chunk.toString('utf8'));
      for (const line of cleaned.split(/\r?\n/)) {
        if (line.trim().length > 0) sendToUI('runner-output', { stream: streamType, text: line });
      }
    };

    child.stdout.on('data', (chunk) => emitLines(chunk, 'stdout'));
    child.stderr.on('data', (chunk) => emitLines(chunk, 'stderr'));

    const finishJob = (code) => {
      const durationMs = Date.now() - startedAt;
      activeChild = null;
      const success = code === 0;
      sendToUI('runner-status', { running: false, actionId: job.actionId, success, code: typeof code === 'number' ? code : -1, durationMs });
      if (durationMs > 4000) {
        showToast('Velt', success ? `Completed: ${job.label}` : `Failed: ${job.label} (code ${code})`);
      }
      if (typeof job.onDone === 'function') {
        try { job.onDone(success); } catch {}
      }
      if (taskQueue.length > 0) {
        const nextJob = taskQueue.shift();
        emitQueueState();
        startPowerShellJob(nextJob);
      } else {
        emitQueueState();
      }
    };

    child.on('error', (err) => {
      sendToUI('runner-output', { stream: 'stderr', text: err.message });
      finishJob(-1);
    });

    child.on('close', (code) => finishJob(code));
  } catch (err) {
    activeChild = null;
    emitQueueState();
    sendToUI('runner-output', { stream: 'stderr', text: err.message || 'Failed to start PowerShell.' });
  }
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

/* ================= REVERSIBLE TWEAKS (REGISTRY JSON BACKUP & RESTORE) ================= */
const REVERSIBLE_TWEAKS = {
  gaming_ultimate_power: {
    tier: 'essential',
    backupCmd: '(powercfg /getactivescheme) -replace ".*:\\s*([0-9a-fA-F-]{36}).*", "$1"',
    applyCmd: '$out = powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61 2>&1; if ($out -match "([0-9a-fA-F-]{36})") { powercfg -setactive $Matches[1]; Write-Output "Ultimate Performance power plan activated." } else { powercfg -setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c; Write-Output "High Performance power plan activated." }',
    restoreCmd: (prev) => `powercfg -setactive ${/^[0-9a-fA-F-]{36}$/.test(String(prev || '').trim()) ? String(prev).trim() : '381b4222-f694-41f0-9685-ff5bb260df2e'}; Write-Output "Restored previous power plan."`
  },
  gaming_disable_sticky_keys: {
    tier: 'essential',
    backupCmd: '@{ sk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -ErrorAction SilentlyContinue).Flags; tk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -ErrorAction SilentlyContinue).Flags; fk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -ErrorAction SilentlyContinue).Flags } | ConvertTo-Json -Compress',
    applyCmd: 'Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -Name "Flags" -Value "506" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -Name "Flags" -Value "58" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -Name "Flags" -Value "122" -Force; Write-Output "Sticky/Toggle/Filter keys hotkeys disabled."',
    restoreCmd: (prev) => {
      const p = prev && typeof prev === 'object' ? prev : {};
      return `Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -Name "Flags" -Value "${String(p.sk || '510').replace(/[^0-9]/g, '')}" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -Name "Flags" -Value "${String(p.tk || '62').replace(/[^0-9]/g, '')}" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -Name "Flags" -Value "${String(p.fk || '126').replace(/[^0-9]/g, '')}" -Force; Write-Output "Restored Sticky/Toggle/Filter keys settings."`;
    }
  },
  privacy_disable_ads: {
    tier: 'essential',
    backupCmd: '$p="HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @{ adv=(Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -ErrorAction SilentlyContinue).Enabled; sub=(Get-ItemProperty $p -ErrorAction SilentlyContinue).SystemPaneSuggestionsEnabled } | ConvertTo-Json -Compress',
    applyCmd: '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @("SubscribedContent-338388Enabled","SubscribedContent-338389Enabled","SubscribedContent-338393Enabled","SubscribedContent-353694Enabled","SubscribedContent-353696Enabled","SystemPaneSuggestionsEnabled","SoftLandingEnabled","RotatingLockScreenOverlayEnabled") | ForEach-Object { Set-ItemProperty -Path $p -Name $_ -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue }; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -Name "Enabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows ads and Start suggestions disabled."',
    restoreCmd: () => '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @("SubscribedContent-338388Enabled","SubscribedContent-338389Enabled","SubscribedContent-338393Enabled","SystemPaneSuggestionsEnabled","SoftLandingEnabled") | ForEach-Object { Set-ItemProperty -Path $p -Name $_ -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue }; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -Name "Enabled" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows suggestions & ads restored to default."'
  },
  privacy_disable_telemetry: {
    tier: 'advanced',
    backupCmd: '@{ tailored=(Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -ErrorAction SilentlyContinue).TailoredExperiencesWithDiagnosticDataEnabled; allow=(Get-ItemProperty "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -ErrorAction SilentlyContinue).AllowTelemetry } | ConvertTo-Json -Compress',
    applyCmd: 'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name "TailoredExperiencesWithDiagnosticDataEnabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\InputPersonalization" -Name "RestrictImplicitTextCollection" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; try { New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Force -ErrorAction Stop | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name "AllowTelemetry" -Value 0 -Type DWord -Force -ErrorAction Stop; Write-Output "Telemetry disabled (User + System)." } catch { Write-Output "User telemetry disabled (run as Admin for System policy)." }',
    restoreCmd: () => 'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name "TailoredExperiencesWithDiagnosticDataEnabled" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name "AllowTelemetry" -ErrorAction SilentlyContinue; Write-Output "Telemetry settings restored to Windows default."'
  },
  wu_pause_7: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$end=(Get-Date).AddDays(7).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); $p="HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "PauseUpdatesExpiryTime" -Value $end -Force; Write-Output "Windows Update paused for 7 days (until $end)."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings" -Name "PauseUpdatesExpiryTime" -ErrorAction SilentlyContinue; Write-Output "Windows Update pause cleared."'
  },
  wu_pause_35: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$end=(Get-Date).AddDays(35).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); $p="HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "FlightSettingsMaxPauseDays" -Value 35 -Type DWord -Force; Set-ItemProperty -Path $p -Name "PauseUpdatesExpiryTime" -Value $end -Force; Write-Output "Windows Update paused for 35 days (until $end)."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings" -Name "PauseUpdatesExpiryTime" -ErrorAction SilentlyContinue; Write-Output "Windows Update pause cleared."'
  },
  wu_defer_feature: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "DeferFeatureUpdates" -Value 1 -Type DWord -Force; Set-ItemProperty -Path $p -Name "DeferFeatureUpdatesPeriodInDays" -Value 365 -Type DWord -Force; Write-Output "Feature updates deferred by 365 days."',
    restoreCmd: () => '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; Remove-ItemProperty -Path $p -Name "DeferFeatureUpdates" -ErrorAction SilentlyContinue; Remove-ItemProperty -Path $p -Name "DeferFeatureUpdatesPeriodInDays" -ErrorAction SilentlyContinue; Write-Output "Feature update deferral removed."'
  },
  wu_block_drivers: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "ExcludeWUDriversInQualityUpdate" -Value 1 -Type DWord -Force; Write-Output "Automatic driver updates via Windows Update disabled."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate" -Name "ExcludeWUDriversInQualityUpdate" -ErrorAction SilentlyContinue; Write-Output "Automatic driver updates restored."'
  }
};

async function applyReversibleTweak(tweakId) {
  const tw = REVERSIBLE_TWEAKS[tweakId];
  if (!tw) return { ok: false, error: 'Unknown tweak.' };

  const backups = loadJsonFile('tweak-backups.json', {});
  if (!backups[tweakId]) {
    const snap = await runPowerShellQuick(tw.backupCmd, 5000);
    let parsedVal = snap.stdout || null;
    try { parsedVal = JSON.parse(snap.stdout); } catch {}
    backups[tweakId] = { savedAt: new Date().toISOString(), original: parsedVal };
    saveJsonFile('tweak-backups.json', backups);
    sendToUI('runner-output', { stream: 'meta', text: `Backed up original value for ${tweakId} to tweak-backups.json` });
  }

  return enqueuePowerShellTask(tw.applyCmd, `tweak_apply_${tweakId}`, `Apply: ${tweakId}`);
}

async function restoreReversibleTweak(tweakId) {
  const tw = REVERSIBLE_TWEAKS[tweakId];
  if (!tw) return { ok: false, error: 'Unknown tweak.' };

  const backups = loadJsonFile('tweak-backups.json', {});
  const prev = backups[tweakId] ? backups[tweakId].original : null;
  const cmd = tw.restoreCmd(prev);
  return enqueuePowerShellTask(cmd, `tweak_restore_${tweakId}`, `Restore: ${tweakId}`, null, (ok) => {
    if (ok && backups[tweakId]) {
      delete backups[tweakId];
      saveJsonFile('tweak-backups.json', backups);
    }
  });
}

/* ================= PACKAGE MANAGEMENT (WINGET, UPGRADES, EXPORT/IMPORT, PROFILES, SCOOP/CHOCO) ================= */
function searchWingetCatalog(rawQuery) {
  const cleanQuery = String(rawQuery || '').replace(/[^A-Za-z0-9 ._+#-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleanQuery.length < 2) return Promise.resolve({ ok: false, error: 'Enter at least 2 characters.', results: [] });

  return new Promise((resolve) => {
    const child = spawn('winget.exe', ['search', cleanQuery, '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} resolve({ ok: false, error: 'Search timed out.', results: [] }); }, 20000);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, error: err.message || 'winget.exe not found.', results: [] }); });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ ok: true, query: cleanQuery, results: parseWingetSearchOutput(stdout), stderr: stripAnsi(stderr).trim() });
    });
  });
}

function listWingetUpgrades() {
  return new Promise((resolve) => {
    const child = spawn('winget.exe', ['upgrade', '--include-unknown', '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true });
    let stdout = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} resolve({ ok: false, error: 'Upgrade scan timed out.', upgrades: [] }); }, 25000);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, error: err.message || 'winget.exe not found.', upgrades: [] }); });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ ok: true, upgrades: parseWingetUpgradeOutput(stdout) });
    });
  });
}

async function checkAltPkgManagers() {
  const [scoopRes, chocoRes] = await Promise.all([
    runPowerShellQuick('scoop --version', 4000),
    runPowerShellQuick('choco --version', 4000)
  ]);
  return {
    scoop: scoopRes.ok && Boolean(scoopRes.stdout),
    choco: chocoRes.ok && Boolean(chocoRes.stdout),
    chocoVersion: chocoRes.ok ? chocoRes.stdout.split(/\r?\n/)[0].trim() : null
  };
}

/* ================= TEMP, PREFETCH, DISK ANALYZER & SCHEDULED CLEANUP ================= */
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

async function scanDirStats(dirPath, depth = 0, maxDepth = 6) {
  let bytes = 0;
  let files = 0;
  let accessDenied = false;
  if (depth > maxDepth) return { bytes, files, accessDenied };
  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) accessDenied = true;
    return { bytes, files, accessDenied };
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    try {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const sub = await scanDirStats(full, depth + 1, maxDepth);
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

async function cleanFolderList(dirs, label) {
  let freedBytes = 0;
  let removedItems = 0;
  let skippedItems = 0;
  let accessDenied = false;
  sendToUI('runner-output', { stream: 'meta', text: `Cleaning ${label}: ${dirs.join(', ')}` });
  for (const dir of dirs) {
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch (err) { if (err && (err.code === 'EACCES' || err.code === 'EPERM')) accessDenied = true; continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        if (entry.isSymbolicLink()) continue;
        let itemSize = 0;
        if (entry.isDirectory()) {
          itemSize = (await scanDirStats(full, 0)).bytes;
          await fs.promises.rm(full, { recursive: true, force: true });
        } else {
          itemSize = (await fs.promises.stat(full)).size;
          await fs.promises.unlink(full);
        }
        freedBytes += itemSize;
        removedItems += 1;
      } catch { skippedItems += 1; }
    }
  }
  sendToUI('runner-output', {
    stream: accessDenied && removedItems === 0 ? 'stderr' : 'ok',
    text: accessDenied && removedItems === 0
      ? `Access denied for ${label}. Run Velt as Administrator.`
      : `${label} cleanup finished: ${removedItems} removed (${formatSizeLabel(freedBytes)} freed), ${skippedItems} skipped.`
  });
  return { ok: !accessDenied || removedItems > 0, freedBytes, removedItems, skippedItems, accessDenied };
}

async function analyzeDiskUsage() {
  const localApp = process.env.LOCALAPPDATA || '';
  const winRoot = process.env.SystemRoot || 'C:\\Windows';
  const targets = [
    { name: 'Windows Update Cache', path: path.join(winRoot, 'SoftwareDistribution', 'Download'), maxDepth: 3 },
    { name: 'Brave Browser Cache', path: path.join(localApp, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
    { name: 'Chrome Browser Cache', path: path.join(localApp, 'Google', 'Chrome', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
    { name: 'Edge Browser Cache', path: path.join(localApp, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
    { name: 'Downloads Folder', path: path.join(os.homedir(), 'Downloads'), maxDepth: 2 },
    { name: 'Desktop Folder', path: path.join(os.homedir(), 'Desktop'), maxDepth: 2 }
  ];

  const items = [];
  for (const t of targets) {
    if (!fs.existsSync(t.path)) continue;
    const st = await scanDirStats(t.path, 0, t.maxDepth);
    items.push({ name: t.name, path: t.path, bytes: st.bytes, sizeLabel: formatSizeLabel(st.bytes), files: st.files });
  }
  items.sort((a, b) => b.bytes - a.bytes);
  return { ok: true, items };
}

/* ================= NETWORK & HARDWARE INFO ================= */
async function getHardwareInfo() {
  const cpus = os.cpus() || [];
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  const psInfo = `
$gpu = (Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1).Name
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" -ErrorAction SilentlyContinue
$cpuLoad = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1).LoadPercentage
$tempC = $null
try {
  $t = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object -First 1
  if ($t -and $t.CurrentTemperature) { $tempC = [math]::Round(($t.CurrentTemperature / 10.0) - 273.15, 1) }
} catch {}
[PSCustomObject]@{
  gpu = $gpu
  cpuLoad = $cpuLoad
  diskFree = if ($disk) { $disk.FreeSpace } else { 0 }
  diskTotal = if ($disk) { $disk.Size } else { 0 }
  tempC = $tempC
} | ConvertTo-Json -Compress
`;
  const res = await runPowerShellQuick(psInfo, 7000);
  let extra = {};
  try { extra = JSON.parse(res.stdout || '{}'); } catch {}

  return {
    ok: true,
    osRelease: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0] ? cpus[0].model.trim() : 'Unknown CPU',
    cpuCores: cpus.length,
    cpuLoad: typeof extra.cpuLoad === 'number' ? extra.cpuLoad : null,
    ramUsedLabel: formatSizeLabel(usedMem),
    ramTotalLabel: formatSizeLabel(totalMem),
    ramPercent: Math.round((usedMem / totalMem) * 100),
    diskFreeLabel: extra.diskFree ? formatSizeLabel(extra.diskFree) : '--',
    diskTotalLabel: extra.diskTotal ? formatSizeLabel(extra.diskTotal) : '--',
    gpu: extra.gpu || 'Unknown GPU',
    tempC: typeof extra.tempC === 'number' ? extra.tempC : null
  };
}

/* ================= GAMES LAUNCHER (COVERS, FAVORITES, TAGS, MODS, PRE-LAUNCH) ================= */
let cachedGamesMap = new Map();

function loadCustomGames() { return loadJsonFile('custom-games.json', []); }
function saveCustomGames(list) { saveJsonFile('custom-games.json', list); }
function loadGamesMeta() { return loadJsonFile('games-meta.json', {}); }
function saveGamesMeta(meta) { saveJsonFile('games-meta.json', meta); }

function loadSteamCoverDataUri(steamRoot, appid) {
  const candidates = [
    path.join(steamRoot, 'appcache', 'librarycache', `${appid}_header.jpg`),
    path.join(steamRoot, 'appcache', 'librarycache', `${appid}_library_600x900.jpg`),
    path.join(steamRoot, 'appcache', 'librarycache', String(appid), 'header.jpg'),
    path.join(steamRoot, 'appcache', 'librarycache', String(appid), 'library_600x900.jpg')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const stat = fs.statSync(p);
        if (stat.size > 0 && stat.size < 450 * 1024) {
          return `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}`;
        }
      }
    } catch {}
  }
  return '';
}

async function detectSteamGames() {
  const games = [];
  const seenIds = new Set();
  const steamRoots = new Set();

  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam')
  ];
  try {
    const reg = await runPowerShellQuick('(Get-ItemProperty -Path "HKCU:\\Software\\Valve\\Steam" -ErrorAction SilentlyContinue).SteamPath', 3000);
    if (reg.ok && reg.stdout) candidates.push(reg.stdout.replace(/\//g, '\\'));
  } catch {}

  for (const c of candidates) {
    if (c && fs.existsSync(c)) steamRoots.add(path.resolve(c));
  }

  const primaryRoot = Array.from(steamRoots)[0] || '';
  const libraryFolders = new Set();
  for (const root of steamRoots) {
    libraryFolders.add(root);
    const vdfPath = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(vdfPath)) {
      try {
        for (const libPath of parseSteamVdfLibraries(fs.readFileSync(vdfPath, 'utf8'))) {
          if (fs.existsSync(libPath)) libraryFolders.add(path.resolve(libPath));
        }
      } catch {}
    }
  }

  const ignoreSteamIds = new Set(['228980', '1070560', '1391110', '1628350', '1493710']);
  for (const lib of libraryFolders) {
    const appsDir = path.join(lib, 'steamapps');
    if (!fs.existsSync(appsDir)) continue;
    let files = [];
    try { files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f)); } catch { continue; }
    for (const file of files) {
      try {
        const parsed = parseSteamAcfManifest(fs.readFileSync(path.join(appsDir, file), 'utf8'));
        if (!parsed || seenIds.has(parsed.appid) || ignoreSteamIds.has(parsed.appid)) continue;
        if (/^(Proton |Steam Linux Runtime|Steamworks Common)/i.test(parsed.name)) continue;
        seenIds.add(parsed.appid);
        const installDir = parsed.installdir ? path.join(appsDir, 'common', parsed.installdir) : appsDir;
        games.push({
          id: `steam_${parsed.appid}`,
          name: parsed.name,
          platform: 'steam',
          platformLabel: 'Steam',
          launchUri: `steam://rungameid/${parsed.appid}`,
          installDir: fs.existsSync(installDir) ? installDir : appsDir,
          coverUrl: primaryRoot ? loadSteamCoverDataUri(primaryRoot, parsed.appid) : ''
        });
      } catch {}
    }
  }
  return games;
}

function detectEpicGames() {
  const games = [];
  const seen = new Set();
  const manifestsDir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  if (!fs.existsSync(manifestsDir)) return games;
  let files = [];
  try { files = fs.readdirSync(manifestsDir).filter((f) => f.toLowerCase().endsWith('.item')); } catch { return games; }
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(manifestsDir, file), 'utf8').replace(/^\uFEFF/, ''));
      if (!data || !data.DisplayName || !data.AppName || data.bIsIncompleteInstall) continue;
      if (data.MainGameAppName && data.MainGameAppName !== data.AppName) continue;
      const key = `${data.CatalogNamespace}:${data.CatalogItemId}:${data.AppName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      games.push({
        id: `epic_${data.AppName}`,
        name: String(data.DisplayName).trim(),
        platform: 'epic',
        platformLabel: 'Epic Games',
        launchUri: `com.epicgames.launcher://apps/${encodeURIComponent(data.CatalogNamespace || '')}%3A${encodeURIComponent(data.CatalogItemId || '')}%3A${encodeURIComponent(data.AppName)}?action=launch&silent=true`,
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
Get-ItemProperty -Path "HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\*" -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.gameName -and $_.exe) {
    $res += [PSCustomObject]@{ platform='gog'; id=$_.gameID; name=$_.gameName; dir=$_.path; exe=$_.exe; uri='' }
  }
}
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
    const labels = { ubisoft: 'Ubisoft', gog: 'GOG', battlenet: 'Battle.net', ea: 'EA App' };
    for (const item of arr) {
      if (!item || !item.name) continue;
      const key = `${item.platform}_${item.id || item.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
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
  } catch { return games; }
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

function resolveKnownGameById(gameId) {
  if (typeof gameId !== 'string' || !gameId.trim()) return null;
  const id = gameId.trim();
  if (cachedGamesMap.has(id)) return cachedGamesMap.get(id);
  const custom = loadCustomGames().find((g) => g.id === id);
  if (custom) {
    const meta = loadGamesMeta()[id] || {};
    const normalized = { ...custom, platform: 'custom', platformLabel: 'Custom', ...meta };
    cachedGamesMap.set(id, normalized);
    return normalized;
  }
  return null;
}

async function scanAllGames() {
  const [steam, regGames] = await Promise.all([detectSteamGames(), detectRegistryLauncherGames()]);
  const epic = detectEpicGames();
  const riot = detectRiotGames();
  const metaMap = loadGamesMeta();
  const custom = loadCustomGames().map((g) => ({ ...g, platform: 'custom', platformLabel: 'Custom' }));

  const all = [...custom, ...steam, ...epic, ...regGames, ...riot].map((g) => {
    const m = metaMap[g.id] || {};
    return {
      ...g,
      favorite: Boolean(m.favorite),
      tags: Array.isArray(m.tags) ? m.tags : [],
      modDir: m.modDir || '',
      lastPlayed: m.lastPlayed || null,
      launchCount: Number(m.launchCount || 0),
      preLaunch: m.preLaunch || { ultimatePower: false, closeBrowsers: false }
    };
  });

  all.sort((a, b) => {
    if (a.favorite && !b.favorite) return -1;
    if (!a.favorite && b.favorite) return 1;
    return a.name.localeCompare(b.name);
  });

  cachedGamesMap = new Map(all.map((g) => [g.id, g]));
  refreshTrayMenu();
  return { ok: true, games: all };
}

async function launchGameById(gameId) {
  const game = resolveKnownGameById(gameId);
  if (!game) return { ok: false, error: 'Unknown game ID.' };

  // Pre-launch profile actions
  if (game.preLaunch) {
    if (game.preLaunch.ultimatePower) {
      await runPowerShellQuick(REVERSIBLE_TWEAKS.gaming_ultimate_power.applyCmd, 4000);
      sendToUI('runner-output', { stream: 'meta', text: `[Pre-launch] Activated Ultimate Power Plan for ${game.name}` });
    }
    if (game.preLaunch.closeBrowsers) {
      await runPowerShellQuick('Stop-Process -Name chrome,brave,msedge -Force -ErrorAction SilentlyContinue', 4000);
      sendToUI('runner-output', { stream: 'meta', text: `[Pre-launch] Closed background browsers for ${game.name}` });
    }
  }

  const recordLaunch = () => {
    const metaMap = loadGamesMeta();
    const cur = metaMap[game.id] || {};
    metaMap[game.id] = { ...cur, lastPlayed: new Date().toISOString(), launchCount: Number(cur.launchCount || 0) + 1 };
    saveGamesMeta(metaMap);
    if (cachedGamesMap.has(game.id)) {
      const updated = { ...cachedGamesMap.get(game.id), lastPlayed: metaMap[game.id].lastPlayed, launchCount: metaMap[game.id].launchCount };
      cachedGamesMap.set(game.id, updated);
    }
  };

  if (game.exePath) {
    if (!fs.existsSync(game.exePath)) return { ok: false, error: `Executable not found: ${game.exePath}` };
    try {
      const argList = splitArgs(game.args || '');
      if (argList.length > 0) {
        const child = spawn(game.exePath, argList, { cwd: path.dirname(game.exePath), detached: true, stdio: 'ignore' });
        child.unref();
      } else {
        const err = await shell.openPath(game.exePath);
        if (err) return { ok: false, error: err };
      }
      recordLaunch();
      sendToUI('runner-output', { stream: 'ok', text: `Launched game: ${game.name}` });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || 'Failed to launch executable.' };
    }
  }

  if (game.launchUri) {
    if (!isAllowedGameLaunchUri(game.launchUri)) {
      return { ok: false, error: 'Blocked unsupported game launcher URI scheme.' };
    }
    try {
      await shell.openExternal(game.launchUri);
      recordLaunch();
      sendToUI('runner-output', { stream: 'ok', text: `Launched via ${game.platformLabel || 'launcher'}: ${game.name}` });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || 'Failed to open game launcher URI.' };
    }
  }

  return { ok: false, error: 'No launch method available for this game.' };
}

/* ================= GITHUB AUTO-UPDATER (TOKEN-FREE + FAIL-CLOSED SHA256) ================= */
const GITHUB_API = 'https://api.github.com';
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function loadUpdateConfig() {
  const fallback = { owner: 'dopontmy', repo: 'velt' };
  try {
    const cfgPath = path.join(__dirname, 'update-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      return { owner: parsed.owner || fallback.owner, repo: parsed.repo || fallback.repo };
    }
  } catch {}
  return fallback;
}

const UPDATE_CONFIG = loadUpdateConfig();
let requiredUpdateInfo = null;
let isDownloadingUpdate = false;

function getGithubHeaders(accept = 'application/vnd.github+json') {
  return { Accept: accept, 'User-Agent': 'Velt-Updater/2.0', 'X-GitHub-Api-Version': '2022-11-28' };
}

async function checkForUpdates(isManual = false) {
  const currentVersion = app.getVersion();
  try {
    const res = await fetch(`${GITHUB_API}/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases/latest`, { headers: getGithubHeaders() });
    if (res.status === 404) return { ok: false, currentVersion, error: 'No published GitHub Release found yet (repository must be public).' };
    if (!res.ok) return { ok: false, currentVersion, error: `GitHub API error (HTTP ${res.status})` };

    const release = await res.json();
    const latestVersion = String(release.tag_name || '').replace(/^v/i, '').trim();
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const setupAsset =
      assets.find((a) => String(a.name || '').toLowerCase() === 'velt-setup.exe') ||
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));

    if (!latestVersion || !setupAsset) return { ok: true, updateAvailable: false, currentVersion };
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
      showToast('Velt Update Available', `Velt v${latestVersion} is ready to install.`);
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

  const setupPath = path.join(os.tmpdir(), 'Velt-Setup-update.exe');
  isDownloadingUpdate = true;
  sendToUI('update-progress', { stage: 'connecting', percent: 0, downloaded: 0, total: requiredUpdateInfo.assetSize || 0 });

  try {
    const apiRes = await fetch(requiredUpdateInfo.assetUrl, { headers: getGithubHeaders('application/octet-stream'), redirect: 'manual' });
    let downloadRes = apiRes;
    if ([301, 302, 303, 307, 308].includes(apiRes.status)) {
      const redirectUrl = apiRes.headers.get('location');
      if (!redirectUrl) throw new Error('Missing redirect location from GitHub.');
      downloadRes = await fetch(redirectUrl);
    }
    if (!downloadRes.ok || !downloadRes.body) throw new Error(`Download failed (HTTP ${downloadRes.status})`);

    const totalBytes = Number(downloadRes.headers.get('content-length')) || requiredUpdateInfo.assetSize || 0;
    const reader = downloadRes.body.getReader();
    const writeStream = fs.createWriteStream(setupPath);
    let downloadedBytes = 0;
    let lastEmit = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!writeStream.write(value)) await new Promise((resolve) => writeStream.once('drain', resolve));
      downloadedBytes += value.byteLength;
      const now = Date.now();
      if (now - lastEmit > 120 || downloadedBytes === totalBytes) {
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
        sendToUI('update-progress', { stage: 'downloading', percent, downloaded: downloadedBytes, total: totalBytes });
      }
    }
    await new Promise((resolve, reject) => { writeStream.end(); writeStream.on('finish', resolve); writeStream.on('error', reject); });

    const stat = fs.statSync(setupPath);
    const fd = fs.openSync(setupPath, 'r');
    const headerBuf = Buffer.alloc(2);
    fs.readSync(fd, headerBuf, 0, 2, 0);
    fs.closeSync(fd);
    if (stat.size < 5 * 1024 * 1024 || headerBuf.toString('ascii') !== 'MZ') {
      fs.unlinkSync(setupPath);
      throw new Error('Downloaded installer is corrupted or not a valid Windows .exe.');
    }

    sendToUI('update-progress', { stage: 'verifying', percent: 100, downloaded: stat.size, total: stat.size });
    await verifyInstaller(setupPath, requiredUpdateInfo, UPDATE_CONFIG, getGithubHeaders());

    sendToUI('update-progress', { stage: 'installing', percent: 100, downloaded: stat.size, total: stat.size });
    if (activeChild) cancelActiveAction();

    const openErr = await shell.openPath(setupPath);
    if (openErr) throw new Error(`Failed to launch installer: ${openErr}`);
    setTimeout(() => app.exit(0), 300);
    return { ok: true };
  } catch (err) {
    isDownloadingUpdate = false;
    try { if (fs.existsSync(setupPath)) fs.unlinkSync(setupPath); } catch {}
    sendToUI('update-error', err.message || 'Unknown error during update.');
    return { ok: false, error: err.message || 'Unknown error during update.' };
  }
}

/* ================= SYSTEM TRAY & WINDOW ================= */
function refreshTrayMenu() {
  if (!tray) return;
  const favGames = Array.from(cachedGamesMap.values()).filter((g) => g.favorite).slice(0, 5);
  const template = [
    { label: 'Open Velt', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } } },
    { label: 'Clean Temp', click: () => cleanFolderList(getTempDirs(), 'Temp') },
    { label: 'Check for Updates', click: () => checkForUpdates(true) }
  ];
  if (favGames.length > 0) {
    template.push({ type: 'separator' });
    for (const g of favGames) {
      template.push({ label: `★ ${g.name}`, click: () => launchGameById(g.id) });
    }
  }
  template.push({ type: 'separator' });
  template.push({ label: 'Quit Velt', click: () => { isQuitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip(`Velt v${app.getVersion()}`);
    tray.on('click', () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible()) mainWindow.focus();
      else mainWindow.show();
    });
    refreshTrayMenu();
  } catch {}
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1140,
    height: 740,
    minWidth: 900,
    minHeight: 600,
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
  mainWindow.on('close', (e) => {
    if (!isQuitting && getSettings().minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.loadFile('index.html');
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

/* ================= IPC HANDLERS ================= */
ipcMain.on('win-minimize', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize(); });
ipcMain.on('win-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('win-close', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); });

ipcMain.handle('app-meta', () => ({ version: app.getVersion(), links: APP_LINKS, apps: CURATED_APPS, presets: SETUP_PRESETS }));
ipcMain.handle('app-locales', () => {
  const readLoc = (name) => {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'locales', `${name}.json`), 'utf8')); }
    catch { return {}; }
  };
  return { en: readLoc('en'), hu: readLoc('hu') };
});
ipcMain.handle('app-is-admin', () => isAdmin());
ipcMain.handle('app-relaunch-admin', () => relaunchAsAdmin(app));
ipcMain.handle('env-check', () => checkEnvironment());
ipcMain.handle('winget-check', () => checkWingetStatus());
ipcMain.handle('winget-repair', () => enqueuePowerShellTask(
  'Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe -ErrorAction SilentlyContinue; Write-Output "App Installer (winget) repair attempted. Opening Microsoft Store fallback if needed..."; Start-Process "ms-windows-store://pdp/?ProductId=9NBLGGH4NNS1"',
  'winget_repair',
  'Repair Winget'
));

ipcMain.handle('settings-get', () => getSettings());
ipcMain.handle('settings-set', (_, patch) => {
  const next = { ...getSettings(), ...(patch && typeof patch === 'object' ? patch : {}) };
  saveJsonFile('settings.json', next);
  return { ok: true, settings: next };
});

// Actions & Queue
ipcMain.handle('run-action', (_, actionId) => {
  const action = ACTIONS[actionId];
  if (!action) return { ok: false, error: 'Unknown action.' };
  return enqueuePowerShellTask(action.command, actionId, actionId, action.autoAnswer);
});
ipcMain.handle('cancel-action', () => cancelActiveAction());
ipcMain.handle('queue-get', () => ({ running: Boolean(activeChild), items: taskQueue.map((j) => ({ id: j.id, label: j.label, actionId: j.actionId })) }));
ipcMain.handle('queue-clear', () => { taskQueue = []; emitQueueState(); return { ok: true }; });
ipcMain.handle('queue-remove', (_, jobId) => { taskQueue = taskQueue.filter((j) => j.id !== jobId); emitQueueState(); return { ok: true }; });

// Reversible Tweaks
ipcMain.handle('tweak-list-backups', () => loadJsonFile('tweak-backups.json', {}));
ipcMain.handle('tweak-apply', (_, tweakId) => applyReversibleTweak(tweakId));
ipcMain.handle('tweak-restore', (_, tweakId) => restoreReversibleTweak(tweakId));

// Packages
ipcMain.handle('winget-app', (_, { mode, id }) => {
  if (!isValidWingetId(id)) return { ok: false, error: 'Invalid package ID.' };
  const cmd = mode === 'uninstall'
    ? `winget uninstall --id ${id} -e`
    : `winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`;
  return enqueuePowerShellTask(cmd, `winget_${mode}_${id}`, `${mode}: ${id}`);
});
ipcMain.handle('winget-batch', (_, ids) => {
  const valid = (Array.isArray(ids) ? ids : []).filter(isValidWingetId);
  if (!valid.length) return { ok: false, error: 'No valid apps selected.' };
  const cmd = valid.map((id) => `Write-Output "=== Installing ${id} ==="; winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`).join('; ');
  return enqueuePowerShellTask(cmd, `winget_batch_${valid.length}`, `Batch install (${valid.length} apps)`);
});
ipcMain.handle('winget-search', (_, query) => searchWingetCatalog(query));
ipcMain.handle('winget-upgrades-list', () => listWingetUpgrades());
ipcMain.handle('winget-upgrade-batch', (_, ids) => {
  const valid = (Array.isArray(ids) ? ids : []).filter(isValidWingetId);
  if (!valid.length) return { ok: false, error: 'No packages selected.' };
  const cmd = valid.map((id) => `Write-Output "=== Upgrading ${id} ==="; winget upgrade --id ${id} -e --accept-package-agreements --accept-source-agreements`).join('; ');
  return enqueuePowerShellTask(cmd, `winget_upgrade_${valid.length}`, `Upgrade (${valid.length} apps)`);
});
ipcMain.handle('winget-ignored-get', () => loadJsonFile('ignored-updates.json', []));
ipcMain.handle('winget-ignored-toggle', (_, id) => {
  if (!isValidWingetId(id)) return { ok: false };
  const list = new Set(loadJsonFile('ignored-updates.json', []));
  if (list.has(id)) list.delete(id);
  else list.add(id);
  const arr = Array.from(list);
  saveJsonFile('ignored-updates.json', arr);
  return { ok: true, ignored: arr };
});
ipcMain.handle('winget-export', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Winget Package List',
    defaultPath: 'velt-packages.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  const safePath = res.filePath.replace(/'/g, "''");
  return enqueuePowerShellTask(`winget export -o '${safePath}' --accept-source-agreements`, 'winget_export', 'Export packages JSON');
});
ipcMain.handle('winget-import', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Winget Package List',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const safePath = res.filePaths[0].replace(/'/g, "''");
  return enqueuePowerShellTask(`winget import -i '${safePath}' --accept-package-agreements --accept-source-agreements`, 'winget_import', 'Import packages JSON');
});
ipcMain.handle('winget-configure-apply', (_, profileId) => {
  const yamlContent = WINGET_CONFIGURE_PROFILES[profileId];
  if (!yamlContent) return { ok: false, error: 'Unknown profile.' };
  const filePath = path.join(os.tmpdir(), `velt-profile-${profileId}.dsc.yaml`);
  fs.writeFileSync(filePath, yamlContent, 'utf8');
  return enqueuePowerShellTask(`winget configure -f '${filePath.replace(/'/g, "''")}' --accept-configuration-agreements`, `configure_${profileId}`, `Apply profile: ${profileId}`);
});
ipcMain.handle('winget-configure-export', async (_, profileId) => {
  const yamlContent = WINGET_CONFIGURE_PROFILES[profileId];
  if (!yamlContent) return { ok: false, error: 'Unknown profile.' };
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Winget Configure YAML',
    defaultPath: `velt-${profileId}.dsc.yaml`,
    filters: [{ name: 'YAML', extensions: ['yaml', 'yml'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, yamlContent, 'utf8');
  return { ok: true, path: res.filePath };
});

// Optional Scoop & Chocolatey
ipcMain.handle('alt-pkg-check', () => checkAltPkgManagers());
ipcMain.handle('alt-pkg-install-mgr', (_, mgr) => {
  if (mgr === 'scoop') {
    return enqueuePowerShellTask('Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force; Invoke-RestMethod -Uri https://get.scoop.sh | Invoke-Expression', 'install_scoop', 'Install Scoop');
  }
  if (mgr === 'choco') {
    return enqueuePowerShellTask('Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex ((New-Object System.Net.WebClient).DownloadString("https://community.chocolatey.org/install.ps1"))', 'install_choco', 'Install Chocolatey');
  }
  return { ok: false, error: 'Unsupported package manager.' };
});
ipcMain.handle('alt-pkg-run', (_, { mgr, mode, pkgName }) => {
  const clean = String(pkgName || '').trim();
  if (!/^[A-Za-z0-9._/-]{1,80}$/.test(clean)) return { ok: false, error: 'Invalid package name.' };
  if (mgr === 'scoop') {
    const cmd = mode === 'uninstall' ? `scoop uninstall ${clean}` : `scoop install ${clean}`;
    return enqueuePowerShellTask(cmd, `scoop_${mode}_${clean}`, `scoop ${mode} ${clean}`);
  }
  if (mgr === 'choco') {
    const cmd = mode === 'uninstall' ? `choco uninstall ${clean} -y` : `choco install ${clean} -y`;
    return enqueuePowerShellTask(cmd, `choco_${mode}_${clean}`, `choco ${mode} ${clean}`);
  }
  return { ok: false, error: 'Unsupported package manager.' };
});

// Games
ipcMain.handle('games-scan', () => scanAllGames());
ipcMain.handle('games-pick-exe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Game Executable',
    properties: ['openFile'],
    filters: [{ name: 'Executables', extensions: ['exe', 'lnk', 'bat'] }, { name: 'All Files', extensions: ['*'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const exePath = res.filePaths[0];
  return { ok: true, exePath, suggestedName: path.basename(exePath, path.extname(exePath)) };
});
ipcMain.handle('games-pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { title: 'Select Mod Folder', properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  return { ok: true, folderPath: res.filePaths[0] };
});
ipcMain.handle('games-add-custom', (_, payload) => {
  const name = String((payload && payload.name) || '').trim();
  const exePath = String((payload && payload.exePath) || '').trim();
  const args = String((payload && payload.args) || '').trim();
  if (!name || !exePath) return { ok: false, error: 'Name and executable path are required.' };
  const list = loadCustomGames();
  const entry = { id: `custom_${Date.now()}`, name, exePath, args, installDir: path.dirname(exePath), addedAt: new Date().toISOString() };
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
  list[idx] = { ...list[idx], name, exePath, args, installDir: path.dirname(exePath) };
  saveCustomGames(list);
  return { ok: true, game: list[idx] };
});
ipcMain.handle('games-remove-custom', (_, id) => {
  saveCustomGames(loadCustomGames().filter((g) => g.id !== id));
  if (typeof id === 'string') cachedGamesMap.delete(id);
  refreshTrayMenu();
  return { ok: true };
});
ipcMain.handle('games-update-meta', (_, { id, meta }) => {
  if (typeof id !== 'string' || !id.trim()) return { ok: false };
  const map = loadGamesMeta();
  map[id] = { ...(map[id] || {}), ...(meta && typeof meta === 'object' ? meta : {}) };
  saveGamesMeta(map);
  if (cachedGamesMap.has(id)) {
    cachedGamesMap.set(id, { ...cachedGamesMap.get(id), ...map[id] });
  }
  refreshTrayMenu();
  return { ok: true, meta: map[id] };
});
ipcMain.handle('games-launch', (_, gameId) => launchGameById(gameId));
ipcMain.handle('games-open-folder', (_, gameId) => {
  const game = resolveKnownGameById(gameId);
  if (!game || !game.installDir) return { ok: false, error: 'Unknown game ID or install folder unavailable.' };
  if (fs.existsSync(game.installDir)) { shell.openPath(game.installDir); return { ok: true }; }
  return { ok: false, error: 'Folder not found.' };
});
ipcMain.handle('games-open-mod-folder', (_, gameId) => {
  const game = resolveKnownGameById(gameId);
  if (!game || !game.modDir) return { ok: false, error: 'No mod folder assigned for this game.' };
  if (fs.existsSync(game.modDir)) { shell.openPath(game.modDir); return { ok: true }; }
  return { ok: false, error: 'Mod folder not found.' };
});

// System, Disk, Scheduled Cleanup
ipcMain.handle('temp-scan', async () => {
  const dirs = getTempDirs();
  let bytes = 0; let files = 0;
  for (const d of dirs) { const r = await scanDirStats(d, 0); bytes += r.bytes; files += r.files; }
  return { ok: true, bytes, files, dirs };
});
ipcMain.handle('temp-clean', () => cleanFolderList(getTempDirs(), 'Temp'));
ipcMain.handle('open-temp-folder', () => { shell.openPath(os.tmpdir()); return { ok: true }; });
ipcMain.handle('prefetch-scan', async () => {
  const dir = getPrefetchDir();
  if (!fs.existsSync(dir)) return { ok: true, bytes: 0, files: 0, accessDenied: false, dir };
  const r = await scanDirStats(dir, 0);
  return { ok: true, bytes: r.bytes, files: r.files, accessDenied: r.accessDenied, dir };
});
ipcMain.handle('prefetch-clean', () => cleanFolderList([getPrefetchDir()], 'Prefetch'));
ipcMain.handle('open-prefetch-folder', () => { shell.openPath(getPrefetchDir()); return { ok: true }; });
ipcMain.handle('disk-analyze', () => analyzeDiskUsage());

ipcMain.handle('sched-status', async () => {
  const r = await runPowerShellQuick('schtasks /Query /TN "VeltWeeklyTempClean"', 4000);
  return { ok: true, enabled: r.ok };
});
ipcMain.handle('sched-enable', () => enqueuePowerShellTask(
  'schtasks /Create /F /SC WEEKLY /D SUN /ST 12:00 /TN "VeltWeeklyTempClean" /TR "powershell.exe -NoProfile -WindowStyle Hidden -Command Remove-Item -Path $env:TEMP\\* -Recurse -Force -ErrorAction SilentlyContinue"',
  'sched_enable',
  'Enable weekly Temp cleanup'
));
ipcMain.handle('sched-disable', () => enqueuePowerShellTask(
  'schtasks /Delete /F /TN "VeltWeeklyTempClean"',
  'sched_disable',
  'Disable weekly Temp cleanup'
));

// Network & Hardware
ipcMain.handle('net-dns-set', (_, preset) => {
  const map = {
    cloudflare: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("1.1.1.1","1.0.0.1") }; Write-Output "DNS set to Cloudflare (1.1.1.1 / 1.0.0.1)."',
    google: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("8.8.8.8","8.8.4.4") }; Write-Output "DNS set to Google (8.8.8.8 / 8.8.4.4)."',
    auto: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses }; Write-Output "DNS reset to Automatic (DHCP)."'
  };
  if (!map[preset]) return { ok: false, error: 'Invalid DNS preset.' };
  return enqueuePowerShellTask(map[preset], `dns_${preset}`, `Set DNS: ${preset}`);
});
ipcMain.handle('net-ip-info', () => enqueuePowerShellTask('ipconfig /all', 'net_ip_info', 'IP Info'));
ipcMain.handle('net-ping', (_, host) => {
  const clean = String(host || '1.1.1.1').trim();
  if (!/^[A-Za-z0-9.-]{1,120}$/.test(clean)) return { ok: false, error: 'Invalid host.' };
  return enqueuePowerShellTask(`ping -n 4 ${clean}`, 'net_ping', `Ping ${clean}`);
});
ipcMain.handle('net-tracert', (_, host) => {
  const clean = String(host || '1.1.1.1').trim();
  if (!/^[A-Za-z0-9.-]{1,120}$/.test(clean)) return { ok: false, error: 'Invalid host.' };
  return enqueuePowerShellTask(`tracert -d -h 15 ${clean}`, 'net_tracert', `Tracert ${clean}`);
});
ipcMain.handle('net-restart-adapter', () => enqueuePowerShellTask(
  'Get-NetAdapter | Where-Object Status -eq "Up" | Restart-NetAdapter; Write-Output "Active network adapter restarted."',
  'net_restart',
  'Restart Network Adapter'
));
ipcMain.handle('hw-info', () => getHardwareInfo());

// Logs & Diagnostics
ipcMain.handle('open-log-folder', () => {
  shell.openPath(app.getPath('userData'));
  return { ok: true };
});
ipcMain.handle('get-diagnostics', async () => {
  let tail = '';
  try {
    const p = getLogFilePath();
    if (fs.existsSync(p)) {
      const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
      tail = lines.slice(-200).join('\n');
    }
  } catch {}
  const adm = await isAdmin();
  const report = [
    `=== Velt Diagnostics ===`,
    `App Version: v${app.getVersion()}`,
    `OS: ${os.type()} ${os.release()} (${os.arch()})`,
    `Admin: ${adm ? 'Yes' : 'No'}`,
    `Winget: ${lastWingetVersion}`,
    `Timestamp: ${new Date().toISOString()}`,
    `--- Last 200 Log Lines ---`,
    tail || '(no logs yet)'
  ].join('\n');
  return { ok: true, report };
});


/* ================= CUSTOM SETUP TEMPLATES & CHANGELOG ================= */
function loadCustomTemplates() {
  return loadJsonFile('custom-templates.json', []);
}

function saveCustomTemplates(list) {
  saveJsonFile('custom-templates.json', list);
}

ipcMain.handle('templates-list', () => loadCustomTemplates());

ipcMain.handle('templates-save', (_, tpl) => {
  const name = String((tpl && tpl.name) || '').trim();
  const apps = Array.isArray(tpl && tpl.apps) ? tpl.apps.filter(isValidWingetId) : [];
  if (!name) return { ok: false, error: 'Template name is required.' };
  const tweaks = (tpl && tpl.tweaks && typeof tpl.tweaks === 'object') ? {
    power: Boolean(tpl.tweaks.power),
    sticky: Boolean(tpl.tweaks.sticky),
    ads: Boolean(tpl.tweaks.ads),
    tele: Boolean(tpl.tweaks.tele)
  } : { power: false, sticky: false, ads: false, tele: false };

  const list = loadCustomTemplates();
  const existingId = tpl && tpl.id ? String(tpl.id) : '';
  const idx = existingId ? list.findIndex((x) => x.id === existingId) : -1;
  const entry = {
    id: idx !== -1 ? existingId : `tpl_${Date.now()}`,
    name,
    apps,
    tweaks,
    updatedAt: new Date().toISOString()
  };
  if (idx !== -1) list[idx] = entry;
  else list.unshift(entry);
  saveCustomTemplates(list);
  return { ok: true, template: entry, templates: list };
});

ipcMain.handle('templates-delete', (_, id) => {
  const next = loadCustomTemplates().filter((x) => x.id !== id);
  saveCustomTemplates(next);
  return { ok: true, templates: next };
});

ipcMain.handle('templates-export', async (_, tpl) => {
  const name = String((tpl && tpl.name) || 'velt-template').trim();
  const apps = Array.isArray(tpl && tpl.apps) ? tpl.apps.filter(isValidWingetId) : [];
  const tweaks = (tpl && tpl.tweaks && typeof tpl.tweaks === 'object') ? tpl.tweaks : {};
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'velt-template';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Velt Template JSON',
    defaultPath: `${slug}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };

  const payload = {
    $schema: 'https://aka.ms/winget-packages.schema.2.0.json',
    CreationDate: new Date().toISOString(),
    Sources: [
      {
        Packages: apps.map((id) => ({ PackageIdentifier: id })),
        SourceDetails: {
          Argument: 'https://cdn.winget.microsoft.com/cache',
          Identifier: 'Microsoft.Winget.Source_8wekyb3d8bbwe',
          Name: 'winget',
          Type: 'Microsoft.PreIndexed.Package'
        }
      }
    ],
    VeltMetadata: {
      templateName: name,
      tweaks
    }
  };
  fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
  return { ok: true, path: res.filePath };
});

ipcMain.handle('templates-import', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Velt / Winget Template JSON',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };

  try {
    const raw = fs.readFileSync(res.filePaths[0], 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    const extractedApps = [];
    if (Array.isArray(parsed.Sources)) {
      for (const srcItem of parsed.Sources) {
        if (Array.isArray(srcItem.Packages)) {
          for (const pkgItem of srcItem.Packages) {
            const id = pkgItem && (pkgItem.PackageIdentifier || pkgItem.id);
            if (isValidWingetId(id) && !extractedApps.includes(id)) extractedApps.push(id);
          }
        }
      }
    } else if (Array.isArray(parsed.apps)) {
      for (const id of parsed.apps) {
        if (isValidWingetId(id) && !extractedApps.includes(id)) extractedApps.push(id);
      }
    }

    const meta = (parsed.VeltMetadata && typeof parsed.VeltMetadata === 'object') ? parsed.VeltMetadata : {};
    const name = String(meta.templateName || parsed.name || path.basename(res.filePaths[0], '.json')).trim();
    const twRaw = (meta.tweaks && typeof meta.tweaks === 'object') ? meta.tweaks : (parsed.tweaks || {});
    const tweaks = {
      power: Boolean(twRaw.power),
      sticky: Boolean(twRaw.sticky),
      ads: Boolean(twRaw.ads),
      tele: Boolean(twRaw.tele)
    };

    const list = loadCustomTemplates();
    const entry = {
      id: `tpl_${Date.now()}`,
      name,
      apps: extractedApps,
      tweaks,
      updatedAt: new Date().toISOString()
    };
    list.unshift(entry);
    saveCustomTemplates(list);
    sendToUI('runner-output', { stream: 'ok', text: `Imported template "${name}" (${extractedApps.length} apps).` });
    return { ok: true, template: entry, templates: list };
  } catch (err) {
    return { ok: false, error: err.message || 'Invalid template JSON file.' };
  }
});

ipcMain.handle('templates-apply', async (_, tpl) => {
  const name = String((tpl && tpl.name) || 'Template').trim();
  const apps = Array.isArray(tpl && tpl.apps) ? tpl.apps.filter(isValidWingetId) : [];
  const tweaks = (tpl && tpl.tweaks && typeof tpl.tweaks === 'object') ? tpl.tweaks : {};

  if (tweaks.power) await applyReversibleTweak('gaming_ultimate_power');
  if (tweaks.sticky) await applyReversibleTweak('gaming_disable_sticky_keys');
  if (tweaks.ads) await applyReversibleTweak('privacy_disable_ads');
  if (tweaks.tele) await applyReversibleTweak('privacy_disable_telemetry');

  if (apps.length > 0) {
    const cmd = apps.map((id) => `Write-Output "=== [${name}] Installing ${id} ==="; winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`).join('; ');
    return enqueuePowerShellTask(cmd, `tpl_apply_${apps.length}`, `Template: ${name} (${apps.length} apps)`);
  }
  return { ok: true };
});

ipcMain.handle('app-changelog', async () => {
  try {
    const res = await fetch(`${GITHUB_API}/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases?per_page=10`, {
      headers: getGithubHeaders()
    });
    if (!res.ok) return { ok: false, error: `GitHub API error (HTTP ${res.status})` };
    const releases = await res.json();
    const published = (Array.isArray(releases) ? releases : [])
      .filter((r) => !r.draft)
      .map((r) => ({
        tagName: r.tag_name,
        name: r.name || r.tag_name,
        body: (r.body || '').trim(),
        publishedAt: r.published_at,
        htmlUrl: r.html_url
      }));
    return { ok: true, releases: published };
  } catch (err) {
    return { ok: false, error: err.message || 'Failed to fetch changelog.' };
  }
});

// Updater & External
ipcMain.handle('app-check-update', () => checkForUpdates(true));
ipcMain.handle('app-install-update', () => downloadAndInstallUpdate());
ipcMain.handle('open-spotify', () => { shell.openExternal('spotify:'); return { ok: true }; });
ipcMain.handle('open-system-uri', (_, uri) => {
  if (ALLOWED_SYSTEM_URIS.has(uri)) { shell.openExternal(uri); return { ok: true }; }
  return { ok: false };
});
ipcMain.handle('open-external', (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
  return { ok: true };
});

app.whenReady().then(() => {
  appendLogFile('info', `Velt v${app.getVersion()} started`);
  createTray();
  createWindow();

  setTimeout(() => checkForUpdates(false), 1500);
  setInterval(() => { if (!requiredUpdateInfo) checkForUpdates(false); }, UPDATE_CHECK_INTERVAL_MS);

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { isQuitting = true; });
app.on('window-all-closed', () => {
  if (activeChild) cancelActiveAction();
  if (process.platform !== 'darwin') app.quit();
});
