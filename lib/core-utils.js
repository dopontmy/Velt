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

function parseSemver(raw) {
  const clean = String(raw || '0').trim().replace(/^v/i, '').split('+')[0];
  const dashIdx = clean.indexOf('-');
  const coreStr = dashIdx === -1 ? clean : clean.slice(0, dashIdx);
  const preStr = dashIdx === -1 ? '' : clean.slice(dashIdx + 1);
  const core = coreStr.split('.').map((n) => {
    const v = parseInt(n, 10);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  });
  const prerelease = preStr ? preStr.split('.').filter(Boolean) : [];
  return { core, prerelease };
}

function isPrereleaseVersion(raw) {
  return parseSemver(raw).prerelease.length > 0;
}

function compareVersions(a, b) {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  const len = Math.max(va.core.length, vb.core.length);
  for (let i = 0; i < len; i++) {
    const na = va.core[i] || 0;
    const nb = vb.core[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  // SemVer 2.0.0: normal version has higher precedence than pre-release
  const aPre = va.prerelease;
  const bPre = vb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const preLen = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < preLen; i++) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;
    const idA = aPre[i];
    const idB = bPre[i];
    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = parseInt(idA, 10);
      const nB = parseInt(idB, 10);
      if (nA > nB) return 1;
      if (nA < nB) return -1;
    } else if (numA && !numB) {
      return -1;
    } else if (!numA && numB) {
      return 1;
    } else if (idA !== idB) {
      return idA > idB ? 1 : -1;
    }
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


const VALID_TPL_TWEAKS = ['power', 'sticky', 'ads', 'tele', 'devmode', 'wu_pause_7', 'wu_block_drivers'];
const VALID_TPL_BLOAT = new Set(['bing', 'clipchamp', 'solitaire', 'teams', 'feedback', 'cortana']);
const VALID_TPL_SYS = new Set(['restore_point', 'clean_temp', 'flush_dns', 'empty_bin', 'vcredist', 'dotnet8', 'directx', 'upgrade_all']);
const VALID_TPL_DNS = new Set(['', 'cloudflare', 'google', 'auto']);
const VALID_TPL_SOURCES = new Set(['local', 'community', 'imported', 'official']);
const VALID_TPL_SHELLS = new Set(['powershell', 'cmd', 'bash']);

function sanitizeSingleLine(str, maxLen = 120) {
  return String(str == null ? '' : str)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u061C\uFEFF]/g, '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function escapePsDoubleQuoted(str) {
  return sanitizeSingleLine(str, 200).replace(/[`"$]/g, (ch) => '`' + ch);
}

function escapeBashDoubleQuoted(str) {
  return sanitizeSingleLine(str, 200).replace(/[\\"`$!]/g, (ch) => '\\' + ch);
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val) && Object.getPrototypeOf(val) === Object.prototype;
}

function isAllowedHttpsUrl(urlStr, allowedHosts) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  try {
    const u = new URL(urlStr.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (!allowedHosts) return false;
    const set = allowedHosts instanceof Set ? allowedHosts : new Set(allowedHosts.map((h) => String(h).toLowerCase()));
    return set.has(host);
  } catch {
    return false;
  }
}

/**
 * Strictly validates and normalizes a setup template payload.
 * Fail-closed: rejects invalid types, unknown keys, invalid package IDs, or malformed commands.
 * @returns {{ ok: true, template: object } | { ok: false, error: string }}
 */
function validateAndNormalizeTemplate(tpl, options = {}) {
  const { fallbackId = null, defaultSource = 'local', requireName = false } = options;
  if (!tpl || typeof tpl !== 'object' || Array.isArray(tpl)) {
    return { ok: false, error: 'Invalid template object.' };
  }

  if (tpl.name !== undefined && typeof tpl.name !== 'string') {
    return { ok: false, error: 'Template name must be a string.' };
  }
  const name = sanitizeSingleLine(tpl.name || '', 60);
  if (requireName && !name) {
    return { ok: false, error: 'Template name is required.' };
  }

  if (tpl.description !== undefined && typeof tpl.description !== 'string') {
    return { ok: false, error: 'Template description must be a string.' };
  }
  const description = sanitizeSingleLine(tpl.description || '', 160);

  if (tpl.author !== undefined && typeof tpl.author !== 'string') {
    return { ok: false, error: 'Template author must be a string.' };
  }
  const author = sanitizeSingleLine(tpl.author || '', 40);

  // Apps
  const apps = [];
  if (tpl.apps !== undefined) {
    if (!Array.isArray(tpl.apps)) return { ok: false, error: 'Template apps must be an array.' };
    if (tpl.apps.length > 50) return { ok: false, error: 'Template exceeds maximum of 50 apps.' };
    const seenApps = new Set();
    for (const item of tpl.apps) {
      if (typeof item !== 'string' || (!isValidWingetId(item) && !isValidArchPkgName(item))) {
        return { ok: false, error: `Invalid package identifier in template: ${sanitizeSingleLine(item, 40)}` };
      }
      if (!seenApps.has(item)) {
        seenApps.add(item);
        apps.push(item);
      }
    }
  }

  // Tweaks
  const tweaks = {};
  if (tpl.tweaks !== undefined) {
    if (!isPlainObject(tpl.tweaks)) return { ok: false, error: 'Template tweaks must be a plain object.' };
    for (const key of Object.keys(tpl.tweaks)) {
      if (!VALID_TPL_TWEAKS.includes(key)) {
        return { ok: false, error: `Unknown tweak key in template: ${sanitizeSingleLine(key, 40)}` };
      }
      if (typeof tpl.tweaks[key] !== 'boolean') {
        return { ok: false, error: `Tweak value for "${key}" must be boolean.` };
      }
      if (tpl.tweaks[key]) tweaks[key] = true;
    }
  }

  // Bloatware
  const bloatware = [];
  if (tpl.bloatware !== undefined) {
    if (!Array.isArray(tpl.bloatware)) return { ok: false, error: 'Template bloatware must be an array.' };
    const seenB = new Set();
    for (const b of tpl.bloatware) {
      if (typeof b !== 'string' || !VALID_TPL_BLOAT.has(b)) {
        return { ok: false, error: `Invalid bloatware entry in template: ${sanitizeSingleLine(b, 40)}` };
      }
      if (!seenB.has(b)) {
        seenB.add(b);
        bloatware.push(b);
      }
    }
  }

  // System Actions
  const systemActions = [];
  if (tpl.systemActions !== undefined) {
    if (!Array.isArray(tpl.systemActions)) return { ok: false, error: 'Template systemActions must be an array.' };
    const seenS = new Set();
    for (const s of tpl.systemActions) {
      if (typeof s !== 'string' || !VALID_TPL_SYS.has(s)) {
        return { ok: false, error: `Invalid system action in template: ${sanitizeSingleLine(s, 40)}` };
      }
      if (!seenS.has(s)) {
        seenS.add(s);
        systemActions.push(s);
      }
    }
  }

  // DNS
  let dns = '';
  if (tpl.dns !== undefined) {
    if (typeof tpl.dns !== 'string' || !VALID_TPL_DNS.has(tpl.dns)) {
      return { ok: false, error: `Invalid DNS preset in template: ${sanitizeSingleLine(tpl.dns, 40)}` };
    }
    dns = tpl.dns;
  }

  // Commands
  const commands = [];
  if (tpl.commands !== undefined) {
    if (!Array.isArray(tpl.commands)) return { ok: false, error: 'Template commands must be an array.' };
    if (tpl.commands.length > 20) return { ok: false, error: 'Template exceeds maximum of 20 custom commands.' };
    for (const c of tpl.commands) {
      if (!isPlainObject(c)) return { ok: false, error: 'Each custom command must be an object.' };
      const shellType = c.shell === undefined ? 'powershell' : c.shell;
      if (typeof shellType !== 'string' || !VALID_TPL_SHELLS.has(shellType)) {
        return { ok: false, error: `Invalid command shell type: ${sanitizeSingleLine(shellType, 20)}` };
      }
      if (typeof c.cmd !== 'string') return { ok: false, error: 'Command text must be a string.' };
      if (c.cmd.includes('\x00')) return { ok: false, error: 'Command contains forbidden NUL byte.' };
      const trimmedCmd = c.cmd.trim();
      if (!trimmedCmd) return { ok: false, error: 'Command text cannot be empty.' };
      if (trimmedCmd.length > 400) return { ok: false, error: 'Command exceeds maximum length of 400 characters.' };
      commands.push({ shell: shellType, cmd: trimmedCmd });
    }
  }

  // V1: Never trust payload `official: true` or arbitrary `source` for trust elevation;
  // defaultSource is set by main-process callers, and authoritative resolution happens in resolveAuthoritativeTemplateSource.
  const source = VALID_TPL_SOURCES.has(defaultSource) ? defaultSource : 'community';
  const originSource = typeof tpl.originSource === 'string' && VALID_TPL_SOURCES.has(tpl.originSource) ? tpl.originSource : undefined;
  const originAuthor = typeof tpl.originAuthor === 'string' ? sanitizeSingleLine(tpl.originAuthor, 40) : undefined;

  return {
    ok: true,
    template: {
      id: (tpl.id && typeof tpl.id === 'string') ? sanitizeSingleLine(tpl.id, 80) : (fallbackId || `tpl_${Date.now()}`),
      name,
      description,
      author,
      source,
      originSource,
      originAuthor,
      official: source === 'official',
      apps,
      tweaks,
      bloatware,
      systemActions,
      dns,
      commands,
      createdAt: typeof tpl.createdAt === 'string' ? tpl.createdAt : undefined,
      updatedAt: typeof tpl.updatedAt === 'string' ? tpl.updatedAt : new Date().toISOString()
    }
  };
}

function formatTemplatePreviewText(tpl) {
  const sections = [];
  const srcMap = { local: 'Local (Own)', community: 'Community (Untrusted)', imported: 'Imported JSON (Untrusted)', official: 'Velt Official' };
  sections.push(`Template: ${tpl.name || 'Unnamed'}`);
  sections.push(`Source: ${srcMap[tpl.source] || tpl.source || 'Unknown'} | Author: ${tpl.author || 'unknown'}`);
  if (tpl.apps && tpl.apps.length) {
    sections.push(`\nApps (${tpl.apps.length}):\n  - ${tpl.apps.join(', ')}`);
  }
  const twKeys = Object.keys(tpl.tweaks || {}).filter((k) => tpl.tweaks[k]);
  if (twKeys.length) {
    sections.push(`\nTweaks (${twKeys.length}):\n  - ${twKeys.join(', ')}`);
  }
  if (tpl.bloatware && tpl.bloatware.length) {
    sections.push(`\nDebloat / Cleanup (${tpl.bloatware.length}):\n  - ${tpl.bloatware.join(', ')}`);
  }
  if (tpl.dns) {
    sections.push(`\nDNS Preset:\n  - ${tpl.dns}`);
  }
  if (tpl.systemActions && tpl.systemActions.length) {
    sections.push(`\nSystem Actions (${tpl.systemActions.length}):\n  - ${tpl.systemActions.join(', ')}`);
  }
  if (tpl.commands && tpl.commands.length) {
    const cmdLines = tpl.commands.map((c, i) => `  ${i + 1}. [${c.shell}] ${c.cmd}`).join('\n');
    sections.push(`\nCustom Commands (${tpl.commands.length}):\n${cmdLines}`);
  }
  return sections.join('\n');
}


const NETWORK_HOST_REGEX = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/;
const ALLOWED_SETTINGS_KEYS = new Set(['minimizeToTray', 'notifications', 'openAtLogin']);
const ALLOWED_WIN_GAME_EXTS = new Set(['.exe', '.lnk']);

function isValidNetworkHost(host) {
  if (typeof host !== 'string') return false;
  const clean = host.trim();
  if (!clean || clean.length > 253) return false;
  if (clean.startsWith('-') || clean.startsWith('.') || clean.endsWith('-')) return false;
  if (!NETWORK_HOST_REGEX.test(clean)) return false;
  if (clean.includes('..')) return false;
  return true;
}

function sanitizeGameMetaPatch(meta) {
  if (!isPlainObject(meta)) {
    return { ok: false, error: 'Game metadata patch must be a plain object.' };
  }
  const clean = {};
  const rejectedKeys = [];
  for (const key of Object.keys(meta)) {
    if (key === 'favorite') {
      if (typeof meta.favorite !== 'boolean') return { ok: false, error: 'favorite must be boolean.' };
      clean.favorite = meta.favorite;
    } else if (key === 'tags') {
      if (!Array.isArray(meta.tags)) return { ok: false, error: 'tags must be an array.' };
      const tags = [];
      for (const tg of meta.tags.slice(0, 15)) {
        if (typeof tg !== 'string') return { ok: false, error: 'Each tag must be a string.' };
        const s = sanitizeSingleLine(tg, 30);
        if (s && !tags.includes(s)) tags.push(s);
      }
      clean.tags = tags;
    } else if (key === 'preLaunch') {
      if (!isPlainObject(meta.preLaunch)) return { ok: false, error: 'preLaunch must be an object.' };
      clean.preLaunch = {
        ultimatePower: Boolean(meta.preLaunch.ultimatePower),
        closeBrowsers: Boolean(meta.preLaunch.closeBrowsers)
      };
    } else {
      rejectedKeys.push(key);
    }
  }
  return { ok: true, patch: clean, rejectedKeys };
}

function validateCustomGamePayload(payload, platform = process.platform, fsModule = require('fs'), pathModule = require('path')) {
  if (!isPlainObject(payload)) {
    return { ok: false, error: 'Invalid game payload.' };
  }
  const name = sanitizeSingleLine(payload.name || '', 100);
  const exePath = typeof payload.exePath === 'string' ? payload.exePath.trim() : '';
  const args = typeof payload.args === 'string' ? payload.args.trim() : '';

  if (!name) return { ok: false, error: 'Game name is required.' };
  if (!exePath || exePath.includes('\x00') || /[\r\n]/.test(exePath)) {
    return { ok: false, error: 'Valid executable path is required.' };
  }
  if (args.length > 500 || args.includes('\x00') || /[\r\n]/.test(args)) {
    return { ok: false, error: 'Launch arguments exceed 500 characters or contain invalid characters.' };
  }

  let stat;
  try {
    stat = fsModule.statSync(exePath);
  } catch {
    return { ok: false, error: `Executable does not exist: ${exePath}` };
  }
  if (!stat.isFile()) {
    return { ok: false, error: 'Selected game path must be a file, not a directory.' };
  }

  if (platform === 'win32') {
    const ext = pathModule.extname(exePath).toLowerCase();
    if (!ALLOWED_WIN_GAME_EXTS.has(ext)) {
      return { ok: false, error: 'On Windows, custom games must be .exe or .lnk files.' };
    }
  } else if (platform === 'linux') {
    const ext = pathModule.extname(exePath).toLowerCase();
    const isExecutable = typeof stat.mode === 'number' && (stat.mode & 0o111) !== 0;
    if (!isExecutable && ext !== '.appimage') {
      return { ok: false, error: 'On Linux, custom game path must be an executable file.' };
    }
  }

  return {
    ok: true,
    game: {
      name,
      exePath: pathModule.resolve(exePath),
      args,
      installDir: pathModule.dirname(pathModule.resolve(exePath))
    }
  };
}

function validateSettingsPatch(patch) {
  if (!isPlainObject(patch)) {
    return { ok: false, error: 'Settings patch must be a plain object.' };
  }
  const clean = {};
  const unknownKeys = [];
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_SETTINGS_KEYS.has(key)) {
      unknownKeys.push(key);
      continue;
    }
    if (typeof patch[key] !== 'boolean') {
      return { ok: false, error: `Setting "${key}" must be a boolean.` };
    }
    clean[key] = patch[key];
  }
  return { ok: true, patch: clean, unknownKeys };
}


const MIN_CLEANUP_INTERVAL_HOURS = 4;
const MAX_CLEANUP_INTERVAL_DAYS = 90;
const VALID_CLEANUP_UNITS = new Set(['hours', 'days']);

/**
 * Validates and normalizes custom scheduled cleanup intervals.
 * HARD MINIMUM: 4 hours (fail-closed — rejects anything below 4 hours under any unit/format).
 * @param {{ value?: number|string, unit?: string, includeRecycleBin?: boolean }} input
 * @returns {{ ok: true, schedule: { value: number, unit: 'hours'|'days', totalHours: number, includeRecycleBin: boolean } } | { ok: false, error: string }}
 */
function validateCleanupSchedule(input) {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'Invalid schedule configuration.' };
  }
  const unit = typeof input.unit === 'string' ? input.unit.trim().toLowerCase() : '';
  if (!VALID_CLEANUP_UNITS.has(unit)) {
    return { ok: false, error: 'Schedule unit must be "hours" or "days".' };
  }

  let val;
  if (typeof input.value === 'number') {
    if (!Number.isFinite(input.value) || !Number.isInteger(input.value)) {
      return { ok: false, error: 'Interval value must be a whole number.' };
    }
    val = input.value;
  } else if (typeof input.value === 'string' && /^\d+$/.test(input.value.trim())) {
    val = parseInt(input.value.trim(), 10);
  } else {
    return { ok: false, error: 'Interval value must be a positive whole number.' };
  }

  let normValue = val;
  let normUnit = unit;
  let totalHours = 0;

  if (unit === 'hours') {
    if (val < MIN_CLEANUP_INTERVAL_HOURS) {
      return { ok: false, error: `Minimum cleanup interval is ${MIN_CLEANUP_INTERVAL_HOURS} hours.` };
    }
    if (val >= 24) {
      if (val % 24 === 0 && val / 24 <= MAX_CLEANUP_INTERVAL_DAYS) {
        normUnit = 'days';
        normValue = val / 24;
        totalHours = val;
      } else {
        return { ok: false, error: `Hourly interval must be between ${MIN_CLEANUP_INTERVAL_HOURS} and 23 hours (use Days for 1–${MAX_CLEANUP_INTERVAL_DAYS} days).` };
      }
    } else {
      totalHours = val;
    }
  } else {
    if (val < 1 || val > MAX_CLEANUP_INTERVAL_DAYS) {
      return { ok: false, error: `Days interval must be between 1 and ${MAX_CLEANUP_INTERVAL_DAYS} days.` };
    }
    totalHours = val * 24;
  }

  if (!Number.isInteger(totalHours) || totalHours < MIN_CLEANUP_INTERVAL_HOURS) {
    return { ok: false, error: `Minimum cleanup interval is ${MIN_CLEANUP_INTERVAL_HOURS} hours.` };
  }

  return {
    ok: true,
    schedule: {
      value: normValue,
      unit: normUnit,
      totalHours,
      includeRecycleBin: Boolean(input.includeRecycleBin)
    }
  };
}

module.exports = {
  MIN_CLEANUP_INTERVAL_HOURS,
  MAX_CLEANUP_INTERVAL_DAYS,
  validateCleanupSchedule,
  ALLOWED_SETTINGS_KEYS,
  ALLOWED_WIN_GAME_EXTS,
  isValidNetworkHost,
  sanitizeGameMetaPatch,
  validateCustomGamePayload,
  validateSettingsPatch,
  VALID_TPL_TWEAKS,
  VALID_TPL_BLOAT,
  VALID_TPL_SYS,
  VALID_TPL_DNS,
  VALID_TPL_SOURCES,
  sanitizeSingleLine,
  escapePsDoubleQuoted,
  escapeBashDoubleQuoted,
  isAllowedHttpsUrl,
  validateAndNormalizeTemplate,
  formatTemplatePreviewText,
  WINGET_ID_REGEX,
  ARCH_PKG_REGEX,
  ALLOWED_GAME_URI_SCHEMES,
  stripAnsi,
  formatSizeLabel,
  parseSemver,
  isPrereleaseVersion,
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
