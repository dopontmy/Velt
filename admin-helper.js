const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ALLOWED_RELAUNCH_FLAGS = new Set([
  '--ozone-platform-hint=auto',
  '--velt-relaunch-wait'
]);

const FORBIDDEN_FLAG_PREFIXES = [
  '--inspect',
  '--remote-debugging',
  '--js-flags',
  '--gpu-launcher',
  '--utility-cmd-prefix',
  '--renderer-cmd-prefix',
  '--no-sandbox',
  '--disable-web-security',
  '--allow-file-access',
  '--enable-logging',
  '--user-data-dir'
];

function filterSafeRelaunchArgs(argv, isPackaged = true) {
  if (!Array.isArray(argv)) return [];
  const raw = argv.slice(1);
  const safe = [];
  for (let i = 0; i < raw.length; i++) {
    const arg = raw[i];
    if (typeof arg !== 'string' || !arg.trim()) continue;
    const lower = arg.toLowerCase();
    if (FORBIDDEN_FLAG_PREFIXES.some((pfx) => lower.startsWith(pfx))) {
      continue;
    }
    if (arg.startsWith('-')) {
      if (ALLOWED_RELAUNCH_FLAGS.has(arg)) {
        safe.push(arg);
      }
      continue;
    }
    if (!isPackaged && i === 0 && !arg.includes('\x00')) {
      try {
        if (fs.existsSync(arg)) safe.push(arg);
      } catch {}
    }
  }
  return safe;
}

function getAbsolutePowerShellPath() {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function isAdmin() {
  if (process.platform === 'linux' || process.platform === 'darwin') {
    return Promise.resolve(typeof process.getuid === 'function' && process.getuid() === 0);
  }
  if (process.platform !== 'win32') {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    try {
      const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
      const netExe = path.join(sysRoot, 'System32', 'net.exe');
      const child = spawn(netExe, ['session'], { windowsHide: true, stdio: 'ignore' });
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

let relaunchInFlight = false;

/**
 * V22: Relaunches elevated with:
 *  - in-flight guard preventing duplicate UAC prompts
 *  - `--velt-relaunch-wait` flag so the elevated child waits cleanly for single-instance lock transfer
 *  - verifies the elevated child process stays alive (`!$p.HasExited`) before releasing lock & exiting
 */
function relaunchAsAdmin(app, spawnFn = spawn, platform = process.platform) {
  if (platform === 'linux') {
    return Promise.resolve({
      ok: false,
      error: 'On CachyOS / Linux, Velt elevates privileged commands automatically via pkexec (Polkit) — no root relaunch needed.'
    });
  }
  if (platform !== 'win32') {
    return Promise.resolve({ ok: false, error: 'Elevation is only supported on Windows.' });
  }
  if (relaunchInFlight) {
    return Promise.resolve({ ok: false, error: 'Administrator elevation is already in progress.' });
  }
  relaunchInFlight = true;

  return new Promise((resolve) => {
    try {
      const exePath = process.execPath;
      const filteredArgs = filterSafeRelaunchArgs(process.argv, Boolean(app && app.isPackaged));
      if (!filteredArgs.includes('--velt-relaunch-wait')) {
        filteredArgs.push('--velt-relaunch-wait');
      }

      const argArray = filteredArgs.map((a) => `'${escapePsSingleQuote(a)}'`).join(', ');
      const psCommand = [
        `try { $p = Start-Process -FilePath '${escapePsSingleQuote(exePath)}' -Verb RunAs -PassThru -ArgumentList @(${argArray}) -ErrorAction Stop`,
        'if ($null -eq $p) { exit 1 }',
        'Start-Sleep -Milliseconds 350',
        'if ($p.HasExited) { [Console]::Error.WriteLine("Elevated process exited immediately."); exit 2 }',
        'exit 0 } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }'
      ].join('; ');

      const psExe = getAbsolutePowerShellPath();
      const child = spawnFn(
        psExe,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCommand],
        {
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'pipe']
        }
      );

      let stderr = '';
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        relaunchInFlight = false;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        done({ ok: false, error: 'UAC elevation timed out.' });
      }, 60000);

      if (child.stderr) {
        child.stderr.on('data', (d) => {
          if (stderr.length < 4096) stderr += d.toString('utf8');
        });
      }

      child.on('error', (err) => {
        done({ ok: false, error: (err && err.message) || 'Failed to invoke PowerShell for elevation.' });
      });

      child.on('close', (code) => {
        if (code === 0) {
          // Release single-instance lock BEFORE exiting so the waiting elevated child acquires it cleanly
          try {
            if (app && typeof app.releaseSingleInstanceLock === 'function') {
              app.releaseSingleInstanceLock();
            }
          } catch {}
          setTimeout(() => {
            if (app && typeof app.exit === 'function') app.exit(0);
          }, 300);
          done({ ok: true });
        } else {
          const msg = stderr.trim() || 'Administrator elevation was canceled or denied by UAC.';
          done({ ok: false, canceled: /cancel/i.test(msg), error: msg });
        }
      });
    } catch (err) {
      relaunchInFlight = false;
      resolve({ ok: false, error: (err && err.message) || 'Failed to relaunch as Administrator.' });
    }
  });
}

module.exports = {
  isAdmin,
  relaunchAsAdmin,
  filterSafeRelaunchArgs,
  getAbsolutePowerShellPath
};
