const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('courtstats', {
  platform: process.platform,
  openStats: () => ipcRenderer.send('open-stats')
});
