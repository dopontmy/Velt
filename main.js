const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

// Egyetlen példány zárolása (optimalizálás: ne nyíljon meg kétszer)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (process.platform === 'win32') {
  app.setAppUserModelId('hu.velt.app');
}

// Konfigurálható linkek (később ide kerülhet a saját domained is)
const APP_LINKS = {
  github: 'https://github.com/dopontmy',
  website: 'https://velt.hu',
  support: 'https://github.com/dopontmy',
  spicetifyDocs: 'https://spicetify.app/docs/getting-started',
  spotifyDownload: 'https://www.spotify.com/download/windows/'
};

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
  }
};

let mainWindow = null;
let activeChild = null;

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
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
  // Gyors helyi ellenőrzés + folyamat check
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

/* ================= NATÍV TEMP SCANNER & CLEANER (GYORS, POWERSHELL NÉLKÜL) ================= */
function getTempDirs() {
  const dirs = new Set();
  if (os.tmpdir()) dirs.add(path.resolve(os.tmpdir()));
  if (process.env.TEMP) dirs.add(path.resolve(process.env.TEMP));
  const winTemp = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
  if (fs.existsSync(winTemp)) dirs.add(path.resolve(winTemp));
  return Array.from(dirs).filter((d) => fs.existsSync(d));
}

async function scanDirStats(dirPath, depth = 0) {
  let bytes = 0;
  let files = 0;
  if (depth > 6) return { bytes, files };

  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch {
    return { bytes, files };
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
    } catch {
      // Zárolt vagy nem olvasható elem kihagyása
    }
  }
  return { bytes, files };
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

async function cleanTempFolders() {
  const dirs = getTempDirs();
  let freedBytes = 0;
  let removedItems = 0;
  let skippedItems = 0;

  sendToUI('runner-output', { stream: 'meta', text: `Cleaning temp folders: ${dirs.join(', ')}` });

  for (const dir of dirs) {
    let entries = [];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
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

  const mb = (freedBytes / (1024 * 1024)).toFixed(2);
  sendToUI('runner-output', {
    stream: 'ok',
    text: `Temp cleanup finished: ${removedItems} items removed (${mb} MB freed), ${skippedItems} in-use items skipped.`
  });

  return { ok: true, freedBytes, removedItems, skippedItems };
}

/* ================= STREAMING POWERSHELL RUNNER ================= */
function runStreamingAction(actionId) {
  if (activeChild) {
    return { ok: false, error: 'A task is already running.' };
  }
  const action = ACTIONS[actionId];
  if (!action) {
    return { ok: false, error: 'Unknown action.' };
  }

  const startedAt = Date.now();
  sendToUI('runner-status', { running: true, actionId, command: action.command });
  sendToUI('runner-output', { stream: 'meta', text: `PS> ${action.command}` });

  // PATH frissítése a felhasználói környezeti változókból, hogy friss Spicetify telepítés után rögtön lássa
  const psScript = [
    '$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    action.command
  ].join('; ');

  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript];
  if (!action.autoAnswer) {
    args.unshift('-NonInteractive');
  }

  try {
    const child = spawn('powershell.exe', args, { windowsHide: true });
    activeChild = child;

    if (action.autoAnswer && child.stdin) {
      setTimeout(() => {
        try {
          if (activeChild === child && !child.killed) {
            child.stdin.write(action.autoAnswer);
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
    width: 1000,
    height: 670,
    minWidth: 820,
    minHeight: 560,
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
  links: APP_LINKS
}));
ipcMain.handle('env-check', () => checkEnvironment());
ipcMain.handle('run-action', (_, actionId) => runStreamingAction(actionId));
ipcMain.handle('cancel-action', () => cancelActiveAction());
ipcMain.handle('temp-scan', () => scanTempFolders());
ipcMain.handle('temp-clean', () => cleanTempFolders());
ipcMain.handle('open-temp-folder', () => {
  shell.openPath(os.tmpdir());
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
