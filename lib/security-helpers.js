const path = require('path');

const BIDI_AND_ZW_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u061C\uFEFF]/g;

/**
 * V11: Removes Bidi directional override and zero-width characters that can spoof confirmation dialogs.
 */
function stripDangerousUnicode(str) {
  return String(str == null ? '' : str).replace(BIDI_AND_ZW_REGEX, '');
}

/**
 * V29: Reserved author names that community/imported templates cannot spoof.
 */
const RESERVED_AUTHOR_PATTERNS = [
  /^velt\s*official$/i,
  /^official$/i,
  /^velt$/i,
  /^admin(istrator)?$/i,
  /^system$/i,
  /^moderator$/i
];

function sanitizeCommunityAuthor(rawAuthor, fallback = 'community') {
  const clean = stripDangerousUnicode(String(rawAuthor || '')).replace(/[\x00-\x1F\x7F]/g, ' ').trim().slice(0, 40);
  if (!clean) return fallback;
  if (RESERVED_AUTHOR_PATTERNS.some((re) => re.test(clean))) {
    return `${fallback} (unverified)`;
  }
  return clean;
}

/**
 * V1: Authoritative template source resolver — NEVER trusts payload `source`, `official`, or `community` flags.
 * Only templates present in main-process registries receive 'official' or 'local' trust.
 */
function resolveAuthoritativeTemplateSource(tpl, registries = {}) {
  const { officialList = [], localList = [], communityList = [] } = registries;
  const id = tpl && typeof tpl.id === 'string' ? tpl.id.trim() : '';

  // 1. Check authoritative official list (exact ID + identical command set so payload cannot inject commands under an official ID!)
  if (id) {
    const offMatch = officialList.find((o) => o && o.id === id);
    if (offMatch) {
      const sameCmds = JSON.stringify(offMatch.commands || []) === JSON.stringify((tpl && tpl.commands) || []);
      const sameApps = JSON.stringify(offMatch.apps || []) === JSON.stringify((tpl && tpl.apps) || []);
      const sameTw = JSON.stringify(offMatch.tweaks || {}) === JSON.stringify((tpl && tpl.tweaks) || {});
      const sameBloat = JSON.stringify(offMatch.bloatware || []) === JSON.stringify((tpl && tpl.bloatware) || []);
      const sameSys = JSON.stringify(offMatch.systemActions || []) === JSON.stringify((tpl && tpl.systemActions) || []);
      const sameDns = String(offMatch.dns || '') === String((tpl && tpl.dns) || '');
      if (sameCmds && sameApps && sameTw && sameBloat && sameSys && sameDns) {
        return { source: 'official', trusted: true, author: 'Velt Official' };
      }
      // Payload used an official ID with modified contents -> fail-closed as untrusted!
      return { source: 'community', trusted: false, author: sanitizeCommunityAuthor(tpl && tpl.author, 'modified-official'), tampered: true };
    }

    // 2. Check authoritative community list
    const commMatch = communityList.find((c) => c && c.id === id);
    if (commMatch) {
      return { source: 'community', trusted: false, author: sanitizeCommunityAuthor(commMatch.author, 'community') };
    }

    // 3. Check authoritative local saved list
    const localMatch = localList.find((l) => l && l.id === id);
    if (localMatch) {
      if (localMatch.source === 'imported') {
        return { source: 'imported', trusted: false, author: sanitizeCommunityAuthor(localMatch.author, 'imported') };
      }
      if (localMatch.originSource === 'community' || localMatch.originSource === 'imported') {
        return {
          source: localMatch.originSource,
          trusted: false,
          author: sanitizeCommunityAuthor(localMatch.originAuthor || localMatch.author, localMatch.originSource),
          cloned: true
        };
      }
      // Verify commands weren't injected in-flight compared to saved local record
      const sameCmds = JSON.stringify(localMatch.commands || []) === JSON.stringify((tpl && tpl.commands) || []);
      if (sameCmds) {
        return { source: 'local', trusted: true, author: localMatch.author || 'Local User' };
      }
      return { source: 'imported', trusted: false, author: 'unsaved-modified', tampered: true };
    }
  }

  // 4. Unknown / unsaved / spoofed payload -> NEVER trust as official or local!
  return {
    source: 'community',
    trusted: false,
    author: sanitizeCommunityAuthor(tpl && tpl.author, 'unsaved')
  };
}

/**
 * V2: Checks whether a template command's declared shell matches the host platform,
 * and builds a safe execution specification (argv spawn for cmd.exe; proper PS single-quote for export).
 */
function prepareTemplateCommandExecution(cmdObj, platform = process.platform) {
  const shell = (cmdObj && typeof cmdObj.shell === 'string') ? cmdObj.shell.toLowerCase() : 'powershell';
  const cmd = String((cmdObj && cmdObj.cmd) || '').trim();
  const isLinux = platform === 'linux';

  if (!cmd) return { ok: false, error: 'Empty command.' };

  if (isLinux) {
    if (shell !== 'bash') {
      return {
        ok: false,
        mismatch: true,
        declaredShell: shell,
        actualShell: 'bash',
        error: `Command declares "${shell}" shell which is incompatible with Linux (only "bash" commands are allowed on Linux).`
      };
    }
    return {
      ok: true,
      mismatch: false,
      actualShell: 'bash',
      mode: 'shell',
      command: cmd,
      exportLine: cmd
    };
  }

  // Windows
  if (shell === 'bash') {
    return {
      ok: false,
      mismatch: true,
      declaredShell: 'bash',
      actualShell: 'powershell',
      error: 'Command declares "bash" shell which is incompatible with Windows.'
    };
  }

  if (shell === 'cmd') {
    const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
    const cmdExe = path.join(sysRoot, 'System32', 'cmd.exe');
    // V2: NEVER wrap cmd inside PowerShell double-quotes with \".
    // Runtime uses direct argv spawn (no PowerShell expansion of $(...)).
    // Export uses PowerShell single-quoted literal escaping (no subexpression expansion).
    const psSingleQuoted = cmd.replace(/'/g, "''");
    return {
      ok: true,
      mismatch: false,
      actualShell: 'cmd',
      mode: 'argv',
      bin: cmdExe,
      args: ['/d', '/s', '/c', cmd],
      exportLine: `& cmd.exe /d /s /c '${psSingleQuoted}'`
    };
  }

  return {
    ok: true,
    mismatch: false,
    actualShell: 'powershell',
    mode: 'shell',
    command: cmd,
    exportLine: cmd
  };
}

/**
 * V4 & V14: Builds a safe Linux Spicetify permission command:
 * - Single-quotes the inner bash script so $1 expands inside pkexec bash (fixes V4 bug).
 * - Always strips world-writable (o-w) bits even if /opt/spotify/Apps is already writable (fixes V14 migration).
 * - Grants write permission ONLY to the validated user on /opt/spotify/Apps (never a+w / o+w).
 */
const LINUX_USERNAME_REGEX = /^[a-z_][a-z0-9_-]{0,31}$/i;

function buildLinuxSpicetifyPermCmd(username = '') {
  const cleanUser = String(username || '').trim();
  const hasValidLiteral = LINUX_USERNAME_REGEX.test(cleanUser);
  const userExpr = hasValidLiteral ? `'${cleanUser}'` : '"$USER"';
  // Note: single quotes around bash -c '...' guarantee $1 is expanded by the inner bash, never the outer shell!
  return [
    'export PATH="$HOME/.spicetify:$HOME/.local/bin:$PATH"',
    'if [ -d /opt/spotify/Apps ]; then',
    '  NEED_FIX=0',
    '  if [ ! -w /opt/spotify/Apps ]; then NEED_FIX=1; fi',
    '  if find /opt/spotify -maxdepth 3 -perm -0002 -print -quit 2>/dev/null | grep -q .; then NEED_FIX=1; fi',
    '  if [ "$NEED_FIX" -eq 1 ]; then',
    `    pkexec bash -c 'chmod -R o-w /opt/spotify && if command -v setfacl >/dev/null 2>&1; then setfacl -R -m "u:$1:rwX" /opt/spotify/Apps; else chown -R "$1" /opt/spotify/Apps && chmod -R u+rwX,go-w /opt/spotify/Apps; fi' -- ${userExpr}`,
    '  fi',
    'fi'
  ].join('; ');
}

/**
 * V5: Pure SHA256 verifier for managed external downloads (fail-closed on mismatch).
 */
function verifyDownloadHash(actualSha256, expectedSha256) {
  const actual = String(actualSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(actual)) {
    return { ok: false, verified: false, error: 'Computed SHA256 is invalid.' };
  }
  if (!expectedSha256) {
    return { ok: true, verified: false, actual };
  }
  const expected = String(expectedSha256).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    return { ok: false, verified: false, error: 'Configured pinned SHA256 format is invalid.' };
  }
  if (actual !== expected) {
    return {
      ok: false,
      verified: false,
      error: `SHA256 mismatch! Expected ${expected}, got ${actual}. Execution aborted.`
    };
  }
  return { ok: true, verified: true, actual, expected };
}

function buildDownloadConfirmDetail(spec, dl, previewText = '') {
  const lines = [
    `Source URL: ${dl.finalUrl}`,
    `Downloaded File: ${dl.filePath} (${dl.sizeLabel || `${dl.size} bytes`})`,
    `Computed SHA256: ${dl.sha256}`,
    '',
    'INTEGRITY NOTICE: No pinned SHA256 checksum is configured for this upstream installer, so automatic verification was NOT performed.',
    'TRANSITIVE DOWNLOAD WARNING: Running this installer will download and execute additional upstream binaries/scripts from the internet.'
  ];
  if (Array.isArray(spec.sideEffects) && spec.sideEffects.length > 0) {
    lines.push('', 'SIDE EFFECTS:');
    for (const se of spec.sideEffects) {
      lines.push(`  - ${se}`);
    }
  }
  if (previewText) {
    lines.push('', '--- Script Preview (first lines) ---', previewText);
  }
  return lines.join('\n');
}

/**
 * V6: Validates & parses package import JSON for both Windows (winget) and Linux (pacman/AUR).
 */
const OFFICIAL_WINGET_SOURCES = new Set(['winget', 'msstore']);
const MAX_IMPORT_BYTES = 512 * 1024;
const MAX_IMPORT_PACKAGES = 100;

function parseAndValidateImportJson(rawText, platform = process.platform, validators = {}) {
  const { isValidWingetId, isValidArchPkgName, resolveLinuxPkg } = validators;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Import file is empty.' };
  }
  if (Buffer.byteLength(rawText, 'utf8') > MAX_IMPORT_BYTES) {
    return { ok: false, error: `Import JSON exceeds maximum allowed size (${MAX_IMPORT_BYTES / 1024} KB).` };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch (err) {
    return { ok: false, error: `Invalid JSON syntax: ${err.message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Import JSON root must be an object.' };
  }

  const packages = [];
  const seen = new Set();
  const sources = [];
  const unknownSources = [];

  if (platform === 'linux') {
    if (Array.isArray(parsed.packages)) {
      sources.push('arch-list');
      for (const item of parsed.packages) {
        if (typeof item !== 'string') return { ok: false, error: 'Invalid non-string package entry in JSON.' };
        const mapped = typeof resolveLinuxPkg === 'function' ? resolveLinuxPkg(item) : item.trim();
        if (!mapped || (typeof isValidArchPkgName === 'function' && !isValidArchPkgName(mapped))) {
          return { ok: false, error: `Invalid Linux package name: ${stripDangerousUnicode(item).slice(0, 40)}` };
        }
        if (!seen.has(mapped)) { seen.add(mapped); packages.push(mapped); }
      }
    } else if (Array.isArray(parsed.Sources)) {
      for (const s of parsed.Sources) {
        const sName = String((s && s.SourceDetails && s.SourceDetails.Name) || 'unknown').trim();
        if (sName && !sources.includes(sName)) sources.push(sName);
        if (!OFFICIAL_WINGET_SOURCES.has(sName.toLowerCase()) && !unknownSources.includes(sName)) {
          unknownSources.push(sName);
        }
        if (!s || !Array.isArray(s.Packages)) continue;
        for (const p of s.Packages) {
          const id = p && (p.PackageIdentifier || p.id);
          if (typeof id !== 'string') return { ok: false, error: 'Invalid package identifier in Sources.' };
          const mapped = typeof resolveLinuxPkg === 'function' ? resolveLinuxPkg(id) : id.trim();
          if (mapped && !seen.has(mapped)) { seen.add(mapped); packages.push(mapped); }
        }
      }
    } else {
      return { ok: false, error: 'JSON must contain a "packages" array or winget "Sources" array.' };
    }
  } else {
    // Windows winget import
    if (!Array.isArray(parsed.Sources)) {
      return { ok: false, error: 'Invalid Winget export JSON: missing "Sources" array.' };
    }
    for (const s of parsed.Sources) {
      if (!s || typeof s !== 'object') return { ok: false, error: 'Invalid source object in Sources array.' };
      const sName = String((s.SourceDetails && s.SourceDetails.Name) || '').trim() || 'unknown';
      if (!sources.includes(sName)) sources.push(sName);
      if (!OFFICIAL_WINGET_SOURCES.has(sName.toLowerCase()) && !unknownSources.includes(sName)) {
        unknownSources.push(sName);
      }
      if (!Array.isArray(s.Packages)) continue;
      for (const p of s.Packages) {
        const id = p && (p.PackageIdentifier || p.id);
        if (typeof id !== 'string' || (typeof isValidWingetId === 'function' && !isValidWingetId(id))) {
          return { ok: false, error: `Invalid Winget package identifier: ${stripDangerousUnicode(id).slice(0, 40)}` };
        }
        if (!seen.has(id)) { seen.add(id); packages.push(id); }
      }
    }
  }

  if (packages.length === 0) {
    return { ok: false, error: 'No valid packages found in import JSON.' };
  }
  if (packages.length > MAX_IMPORT_PACKAGES) {
    return { ok: false, error: `Import JSON exceeds maximum of ${MAX_IMPORT_PACKAGES} packages (found ${packages.length}).` };
  }

  return { ok: true, packages, sources, unknownSources };
}

/**
 * V7: Checks whether Electron safeStorage provides real OS keyring encryption.
 * On Linux, Electron's `basic_text` backend uses a hardcoded password and MUST NOT be used to persist tokens!
 */
function canPersistTokenSafely(safeStorageObj, platform = process.platform) {
  if (!safeStorageObj || typeof safeStorageObj.isEncryptionAvailable !== 'function') {
    return { ok: false, backend: 'unavailable', reason: 'safeStorage API unavailable' };
  }
  let available = false;
  try {
    available = Boolean(safeStorageObj.isEncryptionAvailable());
  } catch {
    return { ok: false, backend: 'error', reason: 'safeStorage check failed' };
  }
  if (!available) {
    return { ok: false, backend: 'unavailable', reason: 'OS encryption unavailable' };
  }
  if (platform === 'linux') {
    let backend = 'unknown';
    if (typeof safeStorageObj.getSelectedStorageBackend === 'function') {
      try { backend = String(safeStorageObj.getSelectedStorageBackend() || 'unknown'); } catch { backend = 'unknown'; }
    }
    if (backend === 'basic_text' || backend === 'unknown') {
      return {
        ok: false,
        backend,
        reason: `Linux safeStorage backend "${backend}" does not provide real keyring encryption; keeping token in memory only.`
      };
    }
    return { ok: true, backend };
  }
  return { ok: true, backend: platform };
}

/**
 * V8: Detects shell interpreters and sensitive system binaries that must not be added silently as custom games.
 */
const SENSITIVE_SYSTEM_BINARIES = new Set([
  'cmd.exe', 'powershell.exe', 'pwsh.exe', 'wscript.exe', 'cscript.exe', 'mshta.exe',
  'rundll32.exe', 'regsvr32.exe', 'msiexec.exe', 'regedit.exe', 'reg.exe', 'schtasks.exe',
  'net.exe', 'net1.exe', 'sc.exe', 'wmic.exe', 'certutil.exe', 'bitsadmin.exe', 'curl.exe',
  'sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'csh', 'tcsh', 'sudo', 'pkexec', 'su',
  'python', 'python3', 'perl', 'ruby', 'node', 'php', 'curl', 'wget'
]);

function isSensitiveSystemBinary(exePath) {
  if (typeof exePath !== 'string' || !exePath.trim()) return false;
  const base = path.win32.basename(path.posix.basename(exePath.trim())).toLowerCase();
  if (SENSITIVE_SYSTEM_BINARIES.has(base)) return true;
  if (/^python3(\.\d+)?(\.exe)?$/.test(base)) return true;
  return false;
}

/**
 * V25: Masks tokens, Authorization headers, and inline shell commands before exporting diagnostics.
 */
function maskSensitiveLogText(rawText) {
  return String(rawText || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/(PANEL_TOKEN|GITHUB_TOKEN|DISCORD_TOKEN|FLUXER_BOT_TOKEN|Authorization)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/(\[meta\]\s+(?:PS>|\$)\s+).+/g, '$1[COMMAND REDACTED FOR DIAGNOSTICS]');
}

/**
 * V25: Bounded fetch wrapper with AbortSignal timeout and byte cap.
 */
async function fetchWithLimits(url, options = {}, limits = {}, fetchFn = fetch) {
  const { timeoutMs = 15000, maxBytes = 2 * 1024 * 1024 } = limits;
  const mergedOpts = { ...options };
  if (!mergedOpts.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    mergedOpts.signal = AbortSignal.timeout(timeoutMs);
  }
  const res = await fetchFn(url, mergedOpts);
  const contentLen = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : 0);
  if (contentLen > maxBytes) {
    throw new Error(`Response exceeds size limit (${maxBytes} bytes).`);
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = typeof res.text === 'function' ? await res.text() : '';
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Response exceeds size limit (${maxBytes} bytes).`);
    }
    return { ok: res.ok, status: res.status, headers: res.headers, text };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { reader.cancel(); } catch {}
      throw new Error(`Response exceeded size limit (${maxBytes} bytes).`);
    }
    chunks.push(Buffer.from(value));
  }
  return { ok: res.ok, status: res.status, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') };
}

/**
 * V20: Evaluates aggregated batch exit results cleanly.
 */
function summarizeBatchResults(results) {
  const list = Array.isArray(results) ? results : [];
  const succeeded = list.filter((r) => r && r.code === 0).map((r) => r.id);
  const failed = list.filter((r) => !r || r.code !== 0).map((r) => ({ id: r ? r.id : 'unknown', code: r ? r.code : -1 }));
  return {
    ok: failed.length === 0 && succeeded.length > 0,
    partial: succeeded.length > 0 && failed.length > 0,
    succeeded,
    failed
  };
}

/**
 * V21: Detects legacy unsafe scheduled cleanup commands (unbounded TEMP or rm -rf thumbnails).
 */
function isLegacyUnsafeScheduleTask(taskOutput, platform = process.platform) {
  const s = String(taskOutput || '');
  if (platform === 'linux') {
    return /rm\s+-rf\s+.*thumbnails\/\*/i.test(s);
  }
  return /Remove-Item\s+-Path\s+\$env:TEMP\\\*\s+-Recurse/i.test(s) && !/weekly-temp-clean\.ps1/i.test(s);
}

/**
 * V11: Platform-aware human descriptions for template tweak/bloat/system keys.
 */
const TPL_KEY_DESCRIPTIONS = {
  win32: {
    tweaks: {
      power: 'Activate Ultimate/High Performance power plan (powercfg)',
      sticky: 'Disable Sticky/Toggle/Filter Keys hotkeys (HKCU registry)',
      ads: 'Disable Windows Start/Lockscreen suggestions & advertising ID',
      tele: 'Reduce Windows diagnostic telemetry (HKLM policy)',
      devmode: 'Enable Windows Developer Mode (HKLM AppModelUnlock)',
      wu_pause_7: 'Pause Windows Update for 7 days',
      wu_block_drivers: 'Exclude driver updates from Windows Update'
    },
    bloatware: {
      bing: 'Uninstall Bing News & Weather (Remove-AppxPackage)',
      clipchamp: 'Uninstall Microsoft Clipchamp',
      solitaire: 'Uninstall Microsoft Solitaire Collection',
      teams: 'Uninstall Microsoft Teams',
      feedback: 'Uninstall Windows Feedback Hub & Tips',
      cortana: 'Uninstall Cortana & Copilot'
    },
    systemActions: {
      restore_point: 'Create Windows System Restore Point (requires Admin)',
      clean_temp: 'Clean Windows %TEMP% folder (skips symlinks/junctions)',
      flush_dns: 'Flush DNS cache (ipconfig /flushdns)',
      empty_bin: 'Empty Windows Recycle Bin',
      vcredist: 'Install Visual C++ Redistributable (x64 & x86)',
      dotnet8: 'Install .NET 8 Desktop Runtime',
      directx: 'Install DirectX End-User Runtime',
      upgrade_all: 'Upgrade all installed apps (winget upgrade --all)'
    }
  },
  linux: {
    tweaks: {
      power: 'Switch CPU power profile to performance (powerprofilesctl)',
      sticky: 'Enable GameMode user daemon (systemctl --user)',
      ads: 'Enable periodic SSD TRIM (fstrim.timer via pkexec)',
      tele: 'Reduce journald storage cap to 200M (/etc/systemd/journald.conf.d)',
      devmode: 'Install developer toolchain: base-devel + git (pkexec pacman -S)',
      wu_pause_7: 'Clean Pacman cache keeping last 2 versions (paccache -rk2)',
      wu_block_drivers: 'Re-rank Arch/CachyOS mirrorlist (cachyos-rate-mirrors / rate-mirrors)'
    },
    bloatware: {
      bing: 'DESTRUCTIVE: Remove all orphan packages (pkexec pacman -Rns)',
      clipchamp: 'Clear uninstalled pacman package cache (paccache -ruk0)',
      solitaire: 'Trim systemd journal to 100 MB (pkexec journalctl)',
      teams: 'Clear user thumbnail cache (~/.cache/thumbnails)',
      feedback: 'Delete systemd coredumps (/var/lib/systemd/coredump)',
      cortana: 'Uninstall unused Flatpak runtimes (flatpak uninstall --unused)'
    },
    systemActions: {
      restore_point: 'Create Snapper / Timeshift system snapshot (pkexec)',
      clean_temp: 'Clean user thumbnail/cache directories (skips symlinks)',
      flush_dns: 'Flush systemd-resolved DNS cache / restart NetworkManager',
      empty_bin: 'Empty user Trash (~/.local/share/Trash)',
      vcredist: 'Install CachyOS Gaming Meta / Wine / Vulkan libs (pkexec pacman)',
      dotnet8: 'Install .NET Runtime & SDK (pkexec pacman)',
      directx: 'Install Vulkan Tools, VKD3D & MangoHud (pkexec pacman)',
      upgrade_all: 'Full system upgrade (pacman -Syu) + separate AUR confirmation'
    }
  }
};

function formatPlatformTemplatePreview(tpl, platform = process.platform) {
  const platKey = platform === 'linux' ? 'linux' : 'win32';
  const descMap = TPL_KEY_DESCRIPTIONS[platKey];
  const srcMap = {
    local: 'Local (Own)',
    community: 'Community (Untrusted)',
    imported: 'Imported JSON (Untrusted)',
    official: 'Velt Official'
  };
  const safeName = stripDangerousUnicode(tpl.name || 'Unnamed');
  const safeAuthor = stripDangerousUnicode(tpl.author || 'unknown');
  const lines = [
    `Template: ${safeName}`,
    `Source: ${srcMap[tpl.source] || tpl.source || 'Untrusted'} | Author: ${safeAuthor} | Platform: ${platKey === 'linux' ? 'Linux / CachyOS' : 'Windows'}`
  ];

  if (tpl.apps && tpl.apps.length) {
    lines.push(`\nApps (${tpl.apps.length}):`);
    lines.push(`  - ${tpl.apps.map(stripDangerousUnicode).join(', ')}`);
  }
  const twKeys = Object.keys(tpl.tweaks || {}).filter((k) => tpl.tweaks[k]);
  if (twKeys.length) {
    lines.push(`\nTweaks (${twKeys.length}):`);
    for (const k of twKeys) {
      lines.push(`  - ${k}: ${descMap.tweaks[k] || k}`);
    }
  }
  if (tpl.bloatware && tpl.bloatware.length) {
    lines.push(`\nDebloat / Cleanup (${tpl.bloatware.length}):`);
    for (const b of tpl.bloatware) {
      lines.push(`  - ${b}: ${descMap.bloatware[b] || b}`);
    }
  }
  if (tpl.dns) {
    lines.push(`\nDNS Preset:\n  - ${stripDangerousUnicode(tpl.dns)}`);
  }
  if (tpl.systemActions && tpl.systemActions.length) {
    lines.push(`\nSystem Actions (${tpl.systemActions.length}):`);
    for (const s of tpl.systemActions) {
      lines.push(`  - ${s}: ${descMap.systemActions[s] || s}`);
    }
  }
  if (tpl.commands && tpl.commands.length) {
    lines.push(`\nCustom Commands (${tpl.commands.length}):`);
    tpl.commands.forEach((c, i) => {
      const prep = prepareTemplateCommandExecution(c, platform);
      const tag = prep.ok ? `[${prep.actualShell}]` : `[BLOCKED: ${c.shell} != ${platKey}]`;
      lines.push(`  ${i + 1}. ${tag} ${stripDangerousUnicode(c.cmd)}`);
    });
  }
  return lines.join('\n');
}

/**
 * V15: Single OAuth poll step with pre/post cancellation & deadline checks (unit-testable).
 */
async function runOAuthPollStep({ workerBase, state, deadline, isStillActive, fetchFn = fetch, appVersion = '2.6.7' }) {
  if (!isStillActive()) return { status: 'canceled' };
  if (Date.now() > deadline) return { status: 'timeout' };

  const res = await fetchFn(`${workerBase}/auth/desktop-poll?state=${encodeURIComponent(state)}`, {
    headers: { Accept: 'application/json', 'User-Agent': `Velt-App/${appVersion}` },
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(10000) : undefined
  });

  if (!isStillActive()) return { status: 'canceled' };
  if (Date.now() > deadline) return { status: 'timeout' };

  if (res.status === 404) return { status: 'outdated' };
  if (res.status >= 500) {
    const errData = await res.json().catch(() => ({}));
    return { status: 'server_error', code: res.status, error: errData.error || 'Server error' };
  }
  if (!res.ok) return { status: 'pending' };

  const data = await res.json().catch(() => ({}));
  // Re-check active flow & deadline AFTER awaiting json()!
  if (!isStillActive()) return { status: 'canceled' };
  if (Date.now() > deadline) return { status: 'timeout' };

  if (data && data.ok && data.ready && data.access_token && data.user && data.user.login) {
    return { status: 'ready', access_token: data.access_token, user: data.user };
  }
  return { status: 'pending' };
}


/**
 * Extracts a normalized version string from Windows PE FileVersionInfo (e.g. "2.6.7.0" -> "2.6.7.0")
 * and verifies that the downloaded installer binary is strictly newer than currentVersion
 * and matches expectedReleaseVersion (prevents stale/mismatched release assets from downgrading Velt).
 */
function verifyInstallerBinaryVersion(rawBinaryVersion, currentVersion, expectedReleaseVersion, compareVersionsFn) {
  const m = String(rawBinaryVersion || '').trim().match(/^v?(\d+\.\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)/i);
  if (!m) {
    return {
      ok: false,
      binaryVersion: null,
      error: 'Blocked update: could not verify embedded version of the downloaded installer.'
    };
  }
  const binaryVersion = m[1];
  if (compareVersionsFn(binaryVersion, currentVersion) <= 0) {
    return {
      ok: false,
      binaryVersion,
      error: `Blocked downgrade: downloaded installer is v${binaryVersion}, which is not newer than installed v${currentVersion}.`
    };
  }
  if (expectedReleaseVersion && compareVersionsFn(binaryVersion, expectedReleaseVersion) !== 0) {
    return {
      ok: false,
      binaryVersion,
      error: `Blocked mismatched installer: release expects v${expectedReleaseVersion}, but downloaded installer contains v${binaryVersion}.`
    };
  }
  return { ok: true, binaryVersion };
}

module.exports = {
  verifyInstallerBinaryVersion,
  stripDangerousUnicode,
  sanitizeCommunityAuthor,
  resolveAuthoritativeTemplateSource,
  prepareTemplateCommandExecution,
  buildLinuxSpicetifyPermCmd,
  verifyDownloadHash,
  buildDownloadConfirmDetail,
  parseAndValidateImportJson,
  canPersistTokenSafely,
  isSensitiveSystemBinary,
  maskSensitiveLogText,
  fetchWithLimits,
  summarizeBatchResults,
  isLegacyUnsafeScheduleTask,
  formatPlatformTemplatePreview,
  runOAuthPollStep
};
