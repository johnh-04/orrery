// Orrery — Electron main process (macOS + Windows)
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const Store = require('electron-store');
const { autoUpdater } = require('electron-updater');

const isMac = process.platform === 'darwin';
const DEV_URL = process.env.ORRERY_DEV_URL;
const WEB_ROOT = path.join(__dirname, '..', 'web');
const store = new Store({ name: 'orrery' });

// Serve the web build from app://orrery/ — a privileged, secure scheme so that ES modules,
// fetch() of JSON/KTX2/WASM and the KTX2 transcoder all work (they do not over file://).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

/** @type {BrowserWindow | null} */
let win = null;

function send(action) {
  win?.webContents.send('menu', action);
}

function createWindow() {
  const s = store.get('windowState', {
    width: 1440,
    height: 900,
    isMaximized: false,
    isFullScreen: false,
  });
  win = new BrowserWindow({
    x: s.x,
    y: s.y,
    width: s.width,
    height: s.height,
    minWidth: 800,
    minHeight: 560,
    backgroundColor: '#02040b',
    title: 'Orrery',
    show: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 14, y: 12 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (s.isMaximized) win.maximize();
  if (s.isFullScreen) win.setFullScreen(true);
  win.once('ready-to-show', () => win?.show());

  // Smoke test (CI / local): ORRERY_SMOKE_TEST=/path/shot.png captures the window after 10 s and quits
  const smoke = process.env.ORRERY_SMOKE_TEST;
  if (smoke) {
    win.webContents.on('console-message', (e) => console.log('[renderer]', e.message ?? e));
    // optional script run before the capture, e.g. ORRERY_SMOKE_EVAL="orrery.flyTo('saturn')"
    if (process.env.ORRERY_SMOKE_EVAL)
      setTimeout(
        () => void win?.webContents.executeJavaScript(process.env.ORRERY_SMOKE_EVAL),
        4000,
      );
    setTimeout(
      async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(smoke, img.toPNG());
        app.exit(0);
      },
      Number(process.env.ORRERY_SMOKE_MS) || 10000,
    );
  }

  const save = () => {
    if (!win) return;
    const b = win.getNormalBounds();
    store.set('windowState', {
      ...b,
      isMaximized: win.isMaximized(),
      isFullScreen: win.isFullScreen(),
    });
  };
  win.on('close', save);
  win.on('resized', save);
  win.on('moved', save);
  win.on('closed', () => (win = null));

  // external links open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadURL('app://orrery/index.html');
}

function buildMenu() {
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(isMac
      ? [
          {
            label: 'Orrery',
            submenu: [
              { label: 'About Orrery', click: () => send('about') },
              { type: 'separator' },
              { label: 'Preferences…', accelerator: 'Cmd+,', click: () => send('preferences') },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Save Screenshot…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('screenshot'),
        },
        {
          label: 'Photo Mode',
          accelerator: 'P',
          registerAccelerator: false,
          click: () => send('photo'),
        },
        ...(isMac
          ? []
          : [
              { type: 'separator' },
              { label: 'Settings…', accelerator: 'Ctrl+,', click: () => send('preferences') },
              { type: 'separator' },
              { role: 'quit' },
            ]),
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Search…',
          accelerator: 'CmdOrCtrl+F',
          registerAccelerator: false,
          click: () => send('search'),
        },
        {
          label: 'Overview',
          accelerator: 'Esc',
          registerAccelerator: false,
          click: () => send('overview'),
        },
        { label: 'Now', accelerator: 'N', registerAccelerator: false, click: () => send('now') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged
          ? []
          : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Orrery on GitHub',
          click: () => void shell.openExternal('https://github.com/johnh-04/orrery'),
        },
        ...(isMac ? [] : [{ label: 'About Orrery', click: () => send('about') }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('store:get', (_e, key) => {
  const v = store.get(`prefs.${key}`);
  return typeof v === 'string' ? v : null;
});
ipcMain.handle('store:set', (_e, key, value) => {
  store.set(`prefs.${key}`, String(value));
});
ipcMain.handle('screenshot:save', async (_e, dataUrl, suggestedName) => {
  if (!win) return null;
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Save Screenshot',
    defaultPath: path.join(app.getPath('pictures'), suggestedName),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (canceled || !filePath) return null;
  const b64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
  await fs.promises.writeFile(filePath, Buffer.from(b64, 'base64'));
  return filePath;
});
ipcMain.on('window:fullscreen', () => win?.setFullScreen(!win.isFullScreen()));
ipcMain.on('window:maximize', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('update:install', () => autoUpdater.quitAndInstall());

function setupUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.on('update-available', (info) =>
    win?.webContents.send('update:available', { version: info.version }),
  );
  autoUpdater.on('update-downloaded', (info) =>
    win?.webContents.send('update:downloaded', { version: info.version }),
  );
  autoUpdater.on('error', (err) => console.warn('auto-update:', err?.message ?? err));
  void autoUpdater.checkForUpdates().catch(() => undefined);
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(WEB_ROOT, rel));
    if (!file.startsWith(WEB_ROOT)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  buildMenu();
  createWindow();
  setupUpdates();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
