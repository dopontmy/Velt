const { spawn } = require('child_process');

/**
 * Checks whether the current Windows process has Administrator privileges
 * using `net session` (exit code 0 => elevated).
 * @returns {Promise<boolean>}
 */
function isAdmin() {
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
 * Relaunches the Electron app with Administrator privileges via UAC (Start-Process -Verb RunAs).
 * Works in both packaged and development modes, then exits the current instance after 500 ms.
 * @param {import('electron').App} app
 * @returns {{ ok: boolean, error?: string }}
 */
function relaunchAsAdmin(app) {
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
