const { spawn } = require('child_process');

/**
 * Checks whether the current process has elevated privileges:
 * - Windows: `net session` (exit code 0 => elevated)
 * - Linux/CachyOS: `process.getuid() === 0`
 * @returns {Promise<boolean>}
 */
function isAdmin() {
  if (process.platform === 'linux' || process.platform === 'darwin') {
    return Promise.resolve(typeof process.getuid === 'function' && process.getuid() === 0);
  }
  if (process.platform !== 'win32') {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    try {
      const child = spawn('net', ['session'], { windowsHide: true, stdio: 'ignore' });
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        resolve(false);
      }, 4000);

      child.on('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    } catch {
      resolve(false);
    }
  });
}

function escapePsSingleQuote(str) {
  return String(str).replace(/'/g, "''");
}

/**
 * Relaunches the Electron app with Administrator privileges on Windows via UAC.
 * On Linux/CachyOS, privileged commands are elevated on-demand via `pkexec` (Polkit)
 * so the GUI stays safely in the user session (Wayland/X11/DBus compatible).
 * @param {import('electron').App} app
 * @returns {{ ok: boolean, error?: string }}
 */
function relaunchAsAdmin(app) {
  if (process.platform === 'linux') {
    return {
      ok: false,
      error: 'On CachyOS / Linux, Velt elevates privileged commands automatically via pkexec (Polkit) — no root relaunch needed.'
    };
  }
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Elevation is only supported on Windows.' };
  }

  try {
    const exePath = process.execPath;
    const rawArgs = process.argv.slice(1);
    const filteredArgs = rawArgs.filter((a) => typeof a === 'string' && a.length > 0);

    let psCommand = `Start-Process -FilePath '${escapePsSingleQuote(exePath)}' -Verb RunAs`;
    if (filteredArgs.length > 0) {
      const argArray = filteredArgs.map((a) => `'${escapePsSingleQuote(a)}'`).join(', ');
      psCommand += ` -ArgumentList @(${argArray})`;
    }

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCommand],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      }
    );
    child.unref();

    setTimeout(() => {
      app.exit(0);
    }, 500);

    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to relaunch as Administrator.' };
  }
}

module.exports = {
  isAdmin,
  relaunchAsAdmin
};
