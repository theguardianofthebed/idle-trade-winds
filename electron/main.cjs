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

// A test build (made each night from the working branch, see .github/workflows/test-build-windows.yml)
// keeps its saved worlds in a folder of its own. A newer game rewrites a world in its newer form, which
// the installed, older game could no longer read and would throw away; kept apart, trying tomorrow's game
// can never cost the player the world they have grown. On its first run the test build starts from a
// copy of the installed game's worlds.
function channel() {
  if (process.env.LTW_CHANNEL) return process.env.LTW_CHANNEL;
  try { return require('../package.json').ltwChannel || ''; } catch { return ''; }
}
function buildStamp() {
  try { return require('../package.json').ltwBuild || ''; } catch { return ''; }
}
const TEST_BUILD = channel() === 'test';
function testBuildSaves() {
  if (process.argv.some((a) => a.startsWith('--user-data-dir'))) return;
  const appData = app.getPath('appData');
  const mine = path.join(appData, 'Idle Trade Wind (test build)');
  try {
    if (!fs.existsSync(mine)) {
      fs.mkdirSync(mine, { recursive: true });
      for (const name of ['Idle Trade Wind', 'Little Trade Winds', 'little-trade-winds']) {
        const from = path.join(appData, name);
        if (!fs.existsSync(path.join(from, 'Local Storage'))) continue;
        // only the saved worlds and settings: the page's own storage
        for (const part of ['Local Storage', 'IndexedDB']) {
          if (fs.existsSync(path.join(from, part))) fs.cpSync(path.join(from, part), path.join(mine, part), { recursive: true });
        }
        break;
      }
    }
  } catch { /* a copy that failed only means the test build begins with a new world */ }
  try { fs.mkdirSync(mine, { recursive: true }); } catch { /* setPath below will say so */ }
  app.setPath('userData', mine);
}
if (TEST_BUILD) testBuildSaves();
else keepOldSaves();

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
  if (TEST_BUILD) {
    // say so in the title bar, so the two games are never mistaken for one another
    const title = `Idle Trade Wind — test build${buildStamp() ? ' ' + buildStamp() : ''}`;
    win.on('page-title-updated', (event) => { event.preventDefault(); win.setTitle(title); });
    win.setTitle(title);
  }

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
