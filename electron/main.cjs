// Desktop shell for Idle Trade Wind.
// The game itself is the web build in dist/; this file only opens a window on it.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');

const fs = require('node:fs');

const DEV_URL = process.env.LTW_DEV_URL || '';

// The game used to be called Little Trade Winds. The folder that holds a player's saved worlds is
// named after the app, so after the rename an existing player would find an empty game. If this
// app's own folder has never been used and an old one exists, keep using the old one.
function keepOldSaves() {
  try {
    if (process.argv.some((a) => a.startsWith('--user-data-dir'))) return;
    const mine = app.getPath('userData');
    if (fs.existsSync(path.join(mine, 'Local Storage'))) return;
    for (const old of ['Little Trade Winds', 'little-trade-winds']) {
      const dir = path.join(app.getPath('appData'), old);
      if (dir !== mine && fs.existsSync(path.join(dir, 'Local Storage'))) { app.setPath('userData', dir); return; }
    }
  } catch { /* a fresh start is the worst that can happen */ }
}
keepOldSaves();

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#060d18',
    title: 'Idle Trade Wind',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);

  // F11 toggles fullscreen, Ctrl/Cmd+Shift+I opens the developer tools
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key.toLowerCase() === 'i' && input.shift && (input.control || input.meta)) {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
  // the game never navigates away; open any stray link in the real browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.once('ready-to-show', () => win.show());

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => app.quit());
