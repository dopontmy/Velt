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
  validateSettingsPatch
} = require('../lib/core-utils');
const { parseHash, isAllowedGithubUrl } = require('../updater-verify');
const { filterSafeRelaunchArgs } = require('../admin-helper');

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
