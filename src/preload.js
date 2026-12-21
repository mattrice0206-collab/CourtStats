const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('courtstats', {
  platform: process.platform,
  openStats: () => ipcRenderer.send('open-stats'),
  writeLive: (data) => ipcRenderer.send('write-live', data)
});
