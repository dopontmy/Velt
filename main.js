const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

// Egyetlen példány zárolása
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (process.platform === 'win32') {
  app.setAppUserModelId('hu.velt.app');
}

// Konfigurálható linkek
const APP_LINKS = {
  github: 'https://github.com/dopontmy',
  website: 'https://velt.hu',
  support: 'https://github.com/dopontmy',
  spicetifyDocs: 'https://spicetify.app/docs/getting-started',
  spotifyDownload: 'https://www.spotify.com/download/windows/'
};

// Engedélyezett, válogatott App Library (winget ID-k)
const CURATED_APPS = [
  { id: 'Brave.Brave', name: 'Brave Browser', category: 'browser', descEn: 'Fast, privacy-focused Chromium browser', descHu: 'Gyors, reklámblokkolós böngésző' },
  { id: 'Mozilla.Firefox', name: 'Firefox', category: 'browser', descEn: 'Open-source web browser', descHu: 'Nyílt forráskódú böngésző' },
  { id: 'Discord.Discord', name: 'Discord', category: 'social', descEn: 'Voice, video, and community chat', descHu: 'Hang-, videó- és közösségi chat' },
  { id: 'Spotify.Spotify', name: 'Spotify', category: 'media', descEn: 'Classic desktop Spotify client (Spicetify ready)', descHu: 'Klasszikus asztali Spotify (Spicetify kompatibilis)' },
  { id: 'Valve.Steam', name: 'Steam', category: 'gaming', descEn: 'PC gaming platform and launcher', descHu: 'PC-s játékplatform és indító' },
  { id: 'OBSProject.OBSStudio', name: 'OBS Studio', category: 'media', descEn: 'Streaming and screen recording', descHu: 'Streamelés és képernyőfelvétel' },
  { id: 'VideoLAN.VLC', name: 'VLC Media Player', category: 'media', descEn: 'Lightweight video & audio player', descHu: 'Mindent lejátszó médialejátszó' },
  { id: '7zip.7zip', name: '7-Zip', category: 'utility', descEn: 'Fast file archiver (ZIP, 7z, RAR)', descHu: 'Gyors tömörítő (ZIP, 7z, RAR)' },
  { id: 'voidtools.Everything', name: 'Everything', category: 'utility', descEn: 'Instant Windows file search', descHu: 'Azonnali Windows fájlkereső' },
  { id: 'Microsoft.PowerToys', name: 'PowerToys', category: 'utility', descEn: 'Official Microsoft power-user tools', descHu: 'Hivatalos Microsoft kiegészítő eszközök' },
  { id: 'Notepad++.Notepad++', name: 'Notepad++', category: 'dev', descEn: 'Fast code and text editor', descHu: 'Gyors kód- és szövegszerkesztő' },
  { id: 'Microsoft.VisualStudioCode', name: 'VS Code', category: 'dev', descEn: 'Modern code editor by Microsoft', descHu: 'Modern kódszerkesztő' }
];

const ALLOWED_WINGET_IDS = new Set(CURATED_APPS.map((a) => a.id));

// Moduláris PowerShell parancsok
const ACTIONS = {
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
  sys_reboot_uefi: {
    command: 'shutdown /r /fw /t 3 /c "Velt: Rebooting to UEFI/BIOS..."',
    autoAnswer: null
  },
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

function runWingetApp(mode, wingetId) {
  if (!ALLOWED_WINGET_IDS.has(wingetId)) {
    return { ok: false, error: 'App ID is not in the curated list.' };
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 690,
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
  apps: CURATED_APPS
}));
ipcMain.handle('env-check', () => checkEnvironment());
ipcMain.handle('run-action', (_, actionId) => runStreamingAction(actionId));
ipcMain.handle('winget-app', (_, { mode, id }) => runWingetApp(mode, id));
ipcMain.handle('cancel-action', () => cancelActiveAction());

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
ipcMain.handle('open-external', (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
  return { ok: true };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (activeChild) cancelActiveAction();
  if (process.platform !== 'darwin') app.quit();
});
