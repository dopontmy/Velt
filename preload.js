const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('velt', {
  window: {
    minimize: () => ipcRenderer.send('win-minimize'),
    toggleMaximize: () => ipcRenderer.send('win-maximize'),
    close: () => ipcRenderer.send('win-close')
  },
  getMeta: () => ipcRenderer.invoke('app-meta'),
  isAdmin: () => ipcRenderer.invoke('app-is-admin'),
  relaunchAdmin: () => ipcRenderer.invoke('app-relaunch-admin'),
  checkEnv: () => ipcRenderer.invoke('env-check'),
  runAction: (actionId) => ipcRenderer.invoke('run-action', actionId),
  wingetApp: (mode, id) => ipcRenderer.invoke('winget-app', { mode, id }),
  wingetBatch: (ids) => ipcRenderer.invoke('winget-batch', ids),
  wingetSearch: (query) => ipcRenderer.invoke('winget-search', query),
  games: {
    scan: () => ipcRenderer.invoke('games-scan'),
    pickExe: () => ipcRenderer.invoke('games-pick-exe'),
    addCustom: (game) => ipcRenderer.invoke('games-add-custom', game),
    updateCustom: (game) => ipcRenderer.invoke('games-update-custom', game),
    removeCustom: (id) => ipcRenderer.invoke('games-remove-custom', id),
    launch: (id) => ipcRenderer.invoke('games-launch', id),
    openFolder: (id) => ipcRenderer.invoke('games-open-folder', id)
  },
  cancelAction: () => ipcRenderer.invoke('cancel-action'),
  scanTemp: () => ipcRenderer.invoke('temp-scan'),
  cleanTemp: () => ipcRenderer.invoke('temp-clean'),
  openTempFolder: () => ipcRenderer.invoke('open-temp-folder'),
  scanPrefetch: () => ipcRenderer.invoke('prefetch-scan'),
  cleanPrefetch: () => ipcRenderer.invoke('prefetch-clean'),
  openPrefetchFolder: () => ipcRenderer.invoke('open-prefetch-folder'),
  openSpotify: () => ipcRenderer.invoke('open-spotify'),
  openSystemUri: (uri) => ipcRenderer.invoke('open-system-uri', uri),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onOutput: (cb) => ipcRenderer.on('runner-output', (_, data) => cb(data)),
  onStatus: (cb) => ipcRenderer.on('runner-status', (_, data) => cb(data)),
  updater: {
    checkUpdate: () => ipcRenderer.invoke('app-check-update'),
    installUpdate: () => ipcRenderer.invoke('app-install-update'),
    onUpdateRequired: (cb) => ipcRenderer.on('update-required', (_, info) => cb(info)),
    onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_, prog) => cb(prog)),
    onUpdateError: (cb) => ipcRenderer.on('update-error', (_, err) => cb(err))
  }
});
