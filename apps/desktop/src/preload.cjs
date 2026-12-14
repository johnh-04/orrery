// Bridge between the sandboxed renderer (packages/core) and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orreryNative', {
  platform: process.platform,
  storeGet: (key) => ipcRenderer.invoke('store:get', key),
  storeSet: (key, value) => ipcRenderer.invoke('store:set', key, value),
  saveScreenshot: (dataUrl, suggestedName) =>
    ipcRenderer.invoke('screenshot:save', dataUrl, suggestedName),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, action) => cb(action)),
  onUpdateAvailable: (cb) => ipcRenderer.on('update:available', (_e, info) => cb(info)),
  onUpdateDownloaded: (cb) => ipcRenderer.on('update:downloaded', (_e, info) => cb(info)),
  installUpdate: () => ipcRenderer.send('update:install'),
  toggleFullscreen: () => ipcRenderer.send('window:fullscreen'),
  toggleMaximize: () => ipcRenderer.send('window:maximize'),
});
