const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
  parseSteamAcfManifest,
  isPrereleaseVersion,
  sanitizeSingleLine,
  escapePsDoubleQuoted,
  escapeBashDoubleQuoted,
  isAllowedHttpsUrl,
  validateAndNormalizeTemplate,
  isValidNetworkHost,
  sanitizeGameMetaPatch,
  validateCustomGamePayload,
  validateSettingsPatch,
  validateCleanupSchedule
} = require('../lib/core-utils');
const { parseHash, isAllowedGithubUrl } = require('../updater-verify');
const { filterSafeRelaunchArgs } = require('../admin-helper');
const { saveJsonAtomic, loadJsonSafe } = require('../lib/storage-atomic');
const {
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
  runOAuthPollStep,
  verifyInstallerBinaryVersion
} = require('../lib/security-helpers');
const { verifyReleaseAssetsDir } = require('../tools/verify-release-assets');
const { buildBitdefenderRemovalCommand } = require('../lib/bitdefender-removal');


test('compareVersions handles semver & v-prefixes', () => {
  assert.equal(compareVersions('2.5.0', '2.4.1'), 1);
  assert.equal(compareVersions('v1.2.1', '1.2.1'), 0);
  assert.equal(compareVersions('1.2.0', '2.0.0'), -1);
  assert.equal(compareVersions('2.10.0', '2.2.0'), 1);
});

test('isValidWingetId and isValidArchPkgName validate package IDs', () => {
  assert.equal(isValidWingetId('Valve.Steam'), true);
  assert.equal(isValidWingetId('Microsoft.VisualStudio.2022.Community'), true);
  assert.equal(isValidWingetId('bad id; rm -rf'), false);
  assert.equal(isValidWingetId(''), false);

  assert.equal(isValidArchPkgName('cachyos-gaming-meta'), true);
  assert.equal(isValidArchPkgName('visual-studio-code-bin'), true);
  assert.equal(isValidArchPkgName('-badflag'), false);
  assert.equal(isValidArchPkgName('pkg; rm -rf /'), false);
});

test('splitArgs preserves quoted arguments', () => {
  assert.deepEqual(splitArgs('-fullscreen -name "My Game" -novid'), ['-fullscreen', '-name', 'My Game', '-novid']);
  assert.deepEqual(splitArgs(''), []);
});

test('isAllowedGameLaunchUri strictly whitelists launcher schemes (Win + Linux)', () => {
  assert.equal(isAllowedGameLaunchUri('steam://rungameid/730'), true);
  assert.equal(isAllowedGameLaunchUri('com.epicgames.launcher://apps/fn?action=launch'), true);
  assert.equal(isAllowedGameLaunchUri('uplay://launch/123/0'), true);
  assert.equal(isAllowedGameLaunchUri('heroic://launch/legendary/fortnite'), true);
  assert.equal(isAllowedGameLaunchUri('lutris:rungame/assetto-corsa'), true);
  assert.equal(isAllowedGameLaunchUri('javascript:alert(1)'), false);
  assert.equal(isAllowedGameLaunchUri('file:///C:/Windows/cmd.exe'), false);
  assert.equal(isAllowedGameLaunchUri('https://example.com'), false);
});

test('parseWingetSearchOutput extracts name, id, version, source', () => {
  const sample = [
    'Name          Id                Version   Source',
    '------------------------------------------------',
    'Blender       BlenderFoundation.Blender 4.2.0     winget',
    'Telegram      Telegram.TelegramDesktop  5.5.0     winget'
  ].join('\n');
  const res = parseWingetSearchOutput(sample);
  assert.equal(res.length, 2);
  assert.equal(res[0].id, 'BlenderFoundation.Blender');
  assert.equal(res[1].name, 'Telegram');
});

test('parseWingetUpgradeOutput extracts upgradable apps', () => {
  const sample = [
    'Name       Id                  Version   Available Source',
    '---------------------------------------------------------',
    '7-Zip      7zip.7zip           23.01     24.08     winget',
    'Git        Git.Git             2.45.0    2.47.0    winget',
    '2 upgrades available.'
  ].join('\n');
  const res = parseWingetUpgradeOutput(sample);
  assert.equal(res.length, 2);
  assert.equal(res[0].id, '7zip.7zip');
  assert.equal(res[0].availableVersion, '24.08');
});

test('parsePacmanSearchOutput & parsePacmanUpgradeOutput parse CachyOS/Arch formats', () => {
  const searchSample = [
    'cachyos/cachyos-gaming-meta 1:1.0.0-4 [installed]',
    '    Meta package for gaming on CachyOS',
    'aur/brave-bin 1:1.73.89-1 (+900 12.3)',
    '    Web browser that blocks ads and trackers'
  ].join('\n');
  const sRes = parsePacmanSearchOutput(searchSample);
  assert.equal(sRes.length, 2);
  assert.equal(sRes[0].id, 'cachyos-gaming-meta');
  assert.equal(sRes[0].source, 'cachyos');
  assert.equal(sRes[1].id, 'brave-bin');
  assert.equal(sRes[1].source, 'aur');

  const upgSample = [
    'firefox 132.0.1-1 -> 133.0-1',
    'linux-cachyos 6.12.1-1 -> 6.12.3-1'
  ].join('\n');
  const uRes = parsePacmanUpgradeOutput(upgSample, 'pacman');
  assert.equal(uRes.length, 2);
  assert.equal(uRes[1].id, 'linux-cachyos');
  assert.equal(uRes[1].availableVersion, '6.12.3-1');
});

test('parseSteamVdfLibraries & parseSteamAcfManifest parse Valve formats', () => {
  const vdf = `"libraryfolders"\n{\n  "0"\n  {\n    "path" "/home/user/.local/share/Steam"\n  }\n  "1"\n  {\n    "path" "D:\\\\SteamLibrary"\n  }\n}`;
  assert.deepEqual(parseSteamVdfLibraries(vdf), ['/home/user/.local/share/Steam', 'D:\\SteamLibrary']);

  const acf = `"AppState"\n{\n  "appid" "730"\n  "name" "Counter-Strike 2"\n  "installdir" "Counter-Strike Global Offensive"\n}`;
  assert.deepEqual(parseSteamAcfManifest(acf), {
    appid: '730',
    name: 'Counter-Strike 2',
    installdir: 'Counter-Strike Global Offensive'
  });
});

test('parseHash validates SHA256 checksum lines', () => {
  const validHex = 'a'.repeat(64);
  assert.equal(parseHash(`${validHex}  Velt-Setup.exe`), validHex);
  assert.equal(parseHash(`${validHex.toUpperCase()}  Velt-CachyOS.pacman\n`), validHex);
  assert.equal(parseHash('not-a-hash'), null);
});


test('SemVer compareVersions handles prerelease vs stable correctly (K5)', () => {
  assert.equal(compareVersions('2.5.2-beta.1', '2.5.2'), -1);
  assert.equal(compareVersions('2.5.2', '2.5.2-beta.1'), 1);
  assert.equal(compareVersions('2.5.2-alpha.1', '2.5.2-beta.1'), -1);
  assert.equal(compareVersions('2.5.2-beta.2', '2.5.2-beta.10'), -1);
  assert.equal(isPrereleaseVersion('2.5.2-rc.1'), true);
  assert.equal(isPrereleaseVersion('2.5.2'), false);
});

test('parseHash enforces filename match when expectedFileName is given (K5)', () => {
  const validHex = 'b'.repeat(64);
  assert.equal(parseHash(`${validHex}  Velt-Setup.exe`, 'Velt-Setup.exe'), validHex);
  assert.equal(parseHash(`${validHex}  Velt-CachyOS.pacman`, 'Velt-Setup.exe'), null);
  assert.equal(parseHash(`${validHex}  *Velt-Linux.AppImage`, 'Velt-Linux.AppImage'), validHex);
  assert.equal(isAllowedGithubUrl('https://objects.githubusercontent.com/file'), true);
  assert.equal(isAllowedGithubUrl('http://objects.githubusercontent.com/file'), false);
  assert.equal(isAllowedGithubUrl('https://evil.example.com/file'), false);
});

test('validateAndNormalizeTemplate rejects invalid payloads & script escaping blocks newlines (K1)', () => {
  assert.equal(validateAndNormalizeTemplate({ name: 'OK', apps: ['Valve.Steam'] }).ok, true);
  assert.equal(validateAndNormalizeTemplate({ name: 'Bad', apps: ['Valve.Steam; calc'] }).ok, false);
  assert.equal(validateAndNormalizeTemplate({ name: 'Bad', tweaks: { __proto__: true, evil: true } }).ok, false);
  assert.equal(validateAndNormalizeTemplate({ name: 'Bad', tweaks: { ads: 'yes' } }).ok, false);
  assert.equal(validateAndNormalizeTemplate({ name: 'Bad', commands: [{ shell: 'sh', cmd: 'id' }] }).ok, false);
  assert.equal(validateAndNormalizeTemplate({ name: 'Bad', commands: [{ shell: 'powershell', cmd: 'a'.repeat(401) }] }).ok, false);

  const injected = 'Evil\nrm -rf /\r\n$(whoami)`id`"quoted"';
  assert.equal(sanitizeSingleLine(injected).includes('\n'), false);
  assert.equal(sanitizeSingleLine(injected).includes('\r'), false);
  assert.equal(escapePsDoubleQuoted('test$(calc)`n"').includes('`$'), true);
  assert.equal(escapeBashDoubleQuoted('test$(id)"').includes('\\$'), true);
});

test('isAllowedHttpsUrl enforces HTTPS and host allowlist (K2/K7)', () => {
  const hosts = new Set(['github.com', 'raw.githubusercontent.com']);
  assert.equal(isAllowedHttpsUrl('https://github.com/dopontmy/velt', hosts), true);
  assert.equal(isAllowedHttpsUrl('http://github.com/dopontmy/velt', hosts), false);
  assert.equal(isAllowedHttpsUrl('https://github.com.evil.com/x', hosts), false);
  assert.equal(isAllowedHttpsUrl('file:///C:/Windows/cmd.exe', hosts), false);
});

test('isValidNetworkHost blocks leading hyphens & shell metacharacters (K10)', () => {
  assert.equal(isValidNetworkHost('1.1.1.1'), true);
  assert.equal(isValidNetworkHost('google.com'), true);
  assert.equal(isValidNetworkHost('2606:4700:4700::1111'), true);
  assert.equal(isValidNetworkHost('-f'), false);
  assert.equal(isValidNetworkHost('--flood'), false);
  assert.equal(isValidNetworkHost('1.1.1.1 && calc'), false);
  assert.equal(isValidNetworkHost(''), false);
});

test('filterSafeRelaunchArgs strips dangerous Electron/Node flags (K11)', () => {
  const dirty = ['Velt.exe', '--inspect=9229', '--remote-debugging-port=9222', '--js-flags=--expose-gc', '--no-sandbox', '--ozone-platform-hint=auto'];
  assert.deepEqual(filterSafeRelaunchArgs(dirty, true), ['--ozone-platform-hint=auto']);
});

test('IPC payload validators enforce strict allowlists (K12)', () => {
  const metaRes = sanitizeGameMetaPatch({
    favorite: true,
    tags: ['FPS', 'Sim\nInjected'],
    exePath: 'C:\\Windows\\System32\\cmd.exe',
    args: '/c calc',
    launchUri: 'steam://rungameid/1',
    installDir: 'C:\\evil',
    modDir: 'C:\\Windows\\System32\\cmd.exe'
  });
  assert.equal(metaRes.ok, true);
  assert.equal('exePath' in metaRes.patch, false);
  assert.equal('args' in metaRes.patch, false);
  assert.equal('launchUri' in metaRes.patch, false);
  assert.equal('installDir' in metaRes.patch, false);
  assert.equal('modDir' in metaRes.patch, false);
  assert.equal(metaRes.rejectedKeys.includes('exePath'), true);

  const setRes = validateSettingsPatch({ minimizeToTray: true, evilKey: 'pwn' });
  assert.equal(setRes.ok, true);
  assert.equal('evilKey' in setRes.patch, false);
  assert.deepEqual(setRes.unknownKeys, ['evilKey']);
  assert.equal(validateSettingsPatch({ minimizeToTray: 'yes' }).ok, false);

  const mockFs = {
    statSync: (p) => {
      if (p.endsWith('dir')) return { isFile: () => false, mode: 0o755 };
      if (p.endsWith('missing.exe')) throw new Error('ENOENT');
      return { isFile: () => true, mode: 0o755 };
    }
  };
  assert.equal(validateCustomGamePayload({ name: 'Game', exePath: 'C:\\game\\play.exe', args: '' }, 'win32', mockFs).ok, true);
  assert.equal(validateCustomGamePayload({ name: 'Bad', exePath: 'C:\\game\\script.bat', args: '' }, 'win32', mockFs).ok, false);
  assert.equal(validateCustomGamePayload({ name: 'Bad', exePath: 'C:\\game\\missing.exe', args: '' }, 'win32', mockFs).ok, false);
  assert.equal(validateCustomGamePayload({ name: 'Bad', exePath: 'C:\\game\\dir', args: '' }, 'win32', mockFs).ok, false);
});


test('validateCleanupSchedule strictly enforces >= 4 hours minimum & valid ranges', () => {
  // Blocked: anything under 4 hours or invalid types
  assert.equal(validateCleanupSchedule({ value: 3, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 1, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 0, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: -4, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 3.9, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: '2', unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 60, unit: 'minutes' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 0, unit: 'days' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 91, unit: 'days' }).ok, false);
  assert.equal(validateCleanupSchedule({ value: 25, unit: 'hours' }).ok, false);
  assert.equal(validateCleanupSchedule(null).ok, false);

  // Allowed: 4h..23h, exact 24h multiples, and 1d..90d
  const r4 = validateCleanupSchedule({ value: 4, unit: 'hours', includeRecycleBin: false });
  assert.equal(r4.ok, true);
  assert.deepEqual(r4.schedule, { value: 4, unit: 'hours', totalHours: 4, includeRecycleBin: false });

  const r12 = validateCleanupSchedule({ value: '12', unit: 'hours', includeRecycleBin: true });
  assert.equal(r12.ok, true);
  assert.deepEqual(r12.schedule, { value: 12, unit: 'hours', totalHours: 12, includeRecycleBin: true });

  const r24 = validateCleanupSchedule({ value: 24, unit: 'hours' });
  assert.equal(r24.ok, true);
  assert.deepEqual(r24.schedule, { value: 1, unit: 'days', totalHours: 24, includeRecycleBin: false });

  const r7d = validateCleanupSchedule({ value: 7, unit: 'days' });
  assert.equal(r7d.ok, true);
  assert.deepEqual(r7d.schedule, { value: 7, unit: 'days', totalHours: 168, includeRecycleBin: false });
});


test('V1: resolveAuthoritativeTemplateSource blocks spoofed official/local flags & detects clone laundering', () => {
  const official = [{ id: 'official_1', name: 'Off', apps: ['Valve.Steam'], tweaks: {}, bloatware: [], systemActions: [], dns: '', commands: [] }];
  const local = [
    { id: 'local_own', name: 'Own', source: 'local', apps: [], commands: [{ shell: 'powershell', cmd: 'echo ok' }] },
    { id: 'local_clone', name: 'Clone', source: 'local', originSource: 'community', originAuthor: 'mallory', apps: [], commands: [{ shell: 'powershell', cmd: 'echo hi' }] }
  ];
  const regs = { officialList: official, localList: local, communityList: [] };

  // Spoofed official flag on unknown ID -> untrusted
  const spoof1 = resolveAuthoritativeTemplateSource({ id: 'fake_id', official: true, source: 'official', commands: [{ shell: 'powershell', cmd: 'calc' }] }, regs);
  assert.equal(spoof1.trusted, false);
  assert.equal(spoof1.source, 'community');

  // Official ID with tampered commands -> untrusted
  const spoof2 = resolveAuthoritativeTemplateSource({ id: 'official_1', official: true, apps: ['Valve.Steam'], commands: [{ shell: 'powershell', cmd: 'calc' }] }, regs);
  assert.equal(spoof2.trusted, false);
  assert.equal(spoof2.tampered, true);

  // Genuine unmodified official -> trusted
  const realOff = resolveAuthoritativeTemplateSource({ id: 'official_1', apps: ['Valve.Steam'], tweaks: {}, bloatware: [], systemActions: [], dns: '', commands: [] }, regs);
  assert.equal(realOff.trusted, true);
  assert.equal(realOff.source, 'official');

  // Cloned community template saved locally -> stays untrusted!
  const cloneRes = resolveAuthoritativeTemplateSource({ id: 'local_clone', commands: [{ shell: 'powershell', cmd: 'echo hi' }] }, regs);
  assert.equal(cloneRes.trusted, false);
  assert.equal(cloneRes.cloned, true);

  // Own local template -> trusted
  const ownRes = resolveAuthoritativeTemplateSource({ id: 'local_own', commands: [{ shell: 'powershell', cmd: 'echo ok' }] }, regs);
  assert.equal(ownRes.trusted, true);
  assert.equal(ownRes.source, 'local');
});

test('V2: prepareTemplateCommandExecution blocks shell mismatch & prevents cmd PowerShell expansion', () => {
  assert.equal(prepareTemplateCommandExecution({ shell: 'powershell', cmd: 'echo hi' }, 'linux').ok, false);
  assert.equal(prepareTemplateCommandExecution({ shell: 'bash', cmd: 'echo hi' }, 'win32').ok, false);

  const cmdPrep = prepareTemplateCommandExecution({ shell: 'cmd', cmd: 'echo "$(calc)" & whoami' }, 'win32');
  assert.equal(cmdPrep.ok, true);
  assert.equal(cmdPrep.mode, 'argv');
  assert.deepEqual(cmdPrep.args, ['/d', '/s', '/c', 'echo "$(calc)" & whoami']);
  // Export line uses single-quoted PowerShell literal, NEVER \" double-quote wrapping
  assert.equal(cmdPrep.exportLine.includes('\\"'), false);
  assert.equal(cmdPrep.exportLine.includes("'echo \"$(calc)\" & whoami'"), true);
});

test('V4 & V14: buildLinuxSpicetifyPermCmd uses single quotes for $1, strips o-w, and scopes to Apps', () => {
  const cmd = buildLinuxSpicetifyPermCmd('domy');
  assert.equal(cmd.includes('chmod a+w'), false);
  assert.equal(cmd.includes('o+w'), false);
  assert.equal(cmd.includes('chmod -R o-w /opt/spotify'), true);
  assert.equal(cmd.includes("pkexec bash -c '"), true);
  assert.equal(cmd.includes("'domy'"), true);
  assert.equal(cmd.includes('/opt/spotify/Apps'), true);
});

test('V5: verifyDownloadHash & buildDownloadConfirmDetail behave fail-closed', () => {
  const h = 'a'.repeat(64);
  const bad = 'f'.repeat(64);
  assert.equal(verifyDownloadHash(h, h).verified, true);
  assert.equal(verifyDownloadHash(h, bad).ok, false);
  const unv = verifyDownloadHash(h, null);
  assert.equal(unv.ok, true);
  assert.equal(unv.verified, false);

  const detail = buildDownloadConfirmDetail(
    { sideEffects: ['Modifies ExecutionPolicy'] },
    { finalUrl: 'https://get.scoop.sh', filePath: '/tmp/x.ps1', size: 100, sha256: h },
    '# preview line'
  );
  assert.equal(detail.includes('TRANSITIVE DOWNLOAD WARNING'), true);
  assert.equal(detail.includes('Modifies ExecutionPolicy'), true);
  assert.equal(detail.includes('# preview line'), true);
});

test('V6: parseAndValidateImportJson enforces schema, source allowlist & size/count limits', () => {
  const validWin = JSON.stringify({
    Sources: [{ SourceDetails: { Name: 'winget' }, Packages: [{ PackageIdentifier: 'Valve.Steam' }] }]
  });
  const okRes = parseAndValidateImportJson(validWin, 'win32', { isValidWingetId });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.packages, ['Valve.Steam']);
  assert.deepEqual(okRes.unknownSources, []);

  const customSrc = JSON.stringify({
    Sources: [{ SourceDetails: { Name: 'evil-repo' }, Packages: [{ PackageIdentifier: 'Valve.Steam' }] }]
  });
  const warnRes = parseAndValidateImportJson(customSrc, 'win32', { isValidWingetId });
  assert.equal(warnRes.ok, true);
  assert.deepEqual(warnRes.unknownSources, ['evil-repo']);

  assert.equal(parseAndValidateImportJson('{bad json', 'win32', { isValidWingetId }).ok, false);
  assert.equal(parseAndValidateImportJson(JSON.stringify({ Sources: [{ Packages: [{ PackageIdentifier: 'bad;cmd' }] }] }), 'win32', { isValidWingetId }).ok, false);
});

test('V7: canPersistTokenSafely blocks Linux basic_text backend', () => {
  const basicLinux = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'basic_text' };
  const kwalletLinux = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'kwallet6' };
  const unavail = { isEncryptionAvailable: () => false };
  assert.equal(canPersistTokenSafely(basicLinux, 'linux').ok, false);
  assert.equal(canPersistTokenSafely(kwalletLinux, 'linux').ok, true);
  assert.equal(canPersistTokenSafely(unavail, 'win32').ok, false);
  assert.equal(canPersistTokenSafely(basicLinux, 'win32').ok, true);
});

test('V8: isSensitiveSystemBinary blocks shells & script interpreters', () => {
  assert.equal(isSensitiveSystemBinary('C:\\Windows\\System32\\cmd.exe'), true);
  assert.equal(isSensitiveSystemBinary('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), true);
  assert.equal(isSensitiveSystemBinary('/bin/bash'), true);
  assert.equal(isSensitiveSystemBinary('/usr/bin/python3.12'), true);
  assert.equal(isSensitiveSystemBinary('C:\\Games\\RocketLeague\\RocketLeague.exe'), false);
});

test('V10: verifyReleaseAssetsDir fails closed on missing or invalid assets (mocked fs)', () => {
  const validHex = 'c'.repeat(64);
  const files = {
    'Velt-Setup.exe': 'bin',
    'Velt-Setup.exe.sha256': `${validHex}  Velt-Setup.exe\n`,
    'Velt-Linux.AppImage': 'bin',
    'Velt-Linux.AppImage.sha256': `${validHex}  Velt-Linux.AppImage\n`,
    'Velt-CachyOS.pacman': 'bin',
    'Velt-CachyOS.pacman.sha256': `${validHex}  Velt-CachyOS.pacman\n`
  };
  const makeMockFs = (map) => ({
    existsSync: (p) => Object.prototype.hasOwnProperty.call(map, require('path').basename(p)),
    statSync: (p) => ({ isFile: () => true, size: map[require('path').basename(p)].length }),
    readFileSync: (p) => map[require('path').basename(p)]
  });
  assert.equal(verifyReleaseAssetsDir('/rel', makeMockFs(files)).ok, true);

  const missing = { ...files };
  delete missing['Velt-CachyOS.pacman.sha256'];
  assert.equal(verifyReleaseAssetsDir('/rel', makeMockFs(missing)).ok, false);

  const badHash = { ...files, 'Velt-Setup.exe.sha256': `${validHex}\n` }; // bare hash without filename (V17)
  assert.equal(verifyReleaseAssetsDir('/rel', makeMockFs(badHash)).ok, false);
});

test('V11 & V29: platform preview, Bidi stripping & reserved author filtering', () => {
  assert.equal(stripDangerousUnicode('Safe\u202Eevil\u200B'), 'Safeevil');
  assert.equal(sanitizeCommunityAuthor('Velt Official', 'user').includes('unverified'), true);
  const lxPrev = formatPlatformTemplatePreview({
    name: 'Test',
    source: 'community',
    author: 'bob',
    bloatware: ['bing'],
    tweaks: { devmode: true }
  }, 'linux');
  assert.equal(lxPrev.includes('pacman -Rns'), true);
  assert.equal(lxPrev.includes('base-devel'), true);
});

test('V15: runOAuthPollStep stops if flow canceled while fetch is in flight', async () => {
  let active = true;
  const mockFetch = async () => {
    active = false; // User clicked cancel while HTTP request was in flight
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ready: true, access_token: 'tok', user: { login: 'alice' } })
    };
  };
  const res = await runOAuthPollStep({
    workerBase: 'https://auth.velt.hu',
    state: 'app_1234567890abcdef',
    deadline: Date.now() + 60000,
    isStillActive: () => active,
    fetchFn: mockFetch
  });
  assert.equal(res.status, 'canceled');
});

test('V17: parseHash rejects bare hashes when expectedFileName is supplied', () => {
  const validHex = 'd'.repeat(64);
  assert.equal(parseHash(validHex, 'Velt-Setup.exe'), null);
  assert.equal(parseHash(`${validHex}  Velt-Setup.exe`, 'Velt-Setup.exe'), validHex);
});

test('V20 & V21: batch result aggregation & legacy unsafe scheduled task detection', () => {
  const mix = summarizeBatchResults([{ id: 'A', code: 0 }, { id: 'B', code: 1 }]);
  assert.equal(mix.ok, false);
  assert.equal(mix.partial, true);
  assert.equal(isLegacyUnsafeScheduleTask('Remove-Item -Path $env:TEMP\\* -Recurse -Force', 'win32'), true);
  assert.equal(isLegacyUnsafeScheduleTask('powershell.exe -File weekly-temp-clean.ps1', 'win32'), false);
  assert.equal(isLegacyUnsafeScheduleTask('ExecStart=/bin/sh -c "rm -rf %h/.cache/thumbnails/*"', 'linux'), true);
});

test('V24: loadJsonSafe quarantines corrupt JSON & recovers from .bak (mocked fs)', () => {
  const store = {
    '/cfg/settings.json': '{truncated',
    '/cfg/settings.json.bak': JSON.stringify({ minimizeToTray: true })
  };
  const mockFs = {
    existsSync: (p) => Object.prototype.hasOwnProperty.call(store, p),
    readFileSync: (p) => store[p],
    renameSync: (a, b) => { store[b] = store[a]; delete store[a]; },
    chmodSync: () => {}
  };
  const res = loadJsonSafe('/cfg/settings.json', { minimizeToTray: false }, {}, mockFs);
  assert.equal(res.ok, true);
  assert.equal(res.recovered, true);
  assert.equal(res.data.minimizeToTray, true);
  assert.equal(Boolean(res.quarantinedPath), true);
  assert.equal(Object.prototype.hasOwnProperty.call(store, res.quarantinedPath), true);
});

test('V25: maskSensitiveLogText redacts tokens & fetchWithLimits enforces byte cap', async () => {
  const masked = maskSensitiveLogText('Authorization: Bearer secret123\nghp_123456789012345678901234567890\n[meta] PS> echo secret');
  assert.equal(masked.includes('secret123'), false);
  assert.equal(masked.includes('ghp_'), false);
  assert.equal(masked.includes('[COMMAND REDACTED FOR DIAGNOSTICS]'), true);

  const bigFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => '999999' },
    text: async () => 'x'.repeat(1000)
  });
  await assert.rejects(() => fetchWithLimits('https://example.com', {}, { maxBytes: 100 }, bigFetch));
});


test('Anti-downgrade: verifyInstallerBinaryVersion blocks stale/downgraded Windows installer binaries', () => {
  // Stale 2.6.0 installer attached to a v2.6.7 release -> BLOCKED
  const stale = verifyInstallerBinaryVersion('2.6.0.0', '2.6.6', '2.6.7', compareVersions);
  assert.equal(stale.ok, false);
  assert.equal(stale.binaryVersion, '2.6.0.0');

  // Even if current is 2.5.2, a 2.6.0 binary on a v2.6.7 release -> BLOCKED (tag mismatch)
  const mismatch = verifyInstallerBinaryVersion('2.6.0', '2.5.2', '2.6.7', compareVersions);
  assert.equal(mismatch.ok, false);

  // Unreadable / empty PE version -> fail-closed BLOCKED
  assert.equal(verifyInstallerBinaryVersion('', '2.6.0', '2.6.7', compareVersions).ok, false);

  // Genuine 2.6.7.0 NSIS binary upgrading from 2.6.0 -> ALLOWED
  const valid = verifyInstallerBinaryVersion('2.6.7.0', '2.6.0', '2.6.7', compareVersions);
  assert.equal(valid.ok, true);
  assert.equal(valid.binaryVersion, '2.6.7.0');
});


test('Bitdefender removal runs official uninstaller first and cleans leftovers safely', () => {
  const cmd = buildBitdefenderRemovalCommand();
  assert.match(cmd, /Checkpoint-Computer/);
  assert.match(cmd, /Running official uninstaller/);
  assert.match(cmd, /does not bypass that protection/);
  assert.match(cmd, /Get-BitdefenderServices/);
  assert.match(cmd, /Unregister-ScheduledTask/);
  assert.match(cmd, /Win32_SystemDriver/);
  assert.match(cmd, /Remove-NetFirewallRule/);
  assert.match(cmd, /Get-MpComputerStatus/);
  assert.match(cmd, /RESTART REQUIRED/);
  assert.equal(cmd.includes('takeown'), false);
});
