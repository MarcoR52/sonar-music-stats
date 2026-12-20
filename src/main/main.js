// Sonar — desktop app (Electron main process).
// The interface and the data are served through a private `sonar://` protocol: no network port is ever opened.
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  nativeImage,
} = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RENDERER = path.join(__dirname, '..', 'renderer');
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.ico');
// After a quiet update (installed while the window was closed) Sonar comes back to the tray, not to the screen.
const fs = require('node:fs');
let startHidden = process.argv.includes('--hidden');

// A custom data folder (tests, screenshots) also isolates Electron's own files from the installed app.
const isolated = !!process.env.SONAR_DATA_DIR;
if (isolated) app.setPath('userData', process.env.SONAR_DATA_DIR);
if (!process.env.SONAR_SCREENSHOTS && !app.requestSingleInstanceLock()) app.quit();
// A window covered by others stops painting: the screenshots would repeat the previous section.
if (process.env.SONAR_SCREENSHOTS) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// Data lives in the user's profile (%APPDATA%\Sonar), set before the server modules load.
process.env.SONAR_DATA_DIR = process.env.SONAR_DATA_DIR || app.getPath('userData');
const api = require('../server/api');
const HIDDEN_MARK = path.join(process.env.SONAR_DATA_DIR, 'reopen-hidden');
if (fs.existsSync(HIDDEN_MARK)) {
  startHidden = true;
  fs.rmSync(HIDDEN_MARK, { force: true });
}
const settings = require('../server/settings');

protocol.registerSchemesAsPrivileged([
  { scheme: 'sonar', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let win = null;
let tray = null;
let quitting = false;
let updater = null;
let updateReady = null;
let quietTimer = null;

function serve(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) {
    return api
      .handle(request.method, url, () => request.text())
      .then(
        ({ status, body }) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }),
      );
  }
  // Covers as if they were Sonar's own files: the share image of Wrapped can only be exported that way.
  if (url.pathname === '/art') {
    const art = url.searchParams.get('u') || '';
    if (!api.knownArt(art)) return new Response('Not found', { status: 404 });
    const load = (u) => net.fetch(u, { signal: AbortSignal.timeout(20000) });
    const big = url.searchParams.has('big')
      ? load(api.bigArt(art)).then(
          (r) => (r.ok ? r : load(art)),
          () => load(art),
        )
      : load(art);
    // only pictures: nothing else may come in as if it were a file of Sonar
    return big.then(
      (r) => (/^image\/(?!svg)/.test(r.headers.get('content-type') || '') ? r : new Response('Not a picture', { status: 415 })),
      () => new Response('Not available', { status: 502 }),
    );
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const file = path.normalize(path.join(RENDERER, rel));
  if (!file.startsWith(RENDERER + path.sep)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1768, Math.round(area.width * 0.92)),
    height: Math.min(959, Math.round(area.height * 0.92)),
    minWidth: 1100,
    minHeight: 680,
    center: true,
    show: false,
    title: 'Sonar',
    icon: ICON,
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.loadURL('sonar://app/');
  win.once('ready-to-show', () => {
    if (!startHidden) win.show();
  });
  // Closing the window keeps Sonar in the tray, so it keeps recording what plays on this PC.
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('hide', planQuietUpdate);
  win.on('show', () => clearTimeout(quietTimer));
  // Links to other sites open in the browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('sonar://')) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  win.show();
  win.focus();
}

function createTray() {
  const t = (en, es) => (settings.get('language') === 'es' ? es : en);
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.setToolTip('Sonar');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('Open Sonar', 'Abrir Sonar'), click: showWindow },
      { label: t('Sync now', 'Sincronizar ahora'), click: () => api.handle('POST', new URL('sonar://app/api/sync'), async () => '') },
      { type: 'separator' },
      {
        label: t('Quit', 'Salir'),
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

function applyLaunchAtLogin() {
  if (!app.isPackaged || isolated) return;
  app.setLoginItemSettings({ openAtLogin: settings.get('launchAtLogin') === '1', args: ['--hidden'] });
}

ipcMain.handle('backup', async () => {
  const stamp = new Date().toISOString().slice(0, 10);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: `sonar-backup-${stamp}.db`,
    filters: [{ name: 'Sonar backup', extensions: ['db'] }],
  });
  if (canceled || !filePath) return { saved: false };
  try {
    api.backupTo(filePath);
    return { saved: true, filePath };
  } catch (e) {
    return { saved: false, error: e.message };
  }
});
ipcMain.handle('set-launch-at-login', (e, on) => {
  settings.set('launchAtLogin', on ? '1' : '0');
  applyLaunchAtLogin();
  return on;
});
ipcMain.handle('app-info', () => ({ version: app.getVersion(), dataDir: api.DATA_DIR, updateReady }));
ipcMain.handle('install-update', () => installUpdate(false));

// A downloaded update is installed when Sonar quits. Sonar rarely quits (it lives in the tray and Windows
// shutting down gives it no time), so: with the window open the user gets a button to restart now, and with
// the window closed for a few minutes it installs on its own and comes back to the tray.
function installUpdate(quiet) {
  if (!updater || !updateReady) return false;
  if (quiet) fs.writeFileSync(HIDDEN_MARK, '1');
  quitting = true;
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
}
function planQuietUpdate() {
  clearTimeout(quietTimer);
  if (!updateReady || !win || win.isVisible()) return;
  quietTimer = setTimeout(() => {
    if (win && !win.isVisible()) installUpdate(true);
  }, 3 * 60000);
}
ipcMain.handle('open-data-folder', () => shell.openPath(api.DATA_DIR));

async function captureScreenshots(dir) {
  const fs = require('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  win.setSize(1600, 1000);
  win.center();
  win.show();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  const lang = process.env.SONAR_LANG || 'en';
  await win.webContents.executeJavaScript(
    `fetch('/api/settings',{method:'POST',body:JSON.stringify({language:'${lang}'})}).then(()=>location.reload())`,
  );
  await wait(1500);
  for (const [name, hash] of (process.env.SONAR_ROUTES || 'overview,top,habits,discover,wrapped,settings')
    .split(',')
    .map((r) => [r, `#/${r}`])) {
    await win.webContents.executeJavaScript(
      `localStorage.setItem('sonar-period', JSON.stringify({unit:'${process.env.SONAR_UNIT || 'month'}'})); location.hash='${hash}'; true`,
    );
    await wait(2200);
    // The story is captured on one of its screens instead of its cover.
    if (name === 'wrapped') {
      await win.webContents.executeJavaScript("typeof wrActive === 'object' && wrActive?.show('summary'); true");
      await wait(400);
    }
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name}${lang === 'en' ? '' : `.${lang}`}.png`), img.toPNG());
  }
  quitting = true;
  app.quit();
}

// A second launch opens the window, unless it is a start with Windows (`--hidden`): that one stays in the tray.
app.on('second-instance', (e, argv) => {
  if (!argv.includes('--hidden')) showWindow();
});
app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  app.setAppUserModelId('io.github.marcor52.sonar');
  protocol.handle('sonar', serve);
  // Sonar only needs to copy an image and fill the screen: camera, microphone, location and the rest are refused.
  const allowed = new Set(['clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.has(permission));
  if (safeStorage.isEncryptionAvailable())
    settings.useVault({ encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b) });
  createWindow();
  createTray();
  applyLaunchAtLogin();
  // Development: `npm run screenshots` captures every section into docs/screenshots and quits.
  if (process.env.SONAR_SCREENSHOTS) return captureScreenshots(process.env.SONAR_SCREENSHOTS);
  api.startBackground();
  if (app.isPackaged && !isolated) {
    const { autoUpdater } = require('electron-updater');
    updater = autoUpdater;
    autoUpdater.on('update-downloaded', (info) => {
      updateReady = info.version;
      if (win && !win.isDestroyed()) win.webContents.send('update-ready', updateReady);
      planQuietUpdate();
    });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600000);
  }
});
