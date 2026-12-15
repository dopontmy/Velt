const WINGET_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,119}[A-Za-z0-9]$/;
const ARCH_PKG_REGEX = /^[a-z0-9@._+-]{1,120}$/i;

const ALLOWED_GAME_URI_SCHEMES = new Set([
  'steam:',
  'com.epicgames.launcher:',
  'uplay:',
  'goggalaxy:',
  'origin2:',
  'battlenet:',
  'heroic:',
  'lutris:'
]);

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
}

function formatSizeLabel(bytes) {
  const num = Number(bytes) || 0;
  const mb = num / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(2)} MB`;
}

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

function isValidWingetId(id) {
  return typeof id === 'string' && WINGET_ID_REGEX.test(id);
}

function isValidArchPkgName(name) {
  return typeof name === 'string' && ARCH_PKG_REGEX.test(name) && !name.startsWith('-');
}

function splitArgs(argStr) {
  if (!argStr || typeof argStr !== 'string') return [];
  const matches = argStr.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  return matches.map((m) => m.replace(/^"|"$/g, ''));
}

function isAllowedGameLaunchUri(uriStr) {
  if (typeof uriStr !== 'string' || !uriStr.trim()) return false;
  try {
    const u = new URL(uriStr.trim());
    return ALLOWED_GAME_URI_SCHEMES.has(u.protocol.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeConsoleLines(rawOutput) {
  const cleaned = stripAnsi(rawOutput || '');
  return cleaned.split(/\n/).map((line) => {
    const parts = line.split('\r');
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].trim().length > 0) return parts[i];
    }
    return '';
  });
}

function cutsInsideWord(line, idx) {
  return idx > 0 && idx < line.length && !/\s/.test(line[idx - 1]) && !/\s/.test(line[idx]);
}

function parseWingetSearchOutput(rawOutput) {
  const lines = normalizeConsoleLines(rawOutput);
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*-{10,}\s*$/.test(lines[i])) {
      sepIdx = i;
      break;
    }
  }
  if (sepIdx <= 0) return [];

  const headerLine = lines[sepIdx - 1];
  const colStarts = [...headerLine.matchAll(/\S+/g)].map((m) => m.index);
  const results = [];
  const seen = new Set();

  for (let i = sepIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim() || /^\s*-{5,}/.test(line)) continue;

    let name = '';
    let id = '';
    let version = '';
    let source = '';
    let slicedCleanly = false;

    if (colStarts.length >= 3) {
      const s0 = colStarts[0];
      const s1 = colStarts[1];
      const s2 = colStarts[2];
      const s3 = colStarts.length >= 4 ? colStarts[3] : line.length;
      const sLast = colStarts.length >= 5 ? colStarts[4] : s3;

      if (!cutsInsideWord(line, s1) && !cutsInsideWord(line, s2) && !cutsInsideWord(line, s3)) {
        name = line.slice(s0, s1).trim();
        id = line.slice(s1, s2).trim();
        version = line.slice(s2, s3).trim();
        if (colStarts.length >= 4) {
          const tail = line.slice(sLast).trim();
          const tailParts = tail.split(/\s+/);
          source = tailParts[tailParts.length - 1] || '';
        }
        slicedCleanly = Boolean(name && isValidWingetId(id) && !/\s/.test(id));
      }
    }

    if (!slicedCleanly) {
      const chunks = line.trim().split(/\s{2,}/);
      if (chunks.length >= 2) {
        const flat = [];
        chunks.forEach((ch, ci) => {
          if (ci === 0) {
            flat.push(ch.trim());
          } else {
            ch.trim().split(/\s+/).forEach((tok) => { if (tok) flat.push(tok); });
          }
        });
        const idIdx = flat.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok) && tok.includes('.'));
        const pickedIdx = idIdx > 0 ? idIdx : flat.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok));
        if (pickedIdx > 0) {
          name = flat.slice(0, pickedIdx).join(' ').trim();
          id = flat[pickedIdx].trim();
          version = (flat[pickedIdx + 1] || '').trim();
          source = (flat[flat.length - 1] || '').trim();
          if (source === version || source === id) source = '';
        }
      }
    }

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

function parseWingetUpgradeOutput(rawOutput) {
  const lines = normalizeConsoleLines(rawOutput);
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*-{10,}\s*$/.test(lines[i])) {
      sepIdx = i;
      break;
    }
  }
  if (sepIdx <= 0) return [];

  const headerLine = lines[sepIdx - 1];
  const colStarts = [...headerLine.matchAll(/\S+/g)].map((m) => m.index);
  const results = [];
  const seen = new Set();

  for (let i = sepIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim() || /^\s*-{5,}/.test(line)) continue;
    if (/^\d+\s+upgrades?\s+available/i.test(line.trim())) break;

    let name = '';
    let id = '';
    let currentVersion = '';
    let availableVersion = '';
    let source = 'winget';
    let slicedCleanly = false;

    if (colStarts.length >= 4) {
      const s0 = colStarts[0];
      const s1 = colStarts[1];
      const s2 = colStarts[2];
      const s3 = colStarts[3];
      const s4 = colStarts.length >= 5 ? colStarts[4] : line.length;

      if (!cutsInsideWord(line, s1) && !cutsInsideWord(line, s2) && !cutsInsideWord(line, s3) && !cutsInsideWord(line, s4)) {
        name = line.slice(s0, s1).trim();
        id = line.slice(s1, s2).trim();
        currentVersion = line.slice(s2, s3).trim();
        availableVersion = line.slice(s3, s4).trim();
        if (colStarts.length >= 5) {
          source = line.slice(s4).trim() || 'winget';
        }
        slicedCleanly = Boolean(name && isValidWingetId(id) && availableVersion && !/\s/.test(id));
      }
    }

    if (!slicedCleanly) {
      const chunks = line.trim().split(/\s{2,}/);
      const flat = [];
      chunks.forEach((ch, ci) => {
        if (ci === 0) {
          flat.push(ch.trim());
        } else {
          ch.trim().split(/\s+/).forEach((tok) => { if (tok) flat.push(tok); });
        }
      });
      const idIdx = flat.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok) && tok.includes('.'));
      const pickedIdx = idIdx > 0 ? idIdx : flat.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok));
      if (pickedIdx > 0 && flat[pickedIdx + 2]) {
        name = flat.slice(0, pickedIdx).join(' ').trim();
        id = flat[pickedIdx].trim();
        currentVersion = flat[pickedIdx + 1].trim();
        availableVersion = flat[pickedIdx + 2].trim();
        source = (flat[pickedIdx + 3] || 'winget').trim();
      }
    }

    if (!name || !isValidWingetId(id) || !availableVersion || seen.has(id)) continue;
    seen.add(id);
    results.push({ name, id, currentVersion: currentVersion || '?', availableVersion, source });
  }

  return results;
}

/**
 * Parses `pacman -Ss` / `paru -Ss` / `yay -Ss` search output:
 *   repo/pkg-name 1.2.3-1 [installed]
 *       Package description here
 */
function parsePacmanSearchOutput(rawOutput) {
  const lines = normalizeConsoleLines(rawOutput);
  const results = [];
  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || /^\s/.test(line)) continue;
    const m = line.match(/^([a-z0-9._-]+)\/([a-z0-9@._+-]+)\s+([^\s]+)/i);
    if (!m) continue;
    const repo = m[1];
    const pkg = m[2];
    const version = m[3];
    if (!isValidArchPkgName(pkg) || seen.has(pkg)) continue;
    seen.add(pkg);
    const descLine = (lines[i + 1] && /^\s+/.test(lines[i + 1])) ? lines[i + 1].trim() : '';
    results.push({
      name: descLine ? `${pkg} — ${descLine.slice(0, 56)}` : pkg,
      id: pkg,
      version: version || 'latest',
      source: repo || 'pacman'
    });
    if (results.length >= 40) break;
  }

  return results;
}

/**
 * Parses `checkupdates` / `pacman -Qu` / `paru -Qua` output:
 *   pkg-name 1.0.0-1 -> 1.1.0-1
 */
function parsePacmanUpgradeOutput(rawOutput, defaultSource = 'pacman') {
  const lines = normalizeConsoleLines(rawOutput);
  const results = [];
  const seen = new Set();

  for (const line of lines) {
    const tr = line.trim();
    if (!tr) continue;
    const m = tr.match(/^([a-z0-9@._+-]+)\s+([^\s]+)\s+->\s+([^\s]+)/i);
    if (!m) continue;
    const pkg = m[1];
    if (!isValidArchPkgName(pkg) || seen.has(pkg)) continue;
    seen.add(pkg);
    results.push({
      name: pkg,
      id: pkg,
      currentVersion: m[2],
      availableVersion: m[3],
      source: defaultSource
    });
  }
  return results;
}

function parseSteamVdfLibraries(vdfContent) {
  if (typeof vdfContent !== 'string') return [];
  const dirs = [];
  const matches = vdfContent.matchAll(/"path"\s+"([^"]+)"/gi);
  for (const m of matches) {
    dirs.push(m[1].replace(/\\\\/g, '\\'));
  }
  return dirs;
}

function parseSteamAcfManifest(rawAcf) {
  if (typeof rawAcf !== 'string') return null;
  const appidMatch = rawAcf.match(/"appid"\s+"(\d+)"/i);
  const nameMatch = rawAcf.match(/"name"\s+"([^"]+)"/i);
  const dirMatch = rawAcf.match(/"installdir"\s+"([^"]+)"/i);
  if (!appidMatch || !nameMatch) return null;
  return {
    appid: appidMatch[1],
    name: nameMatch[1].trim(),
    installdir: dirMatch ? dirMatch[1].trim() : ''
  };
}

module.exports = {
  WINGET_ID_REGEX,
  ARCH_PKG_REGEX,
  ALLOWED_GAME_URI_SCHEMES,
  stripAnsi,
  formatSizeLabel,
  compareVersions,
  isValidWingetId,
  isValidArchPkgName,
  splitArgs,
  isAllowedGameLaunchUri,
  parseWingetSearchOutput,
  parseWingetUpgradeOutput,
  parsePacmanSearchOutput,
  parsePacmanUpgradeOutput,
  parseSteamVdfLibraries,
  parseSteamAcfManifest
};
