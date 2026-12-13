// Desktop shell for Idle Trade Wind.
// The game itself is the web build in dist/; this file only opens a window on it.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');

const fs = require('node:fs');
const { sweepOldVersions, WHEN } = require('./old-versions.cjs');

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
/** "2026-12-13-1310_49f131f": when this build was made (Korean time) and from which commit; '' when run from the source */
function buildStamp() {
  if (process.env.LTW_BUILD) return process.env.LTW_BUILD;
  try { return require('../package.json').ltwBuild || ''; } catch { return ''; }
}
/** the game's own version (app.getVersion() answers with Electron's when the game is started without its package) */
function gameVersion() {
  try { return require('../package.json').version || app.getVersion(); } catch { return app.getVersion(); }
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

// Old copies of the game left where they were downloaded (Issue 23): a little after the window opens, look in the
// folder this game was started from, in Downloads and on the Desktop, and ask whether to clear them away. Nothing is
// removed without a yes, and then only to the Recycle Bin. The rules are in old-versions.cjs.
// (Windows only. Elsewhere it runs only when LTW_SWEEP_DIRS names the folders to look in — for trying it out.)
let swept = false;
function lookForOldVersions(win) {
  if (swept || win.isDestroyed()) return;
  swept = true;
  const asked = process.env.LTW_SWEEP_DIRS;
  if (process.platform !== 'win32' && !asked) return;
  const place = (name) => { try { return app.getPath(name); } catch { return ''; } };
  // a portable .exe unpacks itself to a temporary folder and runs from there: the file the player started is this one
  const self = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const dirs = asked ? asked.split(path.delimiter) : [process.env.PORTABLE_EXECUTABLE_DIR, place('downloads'), place('desktop')];
  sweepOldVersions({
    dirs: dirs.filter(Boolean),
    self,
    me: { version: gameVersion(), when: (WHEN.exec(buildStamp().split('_')[0]) || [''])[0], test: TEST_BUILD },
    lang: app.getLocale().toLowerCase().startsWith('ko') ? 'ko' : 'en',
    fs,
    memoryFile: path.join(app.getPath('userData'), 'old-versions.json'),
    ask: (options) => (win.isDestroyed() ? Promise.resolve(options.cancelId) : dialog.showMessageBox(win, options).then((r) => r.response)),
    trash: (file) => shell.trashItem(file),
    reveal: (file) => shell.showItemInFolder(file),
  }).catch((err) => console.warn('could not look for old versions', err));
}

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
  win.once('ready-to-show', () => {
    win.show();
    setTimeout(() => lookForOldVersions(win), 2500);
  });
  // say which game this is in the title bar, so that two of them are never mistaken for one another
  const title = TEST_BUILD ? `Idle Trade Wind — test build${buildStamp() ? ' ' + buildStamp() : ''}` : `Idle Trade Wind ${gameVersion()}`;
  win.on('page-title-updated', (event) => { event.preventDefault(); win.setTitle(title); });
  win.setTitle(title);

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

// One game at a time on one set of saved worlds: a second copy started beside the first cannot open the saves (the
// first holds them) and would show an empty sea. A portable .exe takes 5-15 seconds to appear, which invites a second
// double-click; that second start now brings the first window forward and goes away.
// (The lock belongs to the folder of saved worlds chosen above, so a test build and the installed game can still run
// side by side.)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}
app.on('window-all-closed', () => app.quit());
