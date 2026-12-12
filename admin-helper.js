'use strict';
// Rendszergazdai allapot ellenorzese es ujrainditas adminkent (UAC).
const { spawn, spawnSync } = require('child_process');

function isAdmin() {
  if (process.platform !== 'win32') return false;
  try {
    const r = spawnSync('net', ['session'], { windowsHide: true, stdio: 'ignore' });
    return r.status === 0;
  } catch (_) { return false; }
}

function relaunchAsAdmin(app) {
  if (process.platform !== 'win32') return { ok: false, error: 'Csak Windowson.' };
  const exe = process.execPath.replace(/'/g, "''");
  const args = app.isPackaged ? [] : [app.getAppPath()];
  const argList = args.length ? ` -ArgumentList '${args.map(a => a.replace(/'/g, "''")).join("','")}'` : '';
  try {
    const child = spawn('powershell.exe',
      ['-NoProfile', '-Command', `Start-Process -FilePath '${exe}'${argList} -Verb RunAs`],
      { windowsHide: true, detached: true, stdio: 'ignore' });
    child.unref();
    setTimeout(() => app.exit(0), 500);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
}

module.exports = { isAdmin, relaunchAsAdmin };
