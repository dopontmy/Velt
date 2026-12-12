'use strict';
// Hasznalat (a projekt gyokereben):  node tools/patch-velt.js
// Biztonsagosan modositja a main.js es index.html fajlt; minden fajlrol .bak mentes keszul.
// Ha egy minta nem talalhato, azt kiirja, es NEM nyul hozza.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const report = [];

function patch(file, steps) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) { report.push(`[HIBA] ${file} nem talalhato`); return; }
  let src = fs.readFileSync(p, 'utf8');
  const orig = src;
  for (const s of steps) {
    if (s.skipIf && s.skipIf.test(src)) { report.push(`[MAR KESZ] ${file}: ${s.name}`); continue; }
    const before = src;
    src = src.replace(s.find, s.replace);
    report.push(before === src ? `[NEM TALALT] ${file}: ${s.name} (kezi javitas kell, lasd README)` : `[OK] ${file}: ${s.name}`);
  }
  if (src !== orig) {
    fs.copyFileSync(p, p + '.bak');
    fs.writeFileSync(p, src, 'utf8');
  }
}

patch('index.html', [
  {
    name: 'HU elírás (leállításhozáshoz)',
    find: /leállításhozáshoz/g, replace: 'leállításhoz'
  },
  {
    name: 'Content-Security-Policy meta',
    skipIf: /Content-Security-Policy/,
    find: /(<meta charset="UTF-8"\s*\/?>)/i,
    replace: `$1\n  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`
  },
  {
    name: 'Kezi verzio-placeholder az overlay-ben (v1.1.2 -> -)',
    find: /(id="upd-new-ver">)v1\.1\.2(<)/, replace: '$1-$2'
  },
  {
    name: 'Kezi verzio-placeholder a cimsorban (v1.1.1 -> -)',
    find: /(id="app-ver">)v1\.1\.1(<)/, replace: '$1-$2'
  }
]);

patch('main.js', [
  {
    name: 'updater-verify + admin-helper require',
    skipIf: /updater-verify/,
    find: /(const\s+spawn\s*=\s*require\(\s*['"]child_process['"]\s*\)(?:\.spawn)?\s*;?|const\s*\{\s*spawn\s*\}\s*=\s*require\(\s*['"]child_process['"]\s*\)\s*;?)/,
    replace: `$1\nconst { verifyInstaller } = require('./updater-verify');\nconst { isAdmin, relaunchAsAdmin } = require('./admin-helper');`
  },
  {
    name: 'SHA256 ellenorzes a telepito inditasa elott',
    skipIf: /verifyInstaller\(setupPath/,
    find: /(\n[ \t]*)(const\s+openErr\s*=\s*await\s+shell\.openPath\(\s*setupPath\s*\))/,
    replace: `$1sendToUI('update-progress', { stage: 'installing', percent: 100, downloaded: 0, total: 0 });$1await verifyInstaller(setupPath, requiredUpdateInfo, UPDATE_CONFIG, getGithubHeaders());$1$2`
  },
  {
    name: 'Admin allapot + ujrainditas IPC',
    skipIf: /app-is-admin/,
    find: /(app\.whenReady\(\)\.then)/,
    replace: `ipcMain.handle('app-is-admin', () => ({ ok: true, admin: isAdmin() }));\nipcMain.handle('app-relaunch-admin', () => relaunchAsAdmin(app));\n\n$1`
  }
]);

patch('preload.js', [
  {
    name: 'isAdmin / relaunchAdmin a window.velt-ben',
    skipIf: /app-is-admin/,
    find: /(getMeta\s*:\s*\(\s*\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]app-meta['"]\s*\)\s*,)/,
    replace: `$1\n  isAdmin: () => ipcRenderer.invoke('app-is-admin'),\n  relaunchAdmin: () => ipcRenderer.invoke('app-relaunch-admin'),`
  }
]);

console.log(report.join('\n'));
