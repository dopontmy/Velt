const WINGET_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._+-]{1,120}$/;

const ALLOWED_GAME_URI_SCHEMES = new Set([
  'steam:',
  'com.epicgames.launcher:',
  'uplay:',
  'goggalaxy:',
  'origin2:',
  'battlenet:'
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

    if (colStarts.length >= 3) {
      const s0 = colStarts[0];
      const s1 = colStarts[1];
      const s2 = colStarts[2];
      const s3 = colStarts.length >= 4 ? colStarts[3] : line.length;
      const sLast = colStarts.length >= 5 ? colStarts[4] : s3;

      name = line.slice(s0, s1).trim();
      id = line.slice(s1, s2).trim();
      version = line.slice(s2, s3).trim();
      if (colStarts.length >= 4) {
        const tail = line.slice(sLast).trim();
        const tailParts = tail.split(/\s+/);
        source = tailParts[tailParts.length - 1] || '';
      }
    }

    if (!isValidWingetId(id)) {
      const tokens = line.trim().split(/\s{2,}/);
      if (tokens.length >= 2) {
        const idIdx = tokens.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok.trim()));
        if (idIdx > 0) {
          name = tokens.slice(0, idIdx).join(' ').trim();
          id = tokens[idIdx].trim();
          version = (tokens[idIdx + 1] || '').trim();
          source = (tokens[tokens.length - 1] || '').trim();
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

    if (colStarts.length >= 4) {
      const s0 = colStarts[0];
      const s1 = colStarts[1];
      const s2 = colStarts[2];
      const s3 = colStarts[3];
      const s4 = colStarts.length >= 5 ? colStarts[4] : line.length;

      name = line.slice(s0, s1).trim();
      id = line.slice(s1, s2).trim();
      currentVersion = line.slice(s2, s3).trim();
      availableVersion = line.slice(s3, s4).trim();
      if (colStarts.length >= 5) {
        source = line.slice(s4).trim() || 'winget';
      }
    }

    if (!isValidWingetId(id)) {
      const tokens = line.trim().split(/\s{2,}/);
      if (tokens.length >= 4) {
        const idIdx = tokens.findIndex((tok, idx) => idx > 0 && isValidWingetId(tok.trim()));
        if (idIdx > 0 && tokens[idIdx + 2]) {
          name = tokens.slice(0, idIdx).join(' ').trim();
          id = tokens[idIdx].trim();
          currentVersion = tokens[idIdx + 1].trim();
          availableVersion = tokens[idIdx + 2].trim();
          source = (tokens[idIdx + 3] || 'winget').trim();
        }
      }
    }

    if (!name || !isValidWingetId(id) || !availableVersion || seen.has(id)) continue;
    seen.add(id);
    results.push({ name, id, currentVersion: currentVersion || '?', availableVersion, source });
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
  ALLOWED_GAME_URI_SCHEMES,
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
};
