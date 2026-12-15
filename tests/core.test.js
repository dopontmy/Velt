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
  parseSteamAcfManifest
} = require('../lib/core-utils');
const { parseHash } = require('../updater-verify');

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
