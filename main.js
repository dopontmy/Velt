const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, dialog, nativeImage, safeStorage, session } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { verifyInstaller, sha256File, ALLOWED_GITHUB_API_HOSTS, ALLOWED_GITHUB_DOWNLOAD_HOSTS, isAllowedGithubUrl } = require('./updater-verify');
const { isAdmin, relaunchAsAdmin } = require('./admin-helper');
const {
  stripAnsi,
  formatSizeLabel,
  compareVersions,
  isPrereleaseVersion,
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
  sanitizeSingleLine,
  escapePsDoubleQuoted,
  escapeBashDoubleQuoted,
  isAllowedHttpsUrl,
  validateAndNormalizeTemplate,
  formatTemplatePreviewText,
  isValidNetworkHost,
  sanitizeGameMetaPatch,
  validateCustomGamePayload,
  validateSettingsPatch,
  MIN_CLEANUP_INTERVAL_HOURS,
  validateCleanupSchedule
} = require('./lib/core-utils');
const { saveJsonAtomic, loadJsonSafe } = require('./lib/storage-atomic');
const { buildBitdefenderRemovalCommand } = require('./lib/bitdefender-removal');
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
  isLegacyUnsafeScheduleTask,
  formatPlatformTemplatePreview,
  runOAuthPollStep,
  verifyInstallerBinaryVersion
} = require('./lib/security-helpers');

const IS_LINUX = process.platform === 'linux';
const IS_WIN = process.platform === 'win32';

// Single instance lock (V22: retry cleanly during elevated UAC relaunch handoff)
function acquireSingleInstanceLockSync() {
  if (app.requestSingleInstanceLock()) return true;
  if (process.argv.includes('--velt-relaunch-wait')) {
    const sab = new Int32Array(new SharedArrayBuffer(4));
    for (let attempt = 0; attempt < 30; attempt++) {
      try { Atomics.wait(sab, 0, 0, 200); } catch { break; }
      if (app.requestSingleInstanceLock()) return true;
    }
  }
  return false;
}
const gotLock = acquireSingleInstanceLockSync();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (IS_WIN) {
  app.setAppUserModelId('hu.velt.app');
}
if (IS_LINUX) {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

function getDistroName() {
  if (!IS_LINUX) return `${os.type()} ${os.release()}`;
  try {
    const raw = fs.readFileSync('/etc/os-release', 'utf8');
    const m = raw.match(/^PRETTY_NAME=(?:"([^"]+)"|([^\n]+))/m);
    if (m) return (m[1] || m[2] || 'Linux').trim();
  } catch {}
  return 'Linux';
}

const DISTRO_NAME = getDistroName();

function shQuote(str) {
  return `'${String(str || '').replace(/'/g, "'\\''")}'`;
}

const APP_LINKS = {
  github: 'https://github.com/dopontmy',
  website: 'https://velt.hu',
  discord: 'https://dc.velt.hu',
  templatesWeb: 'https://velt.hu/template/',
  support: 'https://github.com/dopontmy/velt/issues',
  spicetifyDocs: 'https://spicetify.app/docs/getting-started',
  spotifyDownload: 'https://www.spotify.com/download/windows/'
};

const CURATED_APPS = [
  { id: 'Brave.Brave', linuxPkg: 'brave-bin', name: 'Brave Browser', category: 'browser', descEn: 'Fast, privacy-focused Chromium browser', descHu: 'Gyors, reklámblokkolós böngésző' },
  { id: 'Mozilla.Firefox', linuxPkg: 'firefox', name: 'Firefox', category: 'browser', descEn: 'Open-source web browser', descHu: 'Nyílt forráskódú böngésző' },
  { id: 'Google.Chrome', linuxPkg: 'google-chrome', name: 'Google Chrome', category: 'browser', descEn: 'Standard Chromium web browser', descHu: 'Népszerű Chromium böngésző' },

  { id: 'Discord.Discord', linuxPkg: 'discord', name: 'Discord', category: 'gaming', descEn: 'Voice, video, and community chat', descHu: 'Hang-, videó- és közösségi chat' },
  { id: 'Valve.Steam', linuxPkg: 'steam', name: 'Steam', category: 'gaming', descEn: 'PC gaming platform and launcher', descHu: 'PC-s játékplatform és indító' },
  { id: 'EpicGames.EpicGamesLauncher', linuxPkg: 'heroic-games-launcher-bin', name: 'Epic Games', nameLinux: 'Heroic (Epic / GOG)', category: 'gaming', descEn: 'Epic Games Store & launcher', descHu: 'Epic Games áruház és indító' },

  { id: 'Spotify.Spotify', linuxPkg: 'spotify', name: 'Spotify', category: 'media', descEn: 'Classic desktop Spotify (Spicetify ready)', descHu: 'Klasszikus asztali Spotify (Spicetify kompatibilis)' },
  { id: 'OBSProject.OBSStudio', linuxPkg: 'obs-studio', name: 'OBS Studio', category: 'media', descEn: 'Streaming and screen recording', descHu: 'Streamelés és képernyőfelvétel' },
  { id: 'VideoLAN.VLC', linuxPkg: 'vlc', name: 'VLC Media Player', category: 'media', descEn: 'Lightweight video & audio player', descHu: 'Mindent lejátszó médialejátszó' },
  { id: 'Audacity.Audacity', linuxPkg: 'audacity', name: 'Audacity', category: 'media', descEn: 'Free multi-track audio editor & recorder', descHu: 'Ingyenes hangszerkesztő és hangrögzítő' },
  { id: 'GIMP.GIMP.3', linuxPkg: 'gimp', name: 'GIMP', category: 'media', descEn: 'Open-source image & photo editor', descHu: 'Ingyenes képszerkesztő (Photoshop alternatíva)' },

  { id: 'RARLab.WinRAR', linuxPkg: 'unrar', name: 'WinRAR', nameLinux: 'UnRAR / Ark', category: 'utility', descEn: 'Popular RAR & ZIP archive manager', descHu: 'Népszerű RAR és ZIP tömörítő' },
  { id: '7zip.7zip', linuxPkg: '7zip', name: '7-Zip', category: 'utility', descEn: 'Fast open-source archiver (ZIP, 7z, RAR)', descHu: 'Gyors nyílt forráskódú tömörítő' },
  { id: 'Piriform.CCleaner', linuxPkg: 'bleachbit', name: 'CCleaner', nameLinux: 'BleachBit', category: 'utility', descEn: 'PC cleaner and maintenance tool', descHu: 'Rendszertisztító és karbantartó' },
  { id: 'voidtools.Everything', linuxPkg: 'fsearch', name: 'Everything', nameLinux: 'FSearch', category: 'utility', descEn: 'Instant file search', descHu: 'Azonnali fájlkereső' },
  { id: 'Microsoft.PowerToys', linuxPkg: 'ulauncher', name: 'PowerToys', nameLinux: 'Ulauncher', category: 'utility', descEn: 'Power-user productivity tools', descHu: 'Hasznos power-user kiegészítő eszközök' },
  { id: 'qBittorrent.qBittorrent', linuxPkg: 'qbittorrent', name: 'qBittorrent', category: 'utility', descEn: 'Lightweight ad-free torrent client', descHu: 'Könnyű, reklámmentes torrent kliens' },

  { id: 'Microsoft.VisualStudio.2022.Community', linuxPkg: 'vscodium-bin', name: 'Visual Studio 2022', nameLinux: 'VSCodium IDE', category: 'dev', descEn: 'Full development IDE', descHu: 'Teljes fejlesztői környezet (IDE)' },
  { id: 'Microsoft.VisualStudioCode', linuxPkg: 'visual-studio-code-bin', name: 'VS Code', category: 'dev', descEn: 'Lightweight modern code editor', descHu: 'Gyors, modern kódszerkesztő' },
  { id: 'Notepad++.Notepad++', linuxPkg: 'kate', name: 'Notepad++', nameLinux: 'Kate Editor', category: 'dev', descEn: 'Fast code and text editor', descHu: 'Gyors kód- és szövegszerkesztő' },
  { id: 'ApacheFriends.Xampp.8.2', linuxPkg: 'xampp', name: 'XAMPP 8.2', category: 'dev', descEn: 'Local Apache, PHP & MariaDB web server', descHu: 'Helyi Apache, PHP és MySQL/MariaDB szerver' },
  { id: 'WinSCP.WinSCP', linuxPkg: 'filezilla', name: 'WinSCP', nameLinux: 'FileZilla (SFTP)', category: 'dev', descEn: 'SFTP & FTP file manager for servers', descHu: 'SFTP / FTP fájlkezelő szerverekhez' },
  { id: 'TimKosse.FileZilla.Client', linuxPkg: 'filezilla', name: 'FileZilla', category: 'dev', descEn: 'Cross-platform FTP / SFTP client', descHu: 'Népszerű FTP / SFTP kliens' },
  { id: 'Git.Git', linuxPkg: 'git', name: 'Git', category: 'dev', descEn: 'Version control system for developers', descHu: 'Verziókezelő rendszer fejlesztőknek' },
  { id: 'GitHub.cli', linuxPkg: 'github-cli', name: 'GitHub CLI (gh)', category: 'dev', descEn: 'Official GitHub command-line tool (gh)', descHu: 'Hivatalos GitHub parancssori eszköz (gh)' },
  { id: 'OpenJS.NodeJS.LTS', linuxPkg: 'nodejs', name: 'Node.js LTS', category: 'dev', descEn: 'JavaScript runtime (LTS release)', descHu: 'JavaScript futtatókörnyezet (LTS)' },
  { id: 'Python.Python.3.12', linuxPkg: 'python', name: 'Python 3.12', nameLinux: 'Python 3', category: 'dev', descEn: 'Python programming language', descHu: 'Python programozási nyelv' }
];

const EXTRA_LINUX_PKG_MAP = {
  'Microsoft.VCRedist.2015+.x64': 'cachyos-gaming-meta',
  'Microsoft.VCRedist.2015+.x86': 'cachyos-gaming-meta',
  'Microsoft.DotNet.DesktopRuntime.8': 'dotnet-runtime',
  'Microsoft.DirectX': 'vulkan-tools'
};

function resolveLinuxPkg(id) {
  const clean = String(id || '').trim();
  const found = CURATED_APPS.find((a) => a.id === clean);
  if (found && found.linuxPkg) return found.linuxPkg;
  if (Object.prototype.hasOwnProperty.call(EXTRA_LINUX_PKG_MAP, clean)) return EXTRA_LINUX_PKG_MAP[clean];
  if (isValidArchPkgName(clean)) return clean;
  return null;
}

function buildArchInstallCmd(repoPkgs, aurPkgs = [], options = {}) {
  const { interactiveAurPrompt = false } = options;
  const safeRepo = [...new Set((repoPkgs || []).map((p) => String(p || '').trim()).filter(isValidArchPkgName))];
  const safeAur = [...new Set((aurPkgs || []).map((p) => String(p || '').trim()).filter(isValidArchPkgName))];
  const lines = ['set -e'];
  if (safeRepo.length > 0) {
    const qRepo = safeRepo.map(shQuote).join(' ');
    lines.push(
      `echo "=== Installing from CachyOS / Arch repos: ${safeRepo.join(' ')} ==="`,
      `pkexec pacman -S --needed --noconfirm ${qRepo}`
    );
  }
  if (safeAur.length > 0) {
    const qAur = safeAur.map(shQuote).join(' ');
    if (interactiveAurPrompt) {
      lines.push(
        `echo "=== WARNING: The following packages are from AUR (community PKGBUILDs): ${safeAur.join(' ')} ==="`,
        'read -r -p "Approve building & installing these AUR packages? [y/N] " _velt_aur_ans',
        'if [[ "$_velt_aur_ans" =~ ^[Yy]$ ]]; then',
        '  if command -v paru >/dev/null 2>&1; then',
        `    paru -S --needed --sudo pkexec ${qAur}`,
        '  elif command -v yay >/dev/null 2>&1; then',
        `    yay -S --needed --sudo pkexec ${qAur}`,
        '  else',
        `    echo "No AUR helper (paru/yay) installed for: ${safeAur.join(' ')}" >&2; exit 1`,
        '  fi',
        'else',
        '  echo "Skipped AUR packages."',
        'fi'
      );
    } else {
      lines.push(
        `echo "=== Installing user-approved AUR packages: ${safeAur.join(' ')} ==="`,
        'if command -v paru >/dev/null 2>&1; then',
        `  paru -S --needed --noconfirm --sudo pkexec ${qAur}`,
        'elif command -v yay >/dev/null 2>&1; then',
        `  yay -S --needed --noconfirm --sudo pkexec ${qAur}`,
        'else',
        `  echo "No AUR helper (paru/yay) installed for: ${safeAur.join(' ')}" >&2; exit 1`,
        'fi'
      );
    }
  }
  if (lines.length === 1) return 'echo "No packages selected."';
  return lines.join('\n');
}

// V3: Query pending AUR upgrades and require explicit package-listed confirmation before upgrading AUR
async function prepareLinuxUpgradeWithAurConfirm(sourceContext = 'System Upgrade') {
  const aurRes = await runShellQuick(
    'if command -v paru >/dev/null 2>&1; then paru -Qua; elif command -v yay >/dev/null 2>&1; then yay -Qua; fi',
    20000
  );
  const aurUpgrades = parsePacmanUpgradeOutput(aurRes.stdout || '', 'aur');
  let approvedAur = [];

  if (aurUpgrades.length > 0) {
    const aurListText = aurUpgrades.map((u) => `  - ${u.id} (${u.currentVersion} -> ${u.availableVersion})`).join('\n');
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Confirm AUR Package Upgrades',
      message: `${aurUpgrades.length} AUR package update(s) found (${sourceContext}).`,
      detail: [
        'AUR packages to rebuild and upgrade:',
        aurListText,
        '',
        'WARNING: AUR upgrades execute community PKGBUILD scripts with your user privileges without signature verification.'
      ].join('\n'),
      buttons: ['Cancel', 'Upgrade Official Repos Only', 'Approve AUR & Upgrade All'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    });
    if (res.response === 0) return { ok: false, canceled: true };
    if (res.response === 2) approvedAur = aurUpgrades.map((u) => u.id).filter(isValidArchPkgName);
  }

  let cmd = 'set -e; pkexec pacman -Syu --noconfirm';
  if (approvedAur.length > 0) {
    const qAur = approvedAur.map(shQuote).join(' ');
    cmd += ` && if command -v paru >/dev/null 2>&1; then paru -S --needed --noconfirm --sudo pkexec ${qAur}; elif command -v yay >/dev/null 2>&1; then yay -S --needed --noconfirm --sudo pkexec ${qAur}; fi`;
  }
  cmd += ' && echo "System packages updated!"';
  return { ok: true, command: cmd, approvedAur };
}

async function classifyArchPackages(rawPkgs) {
  const unique = [...new Set((rawPkgs || []).map((p) => String(p || '').trim()).filter(isValidArchPkgName))];
  const repoPkgs = [];
  const aurPkgs = [];
  if (!unique.length) return { repoPkgs, aurPkgs };
  const quoted = unique.map(shQuote).join(' ');
  const probe = await runShellQuick(
    `for p in ${quoted}; do if pacman -Si "$p" >/dev/null 2>&1; then echo "REPO:$p"; else echo "AUR:$p"; fi; done`,
    15000
  );
  if (!probe.ok && !probe.stdout) {
    // Fail-closed: if pacman -Si check failed, treat all packages as AUR requiring explicit confirmation
    return { repoPkgs: [], aurPkgs: unique };
  }
  const seen = new Set();
  for (const line of (probe.stdout || '').split(/\r?\n/)) {
    const tr = line.trim();
    if (tr.startsWith('REPO:')) {
      const p = tr.slice(5).trim();
      if (isValidArchPkgName(p) && !seen.has(p)) { seen.add(p); repoPkgs.push(p); }
    } else if (tr.startsWith('AUR:')) {
      const p = tr.slice(4).trim();
      if (isValidArchPkgName(p) && !seen.has(p)) { seen.add(p); aurPkgs.push(p); }
    }
  }
  for (const p of unique) {
    if (!seen.has(p)) aurPkgs.push(p);
  }
  return { repoPkgs, aurPkgs };
}

async function confirmAndEnqueueArchInstall(rawPkgs, actionId, label, sourceContext = 'manual', postCmd = '') {
  const { repoPkgs, aurPkgs } = await classifyArchPackages(rawPkgs);
  if (!repoPkgs.length && !aurPkgs.length) {
    return { ok: false, error: 'No valid packages selected.' };
  }
  let approvedAur = [];
  if (aurPkgs.length > 0) {
    const buttons = repoPkgs.length > 0
      ? ['Cancel', 'Install Repo Only', 'Approve AUR & Install']
      : ['Cancel', 'Approve AUR & Install'];
    const detail = [
      `Source: ${sourceContext}`,
      '',
      `AUR packages (${aurPkgs.length}):`,
      ...aurPkgs.map((p) => `  - ${p}`),
      '',
      'WARNING: AUR packages are community-maintained and execute PKGBUILD scripts with your user privileges without signature verification. Only proceed if you trust these packages.'
    ].join('\n');
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'AUR Package Installation Confirmation',
      message: `${aurPkgs.length} package(s) are not in official repos and will be built from AUR.`,
      detail,
      buttons,
      defaultId: 0,
      cancelId: 0,
      noLink: true
    });
    if (res.response === 0) {
      return { ok: false, canceled: true, error: 'AUR installation canceled by user.' };
    }
    if (repoPkgs.length > 0 && res.response === 1) {
      approvedAur = [];
    } else {
      approvedAur = aurPkgs;
    }
  }
  if (!repoPkgs.length && !approvedAur.length) {
    return { ok: false, canceled: true, error: 'No packages approved for installation.' };
  }
  let cmd = buildArchInstallCmd(repoPkgs, approvedAur);
  if (postCmd) cmd = `${cmd}\n${postCmd}`;
  return enqueueShellTask(cmd, actionId, label);
}

const SETUP_PRESETS = [
  {
    id: 'essentials',
    nameEn: 'Fresh PC Essentials',
    nameHu: 'Alap PC csomag',
    descEn: 'Brave, 7-Zip, Archiver, VLC, File Search, Cleaner',
    descHu: 'Brave, 7-Zip, Tömörítő, VLC, Fájlkereső, Tisztító',
    apps: ['Brave.Brave', '7zip.7zip', 'RARLab.WinRAR', 'VideoLAN.VLC', 'voidtools.Everything', 'Piriform.CCleaner']
  },
  {
    id: 'gamer',
    nameEn: 'Gamer Starter Pack',
    nameHu: 'Gamer kezdőcsomag',
    descEn: 'Steam, Discord, Brave, OBS Studio, 7-Zip, Spotify',
    descHu: 'Steam, Discord, Brave, OBS Studio, 7-Zip, Spotify',
    apps: ['Valve.Steam', 'Discord.Discord', 'Brave.Brave', 'OBSProject.OBSStudio', '7zip.7zip', 'Spotify.Spotify']
  },
  {
    id: 'dev',
    nameEn: 'Developer & Server Pack',
    nameHu: 'Fejlesztői & Szerver csomag',
    descEn: 'VS Code, Git, GitHub CLI (gh), Node.js, Python, FileZilla',
    descHu: 'VS Code, Git, GitHub CLI (gh), Node.js, Python, FileZilla',
    apps: ['Microsoft.VisualStudioCode', 'Git.Git', 'GitHub.cli', 'OpenJS.NodeJS.LTS', 'Python.Python.3.12', 'TimKosse.FileZilla.Client']
  },
  {
    id: 'creator',
    nameEn: 'Creator & Media Pack',
    nameHu: 'Tartalomgyártó csomag',
    descEn: 'OBS Studio, Audacity, GIMP, VLC, Spotify',
    descHu: 'OBS Studio, Audacity, GIMP, VLC, Spotify',
    apps: ['OBSProject.OBSStudio', 'Audacity.Audacity', 'GIMP.GIMP.3', 'VideoLAN.VLC', 'Spotify.Spotify']
  }
];

const WINGET_CONFIGURE_PROFILES = {
  gaming: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: steam
      directives: { description: Install Steam }
      settings: { id: Valve.Steam, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: discord
      directives: { description: Install Discord }
      settings: { id: Discord.Discord, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: obs
      directives: { description: Install OBS Studio }
      settings: { id: OBSProject.OBSStudio, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: vcredist
      directives: { description: Install VC++ x64 }
      settings: { id: Microsoft.VCRedist.2015+.x64, source: winget }
`,
  dev: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.Windows.Developer/DeveloperMode
      directives: { description: Enable Windows Developer Mode, allowPrerelease: true }
      settings: { Ensure: Present }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: vscode
      directives: { description: Install VS Code }
      settings: { id: Microsoft.VisualStudioCode, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: git
      directives: { description: Install Git }
      settings: { id: Git.Git, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: nodejs
      directives: { description: Install Node.js LTS }
      settings: { id: OpenJS.NodeJS.LTS, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: python
      directives: { description: Install Python 3.12 }
      settings: { id: Python.Python.3.12, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: gh
      directives: { description: Install GitHub CLI }
      settings: { id: GitHub.cli, source: winget }
`,
  server: `# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2
properties:
  configurationVersion: 0.2.0
  resources:
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: xampp
      directives: { description: Install XAMPP 8.2 }
      settings: { id: ApacheFriends.Xampp.8.2, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: winscp
      directives: { description: Install WinSCP }
      settings: { id: WinSCP.WinSCP, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: filezilla
      directives: { description: Install FileZilla }
      settings: { id: TimKosse.FileZilla.Client, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: sevenzip
      directives: { description: Install 7-Zip }
      settings: { id: 7zip.7zip, source: winget }
    - resource: Microsoft.WinGet.DSC/WinGetPackage
      id: notepadpp
      directives: { description: Install Notepad++ }
      settings: { id: Notepad++.Notepad++, source: winget }
`
};

const LINUX_PROFILES = {
  gaming: {
    pkgs: ['cachyos-gaming-meta', 'steam', 'gamemode', 'mangohud', 'gamescope', 'discord', 'obs-studio'],
    postCmd: 'systemctl --user enable --now gamemoded >/dev/null 2>&1 || true; echo "CachyOS Gaming PC profile applied!"'
  },
  dev: {
    pkgs: ['visual-studio-code-bin', 'git', 'nodejs', 'npm', 'python', 'github-cli', 'base-devel', 'docker'],
    postCmd: 'echo "CachyOS Developer profile applied!"'
  },
  server: {
    pkgs: ['docker', 'docker-compose', 'filezilla', '7zip', 'git', 'openssh'],
    postCmd: 'echo "CachyOS Server profile applied!"'
  }
};

const ALLOWED_SYSTEM_URIS = new Set([
  'ms-settings:startupapps',
  'ms-settings:appsfeatures',
  'ms-settings:windowsupdate'
]);

const WIN_ACTIONS = {
  spicetify_update: { command: 'spicetify.exe update', autoAnswer: null },
  spicetify_backup_apply: { command: 'spicetify.exe backup apply', autoAnswer: null },
  spicetify_upgrade: { command: 'spicetify.exe upgrade', autoAnswer: null },
  spicetify_restore: { command: 'spicetify.exe restore', autoAnswer: null },
  spicetify_install_cli: { managedDownload: 'spicetify_cli_win', autoAnswer: 'y\r\n' },
  spicetify_install_marketplace: { managedDownload: 'spicetify_mkt_win', autoAnswer: null },
  setup_upgrade_all: {
    command: 'winget upgrade --all --include-unknown --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_vcredist: {
    command: 'Write-Output "Installing Visual C++ Redistributable (x64 & x86)..."; winget install --id Microsoft.VCRedist.2015+.x64 -e --accept-package-agreements --accept-source-agreements; winget install --id Microsoft.VCRedist.2015+.x86 -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_dotnet: {
    command: 'Write-Output "Installing .NET 8 Desktop Runtime..."; winget install --id Microsoft.DotNet.DesktopRuntime.8 -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_runtimes_directx: {
    command: 'Write-Output "Installing DirectX End-User Runtime..."; winget install --id Microsoft.DirectX -e --accept-package-agreements --accept-source-agreements',
    autoAnswer: null
  },
  setup_restore_point: {
    command: '$isAdm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator); if (-not $isAdm) { [Console]::Error.WriteLine("Administrator privileges required. Click Restart as Admin first."); exit 1 }; try { $sysDrive = ($env:SystemDrive.TrimEnd("\\") + "\\"); Enable-ComputerRestore -Drive $sysDrive -ErrorAction SilentlyContinue; $srReg = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore"; if (Test-Path $srReg) { Set-ItemProperty -Path $srReg -Name "SystemRestorePointCreationFrequency" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue }; Start-Service -Name "VSS" -ErrorAction SilentlyContinue; Checkpoint-Computer -Description "Velt Restore Point" -RestorePointType "MODIFY_SETTINGS" -ErrorAction Stop; Write-Output "System Restore Point created successfully on $sysDrive" } catch { [Console]::Error.WriteLine("Failed to create restore point: " + $_.Exception.Message); exit 1 }',
    autoAnswer: null
  },
  setup_sfc_scan: { command: 'sfc /scannow', autoAnswer: null },
  setup_network_repair: {
    command: 'ipconfig /flushdns; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; netsh winsock reset; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "DNS flushed and Winsock reset completed."',
    autoAnswer: null
  },
  setup_disk_cleanup: {
    command: 'Start-Process cleanmgr.exe; Write-Output "Windows Disk Cleanup launched."',
    autoAnswer: null
  },
  sys_flush_dns: { command: 'ipconfig /flushdns', autoAnswer: null },
  sys_empty_bin: { command: 'try { Clear-RecycleBin -Force -ErrorAction Stop; Write-Output "Recycle Bin cleared." } catch { [Console]::Error.WriteLine("Failed to clear Recycle Bin: " + $_.Exception.Message); exit 1 }', autoAnswer: null },
  sys_restart_explorer: {
    command: 'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe -ErrorAction Stop }; Start-Sleep -Milliseconds 300; if (Get-Process explorer -ErrorAction SilentlyContinue) { Write-Output "Windows Explorer restarted." } else { [Console]::Error.WriteLine("Explorer did not restart."); exit 1 }',
    autoAnswer: null
  },
  sys_reboot_uefi: { command: 'shutdown /r /fw /t 3 /c "Velt: Rebooting to UEFI/BIOS..."', autoAnswer: null },
  sys_stop_pc: { command: 'shutdown /s /f /t 0 /c "Velt: Stopping PC..."', autoAnswer: null },
  gaming_install_vencord: { managedDownload: 'vencord_win', autoAnswer: null },
  bloat_bing: {
    command: '$pkgs = @(Get-AppxPackage *BingNews*; Get-AppxPackage *BingWeather*); if ($pkgs.Count -eq 0) { Write-Output "Bing News & Weather not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Bing News & Weather removed."',
    autoAnswer: null
  },
  bloat_clipchamp: { command: '$pkgs = @(Get-AppxPackage *Clipchamp*); if ($pkgs.Count -eq 0) { Write-Output "Clipchamp not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Clipchamp removed."', autoAnswer: null },
  bloat_solitaire: { command: '$pkgs = @(Get-AppxPackage *MicrosoftSolitaireCollection*); if ($pkgs.Count -eq 0) { Write-Output "Microsoft Solitaire Collection not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Microsoft Solitaire Collection removed."', autoAnswer: null },
  bloat_teams: { command: '$pkgs = @(Get-AppxPackage *MicrosoftTeams*; Get-AppxPackage *MSTeams*); if ($pkgs.Count -eq 0) { Write-Output "Microsoft Teams not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Microsoft Teams removed."', autoAnswer: null },
  bloat_feedback: { command: '$pkgs = @(Get-AppxPackage *WindowsFeedbackHub*; Get-AppxPackage *Getstarted*); if ($pkgs.Count -eq 0) { Write-Output "Feedback Hub & Tips not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Feedback Hub & Tips removed."', autoAnswer: null },
  bloat_cortana: { command: '$pkgs = @(Get-AppxPackage *Microsoft.549981C3F5F10*; Get-AppxPackage *Microsoft.Copilot*); if ($pkgs.Count -eq 0) { Write-Output "Cortana & Copilot not installed."; exit 0 }; $pkgs | Remove-AppxPackage -ErrorAction Stop; Write-Output "Cortana & Copilot removed."', autoAnswer: null },
  remove_bitdefender: { command: buildBitdefenderRemovalCommand(), autoAnswer: null }
};

// Spicetify requires user write access to /opt/spotify/Apps to inject themes/extensions.
// Security (V4 & V14): Single-quoted inner bash script so $1 resolves safely; always strips legacy o+w bits.
let CURRENT_LINUX_USER = '';
try { CURRENT_LINUX_USER = IS_LINUX ? (os.userInfo().username || '') : ''; } catch {}
const LINUX_SPICETIFY_PRE = buildLinuxSpicetifyPermCmd(CURRENT_LINUX_USER);

const LINUX_ACTIONS = {
  spicetify_update: { command: `${LINUX_SPICETIFY_PRE}; spicetify update`, autoAnswer: null },
  spicetify_backup_apply: { command: `${LINUX_SPICETIFY_PRE}; spicetify backup apply`, autoAnswer: null },
  spicetify_upgrade: { command: `${LINUX_SPICETIFY_PRE}; spicetify upgrade`, autoAnswer: null },
  spicetify_restore: { command: `${LINUX_SPICETIFY_PRE}; spicetify restore`, autoAnswer: null },
  spicetify_install_cli: { managedDownload: 'spicetify_cli_linux', autoAnswer: null },
  spicetify_install_marketplace: { managedDownload: 'spicetify_mkt_linux', autoAnswer: null },
  setup_upgrade_all: {
    managedLinuxUpgrade: true,
    command: 'pkexec pacman -Syu --noconfirm && echo "Official repo packages updated!"',
    autoAnswer: null
  },
  setup_runtimes_vcredist: {
    command: 'echo "Installing CachyOS Gaming Meta / Wine / Proton / Vulkan libs..."; if pacman -Si cachyos-gaming-meta >/dev/null 2>&1; then pkexec pacman -S --needed --noconfirm cachyos-gaming-meta; else pkexec pacman -S --needed --noconfirm wine winetricks gamemode lib32-gamemode vulkan-icd-loader lib32-vulkan-icd-loader; fi',
    autoAnswer: null
  },
  setup_runtimes_dotnet: {
    command: 'echo "Installing .NET Runtime & SDK..."; pkexec pacman -S --needed --noconfirm dotnet-runtime dotnet-sdk',
    autoAnswer: null
  },
  setup_runtimes_directx: {
    command: 'echo "Installing Vulkan Tools, VKD3D & MangoHud..."; pkexec pacman -S --needed --noconfirm vulkan-tools vkd3d lib32-vkd3d mangohud lib32-mangohud',
    autoAnswer: null
  },
  setup_restore_point: {
    command: 'if command -v snapper >/dev/null 2>&1; then pkexec snapper -c root create -d "Velt Snapshot" && echo "Snapper Btrfs snapshot created!"; elif command -v timeshift >/dev/null 2>&1; then pkexec timeshift --create --comments "Velt Snapshot" && echo "Timeshift snapshot created!"; else echo "Install snapper or timeshift for system snapshots (pacman -S snapper)." >&2; exit 1; fi',
    autoAnswer: null
  },
  setup_sfc_scan: {
    command: 'echo "=== Verifying Arch / CachyOS package integrity (pacman -Qk) ==="; pacman -Qk 2>&1 | grep -v "0 missing files" || echo "All packages passed integrity check!"; echo "=== Failed systemd units ==="; systemctl --failed --no-pager',
    autoAnswer: null
  },
  setup_network_repair: {
    command: 'pkexec bash -c "set -e; if command -v resolvectl >/dev/null 2>&1; then resolvectl flush-caches; fi; systemctl restart NetworkManager" && echo "DNS flushed and NetworkManager restarted."',
    autoAnswer: null
  },
  setup_disk_cleanup: {
    command: 'pkexec bash -c "if command -v paccache >/dev/null 2>&1; then paccache -rk2; else pacman -Sc --noconfirm; fi; journalctl --vacuum-time=7d" && echo "Pacman cache and systemd journal cleaned."',
    autoAnswer: null
  },
  sys_flush_dns: {
    command: 'if command -v resolvectl >/dev/null 2>&1; then pkexec resolvectl flush-caches && echo "systemd-resolved DNS cache flushed."; else pkexec systemctl restart NetworkManager && echo "NetworkManager restarted."; fi',
    autoAnswer: null
  },
  sys_empty_bin: {
    command: 'find "$HOME/.local/share/Trash/files" "$HOME/.local/share/Trash/info" -mindepth 1 -maxdepth 1 ! -type l -exec rm -rf -- {} + 2>/dev/null && echo "Trash emptied."',
    autoAnswer: null
  },
  sys_restart_explorer: {
    command: 'if pgrep -x plasmashell >/dev/null; then (kquitapp6 plasmashell 2>/dev/null || killall plasmashell); sleep 0.5; nohup plasmashell >/dev/null 2>&1 & sleep 0.5; pgrep -x plasmashell >/dev/null && echo "KDE Plasma Shell restarted."; elif pgrep -x xfce4-panel >/dev/null; then xfce4-panel -r && echo "XFCE panel restarted."; elif pgrep -x waybar >/dev/null; then killall -SIGUSR2 waybar && echo "Waybar reloaded."; else echo "Desktop shell restart is not supported on this WM." >&2; exit 1; fi',
    autoAnswer: null
  },
  sys_reboot_uefi: { command: 'pkexec systemctl reboot --firmware-setup', autoAnswer: null },
  sys_stop_pc: { command: 'systemctl poweroff', autoAnswer: null },
  gaming_install_vencord: { managedDownload: 'vencord_linux', autoAnswer: null },
  bloat_bing: {
    command: 'orphans=$(pacman -Qtdq 2>/dev/null || true); if [ -n "$orphans" ]; then echo "Removing orphan packages: $orphans"; pkexec pacman -Rns --noconfirm $orphans; else echo "No orphan packages found."; fi',
    autoAnswer: null
  },
  bloat_clipchamp: { command: 'pkexec bash -c "if command -v paccache >/dev/null 2>&1; then paccache -ruk0; else pacman -Sc --noconfirm; fi" && echo "Uninstalled package cache cleared."', autoAnswer: null },
  bloat_solitaire: { command: 'pkexec journalctl --vacuum-size=100M && echo "Systemd journal trimmed to 100M."', autoAnswer: null },
  bloat_teams: { command: 'find "$HOME/.cache/thumbnails" -mindepth 1 -maxdepth 2 -type f ! -type l -delete && echo "Thumbnail cache cleared."', autoAnswer: null },
  bloat_feedback: { command: 'pkexec bash -c "find /var/lib/systemd/coredump -mindepth 1 -maxdepth 1 -type f ! -type l -delete" && echo "Systemd coredumps cleared."', autoAnswer: null },
  bloat_cortana: { command: 'if command -v flatpak >/dev/null 2>&1; then flatpak uninstall --unused -y; else echo "Flatpak not installed (skipped)."; fi', autoAnswer: null },
  remove_bitdefender: { command: 'echo "Bitdefender removal is available on Windows only." >&2; exit 1', autoAnswer: null }
};

const ACTIONS = IS_LINUX ? LINUX_ACTIONS : WIN_ACTIONS;

/* ================= SECURE DOWNLOAD & VERIFICATION (K2) ================= */
// Note: expectedSha256 is null until pinned against an official release checksum.
// Fail-closed rule: if expectedSha256 is set, mismatch aborts immediately; if null,
// Velt NEVER claims "Verified" and requires explicit main-process user approval showing URL + computed SHA256.
const PINNED_DOWNLOADS = {
  spicetify_cli_win: {
    label: 'Spicetify CLI Installer (Windows)',
    url: 'https://raw.githubusercontent.com/spicetify/cli/main/install.ps1',
    allowedHosts: ['raw.githubusercontent.com'],
    fileName: 'spicetify-install.ps1',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Downloads Spicetify CLI binaries from GitHub and updates user PATH',
      'Auto-answers "n" to optional Marketplace prompt (install Marketplace explicitly if desired)'
    ],
    buildExec: (filePath) => ({ command: `& '${filePath.replace(/'/g, "''")}'`, autoAnswer: 'n\r\n' })
  },
  spicetify_mkt_win: {
    label: 'Spicetify Marketplace Installer (Windows)',
    url: 'https://raw.githubusercontent.com/spicetify/marketplace/main/resources/install.ps1',
    allowedHosts: ['raw.githubusercontent.com'],
    fileName: 'spicetify-marketplace-install.ps1',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Downloads Spicetify Marketplace extension files from GitHub into %APPDATA%\\spicetify'
    ],
    buildExec: (filePath) => ({ command: `& '${filePath.replace(/'/g, "''")}'`, autoAnswer: null })
  },
  vencord_win: {
    label: 'Vencord CLI Installer (Windows)',
    url: 'https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli.exe',
    allowedHosts: ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'],
    fileName: 'VencordInstallerCli.exe',
    maxBytes: 60 * 1024 * 1024,
    expectedSha256: null,
    buildExec: (filePath) => ({ command: `& '${filePath.replace(/'/g, "''")}' -install -branch stable`, autoAnswer: null })
  },
  spicetify_cli_linux: {
    label: 'Spicetify CLI Installer (Linux)',
    url: 'https://raw.githubusercontent.com/spicetify/cli/main/install.sh',
    allowedHosts: ['raw.githubusercontent.com'],
    fileName: 'spicetify-install.sh',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Downloads Spicetify CLI release binaries from GitHub and writes to ~/.spicetify',
      'Runs post-install permission audit to ensure /opt/spotify is NOT world-writable (V14)'
    ],
    buildExec: (filePath) => ({ command: `sh ${shQuote(filePath)} && (${LINUX_SPICETIFY_PRE})`, autoAnswer: 'n\n' })
  },
  spicetify_mkt_linux: {
    label: 'Spicetify Marketplace Installer (Linux)',
    url: 'https://raw.githubusercontent.com/spicetify/marketplace/main/resources/install.sh',
    allowedHosts: ['raw.githubusercontent.com'],
    fileName: 'spicetify-marketplace-install.sh',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Downloads Spicetify Marketplace extension files from GitHub into ~/.config/spicetify',
      'Runs post-install permission audit to ensure /opt/spotify is NOT world-writable (V14)'
    ],
    buildExec: (filePath) => ({ command: `export PATH="$HOME/.spicetify:$PATH"; sh ${shQuote(filePath)} && (${LINUX_SPICETIFY_PRE})`, autoAnswer: null })
  },
  vencord_linux: {
    label: 'Vencord CLI Installer (Linux)',
    url: 'https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli-Linux',
    allowedHosts: ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'],
    fileName: 'VencordInstallerCli-Linux',
    maxBytes: 60 * 1024 * 1024,
    expectedSha256: null,
    buildExec: (filePath) => {
      fs.chmodSync(filePath, 0o700);
      return { command: `${shQuote(filePath)} -install -branch stable`, autoAnswer: null };
    }
  },
  scoop_win: {
    label: 'Scoop Package Manager Installer (Windows)',
    url: 'https://get.scoop.sh',
    allowedHosts: ['get.scoop.sh', 'raw.githubusercontent.com'],
    fileName: 'install-scoop.ps1',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Permanently sets PowerShell ExecutionPolicy to RemoteSigned for CurrentUser',
      'Downloads and installs Scoop core files into %USERPROFILE%\\scoop'
    ],
    buildExec: (filePath) => ({
      command: `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force; & '${filePath.replace(/'/g, "''")}'`,
      autoAnswer: null
    })
  },
  choco_win: {
    label: 'Chocolatey Package Manager Installer (Windows)',
    url: 'https://community.chocolatey.org/install.ps1',
    allowedHosts: ['community.chocolatey.org', 'chocolatey.org'],
    fileName: 'install-choco.ps1',
    maxBytes: 2 * 1024 * 1024,
    expectedSha256: null,
    isTextScript: true,
    sideEffects: [
      'Temporarily bypasses PowerShell ExecutionPolicy for the installer process',
      'Downloads and installs Chocolatey system-wide into C:\\ProgramData\\chocolatey'
    ],
    buildExec: (filePath) => ({
      command: `Set-ExecutionPolicy Bypass -Scope Process -Force; & '${filePath.replace(/'/g, "''")}'`,
      autoAnswer: null
    })
  }
};

async function downloadFileSecurely(url, allowedHosts, fileName, maxBytes = 20 * 1024 * 1024, timeoutMs = 30000) {
  const hostSet = new Set(allowedHosts.map((h) => h.toLowerCase()));
  let currentUrl = url;
  if (!isAllowedHttpsUrl(currentUrl, hostSet)) {
    throw new Error(`Blocked download URL (must be HTTPS on allowed host): ${currentUrl}`);
  }

  let res = null;
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(currentUrl, {
      redirect: 'manual',
      headers: { 'User-Agent': `Velt-Downloader/${app.getVersion()}` },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Redirect response missing Location header.');
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isAllowedHttpsUrl(nextUrl, hostSet)) {
        throw new Error(`Blocked redirect to untrusted host/protocol: ${nextUrl}`);
      }
      currentUrl = nextUrl;
      continue;
    }
    break;
  }
  if (!res || !res.ok || !res.body) {
    throw new Error(`Download failed (HTTP ${res ? res.status : 'unknown'}) from ${currentUrl}`);
  }

  const contentLen = Number(res.headers.get('content-length') || 0);
  if (contentLen > maxBytes) {
    throw new Error(`Download exceeds size limit (${formatSizeLabel(contentLen)} > ${formatSizeLabel(maxBytes)}).`);
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'velt-dl-'));
  try { fs.chmodSync(tempDir, 0o700); } catch {}
  const safeName = path.basename(fileName || 'download.bin');
  const filePath = path.join(tempDir, safeName);

  let downloaded = 0;
  const writeStream = fs.createWriteStream(filePath, { mode: 0o600 });
  try {
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      downloaded += value.byteLength;
      if (downloaded > maxBytes) {
        try { reader.cancel(); } catch {}
        throw new Error(`Download exceeded maximum allowed size (${formatSizeLabel(maxBytes)}).`);
      }
      if (!writeStream.write(value)) {
        await new Promise((resolve) => writeStream.once('drain', resolve));
      }
    }
    await new Promise((resolve, reject) => {
      writeStream.end();
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });
    const sha256 = await sha256File(filePath);
    return { tempDir, filePath, finalUrl: currentUrl, size: downloaded, sha256 };
  } catch (err) {
    try { writeStream.destroy(); } catch {}
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    throw err;
  }
}

async function runManagedDownloadAction(key, actionId) {
  if (!Object.prototype.hasOwnProperty.call(PINNED_DOWNLOADS, key)) {
    return { ok: false, error: 'Unknown managed download.' };
  }
  const spec = PINNED_DOWNLOADS[key];
  sendToUI('runner-output', { stream: 'meta', text: `Downloading ${spec.label} from ${spec.url}...` });

  let dl;
  try {
    dl = await downloadFileSecurely(spec.url, spec.allowedHosts, spec.fileName, spec.maxBytes, 30000);
  } catch (err) {
    sendToUI('runner-output', { stream: 'stderr', text: err.message || 'Download failed.' });
    return { ok: false, error: err.message || 'Download failed.' };
  }

  const cleanup = () => {
    try { fs.rmSync(dl.tempDir, { recursive: true, force: true }); } catch {}
  };

  const hashCheck = verifyDownloadHash(dl.sha256, spec.expectedSha256);
  if (!hashCheck.ok) {
    cleanup();
    sendToUI('runner-output', { stream: 'stderr', text: hashCheck.error });
    return { ok: false, error: hashCheck.error };
  }
  if (hashCheck.verified) {
    sendToUI('runner-output', { stream: 'ok', text: `Verified pinned SHA256 for ${spec.label}: ${dl.sha256}` });
  } else {
    sendToUI('runner-output', { stream: 'meta', text: `Downloaded ${spec.label} (UNVERIFIED — no pinned SHA256). SHA256: ${dl.sha256}` });
    let previewText = '';
    if (spec.isTextScript) {
      try {
        const rawScript = fs.readFileSync(dl.filePath, 'utf8');
        const scriptLines = rawScript.split(/\r?\n/).slice(0, 28);
        previewText = stripDangerousUnicode(scriptLines.join('\n')).slice(0, 1400);
      } catch {}
    }
    const detail = buildDownloadConfirmDetail(spec, { ...dl, sizeLabel: formatSizeLabel(dl.size) }, previewText);
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Confirm External Script / Binary Execution',
      message: `Run downloaded installer: ${spec.label}?`,
      detail,
      buttons: ['Cancel', 'Approve & Run'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    });
    if (confirm.response !== 1) {
      cleanup();
      sendToUI('runner-output', { stream: 'meta', text: `Execution canceled by user: ${spec.label}` });
      return { ok: false, canceled: true };
    }
  }

  const execSpec = spec.buildExec(dl.filePath);
  return enqueueShellTask(execSpec.command, actionId || key, spec.label, execSpec.autoAnswer, cleanup);
}


let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeChild = null;
let taskQueue = [];
let queueSeq = 1;
let lastPkgMgrVersion = 'unknown';

/* ================= PERSISTENT LOGGING (ROTATED & BATCHED — V25) & ATOMIC STORAGE (V24) ================= */
const MAX_LOG_FILE_BYTES = 2 * 1024 * 1024;
let logWriteBuffer = [];
let logFlushTimer = null;
let logDirEnsured = false;

function getLogFilePath() {
  return path.join(app.getPath('userData'), 'velt.log');
}

function flushLogBuffer() {
  if (logFlushTimer) {
    clearTimeout(logFlushTimer);
    logFlushTimer = null;
  }
  if (!logWriteBuffer.length) return;
  const batch = logWriteBuffer.join('');
  logWriteBuffer = [];
  try {
    const p = getLogFilePath();
    if (!logDirEnsured) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      logDirEnsured = true;
    }
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > MAX_LOG_FILE_BYTES) {
        const rotated = `${p}.1`;
        try { if (fs.existsSync(rotated)) fs.unlinkSync(rotated); } catch {}
        fs.renameSync(p, rotated);
      }
    } catch {}
    fs.promises.appendFile(p, batch, 'utf8').catch(() => {});
  } catch {}
}

function appendLogFile(level, text) {
  const line = `[${new Date().toISOString()}] [${level}] ${String(text || '').replace(/\r?\n/g, ' ').slice(0, 1200)}\n`;
  logWriteBuffer.push(line);
  if (logWriteBuffer.length >= 25) {
    flushLogBuffer();
  } else if (!logFlushTimer) {
    logFlushTimer = setTimeout(flushLogBuffer, 400);
  }
}

function loadJsonFile(fileName, fallback, validate = null, tightenMode = null) {
  const p = path.join(app.getPath('userData'), fileName);
  const res = loadJsonSafe(p, fallback, {
    validate,
    tightenMode,
    onCorrupt: ({ quarantinedPath, recoveredFromBackup, error }) => {
      const msg = recoveredFromBackup
        ? `Recovered ${fileName} from backup after corruption (${error}); quarantined bad file at ${quarantinedPath || 'n/a'}.`
        : `Quarantined corrupted ${fileName} (${error}) to ${quarantinedPath || 'n/a'}.`;
      appendLogFile('warn', msg);
      sendToUI('runner-output', { stream: 'stderr', text: `[Storage] ${msg}` });
    }
  });
  return res.data;
}

function saveJsonFile(fileName, data, options = {}) {
  const p = path.join(app.getPath('userData'), fileName);
  saveJsonAtomic(p, data, options);
}

function getLinuxAutostartFile() {
  return path.join(os.homedir(), '.config', 'autostart', 'velt.desktop');
}

function getAutostartState() {
  try {
    if (IS_WIN) {
      return Boolean(app.getLoginItemSettings().openAtLogin);
    }
    if (IS_LINUX) {
      return fs.existsSync(getLinuxAutostartFile());
    }
  } catch {}
  return false;
}

function applyAutostartSetting(enabled) {
  const flag = Boolean(enabled);
  try {
    if (IS_WIN) {
      app.setLoginItemSettings({
        openAtLogin: flag,
        path: process.execPath,
        args: []
      });
      return { ok: true, enabled: flag };
    }
    if (IS_LINUX) {
      const desktopFile = getLinuxAutostartFile();
      if (flag) {
        fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
        const rawExec = String(process.env.APPIMAGE || process.execPath || '').replace(/[\r\n\x00]/g, '').trim();
        const escapedExec = rawExec.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%');
        const content = [
          '[Desktop Entry]',
          'Type=Application',
          'Name=Velt',
          'Comment=Velt System Utility',
          `Exec="${escapedExec}"`,
          'Terminal=false',
          'X-GNOME-Autostart-enabled=true'
        ].join('\n') + '\n';
        fs.writeFileSync(desktopFile, content, 'utf8');
      } else if (fs.existsSync(desktopFile)) {
        fs.unlinkSync(desktopFile);
      }
      return { ok: true, enabled: flag };
    }
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to update startup setting.' };
  }
  return { ok: false, error: 'Autostart not supported on this platform.' };
}

function getSettings() {
  const defaults = { minimizeToTray: false, notifications: true, openAtLogin: false };
  const saved = loadJsonFile('settings.json', {});
  const merged = { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
  merged.openAtLogin = getAutostartState();
  return merged;
}

function showToast(title, body) {
  try {
    const cfg = getSettings();
    if (!cfg.notifications) return;
    if (Notification.isSupported()) {
      new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png') }).show();
    }
  } catch {}
}

function sendToUI(channel, payload) {
  if (channel === 'runner-output' && payload && payload.text) {
    appendLogFile(payload.stream || 'info', payload.text);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function killProcessTree(child) {
  if (!child) return;
  const pid = child.pid;
  try {
    if (IS_WIN && pid) {
      const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
      spawn(path.join(sysRoot, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else if (IS_LINUX && pid) {
      try { process.kill(-pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
      setTimeout(() => {
        try { process.kill(-pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
      }, 1500);
    } else {
      child.kill('SIGTERM');
    }
  } catch {}
}

function getWindowsPowerShellExe() {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function runShellQuick(command, timeoutMs = 8000, maxOutputBytes = 512 * 1024) {
  return new Promise((resolve) => {
    const bin = IS_LINUX ? '/bin/bash' : getWindowsPowerShellExe();
    const args = IS_LINUX
      ? ['-lc', command]
      : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command];

    let child;
    try {
      child = spawn(bin, args, { windowsHide: true, detached: IS_LINUX });
    } catch (e) {
      return resolve({ ok: false, stdout: '', stderr: (e && e.message) || 'Spawn failed' });
    }

    let out = '';
    let err = '';
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const timer = setTimeout(() => {
      killProcessTree(child);
      finish({ ok: false, stdout: stripAnsi(out).trim(), stderr: 'Timeout' });
    }, timeoutMs);

    if (child.stdout) {
      child.stdout.on('data', (d) => {
        if (out.length < maxOutputBytes) out += d.toString('utf8').slice(0, maxOutputBytes - out.length);
      });
    }
    if (child.stderr) {
      child.stderr.on('data', (d) => {
        if (err.length < maxOutputBytes) err += d.toString('utf8').slice(0, maxOutputBytes - err.length);
      });
    }
    child.on('error', (e) => {
      finish({ ok: false, stdout: '', stderr: (e && e.message) || 'Process error' });
    });
    child.on('close', (code) => {
      finish({
        ok: code === 0,
        code,
        stdout: stripAnsi(out).trim(),
        stderr: stripAnsi(err).trim()
      });
    });
  });
}

/* ================= ENVIRONMENT & PACKAGE MANAGER CHECK ================= */
async function checkEnvironment() {
  if (IS_LINUX) {
    const [spicetifyRes, spotifyProcRes] = await Promise.all([
      runShellQuick('export PATH="$HOME/.spicetify:$HOME/.local/bin:$PATH"; spicetify --version', 4000),
      runShellQuick('pgrep -x spotify >/dev/null 2>&1 && echo 1 || echo 0', 3000)
    ]);
    const spicetifyInstalled = spicetifyRes.ok && Boolean(spicetifyRes.stdout);
    const spicetifyVersion = spicetifyInstalled ? spicetifyRes.stdout.split(/\r?\n/)[0].trim() : null;
    const spotifyRunning = spotifyProcRes.stdout.trim() === '1';
    return { spicetifyInstalled, spicetifyVersion, spotifyRunning };
  }

  const localSpicetifyExe = path.join(process.env.LOCALAPPDATA || '', 'spicetify', 'spicetify.exe');
  const spicetifyCmd = fs.existsSync(localSpicetifyExe)
    ? `& '${localSpicetifyExe.replace(/'/g, "''")}' --version`
    : 'spicetify.exe --version';

  const [spicetifyRes, spotifyProcRes] = await Promise.all([
    runShellQuick(spicetifyCmd),
    runShellQuick('(Get-Process -Name Spotify -ErrorAction SilentlyContinue | Measure-Object).Count')
  ]);

  const spicetifyInstalled = spicetifyRes.ok && Boolean(spicetifyRes.stdout);
  const spicetifyVersion = spicetifyInstalled ? spicetifyRes.stdout.split(/\r?\n/)[0].trim() : null;
  const spotifyRunning = spotifyProcRes.ok && parseInt(spotifyProcRes.stdout, 10) > 0;

  return { spicetifyInstalled, spicetifyVersion, spotifyRunning };
}

async function checkPkgManagerStatus() {
  if (IS_LINUX) {
    const [pacRes, paruRes, yayRes] = await Promise.all([
      runShellQuick("pacman --version | head -n 1 | grep -oE 'v[0-9.]+'", 4000),
      runShellQuick('command -v paru >/dev/null 2>&1 && echo yes || echo no', 3000),
      runShellQuick('command -v yay >/dev/null 2>&1 && echo yes || echo no', 3000)
    ]);
    const hasPacman = pacRes.ok && Boolean(pacRes.stdout);
    const aurHelper = paruRes.stdout.trim() === 'yes' ? 'paru' : (yayRes.stdout.trim() === 'yes' ? 'yay' : null);
    if (hasPacman) {
      const ver = `${aurHelper ? `${aurHelper} + ` : ''}pacman ${pacRes.stdout.trim()}`;
      lastPkgMgrVersion = ver;
      return { ok: true, installed: true, version: ver, outdated: false, manager: aurHelper || 'pacman' };
    }
    lastPkgMgrVersion = 'missing';
    return { ok: true, installed: false, version: null, outdated: true, manager: 'pacman' };
  }

  const res = await runShellQuick('winget --version', 5000);
  if (res.ok && res.stdout) {
    const ver = res.stdout.split(/\r?\n/)[0].trim();
    lastPkgMgrVersion = ver;
    const outdated = compareVersions(ver, '1.6.0') < 0;
    return { ok: true, installed: true, version: ver, outdated, manager: 'winget' };
  }
  lastPkgMgrVersion = 'missing';
  return { ok: true, installed: false, version: null, outdated: true, manager: 'winget' };
}

/* ================= TASK QUEUE & STREAMING SHELL RUNNER ================= */
function emitQueueState() {
  sendToUI('queue-state', {
    running: Boolean(activeChild),
    items: taskQueue.map((j) => ({ id: j.id, label: j.label, actionId: j.actionId }))
  });
}

const DEFAULT_INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 min without output
const MAX_JOB_HARD_TIMEOUT_MS = 60 * 60 * 1000;       // 60 min hard cap for long upgrades
const MAX_JOB_OUTPUT_BYTES = 2 * 1024 * 1024;
const MAX_QUEUE_LENGTH = 25;
const MAX_COMMAND_LENGTH = 16384;
let activeJobMeta = null;

function enqueueJobObject(job) {
  if (job.command && job.command.length > MAX_COMMAND_LENGTH) {
    if (typeof job.onDone === 'function') { try { job.onDone(false); } catch {} }
    return { ok: false, error: `Command exceeds maximum allowed length (${MAX_COMMAND_LENGTH} chars).` };
  }
  if (activeChild) {
    if (job.destructive) {
      if (typeof job.onDone === 'function') { try { job.onDone(false); } catch {} }
      return { ok: false, error: 'Cannot queue a destructive action behind another running job. Wait for the current task to finish and confirm again.' };
    }
    if (taskQueue.length >= MAX_QUEUE_LENGTH) {
      if (typeof job.onDone === 'function') { try { job.onDone(false); } catch {} }
      return { ok: false, error: `Task queue is full (max ${MAX_QUEUE_LENGTH} pending jobs).` };
    }
    if (job.dedupeKey && (activeJobMeta?.dedupeKey === job.dedupeKey || taskQueue.some((j) => j.dedupeKey === job.dedupeKey))) {
      if (typeof job.onDone === 'function') { try { job.onDone(false); } catch {} }
      return { ok: false, error: `Action "${job.label}" is already running or queued.` };
    }
    taskQueue.push(job);
    sendToUI('runner-output', { stream: 'meta', text: `[Queue] Added: ${job.label} (${taskQueue.length} pending)` });
    emitQueueState();
    return { ok: true, queued: true, jobId: job.id };
  }
  startShellJob(job);
  return { ok: true, queued: false, jobId: job.id };
}

function enqueueShellTask(command, actionId, label, autoAnswer = null, onDone = null, timeoutMs = DEFAULT_INACTIVITY_TIMEOUT_MS, extra = {}) {
  if (typeof command !== 'string' || !command.trim()) {
    return { ok: false, error: 'Invalid empty shell command.' };
  }
  return enqueueJobObject({
    id: `job_${queueSeq++}`,
    command,
    argv: null,
    actionId,
    label: label || actionId,
    autoAnswer,
    onDone,
    timeoutMs,
    destructive: Boolean(extra.destructive),
    dedupeKey: extra.dedupeKey || null
  });
}

function enqueueArgvTask(bin, args, actionId, label, timeoutMs = 60000, onDone = null, extra = {}) {
  if (typeof bin !== 'string' || !bin.trim() || !Array.isArray(args)) {
    return { ok: false, error: 'Invalid command arguments.' };
  }
  return enqueueJobObject({
    id: `job_${queueSeq++}`,
    command: `${bin} ${args.join(' ')}`,
    argv: { bin, args },
    actionId,
    label: label || actionId,
    autoAnswer: null,
    onDone,
    timeoutMs,
    destructive: Boolean(extra.destructive),
    dedupeKey: extra.dedupeKey || null
  });
}

function startShellJob(job) {
  const startedAt = Date.now();
  sendToUI('runner-status', { running: true, actionId: job.actionId, command: job.label });
  sendToUI('runner-output', { stream: 'meta', text: `${IS_LINUX ? '$ ' : 'PS> '}${job.command}` });

  let bin;
  let args;
  if (job.argv) {
    bin = job.argv.bin;
    args = job.argv.args;
  } else if (IS_LINUX) {
    bin = '/bin/bash';
    args = ['-lc', job.command];
  } else {
    const psScript = [
      '$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      '$OutputEncoding = [System.Text.Encoding]::UTF8',
      job.command
    ].join('; ');
    bin = getWindowsPowerShellExe();
    args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript];
    if (!job.autoAnswer) args.unshift('-NonInteractive');
  }

  let finished = false;
  let inactivityTimer = null;
  let hardCapTimer = null;
  let killGraceTimer = null;
  let autoAnswerTimer = null;
  let emittedBytes = 0;
  let truncatedNotified = false;

  const finishJob = (code) => {
    if (finished) return;
    finished = true;
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (hardCapTimer) clearTimeout(hardCapTimer);
    if (killGraceTimer) clearTimeout(killGraceTimer);
    if (autoAnswerTimer) clearTimeout(autoAnswerTimer);

    const durationMs = Date.now() - startedAt;
    activeChild = null;
    activeJobMeta = null;
    const success = code === 0;
    sendToUI('runner-status', { running: false, actionId: job.actionId, success, code: typeof code === 'number' ? code : -1, durationMs });
    if (durationMs > 4000) {
      showToast('Velt', success ? `Completed: ${job.label}` : `Failed: ${job.label} (code ${code})`);
    }
    if (typeof job.onDone === 'function') {
      try { job.onDone(success); } catch {}
    }
    if (taskQueue.length > 0) {
      const nextJob = taskQueue.shift();
      emitQueueState();
      startShellJob(nextJob);
    } else {
      emitQueueState();
    }
  };

  try {
    const child = spawn(bin, args, { windowsHide: true, detached: IS_LINUX });
    activeChild = child;
    activeJobMeta = job;
    emitQueueState();

    // V18: Inactivity-based timeout (resets on output) + hard cap; waits for `close` after kill before starting next job!
    const inactivityMs = Number(job.timeoutMs) > 0 ? Number(job.timeoutMs) : DEFAULT_INACTIVITY_TIMEOUT_MS;
    const triggerTimeout = (reason) => {
      if (finished) return;
      sendToUI('runner-output', { stream: 'stderr', text: `${reason}: ${job.label}` });
      killProcessTree(child);
      // Wait up to 4s for actual `close` event so package manager DB locks release before next job starts
      killGraceTimer = setTimeout(() => finishJob(-1), 4000);
    };
    const resetInactivity = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => triggerTimeout(`Job timed out (no output for ${Math.round(inactivityMs / 1000)}s)`), inactivityMs);
    };
    resetInactivity();
    hardCapTimer = setTimeout(() => triggerTimeout('Job reached maximum 60m duration limit'), MAX_JOB_HARD_TIMEOUT_MS);

    if (job.autoAnswer && child.stdin) {
      autoAnswerTimer = setTimeout(() => {
        try {
          if (!finished && activeChild === child && !child.killed) {
            child.stdin.write(job.autoAnswer);
            child.stdin.end();
          }
        } catch {}
      }, 1500);
    }

    const emitLines = (chunk, streamType) => {
      resetInactivity();
      const text = chunk.toString('utf8');
      emittedBytes += chunk.byteLength;
      if (emittedBytes > MAX_JOB_OUTPUT_BYTES) {
        if (!truncatedNotified) {
          truncatedNotified = true;
          sendToUI('runner-output', { stream: 'meta', text: '[Output truncated in UI after 2 MB; process continues...]' });
        }
        return;
      }
      const cleaned = stripAnsi(text);
      for (const line of cleaned.split(/\r?\n/)) {
        if (line.trim().length > 0) sendToUI('runner-output', { stream: streamType, text: line });
      }
    };

    if (child.stdout) child.stdout.on('data', (chunk) => emitLines(chunk, 'stdout'));
    if (child.stderr) child.stderr.on('data', (chunk) => emitLines(chunk, 'stderr'));

    child.on('error', (err) => {
      sendToUI('runner-output', { stream: 'stderr', text: (err && err.message) || 'Spawn error.' });
      finishJob(-1);
    });

    child.on('close', (code) => finishJob(code));
  } catch (err) {
    sendToUI('runner-output', { stream: 'stderr', text: (err && err.message) || 'Failed to start process.' });
    finishJob(-1);
  }
}

function cancelActiveAction() {
  const child = activeChild;
  if (!child) return Promise.resolve({ ok: false, error: 'No active job to cancel.' });
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => {
      done({ ok: false, error: 'Process did not exit within 5 seconds of termination signal.' });
    }, 5000);
    child.once('close', () => {
      sendToUI('runner-output', { stream: 'stderr', text: 'Process terminated by user.' });
      done({ ok: true });
    });
    try {
      killProcessTree(child);
    } catch (err) {
      done({ ok: false, error: (err && err.message) || 'Failed to terminate process.' });
    }
  });
}

/* ================= REVERSIBLE TWEAKS (WINDOWS REGISTRY + CACHYOS/LINUX SYSTEM) ================= */
const WIN_REVERSIBLE_TWEAKS = {
  gaming_ultimate_power: {
    tier: 'essential',
    backupCmd: '(powercfg /getactivescheme) -replace ".*:\\s*([0-9a-fA-F-]{36}).*", "$1"',
    applyCmd: '$out = powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61 2>&1; if ($out -match "([0-9a-fA-F-]{36})") { powercfg -setactive $Matches[1]; Write-Output "Ultimate Performance power plan activated." } else { powercfg -setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c; Write-Output "High Performance power plan activated." }',
    restoreCmd: (prev) => `powercfg -setactive ${/^[0-9a-fA-F-]{36}$/.test(String(prev || '').trim()) ? String(prev).trim() : '381b4222-f694-41f0-9685-ff5bb260df2e'}; Write-Output "Restored previous power plan."`
  },
  gaming_disable_sticky_keys: {
    tier: 'essential',
    backupCmd: '@{ sk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -ErrorAction SilentlyContinue).Flags; tk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -ErrorAction SilentlyContinue).Flags; fk=(Get-ItemProperty "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -ErrorAction SilentlyContinue).Flags } | ConvertTo-Json -Compress',
    applyCmd: 'Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -Name "Flags" -Value "506" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -Name "Flags" -Value "58" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -Name "Flags" -Value "122" -Force; Write-Output "Sticky/Toggle/Filter keys hotkeys disabled."',
    restoreCmd: (prev) => {
      const p = prev && typeof prev === 'object' ? prev : {};
      return `Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\StickyKeys" -Name "Flags" -Value "${String(p.sk || '510').replace(/[^0-9]/g, '')}" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\ToggleKeys" -Name "Flags" -Value "${String(p.tk || '62').replace(/[^0-9]/g, '')}" -Force; Set-ItemProperty -Path "HKCU:\\Control Panel\\Accessibility\\Keyboard Response" -Name "Flags" -Value "${String(p.fk || '126').replace(/[^0-9]/g, '')}" -Force; Write-Output "Restored Sticky/Toggle/Filter keys settings."`;
    }
  },
  privacy_disable_ads: {
    tier: 'essential',
    backupCmd: '$p="HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @{ adv=(Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -ErrorAction SilentlyContinue).Enabled; sub=(Get-ItemProperty $p -ErrorAction SilentlyContinue).SystemPaneSuggestionsEnabled } | ConvertTo-Json -Compress',
    applyCmd: '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @("SubscribedContent-338388Enabled","SubscribedContent-338389Enabled","SubscribedContent-338393Enabled","SubscribedContent-353694Enabled","SubscribedContent-353696Enabled","SystemPaneSuggestionsEnabled","SoftLandingEnabled","RotatingLockScreenOverlayEnabled") | ForEach-Object { Set-ItemProperty -Path $p -Name $_ -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue }; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -Name "Enabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows ads and Start suggestions disabled."',
    restoreCmd: () => '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager"; @("SubscribedContent-338388Enabled","SubscribedContent-338389Enabled","SubscribedContent-338393Enabled","SystemPaneSuggestionsEnabled","SoftLandingEnabled") | ForEach-Object { Set-ItemProperty -Path $p -Name $_ -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue }; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo" -Name "Enabled" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows suggestions & ads restored to default."'
  },
  privacy_disable_telemetry: {
    tier: 'advanced',
    backupCmd: '@{ tailored=(Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -ErrorAction SilentlyContinue).TailoredExperiencesWithDiagnosticDataEnabled; allow=(Get-ItemProperty "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -ErrorAction SilentlyContinue).AllowTelemetry } | ConvertTo-Json -Compress',
    applyCmd: 'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name "TailoredExperiencesWithDiagnosticDataEnabled" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\InputPersonalization" -Name "RestrictImplicitTextCollection" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; try { New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Force -ErrorAction Stop | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name "AllowTelemetry" -Value 0 -Type DWord -Force -ErrorAction Stop; Write-Output "Telemetry disabled (User + System)." } catch { Write-Output "User telemetry disabled (run as Admin for System policy)." }',
    restoreCmd: () => 'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name "TailoredExperiencesWithDiagnosticDataEnabled" -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue; Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name "AllowTelemetry" -ErrorAction SilentlyContinue; Write-Output "Telemetry settings restored to Windows default."'
  },
  wu_pause_7: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$end=(Get-Date).AddDays(7).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); $p="HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "PauseUpdatesExpiryTime" -Value $end -Force; Write-Output "Windows Update paused for 7 days (until $end)."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings" -Name "PauseUpdatesExpiryTime" -ErrorAction SilentlyContinue; Write-Output "Windows Update pause cleared."'
  },
  wu_pause_35: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$end=(Get-Date).AddDays(35).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); $p="HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "FlightSettingsMaxPauseDays" -Value 35 -Type DWord -Force; Set-ItemProperty -Path $p -Name "PauseUpdatesExpiryTime" -Value $end -Force; Write-Output "Windows Update paused for 35 days (until $end)."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings" -Name "PauseUpdatesExpiryTime" -ErrorAction SilentlyContinue; Write-Output "Windows Update pause cleared."'
  },
  wu_defer_feature: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "DeferFeatureUpdates" -Value 1 -Type DWord -Force; Set-ItemProperty -Path $p -Name "DeferFeatureUpdatesPeriodInDays" -Value 365 -Type DWord -Force; Write-Output "Feature updates deferred by 365 days."',
    restoreCmd: () => '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; Remove-ItemProperty -Path $p -Name "DeferFeatureUpdates" -ErrorAction SilentlyContinue; Remove-ItemProperty -Path $p -Name "DeferFeatureUpdatesPeriodInDays" -ErrorAction SilentlyContinue; Write-Output "Feature update deferral removed."'
  },
  wu_block_drivers: {
    tier: 'advanced',
    backupCmd: '"default"',
    applyCmd: '$p="HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "ExcludeWUDriversInQualityUpdate" -Value 1 -Type DWord -Force; Write-Output "Automatic driver updates via Windows Update disabled."',
    restoreCmd: () => 'Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate" -Name "ExcludeWUDriversInQualityUpdate" -ErrorAction SilentlyContinue; Write-Output "Automatic driver updates restored."'
  },
  devmode: {
    tier: 'advanced',
    backupCmd: '(Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock" -ErrorAction SilentlyContinue).AllowDevelopmentWithoutDevLicense',
    applyCmd: '$p="HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock"; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -Path $p -Name "AllowDevelopmentWithoutDevLicense" -Value 1 -Type DWord -Force; Write-Output "Windows Developer Mode enabled."',
    restoreCmd: (prev) => `$p="HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock"; Set-ItemProperty -Path $p -Name "AllowDevelopmentWithoutDevLicense" -Value ${String(prev || '').trim() === '1' ? 1 : 0} -Type DWord -Force -ErrorAction SilentlyContinue; Write-Output "Windows Developer Mode restored."`
  }
};

const LINUX_REVERSIBLE_TWEAKS = {
  gaming_ultimate_power: {
    tier: 'essential',
    backupCmd: 'if command -v powerprofilesctl >/dev/null 2>&1; then powerprofilesctl get; else cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || echo balanced; fi',
    applyCmd: 'if command -v powerprofilesctl >/dev/null 2>&1; then powerprofilesctl set performance && echo "Power profile set to Performance (powerprofilesctl)."; elif command -v cpupower >/dev/null 2>&1; then pkexec cpupower frequency-set -g performance && echo "CPU governor set to performance."; else echo "No powerprofilesctl or cpupower found." >&2; exit 1; fi',
    restoreCmd: (prev) => {
      const target = /^(balanced|power-saver|performance|ondemand|schedutil|powersave)$/i.test(String(prev || '').trim()) ? String(prev).trim() : 'balanced';
      return `if command -v powerprofilesctl >/dev/null 2>&1; then powerprofilesctl set ${shQuote(target)} 2>/dev/null || powerprofilesctl set balanced; echo "Power profile restored to ${target}."; elif command -v cpupower >/dev/null 2>&1; then pkexec cpupower frequency-set -g schedutil; echo "CPU governor restored."; fi`;
    }
  },
  gaming_disable_sticky_keys: {
    tier: 'essential',
    backupCmd: 'echo "enabled"',
    applyCmd: 'if command -v kwriteconfig6 >/dev/null 2>&1; then kwriteconfig6 --file kaccessrc --group Keyboard --key StickyKeys false; kwriteconfig6 --file kaccessrc --group Keyboard --key SlowKeys false; echo "KDE Plasma Sticky/Slow keys disabled."; elif command -v gsettings >/dev/null 2>&1; then gsettings set org.gnome.desktop.a11y.keyboard stickykeys-enable false; echo "GNOME Sticky Keys disabled."; else echo "Sticky Keys disabled (no KDE/GNOME config tool detected)."; fi',
    restoreCmd: () => 'if command -v kwriteconfig6 >/dev/null 2>&1; then kwriteconfig6 --file kaccessrc --group Keyboard --key StickyKeys true; echo "KDE Plasma Sticky Keys restored."; elif command -v gsettings >/dev/null 2>&1; then gsettings set org.gnome.desktop.a11y.keyboard stickykeys-enable true; echo "GNOME Sticky Keys restored."; fi'
  },
  privacy_disable_ads: {
    tier: 'essential',
    backupCmd: 'echo "default"',
    applyCmd: 'if command -v kwriteconfig6 >/dev/null 2>&1; then kwriteconfig6 --file PlasmaUserFeedback --group Global --key FeedbackLevel 0; echo "KDE Plasma User Feedback disabled."; elif command -v gsettings >/dev/null 2>&1; then gsettings set org.gnome.desktop.privacy report-technical-problems false; echo "GNOME technical problem reporting disabled."; else echo "Desktop feedback settings hardened."; fi',
    restoreCmd: () => 'if command -v kwriteconfig6 >/dev/null 2>&1; then kwriteconfig6 --file PlasmaUserFeedback --group Global --key FeedbackLevel 16; echo "KDE Plasma User Feedback restored."; elif command -v gsettings >/dev/null 2>&1; then gsettings set org.gnome.desktop.privacy report-technical-problems true; echo "GNOME reporting restored."; fi'
  },
  privacy_disable_telemetry: {
    tier: 'advanced',
    backupCmd: 'echo "default"',
    applyCmd: 'pkexec bash -c "mkdir -p /etc/systemd/coredump.conf.d && printf \'[Coredump]\\nStorage=none\\nProcessSizeMax=0\\n\' > /etc/systemd/coredump.conf.d/99-velt.conf" && echo "Systemd coredump storage disabled (privacy + disk saving)."',
    restoreCmd: () => 'pkexec rm -f /etc/systemd/coredump.conf.d/99-velt.conf && echo "Systemd coredump config restored to default."'
  },
  // On CachyOS / Arch Linux, these 4 slots map to CachyOS Gaming & System Optimizations!
  wu_pause_7: {
    tier: 'advanced',
    backupCmd: 'systemctl is-enabled fstrim.timer 2>/dev/null || echo disabled',
    applyCmd: 'pkexec systemctl enable --now fstrim.timer && echo "Weekly SSD TRIM (fstrim.timer) enabled."',
    restoreCmd: () => 'pkexec systemctl disable --now fstrim.timer && echo "Weekly SSD TRIM (fstrim.timer) disabled."'
  },
  wu_pause_35: {
    tier: 'advanced',
    backupCmd: 'systemctl is-enabled ananicy-cpp 2>/dev/null || echo disabled',
    applyCmd: 'pkexec systemctl enable --now ananicy-cpp && echo "Ananicy-Cpp (CachyOS auto-nice daemon) enabled."',
    restoreCmd: () => 'pkexec systemctl disable --now ananicy-cpp && echo "Ananicy-Cpp disabled."'
  },
  wu_defer_feature: {
    tier: 'advanced',
    backupCmd: 'systemctl --user is-enabled gamemoded 2>/dev/null || echo disabled',
    applyCmd: 'if ! command -v gamemoded >/dev/null 2>&1; then pkexec pacman -S --needed --noconfirm gamemode lib32-gamemode; fi; systemctl --user enable --now gamemoded && echo "Feral GameMode service enabled."',
    restoreCmd: () => 'systemctl --user disable --now gamemoded && echo "Feral GameMode service disabled."'
  },
  wu_block_drivers: {
    tier: 'advanced',
    backupCmd: 'echo "mirrors"',
    applyCmd: 'if command -v cachyos-rate-mirrors >/dev/null 2>&1; then pkexec cachyos-rate-mirrors && echo "CachyOS & Arch mirrors ranked!"; elif command -v rate-mirrors >/dev/null 2>&1; then rate-mirrors arch | pkexec tee /etc/pacman.d/mirrorlist >/dev/null && echo "Arch mirrors ranked!"; else pkexec pacman -Sy --noconfirm && echo "Pacman databases refreshed."; fi',
    restoreCmd: () => 'pkexec pacman -Syy --noconfirm && echo "Pacman mirror databases resynced."'
  },
  devmode: {
    tier: 'advanced',
    backupCmd: 'echo "default"',
    applyCmd: 'pkexec pacman -S --needed --noconfirm base-devel git && echo "Developer toolchain (base-devel + git) installed."',
    restoreCmd: () => 'echo "Developer toolchain kept intact."'
  }
};

const REVERSIBLE_TWEAKS = IS_LINUX ? LINUX_REVERSIBLE_TWEAKS : WIN_REVERSIBLE_TWEAKS;

function loadTweakBackupsSafe() {
  return loadJsonFile('tweak-backups.json', {}, (d) => Boolean(d && typeof d === 'object' && !Array.isArray(d)));
}

async function applyReversibleTweak(tweakId) {
  if (typeof tweakId !== 'string' || !Object.prototype.hasOwnProperty.call(REVERSIBLE_TWEAKS, tweakId)) return { ok: false, error: 'Unknown tweak.' };
  const tw = REVERSIBLE_TWEAKS[tweakId];

  const backups = loadTweakBackupsSafe();
  if (!Object.prototype.hasOwnProperty.call(backups, tweakId)) {
    const snap = await runShellQuick(tw.backupCmd, 5000);
    if (snap.ok && snap.stdout) {
      let parsedVal = snap.stdout;
      try { parsedVal = JSON.parse(snap.stdout); } catch {}
      const latestBackups = loadTweakBackupsSafe();
      latestBackups[tweakId] = { savedAt: new Date().toISOString(), original: parsedVal };
      saveJsonFile('tweak-backups.json', latestBackups);
      sendToUI('runner-output', { stream: 'meta', text: `Backed up original value for ${tweakId} to tweak-backups.json` });
    } else {
      sendToUI('runner-output', { stream: 'stderr', text: `[Warning] Could not capture backup for ${tweakId} (${snap.stderr || 'empty output'}); original backup not overwritten.` });
    }
  }

  return enqueueShellTask(tw.applyCmd, `tweak_apply_${tweakId}`, `Apply: ${tweakId}`);
}

async function restoreReversibleTweak(tweakId) {
  if (typeof tweakId !== 'string' || !Object.prototype.hasOwnProperty.call(REVERSIBLE_TWEAKS, tweakId)) return { ok: false, error: 'Unknown tweak.' };
  const tw = REVERSIBLE_TWEAKS[tweakId];

  const backups = loadTweakBackupsSafe();
  const prev = Object.prototype.hasOwnProperty.call(backups, tweakId) ? backups[tweakId].original : null;
  const cmd = tw.restoreCmd(prev);
  return enqueueShellTask(cmd, `tweak_restore_${tweakId}`, `Restore: ${tweakId}`, null, (ok) => {
    if (ok) {
      // V24: Re-read fresh backups file so concurrent updates are never clobbered
      const fresh = loadTweakBackupsSafe();
      if (Object.prototype.hasOwnProperty.call(fresh, tweakId)) {
        delete fresh[tweakId];
        saveJsonFile('tweak-backups.json', fresh);
      }
    }
  });
}

/* ================= PACKAGE MANAGEMENT (WINGET ON WIN, PACMAN/PARU/FLATPAK ON CACHYOS) ================= */
const MAX_CATALOG_STDOUT_BYTES = 1024 * 1024; // 1 MB cap (V19)

function searchPackagesCatalog(rawQuery) {
  const cleanQuery = String(rawQuery || '').replace(/[^A-Za-z0-9 ._+#-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleanQuery.length < 2) return Promise.resolve({ ok: false, error: 'Enter at least 2 characters.', results: [] });
  if (cleanQuery.startsWith('-')) return Promise.resolve({ ok: false, error: 'Search query cannot start with "-".', results: [] });

  if (IS_LINUX) {
    return runShellQuick(
      `if command -v paru >/dev/null 2>&1; then paru -Ss --color never -- ${shQuote(cleanQuery)} | head -n 120; elif command -v yay >/dev/null 2>&1; then yay -Ss --color never -- ${shQuote(cleanQuery)} | head -n 120; else pacman -Ss --color never -- ${shQuote(cleanQuery)} | head -n 120; fi`,
      20000
    ).then((res) => ({
      ok: true,
      query: cleanQuery,
      results: parsePacmanSearchOutput(res.stdout || ''),
      stderr: res.stderr || ''
    }));
  }

  return new Promise((resolve) => {
    const child = spawn('winget.exe', ['search', '--query', cleanQuery, '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const onOut = (d) => {
      if (settled || stdout.length >= MAX_CATALOG_STDOUT_BYTES) return;
      stdout += d.toString('utf8').slice(0, MAX_CATALOG_STDOUT_BYTES - stdout.length);
    };
    const onErr = (d) => {
      if (settled || stderr.length >= 128 * 1024) return;
      stderr += d.toString('utf8').slice(0, 128 * 1024 - stderr.length);
    };
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.stdout) child.stdout.off('data', onOut);
      if (child.stderr) child.stderr.off('data', onErr);
      resolve(payload);
    };
    const timer = setTimeout(() => { killProcessTree(child); finish({ ok: false, error: 'Search timed out.', results: [] }); }, 20000);
    if (child.stdout) child.stdout.on('data', onOut);
    if (child.stderr) child.stderr.on('data', onErr);
    child.on('error', (err) => finish({ ok: false, error: err.message || 'winget.exe not found.', results: [] }));
    child.on('close', () => finish({ ok: true, query: cleanQuery, results: parseWingetSearchOutput(stdout), stderr: stripAnsi(stderr).trim() }));
  });
}

async function listPackageUpgrades() {
  if (IS_LINUX) {
    const [repoRes, aurRes] = await Promise.all([
      runShellQuick('if command -v checkupdates >/dev/null 2>&1; then checkupdates; else pacman -Qu; fi', 25000),
      runShellQuick('if command -v paru >/dev/null 2>&1; then paru -Qua; elif command -v yay >/dev/null 2>&1; then yay -Qua; fi', 20000)
    ]);
    const repoUpgrades = parsePacmanUpgradeOutput(repoRes.stdout || '', 'pacman');
    const aurUpgrades = parsePacmanUpgradeOutput(aurRes.stdout || '', 'aur');
    const seen = new Set(repoUpgrades.map((u) => u.id));
    const combined = [...repoUpgrades, ...aurUpgrades.filter((u) => !seen.has(u.id))];
    return { ok: true, upgrades: combined };
  }

  return new Promise((resolve) => {
    const child = spawn('winget.exe', ['upgrade', '--include-unknown', '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true });
    let stdout = '';
    let settled = false;
    const onOut = (d) => {
      if (settled || stdout.length >= MAX_CATALOG_STDOUT_BYTES) return;
      stdout += d.toString('utf8').slice(0, MAX_CATALOG_STDOUT_BYTES - stdout.length);
    };
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.stdout) child.stdout.off('data', onOut);
      resolve(payload);
    };
    const timer = setTimeout(() => { killProcessTree(child); finish({ ok: false, error: 'Upgrade scan timed out.', upgrades: [] }); }, 25000);
    if (child.stdout) child.stdout.on('data', onOut);
    child.on('error', (err) => finish({ ok: false, error: err.message || 'winget.exe not found.', upgrades: [] }));
    child.on('close', () => finish({ ok: true, upgrades: parseWingetUpgradeOutput(stdout) }));
  });
}

async function checkAltPkgManagers() {
  if (IS_LINUX) {
    const [flatpakRes, paruRes] = await Promise.all([
      runShellQuick('flatpak --version', 4000),
      runShellQuick('command -v paru >/dev/null 2>&1 && paru --version | head -n 1 || (command -v yay >/dev/null 2>&1 && yay --version | head -n 1)', 4000)
    ]);
    return {
      scoop: flatpakRes.ok && Boolean(flatpakRes.stdout),
      choco: paruRes.ok && Boolean(paruRes.stdout),
      scoopLabel: 'Flatpak',
      chocoLabel: 'AUR (paru/yay)',
      chocoVersion: paruRes.ok ? paruRes.stdout.split(/\r?\n/)[0].trim() : null
    };
  }

  const [scoopRes, chocoRes] = await Promise.all([
    runShellQuick('scoop --version', 4000),
    runShellQuick('choco --version', 4000)
  ]);
  return {
    scoop: scoopRes.ok && Boolean(scoopRes.stdout),
    choco: chocoRes.ok && Boolean(chocoRes.stdout),
    scoopLabel: 'Scoop',
    chocoLabel: 'Choco',
    chocoVersion: chocoRes.ok ? chocoRes.stdout.split(/\r?\n/)[0].trim() : null
  };
}

/* ================= TEMP, PREFETCH/PACMAN CACHE, DISK ANALYZER & SCHEDULED CLEANUP ================= */
function getTempDirs() {
  if (IS_LINUX) {
    const dirs = [
      path.join(os.homedir(), '.cache', 'thumbnails'),
      path.join(os.homedir(), '.cache', 'mesa_shader_cache'),
      path.join(os.homedir(), '.cache', 'fontconfig')
    ];
    return dirs.filter((d) => fs.existsSync(d));
  }
  const dirs = new Set();
  if (os.tmpdir()) dirs.add(path.resolve(os.tmpdir()));
  if (process.env.TEMP) dirs.add(path.resolve(process.env.TEMP));
  const winTemp = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
  if (fs.existsSync(winTemp)) dirs.add(path.resolve(winTemp));
  return Array.from(dirs).filter((d) => fs.existsSync(d));
}

function getSecondaryCacheDir() {
  if (IS_LINUX) return '/var/cache/pacman/pkg';
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'Prefetch');
}

async function scanDirStats(dirPath, depth = 0, maxDepth = 6) {
  let bytes = 0;
  let files = 0;
  let accessDenied = false;
  if (depth > maxDepth) return { bytes, files, accessDenied };
  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) accessDenied = true;
    return { bytes, files, accessDenied };
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    try {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const sub = await scanDirStats(full, depth + 1, maxDepth);
        bytes += sub.bytes;
        files += sub.files;
      } else if (entry.isFile()) {
        const st = await fs.promises.stat(full);
        bytes += st.size;
        files += 1;
      }
    } catch {}
  }
  return { bytes, files, accessDenied };
}

async function confirmDangerousAction(title, message, detail, confirmLabel = 'Confirm') {
  const res = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title,
    message,
    detail,
    buttons: ['Cancel', confirmLabel],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  });
  return res.response === 1;
}

function isPathStrictlyInside(parentReal, childPath) {
  try {
    const childReal = fs.realpathSync(childPath);
    const rel = path.relative(parentReal, childReal);
    return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

const MAX_CLEANUP_DEPTH = 10;

async function safeRemoveNoFollow(targetPath, rootReal, depth = 0) {
  if (depth > MAX_CLEANUP_DEPTH) {
    return { removed: false, bytes: 0, skipped: true, accessDenied: false };
  }
  const lst = await fs.promises.lstat(targetPath);
  if (lst.isSymbolicLink()) {
    return { removed: false, bytes: 0, skipped: true, accessDenied: false };
  }
  if (!isPathStrictlyInside(rootReal, targetPath)) {
    return { removed: false, bytes: 0, skipped: true, accessDenied: false };
  }
  if (lst.isDirectory()) {
    let bytes = 0;
    let skipped = false;
    let accessDenied = false;
    const entries = await fs.promises.readdir(targetPath, { withFileTypes: true });
    for (const entry of entries) {
      const child = path.join(targetPath, entry.name);
      try {
        const sub = await safeRemoveNoFollow(child, rootReal, depth + 1);
        bytes += sub.bytes;
        if (sub.skipped) skipped = true;
        if (sub.accessDenied) accessDenied = true;
      } catch (err) {
        skipped = true;
        if (err && (err.code === 'EACCES' || err.code === 'EPERM')) accessDenied = true;
      }
    }
    try {
      await fs.promises.rmdir(targetPath);
      return { removed: true, bytes, skipped, accessDenied };
    } catch (err) {
      return { removed: false, bytes, skipped: true, accessDenied: accessDenied || Boolean(err && (err.code === 'EACCES' || err.code === 'EPERM')) };
    }
  }
  await fs.promises.unlink(targetPath);
  return { removed: true, bytes: lst.size || 0, skipped: false, accessDenied: false };
}

async function cleanFolderList(dirs, label) {
  let freedBytes = 0;
  let removedItems = 0;
  let skippedItems = 0;
  let accessDenied = false;
  sendToUI('runner-output', { stream: 'meta', text: `Cleaning ${label}: ${dirs.join(', ')}` });
  for (const dir of dirs) {
    let rootReal;
    try {
      const rootLstat = await fs.promises.lstat(dir);
      if (rootLstat.isSymbolicLink() || !rootLstat.isDirectory()) continue;
      rootReal = fs.realpathSync(dir);
    } catch { continue; }

    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch (err) { if (err && (err.code === 'EACCES' || err.code === 'EPERM')) accessDenied = true; continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        const res = await safeRemoveNoFollow(full, rootReal);
        if (res.removed) {
          freedBytes += res.bytes;
          removedItems += 1;
        } else {
          skippedItems += 1;
        }
      } catch { skippedItems += 1; }
    }
  }
  sendToUI('runner-output', {
    stream: accessDenied && removedItems === 0 ? 'stderr' : 'ok',
    text: accessDenied && removedItems === 0
      ? `Access denied for ${label}.`
      : `${label} cleanup finished: ${removedItems} removed (${formatSizeLabel(freedBytes)} freed), ${skippedItems} skipped.`
  });
  return { ok: !accessDenied || removedItems > 0, freedBytes, removedItems, skippedItems, accessDenied };
}

async function analyzeDiskUsage() {
  const home = os.homedir();
  const targets = IS_LINUX
    ? [
        { name: 'Pacman Package Cache', path: '/var/cache/pacman/pkg', maxDepth: 2 },
        { name: 'User Cache (~/.cache)', path: path.join(home, '.cache'), maxDepth: 3 },
        { name: 'Trash (~/.local/share/Trash)', path: path.join(home, '.local', 'share', 'Trash'), maxDepth: 3 },
        { name: 'Downloads Folder', path: path.join(home, 'Downloads'), maxDepth: 2 },
        { name: 'Desktop Folder', path: path.join(home, 'Desktop'), maxDepth: 2 }
      ]
    : [
        { name: 'Windows Update Cache', path: path.join(process.env.SystemRoot || 'C:\\Windows', 'SoftwareDistribution', 'Download'), maxDepth: 3 },
        { name: 'Brave Browser Cache', path: path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
        { name: 'Chrome Browser Cache', path: path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
        { name: 'Edge Browser Cache', path: path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache'), maxDepth: 3 },
        { name: 'Downloads Folder', path: path.join(home, 'Downloads'), maxDepth: 2 },
        { name: 'Desktop Folder', path: path.join(home, 'Desktop'), maxDepth: 2 }
      ];

  const items = [];
  for (const t of targets) {
    if (!fs.existsSync(t.path)) continue;
    const st = await scanDirStats(t.path, 0, t.maxDepth);
    items.push({ name: t.name, path: t.path, bytes: st.bytes, sizeLabel: formatSizeLabel(st.bytes), files: st.files });
  }
  items.sort((a, b) => b.bytes - a.bytes);
  return { ok: true, items };
}

/* ================= NETWORK & HARDWARE INFO ================= */
function readLinuxCpuSample() {
  try {
    const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0];
    const parts = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = (parts[3] || 0) + (parts[4] || 0);
    const total = parts.reduce((a, b) => a + (b || 0), 0);
    return { idle, total };
  } catch {
    return null;
  }
}

function readLinuxCpuTemp() {
  try {
    const hwmonRoot = '/sys/class/hwmon';
    if (fs.existsSync(hwmonRoot)) {
      const preferred = [];
      const fallback = [];
      for (const d of fs.readdirSync(hwmonRoot)) {
        const dir = path.join(hwmonRoot, d);
        const namePath = path.join(dir, 'name');
        const tempPath = path.join(dir, 'temp1_input');
        if (!fs.existsSync(tempPath)) continue;
        const name = fs.existsSync(namePath) ? fs.readFileSync(namePath, 'utf8').trim().toLowerCase() : '';
        const val = parseInt(fs.readFileSync(tempPath, 'utf8').trim(), 10);
        if (!Number.isFinite(val) || val <= 0 || val > 150000) continue;
        const deg = Math.round((val / 1000) * 10) / 10;
        if (['k10temp', 'coretemp', 'zenpower', 'cpu_thermal', 'acpitz'].some((k) => name.includes(k))) {
          preferred.push(deg);
        } else {
          fallback.push(deg);
        }
      }
      if (preferred.length) return preferred[0];
      if (fallback.length) return fallback[0];
    }
    const tzRoot = '/sys/class/thermal';
    if (fs.existsSync(tzRoot)) {
      for (const d of fs.readdirSync(tzRoot)) {
        if (!d.startsWith('thermal_zone')) continue;
        const tp = path.join(tzRoot, d, 'temp');
        if (!fs.existsSync(tp)) continue;
        const val = parseInt(fs.readFileSync(tp, 'utf8').trim(), 10);
        if (Number.isFinite(val) && val > 0 && val < 150000) return Math.round((val / 1000) * 10) / 10;
      }
    }
  } catch {}
  return null;
}

async function getHardwareInfo() {
  const cpus = os.cpus() || [];
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  if (IS_LINUX) {
    const s1 = readLinuxCpuSample();
    const [dfRes, gpuRes] = await Promise.all([
      runShellQuick("df -B1 / | tail -n 1 | awk '{print $2, $4}'", 4000),
      runShellQuick("lspci 2>/dev/null | grep -iE 'vga|3d|display' | head -n 1 | sed 's/.*: //'", 4000),
      new Promise((r) => setTimeout(r, 180))
    ]);
    const s2 = readLinuxCpuSample();
    let cpuLoad = null;
    if (s1 && s2 && s2.total > s1.total) {
      cpuLoad = Math.max(0, Math.min(100, Math.round((1 - (s2.idle - s1.idle) / (s2.total - s1.total)) * 100)));
    }
    const dfParts = (dfRes.stdout || '').trim().split(/\s+/).map(Number);
    const diskTotal = dfParts[0] || 0;
    const diskFree = dfParts[1] || 0;

    return {
      ok: true,
      osRelease: `${DISTRO_NAME} (${os.release()} • ${os.arch()})`,
      cpuModel: cpus[0] ? cpus[0].model.trim() : 'Unknown CPU',
      cpuCores: cpus.length,
      cpuLoad,
      ramUsedLabel: formatSizeLabel(usedMem),
      ramTotalLabel: formatSizeLabel(totalMem),
      ramPercent: Math.round((usedMem / totalMem) * 100),
      diskFreeLabel: diskFree ? formatSizeLabel(diskFree) : '--',
      diskTotalLabel: diskTotal ? formatSizeLabel(diskTotal) : '--',
      gpu: (gpuRes.stdout || '').trim() || 'Unknown GPU',
      tempC: readLinuxCpuTemp()
    };
  }

  const psInfo = `
$gpu = (Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1).Name
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" -ErrorAction SilentlyContinue
$cpuLoad = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1).LoadPercentage
$tempC = $null
try {
  $t = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object -First 1
  if ($t -and $t.CurrentTemperature) { $tempC = [math]::Round(($t.CurrentTemperature / 10.0) - 273.15, 1) }
} catch {}
[PSCustomObject]@{
  gpu = $gpu
  cpuLoad = $cpuLoad
  diskFree = if ($disk) { $disk.FreeSpace } else { 0 }
  diskTotal = if ($disk) { $disk.Size } else { 0 }
  tempC = $tempC
} | ConvertTo-Json -Compress
`;
  const res = await runShellQuick(psInfo, 7000);
  let extra = {};
  try { extra = JSON.parse(res.stdout || '{}'); } catch {}

  return {
    ok: true,
    osRelease: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0] ? cpus[0].model.trim() : 'Unknown CPU',
    cpuCores: cpus.length,
    cpuLoad: typeof extra.cpuLoad === 'number' ? extra.cpuLoad : null,
    ramUsedLabel: formatSizeLabel(usedMem),
    ramTotalLabel: formatSizeLabel(totalMem),
    ramPercent: Math.round((usedMem / totalMem) * 100),
    diskFreeLabel: extra.diskFree ? formatSizeLabel(extra.diskFree) : '--',
    diskTotalLabel: extra.diskTotal ? formatSizeLabel(extra.diskTotal) : '--',
    gpu: extra.gpu || 'Unknown GPU',
    tempC: typeof extra.tempC === 'number' ? extra.tempC : null
  };
}

/* ================= GAMES LAUNCHER (WINDOWS + CACHYOS: STEAM, HEROIC, LUTRIS, CUSTOM) ================= */
let cachedGamesMap = new Map();

function loadCustomGames() { return loadJsonFile('custom-games.json', []); }
function saveCustomGames(list) { saveJsonFile('custom-games.json', list); }
function loadGamesMeta() { return loadJsonFile('games-meta.json', {}); }
function saveGamesMeta(meta) { saveJsonFile('games-meta.json', meta); }

function loadSteamCoverDataUri(steamRoot, appid) {
  const candidates = [
    path.join(steamRoot, 'appcache', 'librarycache', `${appid}_header.jpg`),
    path.join(steamRoot, 'appcache', 'librarycache', `${appid}_library_600x900.jpg`),
    path.join(steamRoot, 'appcache', 'librarycache', String(appid), 'header.jpg'),
    path.join(steamRoot, 'appcache', 'librarycache', String(appid), 'library_600x900.jpg')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const stat = fs.statSync(p);
        if (stat.size > 0 && stat.size < 450 * 1024) {
          return `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}`;
        }
      }
    } catch {}
  }
  return '';
}

async function detectSteamGames() {
  const games = [];
  const seenIds = new Set();
  const steamRoots = new Set();

  const candidates = IS_LINUX
    ? [
        path.join(os.homedir(), '.local', 'share', 'Steam'),
        path.join(os.homedir(), '.steam', 'steam'),
        path.join(os.homedir(), '.steam', 'root'),
        path.join(os.homedir(), '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam')
      ]
    : [
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam')
      ];

  if (IS_WIN) {
    try {
      const reg = await runShellQuick('(Get-ItemProperty -Path "HKCU:\\Software\\Valve\\Steam" -ErrorAction SilentlyContinue).SteamPath', 3000);
      if (reg.ok && reg.stdout) candidates.push(reg.stdout.replace(/\//g, '\\'));
    } catch {}
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      try { steamRoots.add(fs.realpathSync(c)); } catch { steamRoots.add(path.resolve(c)); }
    }
  }

  const primaryRoot = Array.from(steamRoots)[0] || '';
  const libraryFolders = new Set();
  for (const root of steamRoots) {
    libraryFolders.add(root);
    const vdfPath = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(vdfPath)) {
      try {
        for (const libPath of parseSteamVdfLibraries(fs.readFileSync(vdfPath, 'utf8'))) {
          if (fs.existsSync(libPath)) libraryFolders.add(path.resolve(libPath));
        }
      } catch {}
    }
  }

  const ignoreSteamIds = new Set(['228980', '1070560', '1391110', '1628350', '1493710', '1826330', '2348590', '2805730']);
  for (const lib of libraryFolders) {
    const appsDir = path.join(lib, 'steamapps');
    if (!fs.existsSync(appsDir)) continue;
    let files = [];
    try { files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f)); } catch { continue; }
    for (const file of files) {
      try {
        const parsed = parseSteamAcfManifest(fs.readFileSync(path.join(appsDir, file), 'utf8'));
        if (!parsed || seenIds.has(parsed.appid) || ignoreSteamIds.has(parsed.appid)) continue;
        if (/^(Proton |Steam Linux Runtime|Steamworks Common)/i.test(parsed.name)) continue;
        seenIds.add(parsed.appid);
        const installDir = parsed.installdir ? path.join(appsDir, 'common', parsed.installdir) : appsDir;
        games.push({
          id: `steam_${parsed.appid}`,
          name: parsed.name,
          platform: 'steam',
          platformLabel: 'Steam',
          launchUri: `steam://rungameid/${parsed.appid}`,
          installDir: fs.existsSync(installDir) ? installDir : appsDir,
          coverUrl: primaryRoot ? loadSteamCoverDataUri(primaryRoot, parsed.appid) : ''
        });
      } catch {}
    }
  }
  return games;
}

function detectHeroicGamesLinux() {
  const games = [];
  const seen = new Set();
  const configRoots = [
    path.join(os.homedir(), '.config', 'heroic'),
    path.join(os.homedir(), '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic')
  ];

  for (const root of configRoots) {
    // Epic (Legendary)
    const legPath = path.join(root, 'legendaryConfig', 'legendary', 'installed.json');
    if (fs.existsSync(legPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(legPath, 'utf8'));
        for (const [appName, info] of Object.entries(data || {})) {
          if (!info || !info.title || info.is_dlc) continue;
          const id = `epic_${appName}`;
          if (seen.has(id)) continue;
          seen.add(id);
          games.push({
            id,
            name: String(info.title).trim(),
            platform: 'epic',
            platformLabel: 'Heroic (Epic)',
            launchUri: `heroic://launch/legendary/${encodeURIComponent(appName)}`,
            installDir: info.install_path || ''
          });
        }
      } catch {}
    }

    // GOG (Heroic)
    const gogPath = path.join(root, 'gog_store', 'installed.json');
    if (fs.existsSync(gogPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(gogPath, 'utf8'));
        const arr = Array.isArray(data && data.installed) ? data.installed : [];
        for (const info of arr) {
          if (!info || !info.appName) continue;
          const id = `gog_${info.appName}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const dirName = info.install_path ? path.basename(info.install_path) : info.appName;
          games.push({
            id,
            name: String(info.title || dirName).trim(),
            platform: 'gog',
            platformLabel: 'Heroic (GOG)',
            launchUri: `heroic://launch/gog/${encodeURIComponent(info.appName)}`,
            installDir: info.install_path || ''
          });
        }
      } catch {}
    }
  }
  return games;
}

function detectLutrisGamesLinux() {
  const games = [];
  const seen = new Set();
  const cfgDir = path.join(os.homedir(), '.config', 'lutris', 'games');
  if (!fs.existsSync(cfgDir)) return games;
  try {
    for (const file of fs.readdirSync(cfgDir).filter((f) => /\.ya?ml$/i.test(f))) {
      const raw = fs.readFileSync(path.join(cfgDir, file), 'utf8');
      const nameM = raw.match(/^\s*name:\s*['"]?(.+?)['"]?\s*$/m);
      const slugM = raw.match(/^\s*game_slug:\s*['"]?([a-z0-9._-]+)['"]?\s*$/mi);
      const dirM = raw.match(/^\s*(?:working_dir|prefix|directory):\s*['"]?(.+?)['"]?\s*$/m);
      const slug = (slugM && slugM[1]) || file.replace(/-\d+\.ya?ml$/i, '').replace(/\.ya?ml$/i, '');
      const name = (nameM && nameM[1]) || slug;
      const id = `lutris_${slug}`;
      if (!slug || seen.has(id)) continue;
      seen.add(id);
      games.push({
        id,
        name: name.trim(),
        platform: 'other',
        platformLabel: 'Lutris',
        launchUri: `lutris:rungame/${encodeURIComponent(slug)}`,
        installDir: (dirM && dirM[1]) ? dirM[1].trim() : ''
      });
    }
  } catch {}
  return games;
}

function detectEpicGamesWin() {
  const games = [];
  const seen = new Set();
  const manifestsDir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  if (!fs.existsSync(manifestsDir)) return games;
  let files = [];
  try { files = fs.readdirSync(manifestsDir).filter((f) => f.toLowerCase().endsWith('.item')); } catch { return games; }
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(manifestsDir, file), 'utf8').replace(/^\uFEFF/, ''));
      if (!data || !data.DisplayName || !data.AppName || data.bIsIncompleteInstall) continue;
      if (data.MainGameAppName && data.MainGameAppName !== data.AppName) continue;
      const key = `${data.CatalogNamespace}:${data.CatalogItemId}:${data.AppName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      games.push({
        id: `epic_${data.AppName}`,
        name: String(data.DisplayName).trim(),
        platform: 'epic',
        platformLabel: 'Epic Games',
        launchUri: `com.epicgames.launcher://apps/${encodeURIComponent(data.CatalogNamespace || '')}%3A${encodeURIComponent(data.CatalogItemId || '')}%3A${encodeURIComponent(data.AppName)}?action=launch&silent=true`,
        installDir: data.InstallLocation || ''
      });
    } catch {}
  }
  return games;
}

async function detectRegistryLauncherGamesWin() {
  const games = [];
  const psScript = `
$res = @()
$ubiPaths = @("HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\*", "HKLM:\\SOFTWARE\\Ubisoft\\Launcher\\Installs\\*")
foreach ($p in $ubiPaths) {
  Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.InstallDir) {
      $id = $_.PSChildName
      $folderName = Split-Path ($_.InstallDir.TrimEnd('\\','/')) -Leaf
      $res += [PSCustomObject]@{ platform='ubisoft'; id=$id; name=$folderName; dir=$_.InstallDir; exe=''; uri="uplay://launch/$id/0" }
    }
  }
}
Get-ItemProperty -Path "HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\*" -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.gameName -and $_.exe) {
    $res += [PSCustomObject]@{ platform='gog'; id=$_.gameID; name=$_.gameName; dir=$_.path; exe=$_.exe; uri='' }
  }
}
$uninst = @("HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*")
foreach ($u in $uninst) {
  Get-ItemProperty -Path $u -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.DisplayName -and $_.InstallLocation) {
      if ($_.Publisher -match "Blizzard Entertainment" -and $_.DisplayName -notmatch "Battle\\.net") {
        $res += [PSCustomObject]@{ platform='battlenet'; id=$_.PSChildName; name=$_.DisplayName; dir=$_.InstallLocation; exe=''; uri='battlenet://' }
      } elseif ($_.Publisher -match "Electronic Arts" -and $_.DisplayName -notmatch "^EA app$|^Origin$") {
        $res += [PSCustomObject]@{ platform='ea'; id=$_.PSChildName; name=$_.DisplayName; dir=$_.InstallLocation; exe=''; uri='origin2://game/launch' }
      }
    }
  }
}
$res | ConvertTo-Json -Compress
`;
  try {
    const out = await runShellQuick(psScript, 6000);
    if (!out.ok || !out.stdout) return games;
    const parsed = JSON.parse(out.stdout);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const seen = new Set();
    const labels = { ubisoft: 'Ubisoft', gog: 'GOG', battlenet: 'Battle.net', ea: 'EA App' };
    for (const item of arr) {
      if (!item || !item.name) continue;
      const key = `${item.platform}_${item.id || item.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      games.push({
        id: key,
        name: String(item.name).trim(),
        platform: item.platform,
        platformLabel: labels[item.platform] || item.platform,
        launchUri: item.uri || '',
        exePath: item.exe || '',
        installDir: item.dir || ''
      });
    }
  } catch {}
  return games;
}

function detectRiotGamesWin() {
  const games = [];
  const riotInstallsPath = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'RiotClientInstalls.json');
  if (!fs.existsSync(riotInstallsPath)) return games;
  let riotClientExe = '';
  try {
    const data = JSON.parse(fs.readFileSync(riotInstallsPath, 'utf8'));
    riotClientExe = data.rc_live || data.rc_default || '';
  } catch { return games; }
  if (!riotClientExe || !fs.existsSync(riotClientExe)) return games;
  const metaDir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'Metadata');
  const known = [
    { key: 'valorant.live', product: 'valorant', name: 'VALORANT' },
    { key: 'league_of_legends.live', product: 'league_of_legends', name: 'League of Legends' }
  ];
  for (const k of known) {
    if (fs.existsSync(path.join(metaDir, k.key))) {
      games.push({
        id: `riot_${k.product}`,
        name: k.name,
        platform: 'riot',
        platformLabel: 'Riot Games',
        exePath: riotClientExe,
        args: `--launch-product=${k.product} --launch-patchline=live`,
        installDir: path.dirname(riotClientExe)
      });
    }
  }
  return games;
}

function resolveKnownGameById(gameId) {
  if (typeof gameId !== 'string' || !gameId.trim()) return null;
  const id = gameId.trim();
  if (cachedGamesMap.has(id)) return cachedGamesMap.get(id);
  const custom = loadCustomGames().find((g) => g.id === id);
  if (custom) {
    const rawMeta = loadGamesMeta()[id] || {};
    const safeMeta = sanitizeGameMetaPatch(rawMeta);
    const normalized = {
      ...custom,
      platform: 'custom',
      platformLabel: 'Custom',
      ...(safeMeta.ok ? safeMeta.patch : {}),
      modDir: typeof rawMeta.modDir === 'string' ? rawMeta.modDir : ''
    };
    cachedGamesMap.set(id, normalized);
    return normalized;
  }
  return null;
}

async function scanAllGames() {
  let detected = [];
  if (IS_LINUX) {
    const steam = await detectSteamGames();
    const heroic = detectHeroicGamesLinux();
    const lutris = detectLutrisGamesLinux();
    detected = [...steam, ...heroic, ...lutris];
  } else {
    const [steam, regGames] = await Promise.all([detectSteamGames(), detectRegistryLauncherGamesWin()]);
    const epic = detectEpicGamesWin();
    const riot = detectRiotGamesWin();
    detected = [...steam, ...epic, ...regGames, ...riot];
  }

  const metaMap = loadGamesMeta();
  const custom = loadCustomGames()
    .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string' && typeof g.exePath === 'string' && !isSensitiveSystemBinary(g.exePath))
    .map((g) => ({
      id: g.id,
      name: g.name,
      exePath: g.exePath,
      args: typeof g.args === 'string' ? g.args.slice(0, 500) : '',
      installDir: path.dirname(g.exePath),
      addedAt: g.addedAt,
      platform: 'custom',
      platformLabel: 'Custom'
    }));

  const all = [...custom, ...detected].map((g) => {
    const m = metaMap[g.id] || {};
    return {
      ...g,
      favorite: Boolean(m.favorite),
      tags: Array.isArray(m.tags) ? m.tags : [],
      modDir: m.modDir || '',
      lastPlayed: m.lastPlayed || null,
      launchCount: Number(m.launchCount || 0),
      preLaunch: m.preLaunch || { ultimatePower: false, closeBrowsers: false }
    };
  });

  all.sort((a, b) => {
    if (a.favorite && !b.favorite) return -1;
    if (!a.favorite && b.favorite) return 1;
    return a.name.localeCompare(b.name);
  });

  cachedGamesMap = new Map(all.map((g) => [g.id, g]));
  refreshTrayMenu();
  return { ok: true, games: all };
}

async function launchGameById(gameId) {
  const game = resolveKnownGameById(gameId);
  if (!game) return { ok: false, error: 'Unknown game ID.' };

  // V23: Re-validate executable / URI BEFORE running any pre-launch actions!
  if (game.exePath) {
    if (game.platform === 'custom') {
      const vRes = validateCustomGamePayload({ name: game.name, exePath: game.exePath, args: game.args || '' }, process.platform, fs, path);
      if (!vRes.ok) return { ok: false, error: `Blocked custom game launch: ${vRes.error}` };
      if (isSensitiveSystemBinary(game.exePath)) {
        return { ok: false, error: 'Blocked: system shell/interpreter binaries cannot be launched as custom games.' };
      }
    } else if (!fs.existsSync(game.exePath)) {
      return { ok: false, error: `Executable not found: ${game.exePath}` };
    }
  } else if (game.launchUri) {
    if (!isAllowedGameLaunchUri(game.launchUri)) {
      return { ok: false, error: 'Blocked unsupported game launcher URI scheme.' };
    }
  } else {
    return { ok: false, error: 'No launch method available for this game.' };
  }

  // V23: Pre-launch profile actions run ONLY after executable/URI validation, with confirmation for destructive browser close
  if (game.preLaunch && (game.preLaunch.ultimatePower || game.preLaunch.closeBrowsers)) {
    if (game.preLaunch.closeBrowsers) {
      const okClose = await confirmDangerousAction(
        'Confirm Pre-Launch Browser Close',
        `Force-close running web browsers before launching "${game.name}"?`,
        'Unsaved tabs or form entries in Chrome, Brave, Edge, or Firefox may be lost.',
        'Close Browsers & Launch'
      );
      if (okClose) {
        const killCmd = IS_LINUX
          ? 'pkill -f "brave|chromium|chrome|firefox" 2>/dev/null || true'
          : 'Stop-Process -Name chrome,brave,msedge -Force -ErrorAction SilentlyContinue';
        await runShellQuick(killCmd, 4000);
        sendToUI('runner-output', { stream: 'meta', text: `[Pre-launch] Closed background browsers for ${game.name}` });
      }
    }
    if (game.preLaunch.ultimatePower) {
      await runShellQuick(REVERSIBLE_TWEAKS.gaming_ultimate_power.applyCmd, 4000);
      sendToUI('runner-output', { stream: 'meta', text: `[Pre-launch] Activated Performance mode for ${game.name}` });
    }
  }

  const recordLaunch = () => {
    const metaMap = loadGamesMeta();
    const cur = metaMap[game.id] || {};
    metaMap[game.id] = { ...cur, lastPlayed: new Date().toISOString(), launchCount: Number(cur.launchCount || 0) + 1 };
    saveGamesMeta(metaMap);
    if (cachedGamesMap.has(game.id)) {
      const updated = { ...cachedGamesMap.get(game.id), lastPlayed: metaMap[game.id].lastPlayed, launchCount: metaMap[game.id].launchCount };
      cachedGamesMap.set(game.id, updated);
    }
  };

  if (game.exePath) {
    try {
      const argList = splitArgs(game.args || '');
      if (argList.length > 0 || IS_LINUX) {
        // V23: Attach error listener and await `spawn` event before claiming success!
        await new Promise((resolve, reject) => {
          const child = spawn(game.exePath, argList, { cwd: path.dirname(game.exePath), detached: true, stdio: 'ignore' });
          child.once('error', reject);
          child.once('spawn', () => {
            child.unref();
            resolve();
          });
        });
      } else {
        const err = await shell.openPath(game.exePath);
        if (err) return { ok: false, error: err };
      }
      recordLaunch();
      sendToUI('runner-output', { stream: 'ok', text: `Launched game: ${game.name}` });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'Failed to launch executable.' };
    }
  }

  try {
    await shell.openExternal(game.launchUri);
    recordLaunch();
    sendToUI('runner-output', { stream: 'ok', text: `Launched via ${game.platformLabel || 'launcher'}: ${game.name}` });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to open game launcher URI.' };
  }
}

/* ================= GITHUB AUTO-UPDATER (WINDOWS + CACHYOS/LINUX + FAIL-CLOSED SHA256) ================= */
const GITHUB_API = 'https://api.github.com';
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000; // V25: 30 min interval + ETag caching
let lastReleaseEtag = '';

function loadUpdateConfig() {
  const fallback = { owner: 'dopontmy', repo: 'velt' };
  try {
    const cfgPath = path.join(__dirname, 'update-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      return {
        owner: parsed.owner || fallback.owner,
        repo: parsed.repo || fallback.repo,
        workerBase: typeof parsed.workerBase === 'string' && /^https:\/\//i.test(parsed.workerBase.trim()) ? parsed.workerBase.trim() : undefined
      };
    }
  } catch {}
  return fallback;
}

const UPDATE_CONFIG = loadUpdateConfig();
let requiredUpdateInfo = null;
let isDownloadingUpdate = false;

function getGithubHeaders(accept = 'application/vnd.github+json') {
  return { Accept: accept, 'User-Agent': `Velt-Updater/${app.getVersion()}`, 'X-GitHub-Api-Version': '2022-11-28' };
}

// V17: Canonical asset names ONLY — fail-closed (no wildcard fallback to arbitrary .exe/.pacman/.appimage)
function pickReleaseAssetForPlatform(assets) {
  if (!Array.isArray(assets)) return null;
  if (IS_LINUX) {
    const canonicalName = process.env.APPIMAGE ? 'velt-linux.appimage' : 'velt-cachyos.pacman';
    return assets.find((a) => String(a.name || '').toLowerCase() === canonicalName) || null;
  }
  return assets.find((a) => String(a.name || '').toLowerCase() === 'velt-setup.exe') || null;
}

const MAX_UPDATE_BYTES = 250 * 1024 * 1024; // 250 MB safety cap
const UPDATE_TIMEOUT_MS = 120 * 1000;

async function checkForUpdates(isManual = false) {
  const currentVersion = app.getVersion();
  try {
    const hdrs = getGithubHeaders();
    if (!isManual && lastReleaseEtag) hdrs['If-None-Match'] = lastReleaseEtag;
    const res = await fetch(`${GITHUB_API}/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases/latest`, {
      headers: hdrs,
      signal: AbortSignal.timeout(15000)
    });
    if (res.status === 304) {
      return { ok: true, updateAvailable: Boolean(requiredUpdateInfo), currentVersion, info: requiredUpdateInfo || undefined, isManual };
    }
    if (res.status === 404) {
      requiredUpdateInfo = null;
      return { ok: false, currentVersion, error: 'No published GitHub Release found yet (repository must be public).' };
    }
    if (!res.ok) return { ok: false, currentVersion, error: `GitHub API error (HTTP ${res.status})` };

    const etag = res.headers.get('etag');
    if (etag) lastReleaseEtag = etag;

    const release = await res.json();
    if (!release || release.draft || release.prerelease) {
      requiredUpdateInfo = null;
      return { ok: true, updateAvailable: false, currentVersion, isManual };
    }

    const latestVersion = String(release.tag_name || '').replace(/^v/i, '').trim();
    if (!latestVersion || isPrereleaseVersion(latestVersion)) {
      requiredUpdateInfo = null;
      return { ok: true, updateAvailable: false, currentVersion, isManual };
    }

    const assets = Array.isArray(release.assets) ? release.assets : [];
    const setupAsset = pickReleaseAssetForPlatform(assets);
    if (!setupAsset || !isAllowedGithubUrl(setupAsset.url, ALLOWED_GITHUB_API_HOSTS)) {
      requiredUpdateInfo = null;
      return { ok: true, updateAvailable: false, currentVersion, isManual };
    }

    if (compareVersions(latestVersion, currentVersion) > 0) {
      requiredUpdateInfo = {
        currentVersion,
        latestVersion,
        tagName: release.tag_name,
        title: release.name || `Velt v${latestVersion}`,
        notes: (release.body || '').trim(),
        assetUrl: setupAsset.url,
        assetName: path.basename(String(setupAsset.name || '')),
        assetSize: Number(setupAsset.size || 0)
      };
      sendToUI('update-required', requiredUpdateInfo);
      showToast('Velt Update Available', `Velt v${latestVersion} is ready to install.`);
      return { ok: true, updateAvailable: true, info: requiredUpdateInfo };
    }
    requiredUpdateInfo = null;
    return { ok: true, updateAvailable: false, currentVersion, latestVersion, isManual };
  } catch (err) {
    return { ok: false, currentVersion, error: err.message || 'Network error while checking updates.' };
  }
}

async function downloadAndInstallUpdate() {
  if (!requiredUpdateInfo) return { ok: false, error: 'No pending update.' };
  if (isDownloadingUpdate) return { ok: false, error: 'Update download already in progress.' };
  if (!app.isPackaged) return { ok: false, error: 'Self-update is only available in packaged builds.' };

  const currentVersion = app.getVersion();
  if (isPrereleaseVersion(requiredUpdateInfo.latestVersion) || compareVersions(requiredUpdateInfo.latestVersion, currentVersion) <= 0) {
    return { ok: false, error: 'Blocked update: target version is not newer than current version or is a prerelease.' };
  }
  if (!isAllowedGithubUrl(requiredUpdateInfo.assetUrl, ALLOWED_GITHUB_API_HOSTS)) {
    return { ok: false, error: 'Blocked update: untrusted asset URL host.' };
  }
  if (requiredUpdateInfo.assetSize > MAX_UPDATE_BYTES) {
    return { ok: false, error: `Blocked update: file exceeds maximum allowed size (${formatSizeLabel(MAX_UPDATE_BYTES)}).` };
  }

  let tempDir = '';
  let setupPath = '';
  isDownloadingUpdate = true;
  sendToUI('update-progress', { stage: 'connecting', percent: 0, downloaded: 0, total: requiredUpdateInfo.assetSize || 0 });

  try {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'velt-upd-'));
    try { fs.chmodSync(tempDir, 0o700); } catch {}
    const safeAssetName = path.basename(requiredUpdateInfo.assetName || (IS_LINUX ? 'Velt-Linux.AppImage' : 'Velt-Setup.exe'));
    setupPath = path.join(tempDir, safeAssetName);

    const apiRes = await fetch(requiredUpdateInfo.assetUrl, {
      headers: getGithubHeaders('application/octet-stream'),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS)
    });
    let downloadRes = apiRes;
    if ([301, 302, 303, 307, 308].includes(apiRes.status)) {
      const redirectUrl = apiRes.headers.get('location');
      if (!redirectUrl) throw new Error('Missing redirect location from GitHub.');
      const resolvedRedirect = new URL(redirectUrl, requiredUpdateInfo.assetUrl).toString();
      if (!isAllowedGithubUrl(resolvedRedirect, ALLOWED_GITHUB_DOWNLOAD_HOSTS)) {
        throw new Error(`Blocked update redirect to untrusted host: ${resolvedRedirect}`);
      }
      downloadRes = await fetch(resolvedRedirect, {
        redirect: 'error',
        signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS)
      });
    }
    if (!downloadRes.ok || !downloadRes.body) throw new Error(`Download failed (HTTP ${downloadRes.status})`);

    const totalBytes = Number(downloadRes.headers.get('content-length')) || requiredUpdateInfo.assetSize || 0;
    if (totalBytes > MAX_UPDATE_BYTES) {
      throw new Error(`Update exceeds maximum allowed size (${formatSizeLabel(MAX_UPDATE_BYTES)}).`);
    }

    const reader = downloadRes.body.getReader();
    const writeStream = fs.createWriteStream(setupPath, { mode: 0o600 });
    let streamError = null;
    writeStream.on('error', (wsErr) => { streamError = wsErr; });
    let downloadedBytes = 0;
    let lastEmit = 0;

    while (true) {
      if (streamError) throw streamError;
      const { done, value } = await reader.read();
      if (done) break;
      downloadedBytes += value.byteLength;
      if (downloadedBytes > MAX_UPDATE_BYTES) {
        try { reader.cancel(); } catch {}
        try { writeStream.destroy(); } catch {}
        throw new Error(`Update download exceeded size cap (${formatSizeLabel(MAX_UPDATE_BYTES)}).`);
      }
      if (!writeStream.write(value)) {
        await new Promise((resolve, reject) => {
          const onDrain = () => { writeStream.off('error', onErr); resolve(); };
          const onErr = (e) => { writeStream.off('drain', onDrain); reject(e); };
          writeStream.once('drain', onDrain);
          writeStream.once('error', onErr);
        });
      }
      const now = Date.now();
      if (now - lastEmit > 120 || downloadedBytes === totalBytes) {
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
        sendToUI('update-progress', { stage: 'downloading', percent, downloaded: downloadedBytes, total: totalBytes });
      }
    }
    await new Promise((resolve, reject) => { writeStream.end(); writeStream.on('finish', resolve); writeStream.on('error', reject); });

    const stat = fs.statSync(setupPath);
    if (IS_WIN) {
      const fd = fs.openSync(setupPath, 'r');
      const headerBuf = Buffer.alloc(2);
      fs.readSync(fd, headerBuf, 0, 2, 0);
      fs.closeSync(fd);
      if (stat.size < 5 * 1024 * 1024 || headerBuf.toString('ascii') !== 'MZ') {
        throw new Error('Downloaded installer is corrupted or not a valid Windows .exe.');
      }
    } else if (stat.size < 5 * 1024 * 1024) {
      throw new Error('Downloaded Linux package appears corrupted.');
    }

    sendToUI('update-progress', { stage: 'verifying', percent: 100, downloaded: stat.size, total: stat.size });
    const verifyRes = await verifyInstaller(setupPath, requiredUpdateInfo, UPDATE_CONFIG, getGithubHeaders());

    // Anti-downgrade guard: verify the downloaded Windows installer's embedded PE ProductVersion/FileVersion
    // matches the release tag and is strictly newer than the currently installed version (prevents stale 2.6.0 installers!).
    if (IS_WIN) {
      const escapedSetup = setupPath.replace(/'/g, "''");
      const peRes = await runShellQuick(
        `$vi = [System.Diagnostics.FileVersionInfo]::GetVersionInfo('${escapedSetup}'); if ($vi.ProductVersion) { Write-Output $vi.ProductVersion } else { Write-Output $vi.FileVersion }`,
        8000
      );
      const binVerCheck = verifyInstallerBinaryVersion(
        peRes.ok ? peRes.stdout : '',
        currentVersion,
        requiredUpdateInfo.latestVersion,
        compareVersions
      );
      if (!binVerCheck.ok) {
        throw new Error(binVerCheck.error);
      }
    }

    sendToUI('update-progress', { stage: 'installing', percent: 100, downloaded: stat.size, total: stat.size });
    if (activeChild) await cancelActiveAction();

    if (IS_LINUX) {
      if (setupPath.toLowerCase().endsWith('.pacman')) {
        const res = await runShellQuick(`pkexec pacman -U --noconfirm ${shQuote(setupPath)}`, 120000);
        if (!res.ok) throw new Error(res.stderr || 'pacman -U failed.');
        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
        app.relaunch();
        app.exit(0);
        return { ok: true };
      }
      if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) {
        const targetImg = process.env.APPIMAGE;
        const stagedPath = `${targetImg}.new.${crypto.randomBytes(4).toString('hex')}`;
        const backupPath = `${targetImg}.bak`;
        try {
          fs.copyFileSync(setupPath, stagedPath);
          fs.chmodSync(stagedPath, 0o755);
          // V17: Re-verify SHA256 of staged copy before atomic rename!
          const stagedHash = await sha256File(stagedPath);
          if (stagedHash !== verifyRes.expected) {
            throw new Error('Staged AppImage SHA256 verification failed after copy.');
          }
          if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
          fs.renameSync(targetImg, backupPath);
          fs.renameSync(stagedPath, targetImg);
          try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
          // V17: Wait for spawn confirmation before exiting; keep .bak until next clean startup!
          await new Promise((resolve, reject) => {
            const child = spawn(targetImg, [], { detached: true, stdio: 'ignore' });
            child.once('error', reject);
            child.once('spawn', () => {
              child.unref();
              resolve();
            });
          });
          setTimeout(() => app.exit(0), 300);
          return { ok: true };
        } catch (swapErr) {
          try { if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath); } catch {}
          try {
            if (!fs.existsSync(targetImg) && fs.existsSync(backupPath)) {
              fs.renameSync(backupPath, targetImg);
            }
          } catch {}
          throw new Error(`Atomic AppImage update failed (rolled back): ${swapErr.message}`);
        }
      }
      fs.chmodSync(setupPath, 0o700);
      const child = spawn(setupPath, [], { detached: true, stdio: 'ignore' });
      child.unref();
      setTimeout(() => app.exit(0), 300);
      return { ok: true };
    }

    const openErr = await shell.openPath(setupPath);
    if (openErr) throw new Error(`Failed to launch installer: ${openErr}`);
    setTimeout(() => app.exit(0), 300);
    return { ok: true };
  } catch (err) {
    if (tempDir) {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
    sendToUI('update-error', err.message || 'Unknown error during update.');
    return { ok: false, error: err.message || 'Unknown error during update.' };
  } finally {
    isDownloadingUpdate = false;
  }
}

/* ================= SYSTEM TRAY & WINDOW ================= */
function refreshTrayMenu() {
  if (!tray) return;
  const favGames = Array.from(cachedGamesMap.values()).filter((g) => g.favorite).slice(0, 5);
  const template = [
    { label: 'Open Velt', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } } },
    { label: IS_LINUX ? 'Clean Cache' : 'Clean Temp', click: async () => { const dirs = getTempDirs(); const ok = await confirmDangerousAction(IS_LINUX ? 'Confirm Cache Cleanup' : 'Confirm Temp Cleanup', 'Clean temporary files now?', dirs.join('\n'), 'Clean Now'); if (ok) cleanFolderList(dirs, IS_LINUX ? 'Cache' : 'Temp'); } },
    { label: 'Check for Updates', click: () => checkForUpdates(true) }
  ];
  if (favGames.length > 0) {
    template.push({ type: 'separator' });
    for (const g of favGames) {
      template.push({ label: `★ ${g.name}`, click: () => launchGameById(g.id) });
    }
  }
  template.push({ type: 'separator' });
  template.push({ label: 'Quit Velt', click: () => { isQuitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip(`Velt v${app.getVersion()}`);
    tray.on('click', () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible()) mainWindow.focus();
      else mainWindow.show();
    });
    refreshTrayMenu();
  } catch {}
}

let allowedAppIndexUrl = '';

function createWindow() {
  const savedBounds = loadJsonFile('window-bounds.json', null, (b) => b && typeof b === 'object' && Number.isFinite(b.width) && Number.isFinite(b.height));
  const winW = savedBounds ? Math.max(900, Math.min(3840, savedBounds.width)) : 1140;
  const winH = savedBounds ? Math.max(600, Math.min(2160, savedBounds.height)) : 740;
  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    ...(savedBounds && Number.isFinite(savedBounds.x) && Number.isFinite(savedBounds.y) ? { x: savedBounds.x, y: savedBounds.y } : {}),
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: false,
    backgroundColor: '#0f1115',
    icon: path.join(__dirname, 'assets', IS_LINUX ? 'icon.png' : 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true
    }
  });

  mainWindow.setMenu(null);

  allowedAppIndexUrl = require('url').pathToFileURL(path.join(__dirname, 'index.html')).href;
  const isSameAppIndexUrl = (candidateUrl) => {
    const cleanCand = String(candidateUrl || '').split('#')[0].split('?')[0];
    return IS_WIN
      ? cleanCand.toLowerCase() === allowedAppIndexUrl.toLowerCase()
      : cleanCand === allowedAppIndexUrl;
  };
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    if (!isSameAppIndexUrl(navUrl)) {
      event.preventDefault();
      appendLogFile('warn', `Blocked unexpected navigation to: ${navUrl}`);
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    appendLogFile('warn', `Blocked window.open request for: ${url}`);
    return { action: 'deny' };
  });

  let boundsSaveTimer = null;
  const scheduleBoundsSave = () => {
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized() || mainWindow.isMaximized()) return;
      try { saveJsonFile('window-bounds.json', mainWindow.getBounds()); } catch {}
    }, 500);
  };
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', (e) => {
    if (!isQuitting && getSettings().minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.loadFile('index.html');
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

/* ================= IPC HANDLERS (HARDENED SENDER CHECK — K7) ================= */
function isTrustedIpcSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || !event || event.sender !== mainWindow.webContents) {
    return false;
  }
  // V25: Verify senderFrame URL matches our local index.html when available (case-insensitive on Windows)
  if (allowedAppIndexUrl && event.senderFrame && event.senderFrame.url) {
    const frameBase = String(event.senderFrame.url).split('#')[0].split('?')[0];
    const matches = IS_WIN
      ? frameBase.toLowerCase() === allowedAppIndexUrl.toLowerCase()
      : frameBase === allowedAppIndexUrl;
    if (!matches) return false;
  }
  return true;
}

function onSecureIpc(channel, listener) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isTrustedIpcSender(event)) {
      appendLogFile('warn', `Rejected untrusted ipcMain.on('${channel}') call.`);
      return;
    }
    try {
      return listener(event, ...args);
    } catch (err) {
      appendLogFile('error', `IPC on('${channel}') threw: ${(err && err.message) || err}`);
    }
  });
}

function handleSecureIpc(channel, listener) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedIpcSender(event)) {
      appendLogFile('warn', `Rejected untrusted ipcMain.handle('${channel}') call.`);
      return { ok: false, error: 'Unauthorized IPC sender.' };
    }
    try {
      return await listener(event, ...args);
    } catch (err) {
      appendLogFile('error', `IPC handle('${channel}') threw: ${(err && err.message) || err}`);
      return { ok: false, error: (err && err.message) || 'Internal error while handling request.' };
    }
  });
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'github.com',
  'velt.hu',
  'auth.velt.hu',
  'dc.velt.hu',
  'spicetify.app',
  'www.spotify.com',
  'spotify.com'
]);

onSecureIpc('win-minimize', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize(); });
onSecureIpc('win-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
onSecureIpc('win-close', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); });

handleSecureIpc('app-meta', () => ({
  version: app.getVersion(),
  platform: process.platform,
  isLinux: IS_LINUX,
  distroName: DISTRO_NAME,
  links: APP_LINKS,
  apps: CURATED_APPS.map((a) => ({
    ...a,
    name: IS_LINUX && a.nameLinux ? a.nameLinux : a.name,
    displayId: IS_LINUX ? a.linuxPkg : a.id
  })),
  presets: SETUP_PRESETS
}));

handleSecureIpc('app-locales', () => {
  const readLoc = (name) => {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'locales', `${name}.json`), 'utf8')); }
    catch { return {}; }
  };
  return { en: readLoc('en'), hu: readLoc('hu') };
});
handleSecureIpc('app-is-admin', () => (IS_LINUX ? true : isAdmin()));
handleSecureIpc('app-relaunch-admin', () => relaunchAsAdmin(app));
handleSecureIpc('env-check', () => checkEnvironment());
handleSecureIpc('winget-check', () => checkPkgManagerStatus());
handleSecureIpc('winget-repair', async () => {
  if (IS_LINUX) {
    const ok = await confirmDangerousAction(
      'Confirm Pacman Full Sync & Mirror Ranking',
      'Refresh mirrors and perform a full system sync (pacman -Syu)?',
      'On Arch/CachyOS, running pacman -Sy alone causes unsafe partial upgrades. Velt will rank mirrors (if available) and run pacman -Syu.',
      'Sync & Update'
    );
    if (!ok) return { ok: false, canceled: true };
    return enqueueShellTask(
      'set -e; (if command -v cachyos-rate-mirrors >/dev/null 2>&1; then pkexec cachyos-rate-mirrors; fi) && pkexec pacman -Syu --noconfirm && echo "CachyOS / Arch mirrors & packages synchronized."',
      'winget_repair',
      'Sync Pacman & Mirrors'
    );
  }
  return enqueueShellTask(
    'Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe -ErrorAction SilentlyContinue; Write-Output "App Installer (winget) repair attempted. Opening Microsoft Store fallback if needed..."; Start-Process "ms-windows-store://pdp/?ProductId=9NBLGGH4NNS1"',
    'winget_repair',
    'Repair Winget'
  );
});

handleSecureIpc('settings-get', () => getSettings());
handleSecureIpc('settings-set', (_, patch) => {
  const vRes = validateSettingsPatch(patch);
  if (!vRes.ok) {
    appendLogFile('warn', `Rejected invalid settings-set payload: ${vRes.error}`);
    return { ok: false, error: vRes.error };
  }
  if (vRes.unknownKeys.length > 0) {
    appendLogFile('warn', `Ignored unknown settings keys: ${vRes.unknownKeys.join(', ')}`);
  }
  const p = vRes.patch;
  let autostartRes = null;
  if (Object.prototype.hasOwnProperty.call(p, 'openAtLogin')) {
    autostartRes = applyAutostartSetting(Boolean(p.openAtLogin));
    if (autostartRes && autostartRes.ok) {
      sendToUI('runner-output', {
        stream: 'ok',
        text: p.openAtLogin ? 'Autostart enabled (Velt will launch on system startup).' : 'Autostart disabled.'
      });
    } else if (autostartRes && autostartRes.error) {
      sendToUI('runner-output', { stream: 'stderr', text: autostartRes.error });
    }
  }
  const current = getSettings();
  const next = {
    minimizeToTray: Object.prototype.hasOwnProperty.call(p, 'minimizeToTray') ? p.minimizeToTray : current.minimizeToTray,
    notifications: Object.prototype.hasOwnProperty.call(p, 'notifications') ? p.notifications : current.notifications,
    openAtLogin: (autostartRes && autostartRes.ok) ? p.openAtLogin : current.openAtLogin
  };
  saveJsonFile('settings.json', next);
  return { ok: autostartRes ? autostartRes.ok : true, settings: next, error: autostartRes && !autostartRes.ok ? autostartRes.error : undefined };
});

// Actions & Queue
const DESTRUCTIVE_ACTION_CONFIRMATIONS = {
  sys_stop_pc: {
    title: 'Confirm PC Shutdown',
    message: 'Shut down this PC immediately?',
    detail: 'All unsaved work in open applications will be lost immediately.'
  },
  sys_reboot_uefi: {
    title: 'Confirm UEFI / BIOS Reboot',
    message: 'Restart this PC directly into UEFI / BIOS firmware setup?',
    detail: 'All open applications will close and the system will reboot.'
  },
  sys_empty_bin: {
    title: 'Confirm Empty Recycle Bin / Trash',
    message: 'Permanently delete all items in Recycle Bin / Trash?',
    detail: 'This operation cannot be undone.'
  },
  setup_upgrade_all: {
    title: 'Confirm Full System / Package Upgrade',
    message: IS_LINUX ? 'Run full system & AUR upgrade (pacman -Syu)?' : 'Upgrade all installed apps via winget upgrade --all?',
    detail: 'This will update installed packages automatically across your system.'
  },
  setup_disk_cleanup: {
    title: 'Confirm Cleanup',
    message: IS_LINUX ? 'Clean pacman cache and vacuum systemd journal (7 days)?' : 'Launch Windows Disk Cleanup?',
    detail: IS_LINUX ? 'Removes older cached pacman packages (keeps last 2) and trims logs older than 7 days.' : 'Opens Windows Disk Cleanup utility.'
  },
  bloat_bing: { title: 'Confirm Removal', message: IS_LINUX ? 'Remove all orphan packages (pacman -Rns)?' : 'Remove Bing News & Weather?', detail: IS_LINUX ? 'Removes packages no longer required as dependencies.' : 'Uninstalls Bing News & Weather for current user.' },
  bloat_clipchamp: { title: 'Confirm Removal', message: IS_LINUX ? 'Clear uninstalled pacman package cache?' : 'Remove Clipchamp?', detail: IS_LINUX ? 'Runs paccache -ruk0 / pacman -Sc.' : 'Uninstalls Microsoft Clipchamp for current user.' },
  bloat_solitaire: { title: 'Confirm Removal', message: IS_LINUX ? 'Trim systemd journal to 100 MB?' : 'Remove Microsoft Solitaire?', detail: IS_LINUX ? 'Runs journalctl --vacuum-size=100M.' : 'Uninstalls Microsoft Solitaire Collection.' },
  bloat_teams: { title: 'Confirm Removal', message: IS_LINUX ? 'Clear user thumbnail cache?' : 'Remove Microsoft Teams?', detail: IS_LINUX ? 'Deletes files in ~/.cache/thumbnails.' : 'Uninstalls Microsoft Teams.' },
  bloat_feedback: { title: 'Confirm Removal', message: IS_LINUX ? 'Delete all systemd coredumps?' : 'Remove Feedback Hub & Tips?', detail: IS_LINUX ? 'Deletes files in /var/lib/systemd/coredump.' : 'Uninstalls Feedback Hub & Get Started.' },
  bloat_cortana: { title: 'Confirm Removal', message: IS_LINUX ? 'Uninstall unused Flatpak runtimes?' : 'Remove Cortana & Copilot?', detail: IS_LINUX ? 'Runs flatpak uninstall --unused -y.' : 'Uninstalls Cortana & Copilot.' },
  remove_bitdefender: {
    title: 'Confirm Complete Bitdefender Removal',
    message: IS_LINUX ? 'Bitdefender removal is available on Windows only.' : 'Completely remove Bitdefender from this PC?',
    detail: IS_LINUX ? 'Run this action in Velt on Windows.' : 'Velt creates a restore point, runs the official Bitdefender uninstaller first, then cleans Bitdefender services, tasks, drivers, firewall rules, registry keys and folders. Tamper protection or an uninstall password is not bypassed. Administrator rights and a Windows restart are required.'
  }
};

handleSecureIpc('run-action', async (_, actionId) => {
  if (typeof actionId !== 'string' || !Object.prototype.hasOwnProperty.call(ACTIONS, actionId)) {
    return { ok: false, error: 'Unknown action.' };
  }
  const action = ACTIONS[actionId];
  const isDestructive = Object.prototype.hasOwnProperty.call(DESTRUCTIVE_ACTION_CONFIRMATIONS, actionId);
  if (isDestructive && activeChild) {
    return { ok: false, error: 'Wait for the current task to finish before confirming a destructive action.' };
  }
  if (isDestructive) {
    const info = DESTRUCTIVE_ACTION_CONFIRMATIONS[actionId];
    const ok = await confirmDangerousAction(info.title, info.message, info.detail, 'Proceed');
    if (!ok) return { ok: false, canceled: true };
  }
  if (action.managedLinuxUpgrade) {
    const upg = await prepareLinuxUpgradeWithAurConfirm('Update All');
    if (!upg.ok) return upg;
    return enqueueShellTask(upg.command, actionId, 'Upgrade System Packages', null, null, DEFAULT_INACTIVITY_TIMEOUT_MS, { destructive: true, dedupeKey: actionId });
  }
  if (action.managedDownload) {
    return runManagedDownloadAction(action.managedDownload, actionId);
  }
  return enqueueShellTask(action.command, actionId, actionId, action.autoAnswer, null, DEFAULT_INACTIVITY_TIMEOUT_MS, {
    destructive: isDestructive,
    dedupeKey: isDestructive ? actionId : null
  });
});
handleSecureIpc('cancel-action', () => cancelActiveAction());
handleSecureIpc('queue-get', () => ({ running: Boolean(activeChild), items: taskQueue.map((j) => ({ id: j.id, label: j.label, actionId: j.actionId })) }));
handleSecureIpc('queue-clear', () => {
  const removed = taskQueue.splice(0, taskQueue.length);
  for (const j of removed) {
    if (typeof j.onDone === 'function') { try { j.onDone(false); } catch {} }
  }
  emitQueueState();
  return { ok: true };
});
handleSecureIpc('queue-remove', (_, jobId) => {
  const next = [];
  for (const j of taskQueue) {
    if (j.id === jobId) {
      if (typeof j.onDone === 'function') { try { j.onDone(false); } catch {} }
    } else {
      next.push(j);
    }
  }
  taskQueue = next;
  emitQueueState();
  return { ok: true };
});

// Reversible Tweaks
handleSecureIpc('tweak-list-backups', () => loadJsonFile('tweak-backups.json', {}));
handleSecureIpc('tweak-apply', (_, tweakId) => applyReversibleTweak(tweakId));
handleSecureIpc('tweak-restore', (_, tweakId) => restoreReversibleTweak(tweakId));

// Packages
function buildWingetBatchPsCmd(ids, verb = 'install') {
  const lines = ['$failed = @()'];
  for (const id of ids) {
    lines.push(
      `Write-Output "=== ${verb === 'upgrade' ? 'Upgrading' : 'Installing'} ${id} ==="`,
      `winget ${verb} --id ${id} -e --accept-package-agreements --accept-source-agreements`,
      `if ($LASTEXITCODE -ne 0) { $failed += "${id} (exit $LASTEXITCODE)" }`
    );
  }
  lines.push('if ($failed.Count -gt 0) { [Console]::Error.WriteLine("Partial failure — failed packages: " + ($failed -join ", ")); exit 1 }');
  return lines.join('; ');
}

handleSecureIpc('winget-app', async (_, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid request payload.' };
  const { mode, id } = payload;
  if (mode !== 'install' && mode !== 'uninstall') {
    return { ok: false, error: 'Invalid mode (must be "install" or "uninstall").' };
  }
  if (IS_LINUX) {
    const pkg = resolveLinuxPkg(id);
    if (!pkg) return { ok: false, error: 'Invalid Arch/CachyOS package name.' };
    if (mode === 'uninstall') {
      const ok = await confirmDangerousAction('Confirm Package Uninstall', `Uninstall "${pkg}" (pacman -Rns)?`, `Package: ${pkg}`, 'Uninstall');
      if (!ok) return { ok: false, canceled: true };
      return enqueueShellTask(`pkexec pacman -Rns --noconfirm ${shQuote(pkg)}`, `pkg_uninstall_${pkg}`, `uninstall: ${pkg}`);
    }
    return confirmAndEnqueueArchInstall([pkg], `pkg_install_${pkg}`, `install: ${pkg}`, 'Package Library');
  }
  if (!isValidWingetId(id)) return { ok: false, error: 'Invalid package ID.' };
  if (mode === 'uninstall') {
    const ok = await confirmDangerousAction('Confirm App Uninstall', `Uninstall "${id}" via winget?`, `Package ID: ${id}`, 'Uninstall');
    if (!ok) return { ok: false, canceled: true };
    return enqueueShellTask(`winget uninstall --id ${id} -e`, `winget_uninstall_${id}`, `uninstall: ${id}`);
  }
  return enqueueShellTask(`winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`, `winget_install_${id}`, `install: ${id}`);
});

handleSecureIpc('winget-batch', async (_, ids) => {
  if (IS_LINUX) {
    const pkgs = (Array.isArray(ids) ? ids : []).map(resolveLinuxPkg).filter(Boolean);
    if (!pkgs.length) return { ok: false, error: 'No valid packages selected.' };
    return confirmAndEnqueueArchInstall(pkgs, `pkg_batch_${pkgs.length}`, `Batch install (${pkgs.length} packages)`, 'Batch Install');
  }
  const valid = (Array.isArray(ids) ? ids : []).filter(isValidWingetId);
  if (!valid.length) return { ok: false, error: 'No valid apps selected.' };
  return enqueueShellTask(buildWingetBatchPsCmd(valid, 'install'), `winget_batch_${valid.length}`, `Batch install (${valid.length} apps)`);
});

handleSecureIpc('winget-search', (_, query) => searchPackagesCatalog(query));
handleSecureIpc('winget-upgrades-list', () => listPackageUpgrades());

handleSecureIpc('winget-upgrade-batch', async (_, ids) => {
  if (IS_LINUX) {
    const pkgs = (Array.isArray(ids) ? ids : []).map(resolveLinuxPkg).filter(Boolean);
    if (!pkgs.length) return { ok: false, error: 'No packages selected.' };
    return confirmAndEnqueueArchInstall(pkgs, `pkg_upgrade_${pkgs.length}`, `Upgrade (${pkgs.length} packages)`, 'Upgrade Selected');
  }
  const valid = (Array.isArray(ids) ? ids : []).filter(isValidWingetId);
  if (!valid.length) return { ok: false, error: 'No packages selected.' };
  return enqueueShellTask(buildWingetBatchPsCmd(valid, 'upgrade'), `winget_upgrade_${valid.length}`, `Upgrade (${valid.length} apps)`);
});

handleSecureIpc('winget-ignored-get', () => loadJsonFile('ignored-updates.json', []));
handleSecureIpc('winget-ignored-toggle', (_, id) => {
  if (!isValidWingetId(id) && !isValidArchPkgName(id)) return { ok: false };
  const list = new Set(loadJsonFile('ignored-updates.json', []));
  if (list.has(id)) list.delete(id);
  else list.add(id);
  const arr = Array.from(list);
  saveJsonFile('ignored-updates.json', arr);
  return { ok: true, ignored: arr };
});

handleSecureIpc('winget-export', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: IS_LINUX ? 'Export CachyOS/Arch Package List' : 'Export Winget Package List',
    defaultPath: IS_LINUX ? 'velt-cachyos-packages.json' : 'velt-packages.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  if (IS_LINUX) {
    const q = await runShellQuick('pacman -Qqe', 10000);
    const packages = (q.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(isValidArchPkgName);
    fs.writeFileSync(res.filePath, JSON.stringify({ format: 'velt-arch-packages', distro: DISTRO_NAME, exportedAt: new Date().toISOString(), packages }, null, 2), 'utf8');
    sendToUI('runner-output', { stream: 'ok', text: `Exported ${packages.length} packages to ${res.filePath}` });
    return { ok: true, path: res.filePath };
  }
  const safePath = res.filePath.replace(/'/g, "''");
  return enqueueShellTask(`winget export -o '${safePath}' --accept-source-agreements`, 'winget_export', 'Export packages JSON');
});

handleSecureIpc('winget-import', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: IS_LINUX ? 'Import CachyOS/Arch Package List' : 'Import Winget Package List',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };

  let rawText;
  try {
    const st = fs.statSync(res.filePaths[0]);
    if (!st.isFile() || st.size > 512 * 1024) {
      return { ok: false, error: 'Import file exceeds 512 KB size limit or is invalid.' };
    }
    rawText = fs.readFileSync(res.filePaths[0], 'utf8');
  } catch (err) {
    return { ok: false, error: err.message || 'Could not read import file.' };
  }

  const parsed = parseAndValidateImportJson(rawText, process.platform, {
    isValidWingetId,
    isValidArchPkgName,
    resolveLinuxPkg
  });
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const detailLines = [
    `File: ${path.basename(res.filePaths[0])}`,
    `Sources: ${parsed.sources.join(', ') || 'default'}`,
    ...(parsed.unknownSources.length ? [`WARNING — Non-official source(s) in file (will be ignored, using official repo only): ${parsed.unknownSources.join(', ')}`] : []),
    '',
    `Packages to install (${parsed.packages.length}):`,
    ...parsed.packages.slice(0, 40).map((p) => `  - ${p}`),
    ...(parsed.packages.length > 40 ? [`  ... and ${parsed.packages.length - 40} more`] : [])
  ];

  const ok = await confirmDangerousAction(
    'Confirm Package List Import',
    `Install ${parsed.packages.length} package(s) from "${path.basename(res.filePaths[0])}"?`,
    detailLines.join('\n'),
    'Install Packages'
  );
  if (!ok) return { ok: false, canceled: true };

  if (IS_LINUX) {
    return confirmAndEnqueueArchInstall(parsed.packages, 'pkg_import', `Import ${parsed.packages.length} packages`, 'Imported JSON Package List');
  }
  return enqueueShellTask(buildWingetBatchPsCmd(parsed.packages, 'install'), 'winget_import', `Import ${parsed.packages.length} apps`);
});

handleSecureIpc('winget-configure-apply', async (_, profileId) => {
  if (IS_LINUX) {
    if (typeof profileId !== 'string' || !Object.prototype.hasOwnProperty.call(LINUX_PROFILES, profileId)) {
      return { ok: false, error: 'Unknown profile.' };
    }
    const prof = LINUX_PROFILES[profileId];
    return confirmAndEnqueueArchInstall(prof.pkgs, `configure_${profileId}`, `Apply CachyOS profile: ${profileId}`, `Machine Profile (${profileId})`, prof.postCmd);
  }
  if (typeof profileId !== 'string' || !Object.prototype.hasOwnProperty.call(WINGET_CONFIGURE_PROFILES, profileId)) return { ok: false, error: 'Unknown profile.' };
  const yamlContent = WINGET_CONFIGURE_PROFILES[profileId];
  const filePath = path.join(os.tmpdir(), `velt-profile-${profileId}.dsc.yaml`);
  fs.writeFileSync(filePath, yamlContent, 'utf8');
  return enqueueShellTask(`winget configure -f '${filePath.replace(/'/g, "''")}' --accept-configuration-agreements`, `configure_${profileId}`, `Apply profile: ${profileId}`);
});

handleSecureIpc('winget-configure-export', async (_, profileId) => {
  if (IS_LINUX) {
    const prof = LINUX_PROFILES[profileId];
    if (!prof) return { ok: false, error: 'Unknown profile.' };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export CachyOS Profile Script',
      defaultPath: `velt-cachyos-${profileId}.sh`,
      filters: [{ name: 'Shell Script', extensions: ['sh'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    const { repoPkgs, aurPkgs } = await classifyArchPackages(prof.pkgs);
    const sh = `#!/usr/bin/env bash\nset -e\n# Velt CachyOS Profile: ${sanitizeSingleLine(profileId, 40)}\n# Review any AUR packages before running.\n${buildArchInstallCmd(repoPkgs, aurPkgs, { interactiveAurPrompt: true })}\n${prof.postCmd}\n`;
    fs.writeFileSync(res.filePath, sh, 'utf8');
    try { fs.chmodSync(res.filePath, 0o755); } catch {}
    return { ok: true, path: res.filePath };
  }
  if (typeof profileId !== 'string' || !Object.prototype.hasOwnProperty.call(WINGET_CONFIGURE_PROFILES, profileId)) return { ok: false, error: 'Unknown profile.' };
  const yamlContent = WINGET_CONFIGURE_PROFILES[profileId];
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Winget Configure YAML',
    defaultPath: `velt-${profileId}.dsc.yaml`,
    filters: [{ name: 'YAML', extensions: ['yaml', 'yml'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, yamlContent, 'utf8');
  return { ok: true, path: res.filePath };
});

// Alternative Package Sources (Windows: Scoop/Choco | CachyOS/Linux: Flatpak/AUR)
handleSecureIpc('alt-pkg-check', () => checkAltPkgManagers());
handleSecureIpc('alt-pkg-install-mgr', async (_, mgr) => {
  if (IS_LINUX) {
    if (mgr === 'scoop') {
      return enqueueShellTask(
        'pkexec pacman -S --needed --noconfirm flatpak && flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo && echo "Flatpak + Flathub ready!"',
        'install_flatpak',
        'Install Flatpak + Flathub'
      );
    }
    if (mgr === 'choco') {
      const repoCheck = await runShellQuick('pacman -Si paru >/dev/null 2>&1 && echo YES || echo NO', 6000);
      if (repoCheck.stdout.trim() === 'YES') {
        return enqueueShellTask('pkexec pacman -S --needed --noconfirm paru', 'install_paru', 'Install paru (official repo)');
      }
      const confirm = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Confirm AUR Build (paru-bin)',
        message: 'Build and install paru-bin from the Arch User Repository (AUR)?',
        detail: 'paru is not in your enabled pacman repos. Velt will clone https://aur.archlinux.org/paru-bin.git into a private temp directory and execute makepkg -si with your user privileges (unverified PKGBUILD).',
        buttons: ['Cancel', 'Approve AUR Build'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      });
      if (confirm.response !== 1) return { ok: false, canceled: true };
      return enqueueShellTask(
        'pkexec pacman -S --needed --noconfirm base-devel git && tmpd=$(mktemp -d) && trap "rm -rf \"$tmpd\"" EXIT && git clone https://aur.archlinux.org/paru-bin.git "$tmpd/paru-bin" && (cd "$tmpd/paru-bin" && makepkg -si --noconfirm)',
        'install_paru',
        'Install paru (AUR build)'
      );
    }
    return { ok: false, error: 'Unsupported package manager.' };
  }
  if (mgr === 'scoop') {
    return runManagedDownloadAction('scoop_win', 'install_scoop');
  }
  if (mgr === 'choco') {
    return runManagedDownloadAction('choco_win', 'install_choco');
  }
  return { ok: false, error: 'Unsupported package manager.' };
});

handleSecureIpc('alt-pkg-run', async (_, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid request payload.' };
  const { mgr, mode, pkgName } = payload;
  if (mode !== 'install' && mode !== 'uninstall') {
    return { ok: false, error: 'Invalid mode (must be "install" or "uninstall").' };
  }
  const clean = String(pkgName || '').trim();
  if (!/^[A-Za-z0-9._/@+-]{1,100}$/.test(clean) || clean.startsWith('-')) return { ok: false, error: 'Invalid package name.' };

  if (mode === 'uninstall') {
    const ok = await confirmDangerousAction('Confirm Package Uninstall', `Uninstall "${clean}" via ${mgr}?`, `Package: ${clean}`, 'Uninstall');
    if (!ok) return { ok: false, canceled: true };
  }

  if (IS_LINUX) {
    if (mgr === 'scoop') {
      const cmd = mode === 'uninstall'
        ? `flatpak uninstall -y ${shQuote(clean)}`
        : `flatpak install -y flathub ${shQuote(clean)}`;
      return enqueueShellTask(cmd, `flatpak_${mode}_${clean}`, `flatpak ${mode} ${clean}`);
    }
    if (mgr === 'choco') {
      if (mode === 'uninstall') {
        return enqueueShellTask(`pkexec pacman -Rns --noconfirm ${shQuote(clean)}`, `aur_uninstall_${clean}`, `AUR uninstall ${clean}`);
      }
      return confirmAndEnqueueArchInstall([clean], `aur_install_${clean}`, `AUR install ${clean}`, 'Manual AUR Source');
    }
    return { ok: false, error: 'Unsupported package manager.' };
  }

  if (mgr === 'scoop') {
    const cmd = mode === 'uninstall' ? `scoop uninstall ${clean}` : `scoop install ${clean}`;
    return enqueueShellTask(cmd, `scoop_${mode}_${clean}`, `scoop ${mode} ${clean}`);
  }
  if (mgr === 'choco') {
    const cmd = mode === 'uninstall' ? `choco uninstall ${clean} -y` : `choco install ${clean} -y`;
    return enqueueShellTask(cmd, `choco_${mode}_${clean}`, `choco ${mode} ${clean}`);
  }
  return { ok: false, error: 'Unsupported package manager.' };
});

// Games
handleSecureIpc('games-scan', () => scanAllGames());
handleSecureIpc('games-pick-exe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Game Executable',
    properties: ['openFile'],
    filters: IS_LINUX
      ? [{ name: 'Linux Executables', extensions: ['AppImage', 'x86_64', 'sh'] }, { name: 'All Files', extensions: ['*'] }]
      : [{ name: 'Executables (.exe, .lnk)', extensions: ['exe', 'lnk'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const exePath = res.filePaths[0];
  return { ok: true, exePath, suggestedName: path.basename(exePath, path.extname(exePath)) };
});
handleSecureIpc('games-pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { title: 'Select Mod Folder', properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  return { ok: true, folderPath: res.filePaths[0] };
});
handleSecureIpc('games-add-custom', async (_, payload) => {
  const vRes = validateCustomGamePayload(payload, process.platform, fs, path);
  if (!vRes.ok) return { ok: false, error: vRes.error };
  if (isSensitiveSystemBinary(vRes.game.exePath)) {
    return { ok: false, error: 'Blocked: system shells and script interpreters (cmd.exe, powershell.exe, bash, etc.) cannot be added as custom games.' };
  }
  const ok = await confirmDangerousAction(
    'Confirm Add Custom Game',
    `Add "${vRes.game.name}" to your Velt Games Library?`,
    `Executable:\n${vRes.game.exePath}\n\nLaunch Arguments:\n${vRes.game.args || '(none)'}`,
    'Add Game'
  );
  if (!ok) return { ok: false, canceled: true };
  const list = loadCustomGames();
  const entry = {
    id: `custom_${crypto.randomUUID()}`,
    ...vRes.game,
    addedAt: new Date().toISOString()
  };
  list.push(entry);
  saveCustomGames(list);
  return { ok: true, game: entry };
});
handleSecureIpc('games-update-custom', async (_, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid payload.' };
  const id = String(payload.id || '').trim();
  if (!id || id.length > 100) return { ok: false, error: 'Missing or invalid game ID.' };
  const vRes = validateCustomGamePayload(payload, process.platform, fs, path);
  if (!vRes.ok) return { ok: false, error: vRes.error };
  if (isSensitiveSystemBinary(vRes.game.exePath)) {
    return { ok: false, error: 'Blocked: system shells and script interpreters cannot be set as custom games.' };
  }
  const list = loadCustomGames();
  const idx = list.findIndex((g) => g.id === id);
  if (idx === -1) return { ok: false, error: 'Game not found.' };
  const ok = await confirmDangerousAction(
    'Confirm Update Custom Game',
    `Save changes to "${vRes.game.name}"?`,
    `Executable:\n${vRes.game.exePath}\n\nLaunch Arguments:\n${vRes.game.args || '(none)'}`,
    'Save Changes'
  );
  if (!ok) return { ok: false, canceled: true };
  list[idx] = { ...list[idx], ...vRes.game };
  saveCustomGames(list);
  return { ok: true, game: list[idx] };
});
handleSecureIpc('games-remove-custom', async (_, id) => {
  if (typeof id !== 'string' || !id.trim() || id.length > 100) return { ok: false, error: 'Invalid game ID.' };
  const list = loadCustomGames();
  const target = list.find((g) => g.id === id);
  if (!target) return { ok: false, error: 'Custom game not found.' };
  const ok = await confirmDangerousAction('Confirm Remove Custom Game', `Remove "${target.name}" from Velt?`, 'This only removes the shortcut from Velt and does not delete game files.', 'Remove');
  if (!ok) return { ok: false, canceled: true };
  saveCustomGames(list.filter((g) => g.id !== id));
  cachedGamesMap.delete(id);
  refreshTrayMenu();
  return { ok: true };
});
handleSecureIpc('games-update-meta', async (_, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid request payload.' };
  const { id, meta } = payload;
  if (typeof id !== 'string' || !id.trim() || id.length > 160) return { ok: false, error: 'Invalid game ID.' };
  const vRes = sanitizeGameMetaPatch(meta);
  if (!vRes.ok) return { ok: false, error: vRes.error };
  if (vRes.rejectedKeys.length > 0) {
    appendLogFile('warn', `Blocked disallowed games-update-meta fields: ${vRes.rejectedKeys.join(', ')}`);
  }
  const map = loadGamesMeta();
  const prevPre = (map[id] && map[id].preLaunch) || { ultimatePower: false, closeBrowsers: false };
  if (vRes.patch.preLaunch && (
    (vRes.patch.preLaunch.closeBrowsers && !prevPre.closeBrowsers) ||
    (vRes.patch.preLaunch.ultimatePower && !prevPre.ultimatePower)
  )) {
    const okPre = await confirmDangerousAction(
      'Confirm Pre-Launch Automation',
      'Enable automatic pre-launch actions for this game?',
      [
        vRes.patch.preLaunch.ultimatePower ? '- Switch system power plan to Performance mode' : '',
        vRes.patch.preLaunch.closeBrowsers ? '- Prompt to force-close running web browsers on launch' : ''
      ].filter(Boolean).join('\n'),
      'Enable'
    );
    if (!okPre) return { ok: false, canceled: true };
  }
  map[id] = { ...(map[id] || {}), ...vRes.patch };
  saveGamesMeta(map);
  if (cachedGamesMap.has(id)) {
    cachedGamesMap.set(id, { ...cachedGamesMap.get(id), ...vRes.patch });
  }
  refreshTrayMenu();
  return { ok: true, meta: map[id] };
});
handleSecureIpc('games-set-mod-folder', async (_, gameId) => {
  if (typeof gameId !== 'string' || !gameId.trim()) return { ok: false, error: 'Invalid game ID.' };
  const res = await dialog.showOpenDialog(mainWindow, { title: 'Select Mod Folder', properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const folderPath = res.filePaths[0];
  try {
    if (!fs.statSync(folderPath).isDirectory()) return { ok: false, error: 'Selected path is not a directory.' };
  } catch {
    return { ok: false, error: 'Selected folder does not exist.' };
  }
  const map = loadGamesMeta();
  map[gameId] = { ...(map[gameId] || {}), modDir: folderPath };
  saveGamesMeta(map);
  if (cachedGamesMap.has(gameId)) {
    cachedGamesMap.set(gameId, { ...cachedGamesMap.get(gameId), modDir: folderPath });
  }
  return { ok: true, folderPath };
});
handleSecureIpc('games-clear-mod-folder', (_, gameId) => {
  if (typeof gameId !== 'string' || !gameId.trim()) return { ok: false, error: 'Invalid game ID.' };
  const map = loadGamesMeta();
  if (map[gameId]) {
    map[gameId].modDir = '';
    saveGamesMeta(map);
  }
  if (cachedGamesMap.has(gameId)) {
    cachedGamesMap.set(gameId, { ...cachedGamesMap.get(gameId), modDir: '' });
  }
  return { ok: true };
});
handleSecureIpc('games-launch', (_, gameId) => launchGameById(gameId));
handleSecureIpc('games-open-folder', (_, gameId) => {
  const game = resolveKnownGameById(gameId);
  if (!game || !game.installDir) return { ok: false, error: 'Unknown game ID or install folder unavailable.' };
  return openDirectorySafely(game.installDir);
});
handleSecureIpc('games-open-mod-folder', (_, gameId) => {
  const game = resolveKnownGameById(gameId);
  if (!game || !game.modDir) return { ok: false, error: 'No mod folder assigned for this game.' };
  return openDirectorySafely(game.modDir);
});

// System, Disk, Scheduled Cleanup
handleSecureIpc('temp-scan', async () => {
  const dirs = getTempDirs();
  let bytes = 0; let files = 0;
  for (const d of dirs) { const r = await scanDirStats(d, 0); bytes += r.bytes; files += r.files; }
  return { ok: true, bytes, files, dirs };
});
async function openDirectorySafely(dirPath) {
  try {
    if (typeof dirPath !== 'string' || !dirPath.trim()) return { ok: false, error: 'Invalid folder path.' };
    const st = fs.statSync(dirPath);
    if (!st.isDirectory()) return { ok: false, error: 'Blocked: target path is not a directory.' };
    const openErr = await shell.openPath(dirPath);
    if (openErr) return { ok: false, error: openErr };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Folder not found.' };
  }
}

handleSecureIpc('temp-clean', async () => {
  const dirs = getTempDirs();
  let bytes = 0; let files = 0;
  for (const d of dirs) { const r = await scanDirStats(d, 0); bytes += r.bytes; files += r.files; }
  const ok = await confirmDangerousAction(
    IS_LINUX ? 'Confirm User Cache Cleanup' : 'Confirm Temp Folder Cleanup',
    `Delete ${files} file(s) (${formatSizeLabel(bytes)})?`,
    `Directories:\n${dirs.map((d) => `  - ${d}`).join('\n')}\n\nSymlinks and junctions are skipped automatically.`,
    'Clean Now'
  );
  if (!ok) return { ok: false, canceled: true };
  return cleanFolderList(dirs, IS_LINUX ? 'User Cache' : 'Temp');
});
handleSecureIpc('open-temp-folder', () => openDirectorySafely(IS_LINUX ? path.join(os.homedir(), '.cache') : os.tmpdir()));
handleSecureIpc('prefetch-scan', async () => {
  const dir = getSecondaryCacheDir();
  if (!fs.existsSync(dir)) return { ok: true, bytes: 0, files: 0, accessDenied: false, dir };
  const r = await scanDirStats(dir, 0);
  return { ok: true, bytes: r.bytes, files: r.files, accessDenied: r.accessDenied, dir };
});
handleSecureIpc('prefetch-clean', async () => {
  const dir = getSecondaryCacheDir();
  const r = fs.existsSync(dir) ? await scanDirStats(dir, 0) : { bytes: 0, files: 0 };
  const ok = await confirmDangerousAction(
    IS_LINUX ? 'Confirm Pacman Cache Cleanup' : 'Confirm Prefetch Cleanup',
    IS_LINUX ? `Clean Pacman cache (${formatSizeLabel(r.bytes)})?` : `Delete ${r.files} Prefetch file(s) (${formatSizeLabel(r.bytes)})?`,
    `Directory: ${dir}\n${IS_LINUX ? 'Keeps the 2 most recent package versions via paccache -rk2.' : 'Symlinks and junctions are skipped automatically.'}`,
    'Clean Now'
  );
  if (!ok) return { ok: false, canceled: true };
  if (IS_LINUX) {
    return enqueueShellTask(
      'pkexec bash -c "if command -v paccache >/dev/null 2>&1; then paccache -rk2; else pacman -Sc --noconfirm; fi" && echo "Pacman cache cleaned (kept last 2 versions)."',
      'clean_pacman_cache',
      'Clean Pacman Cache'
    );
  }
  return cleanFolderList([dir], 'Prefetch');
});
handleSecureIpc('open-prefetch-folder', () => openDirectorySafely(getSecondaryCacheDir()));
handleSecureIpc('disk-analyze', () => analyzeDiskUsage());

function getSavedSchedConfig() {
  const fallback = { value: 7, unit: 'days', totalHours: 168, includeRecycleBin: false };
  const raw = loadJsonFile('sched-cleanup.json', null);
  const v = validateCleanupSchedule(raw);
  return v.ok ? v.schedule : fallback;
}

handleSecureIpc('sched-status', async () => {
  const config = getSavedSchedConfig();
  if (IS_LINUX) {
    const r = await runShellQuick('systemctl --user is-enabled velt-weekly-clean.timer', 4000);
    return { ok: true, enabled: r.ok && r.stdout.includes('enabled'), config };
  }
  const r = await runShellQuick('schtasks /Query /TN "VeltWeeklyTempClean"', 4000);
  return { ok: true, enabled: r.ok, config };
});

handleSecureIpc('sched-enable', async (_, rawConfig) => {
  const candidate = rawConfig && typeof rawConfig === 'object' ? rawConfig : getSavedSchedConfig();
  const vRes = validateCleanupSchedule(candidate);
  if (!vRes.ok) {
    return { ok: false, error: vRes.error };
  }
  const sched = vRes.schedule;
  // Hard invariant: never allow scheduled cleanup below 4 hours
  if (sched.totalHours < MIN_CLEANUP_INTERVAL_HOURS) {
    return { ok: false, error: `Minimum cleanup interval is ${MIN_CLEANUP_INTERVAL_HOURS} hours.` };
  }

  const intervalDesc = sched.unit === 'hours'
    ? `every ${sched.value} hour(s)`
    : (sched.value === 1 ? 'every day' : `every ${sched.value} days`);
  // Safe file-age cutoff: at least 4h, capped at 7 days (168h) so active/in-use temp files are never touched
  const cutoffHours = Math.max(MIN_CLEANUP_INTERVAL_HOURS, Math.min(sched.totalHours, 168));
  const cutoffMinutes = cutoffHours * 60;

  if (IS_LINUX) {
    const thumbCmd = `/usr/bin/find %h/.cache/thumbnails -mindepth 1 -maxdepth 2 -type f -mmin +${cutoffMinutes} ! -type l -delete`;
    const trashCmd = `/usr/bin/find %h/.local/share/Trash/files %h/.local/share/Trash/info -mindepth 1 -maxdepth 1 ! -type l -mmin +${cutoffMinutes} -exec rm -rf -- {} +`;
    const execLine = sched.includeRecycleBin
      ? `/bin/sh -c '${thumbCmd.replace(/%h/g, '"$HOME"')} ; ${trashCmd.replace(/%h/g, '"$HOME"')}'`
      : thumbCmd;

    const ok = await confirmDangerousAction(
      'Confirm Scheduled Cleanup Timer',
      `Enable systemd user cleanup timer (${intervalDesc})?`,
      [
        `Interval: ${intervalDesc} (minimum allowed: ${MIN_CLEANUP_INTERVAL_HOURS} hours)`,
        `File age cutoff: older than ${cutoffHours} hour(s)`,
        `Targets: ~/.cache/thumbnails${sched.includeRecycleBin ? ' + User Trash' : ''} (symlinks excluded)`,
        '',
        'Exact command:',
        execLine
      ].join('\n'),
      'Enable Timer'
    );
    if (!ok) return { ok: false, canceled: true };

    const unitDir = path.join(os.homedir(), '.config', 'systemd', 'user');
    fs.mkdirSync(unitDir, { recursive: true });
    fs.writeFileSync(
      path.join(unitDir, 'velt-weekly-clean.service'),
      `[Unit]\nDescription=Velt Scheduled Cache Cleanup (${intervalDesc}, >${cutoffHours}h, no symlinks)\n\n[Service]\nType=oneshot\nExecStart=${execLine}\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(unitDir, 'velt-weekly-clean.timer'),
      `[Unit]\nDescription=Run Velt Cache Cleanup (${intervalDesc})\n\n[Timer]\nOnBootSec=15min\nOnUnitActiveSec=${sched.totalHours}h\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`,
      'utf8'
    );
    saveJsonFile('sched-cleanup.json', sched);
    return enqueueShellTask(
      'systemctl --user daemon-reload && systemctl --user enable --now velt-weekly-clean.timer && echo "Systemd scheduled cleanup timer enabled."',
      'sched_enable',
      `Enable cleanup timer (${intervalDesc})`
    );
  }

  const scriptPath = path.join(app.getPath('userData'), 'weekly-temp-clean.ps1');
  const psAbs = getWindowsPowerShellExe();
  // V21: Per-file age check (never recursively deletes a directory containing fresh files!) + ReparsePoint exclusion
  const safeScriptLines = [
    '$root = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd("\\") + "\\"',
    `$cutoff = (Get-Date).AddHours(-${cutoffHours})`,
    'function Clean-SafeDir([string]$dir, [int]$depth) {',
    '  if ($depth -gt 10) { return }',
    '  Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue | ForEach-Object {',
    '    if (($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { return }',
    '    $full = [System.IO.Path]::GetFullPath($_.FullName)',
    '    if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) { return }',
    '    if ($_.PSIsContainer) {',
    '      Clean-SafeDir $full ($depth + 1)',
    '      $rem = Get-ChildItem -LiteralPath $full -Force -ErrorAction SilentlyContinue | Select-Object -First 1',
    '      if (-not $rem -and $_.LastWriteTime -lt $cutoff) { Remove-Item -LiteralPath $full -Force -ErrorAction SilentlyContinue }',
    '    } elseif ($_.LastWriteTime -lt $cutoff) {',
    '      Remove-Item -LiteralPath $full -Force -ErrorAction SilentlyContinue',
    '    }',
    '  }',
    '}',
    'Clean-SafeDir $root 0'
  ];
  if (sched.includeRecycleBin) {
    safeScriptLines.push('Clear-RecycleBin -Force -ErrorAction SilentlyContinue');
  }
  const safeScript = safeScriptLines.join('\r\n') + '\r\n';

  const taskCmd = `"${psAbs}" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${scriptPath}"`;
  const schtasksArgs = sched.unit === 'hours'
    ? ['/Create', '/F', '/SC', 'HOURLY', '/MO', String(sched.value), '/TN', 'VeltWeeklyTempClean', '/TR', taskCmd]
    : ['/Create', '/F', '/SC', 'DAILY', '/MO', String(sched.value), '/ST', '12:00', '/TN', 'VeltWeeklyTempClean', '/TR', taskCmd];

  const ok = await confirmDangerousAction(
    'Confirm Scheduled Cleanup Task',
    `Create / update Windows Scheduled Task "VeltWeeklyTempClean" (${intervalDesc})?`,
    [
      `Interval: ${intervalDesc} (minimum allowed: ${MIN_CLEANUP_INTERVAL_HOURS} hours)`,
      `File age cutoff: older than ${cutoffHours} hour(s)`,
      `Scope: Strictly inside %TEMP%${sched.includeRecycleBin ? ' + Recycle Bin' : ''}. Symlinks and junctions (ReparsePoints) are never followed or deleted.`,
      '',
      `Script path:\n${scriptPath}`,
      '',
      `Scheduled command:\n${taskCmd}`
    ].join('\n'),
    'Enable Scheduled Task'
  );
  if (!ok) return { ok: false, canceled: true };

  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.writeFileSync(scriptPath, safeScript, 'utf8');
  saveJsonFile('sched-cleanup.json', sched);
  return enqueueArgvTask(
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe'),
    schtasksArgs,
    'sched_enable',
    `Enable Temp cleanup (${intervalDesc})`
  );
});

handleSecureIpc('sched-disable', () => {
  if (IS_LINUX) {
    return enqueueShellTask(
      'systemctl --user disable --now velt-weekly-clean.timer 2>/dev/null || true; rm -f "$HOME/.config/systemd/user/velt-weekly-clean.timer" "$HOME/.config/systemd/user/velt-weekly-clean.service"; systemctl --user daemon-reload; echo "Systemd weekly cleanup timer disabled."',
      'sched_disable',
      'Disable weekly cleanup timer'
    );
  }
  return enqueueShellTask(
    'schtasks /Delete /F /TN "VeltWeeklyTempClean"',
    'sched_disable',
    'Disable weekly Temp cleanup'
  );
});

// Network & Hardware
handleSecureIpc('net-dns-set', (_, preset) => {
  if (IS_LINUX) {
    const nmBase = 'CON=$(nmcli -t -f NAME,DEVICE con show --active | head -n 1 | cut -d: -f1); if [ -z "$CON" ]; then echo "No active NetworkManager connection found." >&2; exit 1; fi';
    const map = {
      cloudflare: `${nmBase}; pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "1.1.1.1 1.0.0.1" && pkexec nmcli con up "$CON" && echo "DNS set to Cloudflare (1.1.1.1 / 1.0.0.1) on $CON."`,
      google: `${nmBase}; pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "8.8.8.8 8.8.4.4" && pkexec nmcli con up "$CON" && echo "DNS set to Google (8.8.8.8 / 8.8.4.4) on $CON."`,
      auto: `${nmBase}; pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns no ipv4.dns "" && pkexec nmcli con up "$CON" && echo "DNS reset to Automatic (DHCP) on $CON."`
    };
    if (typeof preset !== 'string' || !Object.prototype.hasOwnProperty.call(map, preset)) return { ok: false, error: 'Invalid DNS preset.' };
    return enqueueShellTask(map[preset], `dns_${preset}`, `Set DNS: ${preset}`);
  }
  const map = {
    cloudflare: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("1.1.1.1","1.0.0.1") }; Write-Output "DNS set to Cloudflare (1.1.1.1 / 1.0.0.1)."',
    google: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("8.8.8.8","8.8.4.4") }; Write-Output "DNS set to Google (8.8.8.8 / 8.8.4.4)."',
    auto: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses }; Write-Output "DNS reset to Automatic (DHCP)."'
  };
  if (typeof preset !== 'string' || !Object.prototype.hasOwnProperty.call(map, preset)) return { ok: false, error: 'Invalid DNS preset.' };
  return enqueueShellTask(map[preset], `dns_${preset}`, `Set DNS: ${preset}`);
});

handleSecureIpc('net-ip-info', () => enqueueShellTask(
  IS_LINUX ? 'ip -br addr; echo "--- Routes ---"; ip route; echo "--- DNS ---"; resolvectl status 2>/dev/null | head -n 25 || cat /etc/resolv.conf' : 'ipconfig /all',
  'net_ip_info',
  'IP Info'
));

handleSecureIpc('net-ping', (_, host) => {
  const clean = String(host || '1.1.1.1').trim();
  if (!isValidNetworkHost(clean)) return { ok: false, error: 'Invalid host (must not start with "-" or contain invalid characters).' };
  if (IS_LINUX) {
    return enqueueArgvTask('ping', ['-c', '4', '--', clean], 'net_ping', `Ping ${clean}`, 30000);
  }
  const pingExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'PING.EXE');
  return enqueueArgvTask(pingExe, ['-n', '4', clean], 'net_ping', `Ping ${clean}`, 30000);
});

handleSecureIpc('net-tracert', async (_, host) => {
  const clean = String(host || '1.1.1.1').trim();
  if (!isValidNetworkHost(clean)) return { ok: false, error: 'Invalid host (must not start with "-" or contain invalid characters).' };
  if (IS_LINUX) {
    const hasTr = await runShellQuick('command -v traceroute >/dev/null 2>&1 && echo YES || echo NO', 3000);
    if (hasTr.stdout.trim() === 'YES') {
      return enqueueArgvTask('traceroute', ['-n', '-m', '15', '--', clean], 'net_tracert', `Tracert ${clean}`, 60000);
    }
    return enqueueArgvTask('tracepath', ['-n', clean], 'net_tracert', `Tracert ${clean}`, 60000);
  }
  const tracertExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'TRACERT.EXE');
  return enqueueArgvTask(tracertExe, ['-d', '-h', '15', clean], 'net_tracert', `Tracert ${clean}`, 90000);
});

handleSecureIpc('net-restart-adapter', () => enqueueShellTask(
  IS_LINUX
    ? 'pkexec systemctl restart NetworkManager && echo "NetworkManager restarted."'
    : 'Get-NetAdapter | Where-Object Status -eq "Up" | Restart-NetAdapter; Write-Output "Active network adapter restarted."',
  'net_restart',
  'Restart Network Adapter'
));
handleSecureIpc('hw-info', () => getHardwareInfo());

// Logs & Diagnostics
handleSecureIpc('open-log-folder', () => openDirectorySafely(app.getPath('userData')));
handleSecureIpc('get-diagnostics', async () => {
  flushLogBuffer();
  let tail = '';
  try {
    const p = getLogFilePath();
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      const readBytes = Math.min(st.size, 64 * 1024);
      const buf = Buffer.alloc(readBytes);
      const fd = fs.openSync(p, 'r');
      fs.readSync(fd, buf, 0, readBytes, Math.max(0, st.size - readBytes));
      fs.closeSync(fd);
      const lines = buf.toString('utf8').split(/\r?\n/);
      tail = maskSensitiveLogText(lines.slice(-200).join('\n'));
    }
  } catch {}
  const adm = await isAdmin();
  const report = [
    `=== Velt Diagnostics ===`,
    `App Version: v${app.getVersion()}`,
    `OS: ${DISTRO_NAME} (${os.type()} ${os.release()} ${os.arch()})`,
    `Elevated: ${adm ? 'Yes' : (IS_LINUX ? 'Polkit (pkexec)' : 'No')}`,
    `Package Manager: ${lastPkgMgrVersion}`,
    `Timestamp: ${new Date().toISOString()}`,
    `--- Last 200 Log Lines ---`,
    tail || '(no logs yet)'
  ].join('\n');
  return { ok: true, report };
});


/* ================= GITHUB OAUTH (DEFAULT SYSTEM BROWSER) ================= */
const GITHUB_OAUTH_CLIENT_ID = 'Ov23liZcg4xHd2ENifWB';
const WORKER_BASE = (
  process.env.VELT_WORKER_BASE ||
  (UPDATE_CONFIG && UPDATE_CONFIG.workerBase) ||
  'https://auth.velt.hu'
).replace(/\/+$/, '');
const OAUTH_REDIRECT_URI = 'https://velt.hu/template/';

function getRepoAdminLogin() {
  return String((UPDATE_CONFIG && UPDATE_CONFIG.owner) || 'dopontmy').trim().toLowerCase();
}

function isAdminLogin(login) {
  return Boolean(login && String(login).trim().toLowerCase() === getRepoAdminLogin());
}

let currentAuth = { token: '', user: null };
let activeAuthFlow = null;

function deleteAuthSessionFile() {
  try {
    const p = path.join(app.getPath('userData'), 'auth-session.json');
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {}
}

function encodeTokenForDisk(token) {
  if (!token) return null;
  const check = canPersistTokenSafely(safeStorage, process.platform);
  if (!check.ok) {
    appendLogFile('warn', `[Auth] ${check.reason}`);
    return null;
  }
  try {
    return { enc: true, backend: check.backend, data: safeStorage.encryptString(token).toString('base64') };
  } catch {
    return null;
  }
}

function decodeTokenFromDisk(blob) {
  if (!blob || blob.enc !== true || typeof blob.data !== 'string' || !blob.data) {
    return null;
  }
  const check = canPersistTokenSafely(safeStorage, process.platform);
  if (!check.ok) return null;
  try {
    const buf = Buffer.from(blob.data, 'base64');
    const plain = safeStorage.decryptString(buf);
    return plain || null;
  } catch {
    return null;
  }
}

function loadAuthSessionFromDisk() {
  const saved = loadJsonFile('auth-session.json', null, (d) => d === null || (typeof d === 'object' && !Array.isArray(d)), 0o600);
  if (!saved || !saved.tokenBlob || !saved.user || !saved.user.login) {
    currentAuth = { token: '', user: null };
    if (saved) deleteAuthSessionFile();
    return currentAuth;
  }
  const token = decodeTokenFromDisk(saved.tokenBlob);
  if (!token) {
    currentAuth = { token: '', user: null };
    deleteAuthSessionFile();
    appendLogFile('warn', 'Cleared unreadable or unencrypted auth-session.json; sign in again.');
    return currentAuth;
  }
  const login = String(saved.user.login).trim();
  currentAuth = {
    token,
    user: {
      login,
      avatar: saved.user.avatar || `https://github.com/${login}.png`,
      isAdmin: isAdminLogin(login)
    }
  };
  return currentAuth;
}

function saveAuthSessionToDisk(token, user) {
  currentAuth = { token, user };
  const encryptedBlob = encodeTokenForDisk(token);
  if (!encryptedBlob) {
    deleteAuthSessionFile();
    sendToUI('runner-output', {
      stream: 'meta',
      text: '[Security] OS keychain encryption (safeStorage) is unavailable. GitHub session is kept in memory only and will require signing in again after restart.'
    });
    sendToUI('auth-changed', { loggedIn: true, user, memoryOnly: true });
    return;
  }
  saveJsonFile('auth-session.json', {
    tokenBlob: encryptedBlob,
    user,
    savedAt: new Date().toISOString()
  }, { mode: 0o600, keepBackup: false });
  sendToUI('auth-changed', { loggedIn: true, user, memoryOnly: false });
}

function cancelPendingBrowserOAuth(reason = 'canceled') {
  if (!activeAuthFlow) return false;
  const flow = activeAuthFlow;
  activeAuthFlow = null;
  if (flow.timer) clearTimeout(flow.timer);
  sendToUI('auth-pending', { pending: false });
  if (typeof flow.finish === 'function') {
    flow.finish(reason === 'canceled' ? { ok: false, canceled: true } : { ok: false, error: reason });
  }
  return true;
}

async function clearAuthSession() {
  cancelPendingBrowserOAuth('canceled');
  currentAuth = { token: '', user: null };
  try {
    const p = path.join(app.getPath('userData'), 'auth-session.json');
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {}
  sendToUI('auth-changed', { loggedIn: false, user: null });
}

async function verifySavedAuthToken() {
  if (!currentAuth.token) return false;
  try {
    const res = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${currentAuth.token}`,
        'User-Agent': `Velt-App/${app.getVersion()}`
      }
    });
    if (res.status === 401) {
      await clearAuthSession();
      return false;
    }
    if (res.ok) {
      const u = await res.json();
      if (u && u.login) {
        const user = {
          login: u.login,
          avatar: u.avatar_url || `https://github.com/${u.login}.png`,
          isAdmin: isAdminLogin(u.login)
        };
        saveAuthSessionToDisk(currentAuth.token, user);
        return true;
      }
    }
  } catch {}
  return Boolean(currentAuth.token);
}

function startSystemBrowserOAuth() {
  cancelPendingBrowserOAuth('canceled');

  return new Promise(async (resolve) => {
    const state = `app_${crypto.randomBytes(16).toString('hex')}`;
    const params = new URLSearchParams({
      client_id: GITHUB_OAUTH_CLIENT_ID,
      redirect_uri: OAUTH_REDIRECT_URI,
      scope: 'read:user',
      state
    });
    const authUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;

    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      resolve(payload);
    };

    const flow = {
      state,
      timer: null,
      deadline: Date.now() + 3 * 60 * 1000,
      finish
    };
    activeAuthFlow = flow;
    sendToUI('auth-pending', { pending: true });

    try {
      await shell.openExternal(authUrl);
      sendToUI('runner-output', { stream: 'meta', text: 'Opened GitHub sign-in in your default browser. Confirm in browser to continue...' });
    } catch (err) {
      cancelPendingBrowserOAuth((err && err.message) || 'Could not open default browser.');
      return;
    }

    let consecutiveNetErrors = 0;

    const pollOnce = async () => {
      if (activeAuthFlow !== flow) return;
      try {
        const step = await runOAuthPollStep({
          workerBase: WORKER_BASE,
          state,
          deadline: flow.deadline,
          isStillActive: () => activeAuthFlow === flow,
          appVersion: app.getVersion()
        });
        consecutiveNetErrors = 0;

        if (step.status === 'canceled') return;
        if (step.status === 'timeout') {
          cancelPendingBrowserOAuth('Sign-in timed out (3 min). Click Sign in to try again.');
          return;
        }
        if (step.status === 'outdated') {
          cancelPendingBrowserOAuth('Auth Worker is outdated (404 on /auth/desktop-poll). Deploy the latest velt-auth worker.');
          return;
        }
        if (step.status === 'server_error') {
          cancelPendingBrowserOAuth(`Auth Worker error (HTTP ${step.code}): ${step.error}`);
          return;
        }
        if (step.status === 'ready') {
          activeAuthFlow = null;
          sendToUI('auth-pending', { pending: false });
          const user = {
            login: String(step.user.login).trim(),
            avatar: step.user.avatar || `https://github.com/${step.user.login}.png`,
            isAdmin: isAdminLogin(step.user.login)
          };
          saveAuthSessionToDisk(step.access_token, user);
          sendToUI('runner-output', { stream: 'ok', text: `Signed in via browser as @${user.login}${user.isAdmin ? ' (Admin)' : ''}` });
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
          finish({ ok: true, user });
          return;
        }
      } catch (err) {
        consecutiveNetErrors += 1;
        if (consecutiveNetErrors === 3) {
          sendToUI('runner-output', {
            stream: 'stderr',
            text: `Auth poll error (${WORKER_BASE}): ${(err && err.message) || 'Network error'}`
          });
        }
        if (consecutiveNetErrors >= 10) {
          cancelPendingBrowserOAuth(`Could not reach ${WORKER_BASE}: ${(err && err.message) || 'Network error'}`);
          return;
        }
      }

      if (activeAuthFlow === flow) {
        flow.timer = setTimeout(pollOnce, 1500);
      }
    };

    flow.timer = setTimeout(pollOnce, 1500);
  });
}

handleSecureIpc('auth-get', () => ({
  loggedIn: Boolean(currentAuth.token && currentAuth.user),
  user: currentAuth.user,
  adminLogin: getRepoAdminLogin(),
  pending: Boolean(activeAuthFlow)
}));

handleSecureIpc('auth-login', () => startSystemBrowserOAuth());
handleSecureIpc('auth-cancel', () => { cancelPendingBrowserOAuth('canceled'); return { ok: true }; });
handleSecureIpc('auth-logout', async () => {
  await clearAuthSession();
  sendToUI('runner-output', { stream: 'meta', text: 'Signed out of GitHub.' });
  return { ok: true };
});

/* ================= CUSTOM SETUP TEMPLATES, OFFICIAL & ADMIN ================= */
const COMMUNITY_TEMPLATES_API = `${WORKER_BASE}/templates`;
const VALID_TPL_TWEAKS = ['power', 'sticky', 'ads', 'tele', 'devmode', 'wu_pause_7', 'wu_block_drivers'];
const VALID_TPL_BLOAT = new Set(['bing', 'clipchamp', 'solitaire', 'teams', 'feedback', 'cortana']);
const VALID_TPL_SYS = new Set(['restore_point', 'clean_temp', 'flush_dns', 'empty_bin', 'vcredist', 'dotnet8', 'directx', 'upgrade_all']);
const VALID_TPL_DNS = new Set(['', 'cloudflare', 'google', 'auto']);

const FALLBACK_OFFICIAL_TEMPLATES = [
  {
    id: 'official_essentials',
    name: 'First-Time PC Essentials',
    description: 'Browser, archiver, media player, runtimes, and cleanup.',
    author: 'Velt Official',
    official: true,
    apps: ['Brave.Brave', '7zip.7zip', 'RARLab.WinRAR', 'VideoLAN.VLC', 'voidtools.Everything'],
    tweaks: { ads: true },
    bloatware: ['bing', 'solitaire'],
    systemActions: ['restore_point', 'vcredist'],
    dns: 'cloudflare',
    commands: []
  },
  {
    id: 'official_gamer',
    name: 'Gaming PC Pro',
    description: 'Steam, Discord, OBS, Performance Mode, Sticky Keys disabled, and Cloudflare DNS.',
    author: 'Velt Official',
    official: true,
    apps: ['Valve.Steam', 'Discord.Discord', 'Brave.Brave', 'OBSProject.OBSStudio', '7zip.7zip', 'Spotify.Spotify'],
    tweaks: { power: true, sticky: true, ads: true },
    bloatware: ['bing', 'clipchamp', 'solitaire', 'cortana'],
    systemActions: ['vcredist', 'directx', 'clean_temp'],
    dns: 'cloudflare',
    commands: []
  },
  {
    id: 'official_debloat',
    name: 'Clean System (Tweaks & Debloat Only)',
    description: 'No apps installed: cleanup, tweaks, privacy & Cloudflare DNS.',
    author: 'Velt Official',
    official: true,
    apps: [],
    tweaks: { power: true, sticky: true, ads: true, tele: true, wu_block_drivers: true },
    bloatware: ['bing', 'clipchamp', 'solitaire', 'teams', 'feedback', 'cortana'],
    systemActions: ['restore_point', 'clean_temp', 'flush_dns'],
    dns: 'cloudflare',
    commands: []
  },
  {
    id: 'official_dev',
    name: 'Developer Workstation',
    description: 'VS Code, Git, Node.js, Python, FileZilla, and Developer tools.',
    author: 'Velt Official',
    official: true,
    apps: ['Microsoft.VisualStudioCode', 'Git.Git', 'GitHub.cli', 'OpenJS.NodeJS.LTS', 'Python.Python.3.12', 'TimKosse.FileZilla.Client'],
    tweaks: { devmode: true, ads: true },
    bloatware: [],
    systemActions: ['dotnet8'],
    dns: '',
    commands: []
  }
];

let cachedAuthoritativeOfficial = FALLBACK_OFFICIAL_TEMPLATES.map((t) => ({ ...t, source: 'official', official: true }));
let cachedAuthoritativeCommunity = [];

function normalizeTemplatePayload(tpl, fallbackId = null) {
  const res = validateAndNormalizeTemplate(tpl, { fallbackId });
  if (!res.ok) throw new Error(res.error);
  return res.template;
}

function countTemplateEntries(t) {
  return (
    (t.apps || []).length +
    Object.values(t.tweaks || {}).filter(Boolean).length +
    (t.bloatware || []).length +
    (t.systemActions || []).length +
    (t.dns ? 1 : 0) +
    (t.commands || []).length
  );
}

function buildTemplateScript(tpl) {
  const safeNameRaw = sanitizeSingleLine(tpl.name || 'Velt Template', 60) || 'Velt Template';
  const safeAuthorRaw = sanitizeSingleLine(tpl.author || 'user', 40) || 'user';
  const hasCmds = Array.isArray(tpl.commands) && tpl.commands.length > 0;
  if (IS_LINUX) {
    const safeNameBash = escapeBashDoubleQuoted(safeNameRaw);
    const lines = [
      '#!/usr/bin/env bash',
      '# ===========================================================',
      `# Velt CachyOS / Arch Template: ${safeNameRaw}`,
      `# Author: @${safeAuthorRaw} | Generated via Velt v${app.getVersion()}`,
      ...(hasCmds ? ['# WARNING: This script contains CUSTOM COMMANDS. Review them carefully before running!'] : []),
      '# ===========================================================',
      'set +e',
      `echo "Running Velt Template: ${safeNameBash}"`,
      ''
    ];
    const sa = tpl.systemActions || [];
    if (sa.includes('restore_point')) lines.push(LINUX_ACTIONS.setup_restore_point.command);
    const tw = tpl.tweaks || {};
    if (tw.power) lines.push(LINUX_REVERSIBLE_TWEAKS.gaming_ultimate_power.applyCmd);
    if (tw.sticky) lines.push(LINUX_REVERSIBLE_TWEAKS.gaming_disable_sticky_keys.applyCmd);
    if (tw.ads) lines.push(LINUX_REVERSIBLE_TWEAKS.privacy_disable_ads.applyCmd);
    if (tw.tele) lines.push(LINUX_REVERSIBLE_TWEAKS.privacy_disable_telemetry.applyCmd);
    if (tw.devmode) lines.push(LINUX_REVERSIBLE_TWEAKS.devmode.applyCmd);
    if (tw.wu_pause_7) lines.push(LINUX_REVERSIBLE_TWEAKS.wu_pause_7.applyCmd);
    if (tw.wu_block_drivers) lines.push(LINUX_REVERSIBLE_TWEAKS.wu_block_drivers.applyCmd);
    for (const b of (tpl.bloatware || [])) {
      if (LINUX_ACTIONS[`bloat_${b}`]) lines.push(LINUX_ACTIONS[`bloat_${b}`].command);
    }
    if (tpl.dns === 'cloudflare') lines.push('CON=$(nmcli -t -f NAME,DEVICE con show --active | head -n 1 | cut -d: -f1); [ -n "$CON" ] && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "1.1.1.1 1.0.0.1" && pkexec nmcli con up "$CON"');
    if (tpl.dns === 'google') lines.push('CON=$(nmcli -t -f NAME,DEVICE con show --active | head -n 1 | cut -d: -f1); [ -n "$CON" ] && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "8.8.8.8 8.8.4.4" && pkexec nmcli con up "$CON"');
    if (tpl.dns === 'auto') lines.push('CON=$(nmcli -t -f NAME,DEVICE con show --active | head -n 1 | cut -d: -f1); [ -n "$CON" ] && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns no ipv4.dns "" && pkexec nmcli con up "$CON"');
    if (sa.includes('clean_temp')) lines.push('find "$HOME/.cache/thumbnails" -mindepth 1 -maxdepth 2 -type f ! -type l -delete');
    if (sa.includes('flush_dns')) lines.push(LINUX_ACTIONS.sys_flush_dns.command);
    if (sa.includes('empty_bin')) lines.push(LINUX_ACTIONS.sys_empty_bin.command);
    if (sa.includes('vcredist')) lines.push(LINUX_ACTIONS.setup_runtimes_vcredist.command);
    if (sa.includes('dotnet8')) lines.push(LINUX_ACTIONS.setup_runtimes_dotnet.command);
    if (sa.includes('directx')) lines.push(LINUX_ACTIONS.setup_runtimes_directx.command);
    if (sa.includes('upgrade_all')) lines.push('pkexec pacman -Syu --noconfirm');
    const pkgs = (tpl.apps || []).map(resolveLinuxPkg).filter(Boolean);
    if (pkgs.length) {
      const repoList = Array.isArray(tpl._repoPkgs) ? tpl._repoPkgs : pkgs;
      const aurList = Array.isArray(tpl._aurPkgs) ? tpl._aurPkgs : [];
      lines.push('', '# Install Packages (AUR packages prompt for confirmation before building)', buildArchInstallCmd(repoList, aurList, { interactiveAurPrompt: true }));
    }
    if ((tpl.commands || []).length) {
      lines.push('', '# Custom Commands');
      for (const c of tpl.commands) {
        const prep = prepareTemplateCommandExecution(c, 'linux');
        if (prep.ok) lines.push(prep.exportLine);
        else lines.push(`# SKIPPED incompatible ${c.shell} command: ${sanitizeSingleLine(c.cmd, 200)}`);
      }
    }
    lines.push('', 'echo "Velt template finished!"');
    return lines.join('\n') + '\n';
  }

  const safeNamePs = escapePsDoubleQuoted(safeNameRaw);
  const lines = [
    '# ===========================================================',
    `# Velt Setup Template: ${safeNameRaw}`,
    `# Author: @${safeAuthorRaw} | Generated via Velt v${app.getVersion()}`,
    ...(hasCmds ? ['# WARNING: This script contains CUSTOM COMMANDS. Review them carefully before running!'] : []),
    '# ===========================================================',
    '$ErrorActionPreference = "Continue"',
    `Write-Host "Running Velt Template: ${safeNamePs}" -ForegroundColor Green`,
    ''
  ];

  const sa = tpl.systemActions || [];
  if (sa.includes('restore_point')) {
    lines.push('Checkpoint-Computer -Description "Velt Template Backup" -RestorePointType "MODIFY_SETTINGS" -ErrorAction SilentlyContinue');
  }

  const tw = tpl.tweaks || {};
  if (tw.power) lines.push(WIN_REVERSIBLE_TWEAKS.gaming_ultimate_power.applyCmd);
  if (tw.sticky) lines.push(WIN_REVERSIBLE_TWEAKS.gaming_disable_sticky_keys.applyCmd);
  if (tw.ads) lines.push(WIN_REVERSIBLE_TWEAKS.privacy_disable_ads.applyCmd);
  if (tw.tele) lines.push(WIN_REVERSIBLE_TWEAKS.privacy_disable_telemetry.applyCmd);
  if (tw.devmode) lines.push(WIN_REVERSIBLE_TWEAKS.devmode.applyCmd);
  if (tw.wu_pause_7) lines.push(WIN_REVERSIBLE_TWEAKS.wu_pause_7.applyCmd);
  if (tw.wu_block_drivers) lines.push(WIN_REVERSIBLE_TWEAKS.wu_block_drivers.applyCmd);

  for (const b of (tpl.bloatware || [])) {
    const act = WIN_ACTIONS[`bloat_${b}`];
    if (act && act.command) lines.push(act.command);
  }

  if (tpl.dns === 'cloudflare') lines.push('Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("1.1.1.1","1.0.0.1") }');
  if (tpl.dns === 'google') lines.push('Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("8.8.8.8","8.8.4.4") }');
  if (tpl.dns === 'auto') lines.push('Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses }');

  if (sa.includes('clean_temp')) lines.push('Remove-Item -Path "$env:TEMP\\*" -Recurse -Force -ErrorAction SilentlyContinue');
  if (sa.includes('flush_dns')) lines.push('ipconfig /flushdns');
  if (sa.includes('empty_bin')) lines.push('Clear-RecycleBin -Force -ErrorAction SilentlyContinue');
  if (sa.includes('vcredist')) lines.push(WIN_ACTIONS.setup_runtimes_vcredist.command);
  if (sa.includes('dotnet8')) lines.push(WIN_ACTIONS.setup_runtimes_dotnet.command);
  if (sa.includes('directx')) lines.push(WIN_ACTIONS.setup_runtimes_directx.command);
  if (sa.includes('upgrade_all')) lines.push(WIN_ACTIONS.setup_upgrade_all.command);

  if ((tpl.apps || []).length) {
    lines.push('', '# Install Winget Apps');
    for (const id of tpl.apps) {
      lines.push(`winget install --id ${id} -e --accept-package-agreements --accept-source-agreements`);
    }
  }

  if ((tpl.commands || []).length) {
    lines.push('', '# Custom Commands');
    for (const c of tpl.commands) {
      const prep = prepareTemplateCommandExecution(c, 'win32');
      if (prep.ok) lines.push(prep.exportLine);
      else lines.push(`# SKIPPED incompatible ${c.shell} command: ${sanitizeSingleLine(c.cmd, 200)}`);
    }
  }

  lines.push('', 'Write-Host "Velt template finished!" -ForegroundColor Green');
  return lines.join('\r\n') + '\r\n';
}

function loadCustomTemplates() {
  const raw = loadJsonFile('custom-templates.json', []);
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const x of raw) {
    const res = validateAndNormalizeTemplate(x, { fallbackId: x && x.id, defaultSource: (x && x.source) || 'local' });
    if (res.ok) out.push(res.template);
  }
  return out;
}

function saveCustomTemplates(list) {
  saveJsonFile('custom-templates.json', list);
}

handleSecureIpc('templates-list', () => loadCustomTemplates());

handleSecureIpc('worker-health', async () => {
  try {
    const res = await fetch(`${WORKER_BASE}/health`, {
      headers: { Accept: 'application/json', 'User-Agent': `Velt-App/${app.getVersion()}` }
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: Boolean(data && data.ok), version: data.version || '?', kvBound: Boolean(data.kvBound), adminUser: data.adminUser || getRepoAdminLogin() };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Offline' };
  }
});

handleSecureIpc('templates-community', async () => {
  const loggedIn = Boolean(currentAuth.token && currentAuth.user);
  try {
    const res = await fetchWithLimits(COMMUNITY_TEMPLATES_API, {
      headers: { Accept: 'application/json', 'User-Agent': `Velt-App/${app.getVersion()}` }
    }, { timeoutMs: 12000, maxBytes: 1024 * 1024 });
    if (!res.ok) {
      return { ok: false, authRequired: !loggedIn, error: `HTTP ${res.status}`, templates: [], officialTemplates: FALLBACK_OFFICIAL_TEMPLATES };
    }
    const data = JSON.parse(res.text);
    const rawOfficial = (Array.isArray(data && data.officialTemplates) ? data.officialTemplates : FALLBACK_OFFICIAL_TEMPLATES).slice(0, 50);
    const officialTemplates = rawOfficial
      .map((x) => validateAndNormalizeTemplate(x, { fallbackId: x && x.id, defaultSource: 'official' }))
      .filter((r) => r.ok)
      .map((r) => ({ ...r.template, source: 'official', official: true, author: 'Velt Official' }));
    cachedAuthoritativeOfficial = officialTemplates.length ? officialTemplates : cachedAuthoritativeOfficial;

    if (!loggedIn) {
      cachedAuthoritativeCommunity = [];
      return { ok: true, authRequired: true, templates: [], officialTemplates };
    }

    const rawList = (Array.isArray(data && data.templates) ? data.templates : []).slice(0, 200);
    const templates = rawList
      .map((x) => ({ raw: x, res: validateAndNormalizeTemplate(x, { fallbackId: x && x.id, defaultSource: 'community' }) }))
      .filter((item) => item.res.ok)
      .map(({ raw, res }) => ({
        ...res.template,
        author: sanitizeCommunityAuthor(res.template.author, 'community'),
        source: 'community',
        community: true,
        official: false,
        avatar: (raw && typeof raw.avatar === 'string') ? raw.avatar : ''
      }));
    cachedAuthoritativeCommunity = templates;
    return { ok: true, authRequired: false, templates, officialTemplates };
  } catch (err) {
    return { ok: false, authRequired: !loggedIn, error: (err && err.message) || 'Could not reach velt.hu templates.', templates: [], officialTemplates: FALLBACK_OFFICIAL_TEMPLATES };
  }
});

handleSecureIpc('templates-publish', async (_, tpl) => {
  if (!currentAuth.token || !currentAuth.user) return { ok: false, authRequired: true, error: 'Sign in with GitHub first.' };
  const clean = normalizeTemplatePayload(tpl);
  if (!clean.name) return { ok: false, error: 'Template name is required.' };
  if (countTemplateEntries(clean) === 0) return { ok: false, error: 'Select at least 1 item.' };
  const asOfficial = Boolean(tpl && tpl.official);
  if (asOfficial && !currentAuth.user.isAdmin) return { ok: false, error: 'Only the repository owner can publish Velt Official templates.' };

  try {
    const res = await fetch(COMMUNITY_TEMPLATES_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${currentAuth.token}`, 'User-Agent': `Velt-App/${app.getVersion()}` },
      body: JSON.stringify({ name: clean.name, description: clean.description, apps: clean.apps, tweaks: clean.tweaks, bloatware: clean.bloatware, systemActions: clean.systemActions, dns: clean.dns, commands: clean.commands, official: asOfficial })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { await clearAuthSession(); return { ok: false, authExpired: true, error: 'GitHub session expired, please sign in again.' }; }
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    sendToUI('runner-output', { stream: 'ok', text: `Published ${asOfficial ? 'Velt Official' : 'Community'} template: "${clean.name}"` });
    return { ok: true, template: data.template };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to publish template.' };
  }
});

handleSecureIpc('templates-update-cloud', async (_, tpl) => {
  if (!currentAuth.token || !currentAuth.user) return { ok: false, authRequired: true, error: 'Sign in with GitHub first.' };
  const id = String((tpl && tpl.id) || '').trim();
  if (!id) return { ok: false, error: 'Missing template ID.' };
  const clean = normalizeTemplatePayload(tpl, id);
  if (!clean.name) return { ok: false, error: 'Template name is required.' };
  if (countTemplateEntries(clean) === 0) return { ok: false, error: 'Select at least 1 item.' };

  try {
    const res = await fetch(`${COMMUNITY_TEMPLATES_API}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${currentAuth.token}`, 'User-Agent': `Velt-App/${app.getVersion()}` },
      body: JSON.stringify({ name: clean.name, description: clean.description, apps: clean.apps, tweaks: clean.tweaks, bloatware: clean.bloatware, systemActions: clean.systemActions, dns: clean.dns, commands: clean.commands, official: Boolean(tpl && tpl.official) })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { await clearAuthSession(); return { ok: false, authExpired: true, error: 'GitHub session expired, please sign in again.' }; }
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    sendToUI('runner-output', { stream: 'ok', text: `Updated cloud template: "${clean.name}"` });
    return { ok: true, template: data.template };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to update cloud template.' };
  }
});

handleSecureIpc('templates-delete-cloud', async (_, id) => {
  if (!currentAuth.token || !currentAuth.user) return { ok: false, authRequired: true, error: 'Sign in with GitHub first.' };
  const cleanId = String(id || '').trim();
  if (!cleanId) return { ok: false, error: 'Missing template ID.' };

  try {
    const res = await fetch(`${COMMUNITY_TEMPLATES_API}/${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json', Authorization: `Bearer ${currentAuth.token}`, 'User-Agent': `Velt-App/${app.getVersion()}` }
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { await clearAuthSession(); return { ok: false, authExpired: true, error: 'GitHub session expired, please sign in again.' }; }
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    sendToUI('runner-output', { stream: 'ok', text: `Deleted cloud template: ${cleanId}` });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to delete cloud template.' };
  }
});

handleSecureIpc('templates-official-reset', async () => {
  if (!currentAuth.token || !currentAuth.user || !currentAuth.user.isAdmin) return { ok: false, error: 'Admin permission required.' };
  try {
    const res = await fetch(`${WORKER_BASE}/official/reset`, {
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: `Bearer ${currentAuth.token}`, 'User-Agent': `Velt-App/${app.getVersion()}` }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    sendToUI('runner-output', { stream: 'ok', text: 'Reset Velt Official templates to defaults.' });
    return { ok: true, officialTemplates: data.officialTemplates || FALLBACK_OFFICIAL_TEMPLATES };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Failed to reset official templates.' };
  }
});

handleSecureIpc('templates-save', async (_, tpl) => {
  const list = loadCustomTemplates();
  const existingId = tpl && tpl.id ? String(tpl.id) : '';
  const idx = existingId ? list.findIndex((x) => x.id === existingId) : -1;
  const existingItem = idx !== -1 ? list[idx] : null;
  const existingSource = existingItem && existingItem.source === 'imported' ? 'imported' : 'local';
  const vRes = validateAndNormalizeTemplate(tpl, { fallbackId: idx !== -1 ? existingId : `tpl_${Date.now()}`, defaultSource: existingSource, requireName: true });
  if (!vRes.ok) return { ok: false, error: vRes.error };
  const entry = vRes.template;
  entry.source = existingSource;
  entry.official = false;
  // V1: Preserve untrusted origin when cloning a community/imported template so commands cannot be laundered as "own"
  const inheritedOrigin = (existingItem && existingItem.originSource) || entry.originSource;
  const inheritedAuthor = (existingItem && existingItem.originAuthor) || entry.originAuthor;
  if (inheritedOrigin === 'community' || inheritedOrigin === 'imported') {
    entry.originSource = inheritedOrigin;
    entry.originAuthor = sanitizeCommunityAuthor(inheritedAuthor, inheritedOrigin);
    if (entry.commands.length > 0) {
      const okSave = await confirmDangerousAction(
        'Saving Cloned Community Template with Commands',
        `Save cloned template "${entry.name}" containing ${entry.commands.length} command(s) from ${entry.originSource} (@${entry.originAuthor})?`,
        'These commands originated from an external template. Velt will preserve the external origin label and still require per-command approval when running.',
        'Save Locally'
      );
      if (!okSave) return { ok: false, canceled: true };
    }
  }
  entry.updatedAt = new Date().toISOString();

  if (countTemplateEntries(entry) === 0) return { ok: false, error: 'Select at least 1 item (app, tweak, bloatware, DNS, or command).' };

  if (idx !== -1) list[idx] = entry;
  else list.unshift(entry);
  saveCustomTemplates(list);
  return { ok: true, template: entry, templates: list };
});

handleSecureIpc('templates-delete', (_, id) => {
  const next = loadCustomTemplates().filter((x) => x.id !== id);
  saveCustomTemplates(next);
  return { ok: true, templates: next };
});

handleSecureIpc('templates-export', async (_, tpl) => {
  const clean = normalizeTemplatePayload(tpl);
  const name = clean.name || 'velt-template';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'velt-template';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Velt Template JSON',
    defaultPath: `${slug}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };

  const payload = {
    $schema: 'https://aka.ms/winget-packages.schema.2.0.json',
    CreationDate: new Date().toISOString(),
    Sources: [
      {
        Packages: clean.apps.map((id) => ({ PackageIdentifier: id })),
        SourceDetails: {
          Argument: 'https://cdn.winget.microsoft.com/cache',
          Identifier: 'Microsoft.Winget.Source_8wekyb3d8bbwe',
          Name: 'winget',
          Type: 'Microsoft.PreIndexed.Package'
        }
      }
    ],
    VeltMetadata: {
      schemaVersion: app.getVersion(),
      templateName: name,
      description: clean.description,
      author: clean.author || (currentAuth.user ? currentAuth.user.login : 'velt-user'),
      tweaks: clean.tweaks,
      bloatware: clean.bloatware,
      systemActions: clean.systemActions,
      dns: clean.dns,
      commands: clean.commands
    }
  };
  fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
  sendToUI('runner-output', { stream: 'ok', text: `Exported template JSON: ${res.filePath}` });
  return { ok: true, path: res.filePath };
});

handleSecureIpc('templates-export-ps1', async (_, tpl) => {
  const clean = normalizeTemplatePayload(tpl);
  const name = clean.name || 'velt-template';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'velt-template';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: IS_LINUX ? 'Export Velt Bash Script' : 'Export Velt PowerShell Script',
    defaultPath: IS_LINUX ? `${slug}.sh` : `${slug}.ps1`,
    filters: IS_LINUX
      ? [{ name: 'Bash Script', extensions: ['sh'] }]
      : [{ name: 'PowerShell Script', extensions: ['ps1'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };

  if (IS_LINUX && clean.apps.length > 0) {
    const pkgs = clean.apps.map(resolveLinuxPkg).filter(Boolean);
    const { repoPkgs, aurPkgs } = await classifyArchPackages(pkgs);
    clean._repoPkgs = repoPkgs;
    clean._aurPkgs = aurPkgs;
  }
  fs.writeFileSync(res.filePath, buildTemplateScript(clean), 'utf8');
  if (IS_LINUX) { try { fs.chmodSync(res.filePath, 0o755); } catch {} }
  sendToUI('runner-output', { stream: 'ok', text: `Exported template script: ${res.filePath}` });
  return { ok: true, path: res.filePath };
});

handleSecureIpc('templates-import', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Velt / Winget Template JSON',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };

  try {
    const fstat = fs.statSync(res.filePaths[0]);
    if (!fstat.isFile() || fstat.size > 256 * 1024) {
      return { ok: false, error: 'Template JSON file is too large (max 256 KB) or invalid.' };
    }
    const raw = fs.readFileSync(res.filePaths[0], 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid template JSON structure.' };
    }
    const extractedApps = [];
    if (parsed.Sources !== undefined) {
      if (!Array.isArray(parsed.Sources)) return { ok: false, error: 'Invalid Sources array in JSON.' };
      for (const srcItem of parsed.Sources) {
        if (!srcItem || !Array.isArray(srcItem.Packages)) continue;
        for (const pkgItem of srcItem.Packages) {
          const id = pkgItem && (pkgItem.PackageIdentifier || pkgItem.id);
          if (typeof id !== 'string' || (!isValidWingetId(id) && !isValidArchPkgName(id))) {
            return { ok: false, error: `Invalid package ID in imported JSON: ${sanitizeSingleLine(id, 40)}` };
          }
          if (!extractedApps.includes(id)) extractedApps.push(id);
        }
      }
    } else if (parsed.apps !== undefined) {
      if (!Array.isArray(parsed.apps)) return { ok: false, error: 'Invalid apps array in JSON.' };
      for (const id of parsed.apps) {
        if (typeof id !== 'string' || (!isValidWingetId(id) && !isValidArchPkgName(id))) {
          return { ok: false, error: `Invalid package ID in imported JSON: ${sanitizeSingleLine(id, 40)}` };
        }
        if (!extractedApps.includes(id)) extractedApps.push(id);
      }
    }

    const meta = (parsed.VeltMetadata && typeof parsed.VeltMetadata === 'object' && !Array.isArray(parsed.VeltMetadata)) ? parsed.VeltMetadata : {};
    const vRes = validateAndNormalizeTemplate({
      id: `tpl_${Date.now()}`,
      name: String(meta.templateName || parsed.name || path.basename(res.filePaths[0], '.json')).trim(),
      description: meta.description !== undefined ? meta.description : (parsed.description || ''),
      author: meta.author !== undefined ? meta.author : (parsed.author || ''),
      source: 'imported',
      apps: extractedApps,
      tweaks: meta.tweaks !== undefined ? meta.tweaks : (parsed.tweaks || {}),
      bloatware: meta.bloatware !== undefined ? meta.bloatware : (parsed.bloatware || []),
      systemActions: meta.systemActions !== undefined ? meta.systemActions : (parsed.systemActions || []),
      dns: meta.dns !== undefined ? meta.dns : (parsed.dns || ''),
      commands: meta.commands !== undefined ? meta.commands : (parsed.commands || [])
    }, { defaultSource: 'imported', requireName: true });
    if (!vRes.ok) return { ok: false, error: `Rejected invalid template JSON: ${vRes.error}` };
    const entry = vRes.template;
    entry.source = 'imported';
    entry.official = false;

    const list = loadCustomTemplates();
    list.unshift(entry);
    saveCustomTemplates(list);
    sendToUI('runner-output', { stream: 'ok', text: `Imported template "${entry.name}" (${countTemplateEntries(entry)} items).` });
    return { ok: true, template: entry, templates: list };
  } catch (err) {
    return { ok: false, error: err.message || 'Invalid template JSON file.' };
  }
});

handleSecureIpc('templates-apply', async (_, tpl) => {
  const vRes = validateAndNormalizeTemplate(tpl, { defaultSource: 'community' });
  if (!vRes.ok) {
    return { ok: false, error: `Invalid template rejected: ${vRes.error}` };
  }
  const clean = vRes.template;

  // V1: Determine authoritative source strictly from main-process registries (NEVER trust payload flags!)
  const authInfo = resolveAuthoritativeTemplateSource(tpl, {
    officialList: [...FALLBACK_OFFICIAL_TEMPLATES, ...cachedAuthoritativeOfficial],
    localList: loadCustomTemplates(),
    communityList: cachedAuthoritativeCommunity
  });
  clean.source = authInfo.source;
  clean.author = authInfo.author;
  clean.official = authInfo.source === 'official' && authInfo.trusted;

  const name = clean.name || 'Template';
  if (countTemplateEntries(clean) === 0) {
    return { ok: false, error: 'Template has no actions to execute.' };
  }

  const isUntrustedSource = !authInfo.trusted;

  // V11: Platform-aware preview with Bidi/zero-width stripping & paginated display for long previews
  const previewText = formatPlatformTemplatePreview(clean, process.platform);
  const previewLines = previewText.split('\n');
  const PAGE_SIZE = 32;
  const totalPages = Math.max(1, Math.ceil(previewLines.length / PAGE_SIZE));

  for (let page = 0; page < totalPages; page++) {
    const chunk = previewLines.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).join('\n');
    const isLastPage = page === totalPages - 1;
    const footerNote = isLastPage && isUntrustedSource && clean.commands.length > 0
      ? '\n\nSECURITY NOTICE: Custom commands in untrusted/cloned templates require separate per-command approval next.'
      : (!isLastPage ? `\n\n(Preview page ${page + 1}/${totalPages} — click Next to review remaining items before approving)` : '');
    const pageConfirm = await dialog.showMessageBox(mainWindow, {
      type: isUntrustedSource ? 'warning' : 'question',
      title: totalPages > 1 ? `Confirm Template Execution (${page + 1}/${totalPages})` : 'Confirm Template Execution',
      message: `Apply template "${stripDangerousUnicode(name)}" (${clean.source}${authInfo.cloned ? ', cloned' : ''})?`,
      detail: chunk + footerNote,
      buttons: ['Cancel', isLastPage ? 'Approve & Continue' : 'Next Page'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    });
    if (pageConfirm.response !== 1) {
      return { ok: false, canceled: true };
    }
  }

  // V2 & V13: Collect ALL command approvals UPFRONT (rejecting/warning shell mismatches!)
  const approvedCommands = [];
  if (clean.commands.length > 0) {
    for (let i = 0; i < clean.commands.length; i++) {
      const c = clean.commands[i];
      const prep = prepareTemplateCommandExecution(c, process.platform);
      if (!prep.ok) {
        sendToUI('runner-output', { stream: 'stderr', text: `[Security] Skipped command #${i + 1}: ${prep.error}` });
        continue;
      }
      if (isUntrustedSource) {
        const cmdRes = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: `Approve Untrusted Command (${i + 1}/${clean.commands.length})`,
          message: `This ${clean.source} template by "${clean.author}" wants to execute a [${prep.actualShell}] command:`,
          detail: `Execution shell: ${prep.actualShell}\n\nCommand:\n${stripDangerousUnicode(c.cmd)}\n\nWARNING: Running untrusted shell commands can compromise your PC. Only allow commands you fully understand.`,
          buttons: ['Skip Command', 'Run This Command', 'Skip All Remaining'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        });
        if (cmdRes.response === 1) {
          approvedCommands.push(prep);
        } else if (cmdRes.response === 2) {
          break;
        }
      } else {
        approvedCommands.push(prep);
      }
    }
  }

  // V13 & V3: Collect Linux AUR package & AUR upgrade approvals UPFRONT BEFORE executing ANY step!
  let approvedLinuxRepoPkgs = [];
  let approvedLinuxAurPkgs = [];
  if (IS_LINUX && clean.apps.length > 0) {
    const pkgs = clean.apps.map(resolveLinuxPkg).filter(Boolean);
    if (pkgs.length > 0) {
      const { repoPkgs, aurPkgs } = await classifyArchPackages(pkgs);
      approvedLinuxRepoPkgs = repoPkgs;
      if (aurPkgs.length > 0) {
        const buttons = repoPkgs.length > 0
          ? ['Cancel Entire Template', 'Install Repo Only', 'Approve AUR & Continue']
          : ['Cancel Entire Template', 'Approve AUR & Continue'];
        const aurRes = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: 'Template AUR Package Confirmation',
          message: `Template "${stripDangerousUnicode(name)}" includes ${aurPkgs.length} AUR package(s).`,
          detail: [
            `Source: ${clean.source} (${clean.author})`,
            '',
            'AUR packages:',
            ...aurPkgs.map((p) => `  - ${p}`),
            '',
            'WARNING: AUR packages execute community PKGBUILD scripts with your user privileges.'
          ].join('\n'),
          buttons,
          defaultId: 0,
          cancelId: 0,
          noLink: true
        });
        if (aurRes.response === 0) return { ok: false, canceled: true };
        if (repoPkgs.length > 0 && aurRes.response === 1) approvedLinuxAurPkgs = [];
        else approvedLinuxAurPkgs = aurPkgs;
      }
    }
  }

  let preparedLinuxUpgradeCmd = null;
  if (IS_LINUX && clean.systemActions.includes('upgrade_all')) {
    const upg = await prepareLinuxUpgradeWithAurConfirm(`Template: ${name}`);
    if (!upg.ok) return { ok: false, canceled: true };
    preparedLinuxUpgradeCmd = upg.command;
  }

  // === ALL APPROVALS COLLECTED — NOW BEGIN EXECUTION ===
  sendToUI('runner-output', { stream: 'meta', text: `=== Executing Template: ${name} (${clean.source}, ${countTemplateEntries(clean)} items) ===` });

  if (clean.systemActions.includes('restore_point')) {
    enqueueShellTask(ACTIONS.setup_restore_point.command, 'tpl_restore_point', `[${name}] Snapshot / Restore Point`);
  }

  const tweakMap = {
    power: 'gaming_ultimate_power',
    sticky: 'gaming_disable_sticky_keys',
    ads: 'privacy_disable_ads',
    tele: 'privacy_disable_telemetry',
    devmode: 'devmode',
    wu_pause_7: 'wu_pause_7',
    wu_block_drivers: 'wu_block_drivers'
  };
  for (const [key, tweakId] of Object.entries(tweakMap)) {
    if (clean.tweaks[key]) {
      await applyReversibleTweak(tweakId);
    }
  }

  for (const b of clean.bloatware) {
    const act = ACTIONS[`bloat_${b}`];
    if (act) enqueueShellTask(act.command, `tpl_bloat_${b}`, `[${name}] Cleanup: ${b}`);
  }

  if (clean.dns) {
    if (IS_LINUX) {
      const nmBase = 'CON=$(nmcli -t -f NAME,DEVICE con show --active | head -n 1 | cut -d: -f1); [ -n "$CON" ]';
      const dnsMap = {
        cloudflare: `${nmBase} && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "1.1.1.1 1.0.0.1" && pkexec nmcli con up "$CON"`,
        google: `${nmBase} && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns yes ipv4.dns "8.8.8.8 8.8.4.4" && pkexec nmcli con up "$CON"`,
        auto: `${nmBase} && pkexec nmcli con mod "$CON" ipv4.ignore-auto-dns no ipv4.dns "" && pkexec nmcli con up "$CON"`
      };
      if (Object.prototype.hasOwnProperty.call(dnsMap, clean.dns)) enqueueShellTask(dnsMap[clean.dns], `tpl_dns_${clean.dns}`, `[${name}] DNS: ${clean.dns}`);
    } else {
      const dnsMap = {
        cloudflare: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("1.1.1.1","1.0.0.1") -ErrorAction Stop }; Write-Output "DNS set to Cloudflare (1.1.1.1 / 1.0.0.1)."',
        google: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("8.8.8.8","8.8.4.4") -ErrorAction Stop }; Write-Output "DNS set to Google (8.8.8.8 / 8.8.4.4)."',
        auto: 'Get-NetAdapter | Where-Object Status -eq "Up" | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses -ErrorAction Stop }; Write-Output "DNS reset to Automatic (DHCP)."'
      };
      if (Object.prototype.hasOwnProperty.call(dnsMap, clean.dns)) enqueueShellTask(dnsMap[clean.dns], `tpl_dns_${clean.dns}`, `[${name}] DNS: ${clean.dns}`);
    }
  }

  if (clean.systemActions.includes('clean_temp')) {
    await cleanFolderList(getTempDirs(), IS_LINUX ? 'User Cache' : 'Temp');
  }
  const sysActionMap = {
    flush_dns: { act: ACTIONS.sys_flush_dns, label: 'Flush DNS' },
    empty_bin: { act: ACTIONS.sys_empty_bin, label: 'Empty Trash / Recycle Bin' },
    vcredist: { act: ACTIONS.setup_runtimes_vcredist, label: IS_LINUX ? 'CachyOS Gaming Meta' : 'VC++ Redist' },
    dotnet8: { act: ACTIONS.setup_runtimes_dotnet, label: '.NET Runtime' },
    directx: { act: ACTIONS.setup_runtimes_directx, label: IS_LINUX ? 'Vulkan & MangoHud' : 'DirectX Runtime' }
  };
  for (const [k, meta] of Object.entries(sysActionMap)) {
    if (clean.systemActions.includes(k) && meta.act) {
      enqueueShellTask(meta.act.command, `tpl_sys_${k}`, `[${name}] ${meta.label}`);
    }
  }
  if (clean.systemActions.includes('upgrade_all')) {
    if (IS_LINUX && preparedLinuxUpgradeCmd) {
      enqueueShellTask(preparedLinuxUpgradeCmd, 'tpl_sys_upgrade_all', `[${name}] Upgrade Packages`);
    } else if (!IS_LINUX && ACTIONS.setup_upgrade_all) {
      enqueueShellTask(ACTIONS.setup_upgrade_all.command, 'tpl_sys_upgrade_all', `[${name}] Upgrade All Apps`);
    }
  }

  if (clean.apps.length > 0) {
    if (IS_LINUX) {
      if (approvedLinuxRepoPkgs.length || approvedLinuxAurPkgs.length) {
        enqueueShellTask(
          buildArchInstallCmd(approvedLinuxRepoPkgs, approvedLinuxAurPkgs),
          `tpl_apps_${approvedLinuxRepoPkgs.length + approvedLinuxAurPkgs.length}`,
          `[${name}] Install ${approvedLinuxRepoPkgs.length + approvedLinuxAurPkgs.length} packages`
        );
      }
    } else {
      enqueueShellTask(buildWingetBatchPsCmd(clean.apps, 'install'), `tpl_apps_${clean.apps.length}`, `[${name}] Install ${clean.apps.length} apps`);
    }
  }

  if (clean.commands.length > approvedCommands.length) {
    sendToUI('runner-output', { stream: 'meta', text: `[Security] Skipped ${clean.commands.length - approvedCommands.length} unapproved or incompatible custom command(s) in "${name}".` });
  }
  for (let i = 0; i < approvedCommands.length; i++) {
    const prep = approvedCommands[i];
    if (prep.mode === 'argv') {
      enqueueArgvTask(prep.bin, prep.args, `tpl_cmd_${i + 1}`, `[${name}] Cmd #${i + 1} [cmd]`, DEFAULT_INACTIVITY_TIMEOUT_MS);
    } else {
      enqueueShellTask(prep.command, `tpl_cmd_${i + 1}`, `[${name}] Cmd #${i + 1} [${prep.actualShell}]`);
    }
  }

  return { ok: true };
});

handleSecureIpc('app-changelog', async () => {
  try {
    const res = await fetch(`${GITHUB_API}/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases?per_page=10`, {
      headers: getGithubHeaders()
    });
    if (!res.ok) return { ok: false, error: `GitHub API error (HTTP ${res.status})` };
    const releases = await res.json();
    const published = (Array.isArray(releases) ? releases : [])
      .filter((r) => !r.draft)
      .map((r) => ({
        tagName: r.tag_name,
        name: r.name || r.tag_name,
        body: (r.body || '').trim(),
        publishedAt: r.published_at,
        htmlUrl: r.html_url
      }));
    return { ok: true, releases: published };
  } catch (err) {
    return { ok: false, error: err.message || 'Failed to fetch changelog.' };
  }
});

// Updater & External
handleSecureIpc('app-check-update', () => checkForUpdates(true));
handleSecureIpc('app-install-update', () => downloadAndInstallUpdate());
handleSecureIpc('open-spotify', () => {
  if (IS_LINUX) {
    runShellQuick('(command -v spotify >/dev/null 2>&1 && nohup spotify >/dev/null 2>&1 &) || (command -v spotify-launcher >/dev/null 2>&1 && nohup spotify-launcher >/dev/null 2>&1 &) || xdg-open spotify: >/dev/null 2>&1 &', 3000);
    return { ok: true };
  }
  shell.openExternal('spotify:');
  return { ok: true };
});
handleSecureIpc('open-system-uri', (_, uri) => {
  if (!ALLOWED_SYSTEM_URIS.has(uri)) return { ok: false };
  if (IS_LINUX) {
    if (uri === 'ms-settings:startupapps') {
      runShellQuick('(command -v systemsettings >/dev/null 2>&1 && nohup systemsettings kcm_autostart >/dev/null 2>&1 &) || (command -v gnome-tweaks >/dev/null 2>&1 && nohup gnome-tweaks >/dev/null 2>&1 &) || true', 3000);
    } else {
      runShellQuick('(command -v cachyos-packageinstaller >/dev/null 2>&1 && nohup cachyos-packageinstaller >/dev/null 2>&1 &) || (command -v octopi >/dev/null 2>&1 && nohup octopi >/dev/null 2>&1 &) || (command -v plasma-discover >/dev/null 2>&1 && nohup plasma-discover >/dev/null 2>&1 &) || (command -v systemsettings >/dev/null 2>&1 && nohup systemsettings >/dev/null 2>&1 &) || true', 3000);
    }
    return { ok: true };
  }
  shell.openExternal(uri);
  return { ok: true };
});
handleSecureIpc('open-external', (_, url) => {
  if (!isAllowedHttpsUrl(url, ALLOWED_EXTERNAL_HOSTS)) {
    appendLogFile('warn', `Blocked open-external URL: ${String(url || '').slice(0, 120)}`);
    return { ok: false, error: 'Blocked external URL (must be HTTPS on an allowlisted domain).' };
  }
  shell.openExternal(url.trim());
  return { ok: true };
});

async function migrateLegacyScheduledCleanup() {
  try {
    if (IS_LINUX) {
      const svcPath = path.join(os.homedir(), '.config', 'systemd', 'user', 'velt-weekly-clean.service');
      if (fs.existsSync(svcPath)) {
        const raw = fs.readFileSync(svcPath, 'utf8');
        if (isLegacyUnsafeScheduleTask(raw, 'linux')) {
          const safeExec = '/usr/bin/find %h/.cache/thumbnails -mindepth 1 -maxdepth 2 -type f -mmin +10080 ! -type l -delete';
          fs.writeFileSync(svcPath, `[Unit]\nDescription=Velt Scheduled Cache Cleanup (migrated safe, >7d, no symlinks)\n\n[Service]\nType=oneshot\nExecStart=${safeExec}\n`, 'utf8');
          await runShellQuick('systemctl --user daemon-reload', 5000);
          appendLogFile('info', '[Migration] Upgraded legacy Linux scheduled cleanup unit to safe symlink-free command.');
        }
      }
      return;
    }
    const q = await runShellQuick('schtasks /Query /TN "VeltWeeklyTempClean" /FO LIST /V', 5000);
    if (q.ok && isLegacyUnsafeScheduleTask(q.stdout, 'win32')) {
      await runShellQuick('schtasks /Delete /F /TN "VeltWeeklyTempClean"', 5000);
      appendLogFile('warn', '[Migration] Removed legacy unbounded Windows scheduled TEMP cleanup task. Re-enable in System & Disk for the safe per-file script.');
      sendToUI('runner-output', { stream: 'meta', text: '[Security Migration] Disabled legacy unbounded weekly TEMP task. You can re-enable the new safe scheduled cleanup in System & Disk.' });
    }
  } catch (err) {
    appendLogFile('warn', `Scheduled cleanup migration check error: ${(err && err.message) || err}`);
  }
}

process.on('uncaughtException', (err) => {
  appendLogFile('error', `UncaughtException: ${(err && err.stack) || err}`);
  flushLogBuffer();
});

app.on('web-contents-created', (_, contents) => {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    appendLogFile('warn', 'Blocked unexpected webview attachment.');
  });
  contents.setWindowOpenHandler(({ url }) => {
    appendLogFile('warn', `Blocked secondary window.open: ${url}`);
    return { action: 'deny' };
  });
});

app.whenReady().then(() => {
  // V25: Explicitly deny all unneeded browser permissions (camera, mic, notifications handled natively, geolocation, etc.)
  if (session && session.defaultSession && typeof session.defaultSession.setPermissionRequestHandler === 'function') {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
  }

  // V17: Clean up previous AppImage backup only after new version starts cleanly
  if (IS_LINUX && process.env.APPIMAGE) {
    try {
      const bak = `${process.env.APPIMAGE}.bak`;
      if (fs.existsSync(bak)) fs.unlinkSync(bak);
    } catch {}
  }

  appendLogFile('info', `Velt v${app.getVersion()} started on ${DISTRO_NAME} (${process.platform})`);
  loadAuthSessionFromDisk();
  createTray();
  createWindow();
  setTimeout(() => verifySavedAuthToken(), 2500);
  setTimeout(() => migrateLegacyScheduledCleanup(), 4000);

  setTimeout(() => checkForUpdates(false), 1500);
  setInterval(() => { if (!requiredUpdateInfo) checkForUpdates(false); }, UPDATE_CHECK_INTERVAL_MS);

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { isQuitting = true; flushLogBuffer(); });
app.on('window-all-closed', () => {
  if (activeChild) cancelActiveAction();
  if (process.platform !== 'darwin') app.quit();
});
