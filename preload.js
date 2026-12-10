const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spotiPulse', {
  window: {
    minimize: () => ipcRenderer.send('win-minimize'),
    toggleMaximize: () => ipcRenderer.send('win-maximize'),
    close: () => ipcRenderer.send('win-close')
  },
  getVersion: () => ipcRenderer.invoke('app-version'),
  checkEnv: () => ipcRenderer.invoke('env-check'),
  runAction: (actionId) => ipcRenderer.invoke('run-action', actionId),
  cancelAction: () => ipcRenderer.invoke('cancel-action'),
  openSpotify: () => ipcRenderer.invoke('open-spotify'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onOutput: (cb) => ipcRenderer.on('runner-output', (_, data) => cb(data)),
  onStatus: (cb) => ipcRenderer.on('runner-status', (_, data) => cb(data))
});
