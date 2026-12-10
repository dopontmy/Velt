const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

if (process.platform === 'win32') {
  app.setAppUserModelId('hu.domy.spotipulse');
}

// Moduláris parancs-térkép (később ide és új modulokba könnyen vehetsz fel új műveleteket)
const ACTIONS = {
  spicetify_update: {
    title: 'Spicetify Update',
    command: 'spicetify.exe update'
  },
  spicetify_backup_apply: {
    title: 'Spicetify Backup & Apply',
    command: 'spicetify.exe backup apply'
  },
  spicetify_upgrade: {
    title: 'Spicetify CLI Upgrade',
    command: 'spicetify.exe upgrade'
  },
  spicetify_restore: {
    title: 'Spotify Gyári Visszaállítás',
    command: 'spicetify.exe restore'
  }
};

let mainWindow = null;
let activeChild = null;
let activeActionId = null;

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
}

function sendToUI(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function runPowerShellQuick(command, timeoutMs = 6000) {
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
      resolve({ ok: false, stdout: out.trim(), stderr: 'Időtúllépés' });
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
  const [spicetifyRes, spotifyProcRes] = await Promise.all([
    runPowerShellQuick('spicetify.exe --version'),
    runPowerShellQuick('(Get-Process -Name Spotify -ErrorAction SilentlyContinue | Measure-Object).Count')
  ]);

  const spicetifyInstalled = spicetifyRes.ok && Boolean(spicetifyRes.stdout);
  const spicetifyVersion = spicetifyInstalled ? spicetifyRes.stdout.split(/\r?\n/)[0].trim() : null;
  const spotifyRunning = spotifyProcRes.ok && parseInt(spotifyProcRes.stdout, 10) > 0;

  return {
    spicetifyInstalled,
    spicetifyVersion,
    spotifyRunning
  };
}

function runStreamingAction(actionId) {
  if (activeChild) {
    return { ok: false, error: 'Már fut egy művelet! Várd meg a végét vagy állítsd le.' };
  }
  const action = ACTIONS[actionId];
  if (!action) {
    return { ok: false, error: 'Ismeretlen művelet.' };
  }

  activeActionId = actionId;
  const startedAt = Date.now();

  sendToUI('runner-status', {
    running: true,
    actionId,
    title: action.title,
    command: action.command
  });

  sendToUI('runner-output', {
    stream: 'meta',
    text: `PS> ${action.command}`
  });

  // UTF-8 kimenet kikényszerítése PowerShellben az ékezetes és tiszta logokhoz
  const psCommand = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${action.command}`;

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCommand],
      { windowsHide: true }
    );
    activeChild = child;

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
      activeActionId = null;
      sendToUI('runner-output', { stream: 'stderr', text: `Indítási hiba: ${err.message}` });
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
      activeActionId = null;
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
    activeActionId = null;
    return { ok: false, error: err.message || 'Nem sikerült elindítani a PowerShellt.' };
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
    sendToUI('runner-output', { stream: 'stderr', text: 'Művelet megszakítva a felhasználó által.' });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1020,
    height: 680,
    minWidth: 820,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: '#080b0e',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  mainWindow.setMenu(null);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile('index.html');
}

/* ================= IPC HANDLEREK ================= */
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

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('env-check', () => checkEnvironment());
ipcMain.handle('run-action', (_, actionId) => runStreamingAction(actionId));
ipcMain.handle('cancel-action', () => cancelActiveAction());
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
