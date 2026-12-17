const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('velt', {
  window: {
    minimize: () => ipcRenderer.send('win-minimize'),
    toggleMaximize: () => ipcRenderer.send('win-maximize'),
    close: () => ipcRenderer.send('win-close')
  },
  getMeta: () => ipcRenderer.invoke('app-meta'),
  getLocales: () => ipcRenderer.invoke('app-locales'),
  isAdmin: () => ipcRenderer.invoke('app-is-admin'),
  relaunchAdmin: () => ipcRenderer.invoke('app-relaunch-admin'),
  checkEnv: () => ipcRenderer.invoke('env-check'),
  checkWinget: () => ipcRenderer.invoke('winget-check'),
  repairWinget: () => ipcRenderer.invoke('winget-repair'),
  getSettings: () => ipcRenderer.invoke('settings-get'),
  setSettings: (patch) => ipcRenderer.invoke('settings-set', patch),

  // Actions & Task Queue
  runAction: (actionId) => ipcRenderer.invoke('run-action', actionId),
  cancelAction: () => ipcRenderer.invoke('cancel-action'),
  queue: {
    get: () => ipcRenderer.invoke('queue-get'),
    clear: () => ipcRenderer.invoke('queue-clear'),
    remove: (jobId) => ipcRenderer.invoke('queue-remove', jobId),
    onUpdate: (cb) => ipcRenderer.on('queue-state', (_, data) => cb(data))
  },

  // Reversible Tweaks
  tweaks: {
    listBackups: () => ipcRenderer.invoke('tweak-list-backups'),
    apply: (tweakId) => ipcRenderer.invoke('tweak-apply', tweakId),
    restore: (tweakId) => ipcRenderer.invoke('tweak-restore', tweakId)
  },

  // Packages (Winget, Upgrades, Export/Import, Configure Profiles, Scoop/Choco)
  wingetApp: (mode, id) => ipcRenderer.invoke('winget-app', { mode, id }),
  wingetBatch: (ids) => ipcRenderer.invoke('winget-batch', ids),
  wingetSearch: (query) => ipcRenderer.invoke('winget-search', query),
  wingetUpgrades: () => ipcRenderer.invoke('winget-upgrades-list'),
  wingetUpgradeBatch: (ids) => ipcRenderer.invoke('winget-upgrade-batch', ids),
  wingetIgnoredGet: () => ipcRenderer.invoke('winget-ignored-get'),
  wingetIgnoredToggle: (id) => ipcRenderer.invoke('winget-ignored-toggle', id),
  wingetExport: () => ipcRenderer.invoke('winget-export'),
  wingetImport: () => ipcRenderer.invoke('winget-import'),
  wingetConfigureApply: (profileId) => ipcRenderer.invoke('winget-configure-apply', profileId),
  wingetConfigureExport: (profileId) => ipcRenderer.invoke('winget-configure-export', profileId),
  altPkgCheck: () => ipcRenderer.invoke('alt-pkg-check'),
  altPkgInstallMgr: (mgr) => ipcRenderer.invoke('alt-pkg-install-mgr', mgr),
  altPkgRun: (mgr, mode, pkgName) => ipcRenderer.invoke('alt-pkg-run', { mgr, mode, pkgName }),

  // Games
  games: {
    scan: () => ipcRenderer.invoke('games-scan'),
    pickExe: () => ipcRenderer.invoke('games-pick-exe'),
    pickFolder: () => ipcRenderer.invoke('games-pick-folder'),
    addCustom: (game) => ipcRenderer.invoke('games-add-custom', game),
    updateCustom: (game) => ipcRenderer.invoke('games-update-custom', game),
    removeCustom: (id) => ipcRenderer.invoke('games-remove-custom', id),
    updateMeta: (id, meta) => ipcRenderer.invoke('games-update-meta', { id, meta }),
    setModFolder: (id) => ipcRenderer.invoke('games-set-mod-folder', id),
    clearModFolder: (id) => ipcRenderer.invoke('games-clear-mod-folder', id),
    launch: (id) => ipcRenderer.invoke('games-launch', id),
    openFolder: (id) => ipcRenderer.invoke('games-open-folder', id),
    openModFolder: (id) => ipcRenderer.invoke('games-open-mod-folder', id)
  },

  // System, Temp, Prefetch, Disk, Scheduled Cleanup
  scanTemp: () => ipcRenderer.invoke('temp-scan'),
  cleanTemp: () => ipcRenderer.invoke('temp-clean'),
  openTempFolder: () => ipcRenderer.invoke('open-temp-folder'),
  scanPrefetch: () => ipcRenderer.invoke('prefetch-scan'),
  cleanPrefetch: () => ipcRenderer.invoke('prefetch-clean'),
  openPrefetchFolder: () => ipcRenderer.invoke('open-prefetch-folder'),
  analyzeDisk: () => ipcRenderer.invoke('disk-analyze'),
  schedStatus: () => ipcRenderer.invoke('sched-status'),
  schedEnable: (config) => ipcRenderer.invoke('sched-enable', config),
  schedDisable: () => ipcRenderer.invoke('sched-disable'),

  // Network & Hardware
  netSetDns: (preset) => ipcRenderer.invoke('net-dns-set', preset),
  netIpInfo: () => ipcRenderer.invoke('net-ip-info'),
  netPing: (host) => ipcRenderer.invoke('net-ping', host),
  netTracert: (host) => ipcRenderer.invoke('net-tracert', host),
  netRestartAdapter: () => ipcRenderer.invoke('net-restart-adapter'),
  hwInfo: () => ipcRenderer.invoke('hw-info'),

  // Logs & Diagnostics
  openLogFolder: () => ipcRenderer.invoke('open-log-folder'),
  getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),

  // External & System URIs
  openSpotify: () => ipcRenderer.invoke('open-spotify'),
  openSystemUri: (uri) => ipcRenderer.invoke('open-system-uri', uri),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // Streams
  onOutput: (cb) => ipcRenderer.on('runner-output', (_, data) => cb(data)),
  onStatus: (cb) => ipcRenderer.on('runner-status', (_, data) => cb(data)),

  // GitHub Auth (System Browser OAuth)
  auth: {
    get: () => ipcRenderer.invoke('auth-get'),
    login: () => ipcRenderer.invoke('auth-login'),
    cancelLogin: () => ipcRenderer.invoke('auth-cancel'),
    logout: () => ipcRenderer.invoke('auth-logout'),
    onChange: (cb) => ipcRenderer.on('auth-changed', (_, data) => cb(data)),
    onPending: (cb) => ipcRenderer.on('auth-pending', (_, data) => cb(data))
  },

  // Custom Setup Templates, Community, Official & Admin
  templates: {
    list: () => ipcRenderer.invoke('templates-list'),
    fetchCommunity: () => ipcRenderer.invoke('templates-community'),
    publish: (tpl) => ipcRenderer.invoke('templates-publish', tpl),
    updateCloud: (tpl) => ipcRenderer.invoke('templates-update-cloud', tpl),
    deleteCloud: (id) => ipcRenderer.invoke('templates-delete-cloud', id),
    resetOfficial: () => ipcRenderer.invoke('templates-official-reset'),
    workerHealth: () => ipcRenderer.invoke('worker-health'),
    save: (tpl) => ipcRenderer.invoke('templates-save', tpl),
    delete: (id) => ipcRenderer.invoke('templates-delete', id),
    exportJson: (tpl) => ipcRenderer.invoke('templates-export', tpl),
    exportPs1: (tpl) => ipcRenderer.invoke('templates-export-ps1', tpl),
    importJson: () => ipcRenderer.invoke('templates-import'),
    apply: (tpl) => ipcRenderer.invoke('templates-apply', tpl)
  },
  getChangelog: () => ipcRenderer.invoke('app-changelog'),

  // Auto-Updater
  updater: {
    checkUpdate: () => ipcRenderer.invoke('app-check-update'),
    installUpdate: () => ipcRenderer.invoke('app-install-update'),
    onUpdateRequired: (cb) => ipcRenderer.on('update-required', (_, info) => cb(info)),
    onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_, prog) => cb(prog)),
    onUpdateError: (cb) => ipcRenderer.on('update-error', (_, err) => cb(err))
  }
});
