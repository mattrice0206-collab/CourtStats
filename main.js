const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const path = require('path');

let mainWindow;
let statsWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 920,
    minWidth: 860,
    minHeight: 700,
    title: 'CourtStats — Tracker',
    backgroundColor: '#0b0e11',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'src/preload.js')
    },
    show: false,
    autoHideMenuBar: true
  });

  mainWindow.loadFile(path.join(__dirname, 'src/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === '' || url === 'about:blank') return { action: 'allow' };
    if (url.startsWith('file:') && url.endsWith('baseball.html#stats')) return { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 800, autoHideMenuBar: true } };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (statsWindow && !statsWindow.isDestroyed()) {
      statsWindow.close();
    }
  });
}

function openStatsWindow() {
  if (statsWindow && !statsWindow.isDestroyed()) {
    statsWindow.focus();
    return;
  }
  statsWindow = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'CourtStats — Broadcast Stats',
    backgroundColor: '#0a0e14',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    },
    autoHideMenuBar: true
  });
  statsWindow.loadFile(path.join(__dirname, 'src/stats.html'));
  statsWindow.on('closed', () => {
    statsWindow = null;
  });
}

// Live game file for other software (see INTEGRATION.md)
ipcMain.on('write-live', (_event, data) => {
  try {
    const fs = require('fs');
    const dir = path.join(app.getPath('documents'), 'CourtStats');
    const file = path.join(dir, 'live.json');
    const json = JSON.stringify(data, null, 2);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + '.tmp', json);
    try { fs.renameSync(file + '.tmp', file); }
    catch (e) { fs.writeFileSync(file, json); } // file was busy
  } catch (e) { console.error('Live file not written:', e.message); }
});

ipcMain.on('open-stats', () => {
  openStatsWindow();
});

const template = [
  {
    label: 'File',
    submenu: [
      {
        label: 'Open Broadcast Stats',
        accelerator: 'CmdOrCtrl+S',
        click: () => openStatsWindow()
      },
      { type: 'separator' },
      { role: 'quit', label: 'Quit CourtStats' }
    ]
  },
  {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' }
    ]
  },
  {
    label: 'View',
    submenu: [
      { role: 'reload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' }
    ]
  }
];

// Asks before updating: now, later, or skip this version
function checkForUpdate() {
  const { dialog } = require('electron'), fs = require('fs'), path = require('path');
  const { autoUpdater } = require('electron-updater');
  const skipFile = path.join(app.getPath('userData'), 'skipped-update.txt');
  const bar = value => BrowserWindow.getAllWindows().forEach(w => w.setProgressBar(value));
  const ask = (message, detail, buttons) => dialog.showMessageBox({ type: 'info', title: 'CourtStats update',
    message, detail, buttons, defaultId: 0, cancelId: 1, noLink: true });
  autoUpdater.autoDownload = false;
  let downloading = false;
  autoUpdater.on('update-available', async info => {
    let skipped = '';
    try { skipped = fs.readFileSync(skipFile, 'utf8'); } catch (e) {}
    if (skipped === info.version) return;
    const { response } = await ask(`CourtStats ${info.version} is available`,
      `You have ${app.getVersion()}. The download runs in the background.`, ['Update now', 'Later', 'Skip this version']);
    if (response === 2) fs.writeFileSync(skipFile, info.version);
    if (response !== 0) return;
    downloading = true;
    autoUpdater.downloadUpdate().catch(e => { bar(-1); dialog.showErrorBox('Update failed', e.message); });
  });
  autoUpdater.on('download-progress', p => bar(p.percent / 100));
  autoUpdater.on('update-downloaded', async () => {
    bar(-1);
    if (!downloading) return;
    const { response } = await ask('Update ready', 'Restart to install it now, or it installs when you close CourtStats.',
      ['Restart now', 'When I close']);
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', e => console.error('Update check failed:', e.message));
  autoUpdater.checkForUpdates().catch(e => console.error('Update check failed:', e.message));
}

app.whenReady().then(() => {
  // Downloads a newer GitHub release in the background and installs it on quit
  // Automatic updates on a Mac need a paid Apple certificate
  if (app.isPackaged && process.platform !== 'darwin') {
    checkForUpdate();
  }
  if (process.platform === 'darwin') template.unshift({ role: 'appMenu' });
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
