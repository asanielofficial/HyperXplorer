const { app, BrowserWindow, WebContentsView, ipcMain, session, protocol, dialog, clipboard, shell, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { Store } = require('./store');
const pages = require('./pages');
const Theme = require('../shared/theme');
const Layout = require('../shared/layout');
const { toURL, ENGINES } = require('../shared/address');

app.setName('HyperXplorer');
if (process.env.HYPERXPLORER_PROFILE) app.setPath('userData', process.env.HYPERXPLORER_PROFILE);

protocol.registerSchemesAsPrivileged([{ scheme: 'classic', privileges: { standard: true, secure: true } }]);

const UI_FILE = path.join(__dirname, '..', 'ui', 'index.html');
const MAX_TABS = 40;
let win, store, themeData, themeError = '';
const tabs = new Map(); // id -> { id, view, icon, loading, failed, hover }
let activeId = null;
let area = { x: 0, y: 0, width: 0, height: 0 };
let frozen = false;
let htmlFullscreen = false;

const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };
const active = () => tabs.get(activeId);
const theme = () => Theme.resolve(themeData, store.data);

function loadThemes() {
  themeData = require('../shared/themes.json');
  const custom = path.join(app.getPath('userData'), 'themes.json');
  try {
    themeData = Theme.merge(themeData, JSON.parse(fs.readFileSync(custom, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') themeError = `themes.json was ignored: ${e.message}`;
  }
}

// ---- tabs -----------------------------------------------------------------

function tabState(t) {
  const wc = t.view.webContents;
  let url = wc.getURL();
  if (t.failed && url.startsWith('classic://error')) url = t.failed;
  const history = wc.navigationHistory;
  return {
    id: t.id, url: url === 'classic://home/' || url === 'about:blank' ? '' : url,
    title: wc.getTitle() || 'Blank Page', icon: t.icon, loading: t.loading,
    canGoBack: history.canGoBack(), canGoForward: history.canGoForward(), zoom: Math.round(wc.getZoomFactor() * 100),
  };
}

function update() {
  if (!win || win.isDestroyed()) return;
  const list = [...tabs.values()].filter((t) => !t.view.webContents.isDestroyed()).map(tabState);
  send('tabs', { tabs: list, activeId });
  const t = list.find((x) => x.id === activeId);
  if (t) win.setTitle(`${t.title} - HyperXplorer`);
}

function layout() {
  for (const t of tabs.values()) {
    const show = t.id === activeId && !frozen;
    t.view.setVisible(show);
    if (!show) continue;
    if (htmlFullscreen) {
      const [width, height] = win.getContentSize();
      t.view.setBounds({ x: 0, y: 0, width, height });
    } else t.view.setBounds(area);
  }
}

function record(url, title) {
  if (!/^(https?|file):/i.test(url)) return;
  const history = store.data.history.filter((h) => h.url !== url);
  history.unshift({ url, title: title || url, time: Date.now() });
  store.set({ history: history.slice(0, 1000) });
}

async function fetchIcon(t, urls) {
  const url = urls.find((u) => /^(https?:|data:image\/)/i.test(u));
  if (!url) return;
  try {
    if (url.startsWith('data:')) t.icon = url.length < 200000 ? url : '';
    else {
      const res = await t.view.webContents.session.fetch(url);
      const type = res.headers.get('content-type') || '';
      const body = Buffer.from(await res.arrayBuffer());
      if (res.ok && type.startsWith('image/') && body.length < 150000) t.icon = `data:${type};base64,${body.toString('base64')}`;
    }
    update();
  } catch { /* a missing icon is not worth reporting */ }
}

// Pages may only be sent to web addresses and our own pages.
const webMayOpen = (url) => /^(https?|blob|data|about):/i.test(url) || /^classic:\/\/(home|error)/.test(url);

function wire(t) {
  const wc = t.view.webContents;
  wc.on('did-start-loading', () => { t.loading = true; update(); });
  wc.on('did-stop-loading', () => { t.loading = false; update(); });
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    t.icon = '';
    if (!d.url.startsWith('classic://error')) t.failed = '';
  });
  wc.on('did-navigate', () => update());
  wc.on('did-navigate-in-page', (_e, url, main) => { if (main) { record(url, wc.getTitle()); update(); } });
  wc.on('did-finish-load', () => { if (!t.failed) record(wc.getURL(), wc.getTitle()); update(); });
  wc.on('page-title-updated', () => update());
  wc.on('page-favicon-updated', (_e, urls) => fetchIcon(t, urls));
  wc.on('did-fail-load', (_e, code, reason, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || url.startsWith('classic:')) return; // -3: stopped or replaced
    t.failed = url;
    wc.loadURL(`classic://error/?url=${encodeURIComponent(url)}&reason=${encodeURIComponent(reason || code)}`).catch(() => {});
  });
  wc.on('render-process-gone', (_e, d) => send('status', `This tab stopped working (${d.reason}). Press Refresh.`));
  wc.on('update-target-url', (_e, url) => send('hover', url));
  wc.on('found-in-page', (_e, r) => send('found', { current: r.activeMatchOrdinal, total: r.matches }));
  wc.on('enter-html-full-screen', () => { htmlFullscreen = true; layout(); });
  wc.on('leave-html-full-screen', () => { htmlFullscreen = false; layout(); });
  wc.on('focus', () => send('page-focus'));
  wc.on('before-input-event', onKey);
  wc.on('context-menu', (_e, p) => {
    if (t.id !== activeId) return;
    send('context-menu', {
      x: p.x + area.x, y: p.y + area.y, link: p.linkURL, image: p.mediaType === 'image' ? p.srcURL : '',
      selection: p.selectionText, editable: p.isEditable,
    });
  });
  wc.on('will-navigate', (e) => {
    if (webMayOpen(e.url) || (e.url.startsWith('file:') && wc.getURL().startsWith('file:'))) return;
    e.preventDefault();
    send('status', 'Blocked a link this browser does not open: ' + e.url.slice(0, 80));
  });
  wc.on('destroyed', () => removeTab(t.id));
  // window.open and target=_blank become tabs, keeping window.opener for sign-in pop-ups.
  wc.setWindowOpenHandler((details) => {
    if (tabs.size >= MAX_TABS || !webMayOpen(details.url)) return { action: 'deny' };
    return {
      action: 'allow',
      createWindow: (options) => createTab({ options, background: details.disposition === 'background-tab' }).view.webContents,
    };
  });
}

function createTab({ url, options, background } = {}) {
  const view = new WebContentsView(options?.webContents ? { webContents: options.webContents } : {
    webPreferences: { partition: 'persist:web', sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  view.setBackgroundColor('#ffffff');
  const t = { id: view.webContents.id, view, icon: '', loading: false, failed: '' };
  tabs.set(t.id, t);
  win.contentView.addChildView(view);
  wire(t);
  if (!background || activeId === null) activeId = t.id;
  layout();
  if (url) view.webContents.loadURL(url).catch(() => {});
  update();
  return t;
}

function removeTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  const order = [...tabs.keys()];
  const index = order.indexOf(id);
  tabs.delete(id);
  if (!win || win.isDestroyed()) return;
  win.contentView.removeChildView(t.view);
  if (!t.view.webContents.isDestroyed()) t.view.webContents.close();
  if (!tabs.size) return win.close();
  if (activeId === id) {
    const rest = [...tabs.keys()];
    activeId = rest[Math.min(index, rest.length - 1)];
    htmlFullscreen = false;
    layout();
  }
  update();
}

function selectTab(id) {
  if (!tabs.has(id)) return;
  active()?.view.webContents.stopFindInPage('clearSelection');
  activeId = id;
  layout();
  update();
}

function goBack() {
  const t = active();
  if (!t) return;
  const h = t.view.webContents.navigationHistory;
  const i = h.getActiveIndex();
  // Skip the address that failed, or Back would only show the error again.
  if (t.failed && i >= 2 && h.getEntryAtIndex(i - 1)?.url === t.failed) h.goToIndex(i - 2);
  else if (h.canGoBack()) h.goBack();
}

// ---- commands from the UI ---------------------------------------------------

const actions = {
  back: goBack,
  forward: () => active()?.view.webContents.navigationHistory.goForward(),
  reload: () => {
    const t = active();
    if (!t) return;
    if (t.failed) t.view.webContents.loadURL(t.failed).catch(() => {});
    else t.view.webContents.reload();
  },
  hardReload: () => active()?.view.webContents.reloadIgnoringCache(),
  stop: () => active()?.view.webContents.stop(),
  home: () => active()?.view.webContents.loadURL(store.data.home).catch(() => {}),
  navigate: (text) => {
    const url = toURL(text, store.data.search);
    if (!url || !active()) return;
    active().view.webContents.loadURL(url).catch(() => {});
    active().view.webContents.focus();
  },
  newTab: (url) => {
    if (tabs.size >= MAX_TABS) return;
    createTab({ url: url && webMayOpen(url) ? url : store.data.home });
    if (!url) send('command', 'focusAddress');
  },
  closeTab: (id) => removeTab(id ?? activeId),
  selectTab,
  zoom: (step) => {
    const wc = active()?.view.webContents;
    if (!wc) return;
    wc.setZoomFactor(step === 0 ? 1 : Math.min(3, Math.max(0.5, wc.getZoomFactor() + step * 0.1)));
    update();
  },
  find: ({ text, forward = true, next = false }) => {
    const wc = active()?.view.webContents;
    if (!wc) return;
    if (text) wc.findInPage(text, { forward, findNext: !next });
    else wc.stopFindInPage('clearSelection');
  },
  edit: (what) => {
    const wc = active()?.view.webContents;
    if (['cut', 'copy', 'paste', 'selectAll', 'undo', 'redo'].includes(what)) wc?.[what]();
  },
  print: () => active()?.view.webContents.print(),
  savePage: async () => {
    const wc = active()?.view.webContents;
    if (!wc) return;
    const name = (wc.getTitle() || 'page').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
    const r = await dialog.showSaveDialog(win, { defaultPath: name + '.html' });
    if (!r.canceled) await wc.savePage(r.filePath, 'HTMLComplete').catch((e) => send('status', e.message));
  },
  openFile: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'] });
    if (!r.canceled) active()?.view.webContents.loadURL(pathToFileURL(r.filePaths[0]).href).catch(() => {});
  },
  viewSource: () => {
    const url = active()?.view.webContents.getURL();
    if (url && /^(https?|file):/i.test(url)) createTab({ url: 'view-source:' + url });
  },
  devTools: () => active()?.view.webContents.toggleDevTools(),
  copyText: (text) => clipboard.writeText(String(text)),
  clearData: async () => {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Delete history, cookies and temporary files?', detail: 'Favorites are kept.',
    });
    if (r.response !== 0) return;
    const ses = session.fromPartition('persist:web');
    await ses.clearStorageData();
    await ses.clearCache();
    store.set({ history: [] });
    send('settings', publicSettings());
    send('status', 'History and temporary files deleted.');
  },
  exportLayout: async ({ name, toolbars }) => {
    const safe = String(name || 'layout').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    const r = await dialog.showSaveDialog(win, { defaultPath: safe + '.hxlayout.json', filters: [{ name: 'HyperXplorer layout', extensions: ['json'] }] });
    if (r.canceled) return '';
    try {
      fs.writeFileSync(r.filePath, JSON.stringify({ hyperxplorer: 'layout', version: 1, name: String(name), toolbars: Layout.normalize(toolbars) }, null, 2));
      return r.filePath;
    } catch (e) { return { error: e.message }; }
  },
  importLayout: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'HyperXplorer layout', extensions: ['json'] }] });
    if (r.canceled) return null;
    try {
      if (fs.statSync(r.filePaths[0]).size > 200000) throw new Error('That file is too large to be a layout.');
      const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
      if (data?.hyperxplorer !== 'layout' || typeof data.toolbars !== 'object') throw new Error('That file is not a HyperXplorer layout.');
      return { name: String(data.name || path.basename(r.filePaths[0]).replace(/\.hxlayout\.json$|\.json$/i, '')).slice(0, 60), toolbars: Layout.normalize(data.toolbars) };
    } catch (e) { return { error: e.message }; }
  },
  openProfile: () => shell.openPath(app.getPath('userData')),
  focusPage: () => active()?.view.webContents.focus(),
  focusUI: () => win.webContents.focus(),
  refreshUI: () => update(),
  minimize: () => win.minimize(),
  maximize: () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
  fullscreen: () => win.setFullScreen(!win.isFullScreen()),
  close: () => win.close(),
};

function publicSettings() {
  const d = store.data;
  return {
    theme: d.theme, darkMode: d.darkMode, colour: d.colour, home: d.home, search: d.search,
    favorites: d.favorites, history: d.history.slice(0, 200),
    toolbars: Layout.normalize(d.toolbars), links: Array.isArray(d.links) ? d.links : [],
    presets: cleanPresets(d.presets),
  };
}

const cleanPresets = (list) => (Array.isArray(list) ? list : [])
  .filter((p) => p && typeof p.name === 'string' && p.name.trim())
  .map((p) => ({ name: p.name.trim().slice(0, 60), toolbars: Layout.normalize(p.toolbars) })).slice(0, 50);

const cleanLinks = (list) => list.filter((f) => f && typeof f.url === 'string')
  .map((f) => ({ url: f.url, title: String(f.title || f.url) })).slice(0, 500);

function saveSettings(patch) {
  const clean = {};
  if (typeof patch.theme === 'string') clean.theme = patch.theme;
  if (typeof patch.darkMode === 'boolean') clean.darkMode = patch.darkMode;
  if (typeof patch.colour === 'string') clean.colour = patch.colour;
  if (typeof patch.search === 'string' && ENGINES[patch.search]) clean.search = patch.search;
  if (typeof patch.home === 'string') clean.home = toURL(patch.home, store.data.search) || 'classic://home/';
  if (Array.isArray(patch.favorites)) clean.favorites = cleanLinks(patch.favorites);
  if (Array.isArray(patch.links)) clean.links = cleanLinks(patch.links);
  if (Array.isArray(patch.presets)) clean.presets = cleanPresets(patch.presets);
  if (patch.toolbars) clean.toolbars = Layout.normalize(patch.toolbars);
  store.set(clean);
  // Redraw built-in pages when something they show has changed.
  if (Object.keys(clean).some((k) => k !== 'toolbars' && k !== 'links' && k !== 'presets')) {
    for (const t of tabs.values()) if (t.view.webContents.getURL().startsWith('classic:')) t.view.webContents.reload();
  }
  send('settings', publicSettings());
}

// Shortcuts work whether the page or the toolbar has focus.
function onKey(event, input) {
  if (input.type !== 'keyDown') return;
  const mod = input.control || input.meta;
  const key = input.key.toLowerCase();
  let command = null;
  if (mod && input.shift && key === 'delete') command = 'clearData';
  else if (mod && input.shift && key === 'i') command = 'devTools';
  else if (mod && input.shift && key === 'tab') command = 'prevTab';
  else if (mod && key === 'tab') command = 'nextTab';
  else if (mod) {
    command = {
      t: 'newTab', w: 'closeTab', l: 'focusAddress', d: 'addFavorite', f: 'findBar', h: 'showHistory', i: 'showFavorites',
      o: 'openFile', s: 'savePage', p: 'print', r: input.shift ? 'hardReload' : 'reload', u: 'viewSource', ',': 'preferences',
      '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', 0: 'zoomReset',
    }[key];
  } else if (input.alt) command = { arrowleft: 'back', arrowright: 'forward', home: 'home', d: 'focusAddress' }[key];
  else command = { f5: 'reload', f6: 'focusAddress', f11: 'fullscreen', f12: 'devTools' }[key];
  if (!command) return;
  event.preventDefault();
  send('command', command);
}

function setupWebSession() {
  const ses = session.fromPartition('persist:web');
  // Look like ordinary Chrome so sites do not turn the browser away.
  ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|HyperXplorer)\/\S+/gi, ''));
  ses.protocol.handle('classic', (request) => {
    const u = new URL(request.url);
    const html = u.host === 'home' ? pages.home(theme(), store.data)
      : u.host === 'error' ? pages.error(theme(), u.searchParams.get('url') || '', u.searchParams.get('reason') || '')
        : null;
    return html === null ? new Response('Not found', { status: 404 })
      : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  const harmless = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];
  const askable = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard' };
  const granted = new Set(); // forgotten when the browser closes
  const origin = (u) => { try { return new URL(u).origin; } catch { return ''; } };
  ses.setPermissionCheckHandler((_wc, permission, from) => harmless.includes(permission) || granted.has(`${origin(from)} ${permission}`));
  ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    if (harmless.includes(permission)) return callback(true);
    const from = origin(details.requestingUrl);
    if (!askable[permission] || !from) return callback(false);
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Allow', 'Block'], defaultId: 1, cancelId: 1, message: `Allow ${from} to ${askable[permission]}?`,
    });
    if (r.response === 0) granted.add(`${from} ${permission}`);
    callback(r.response === 0);
  });
  ses.on('will-download', (_e, item) => {
    const name = item.getFilename();
    send('status', `Downloading ${name}...`);
    item.on('updated', () => {
      const total = item.getTotalBytes();
      if (total) send('status', `Downloading ${name}: ${Math.floor((item.getReceivedBytes() / total) * 100)}%`);
    });
    item.once('done', (_ev, state) => send('status', state === 'completed' ? `Downloaded ${name}` : `Download ${state}: ${name}`));
  });
}

function createWindow() {
  const b = store.data.bounds;
  const onScreen = b.x !== undefined && screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + 40 > a.y && b.y >= a.y - 10);
  win = new BrowserWindow({
    width: b.width, height: b.height, ...(onScreen ? { x: b.x, y: b.y } : {}),
    minWidth: 640, minHeight: 420, frame: false, show: false, title: 'HyperXplorer',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setMenu(null);
  const ui = win.webContents;
  ui.on('will-navigate', (e) => e.preventDefault());
  ui.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.on('before-input-event', onKey);
  win.once('ready-to-show', () => win.show());
  for (const ev of ['maximize', 'unmaximize']) win.on(ev, () => send('maximized', win.isMaximized()));
  win.on('focus', () => send('window-focus', true));
  win.on('blur', () => send('window-focus', false));
  win.on('resize', () => { if (htmlFullscreen) layout(); });
  win.on('close', () => {
    if (!win.isMaximized() && !win.isFullScreen()) store.set({ bounds: win.getBounds() });
    store.flush();
  });
  win.on('closed', () => { win = null; tabs.clear(); activeId = null; });
  win.loadFile(UI_FILE);
}

function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!win || e.sender !== win.webContents) throw new Error('Not allowed');
    return fn(...args);
  });
}

const startURL = (argv) => argv.slice(1).find((a) => /^(https?|file):\/\//i.test(a));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    if (startURL(argv)) actions.newTab(startURL(argv));
  });

  handle('init', () => {
    if (!tabs.size) createTab({ url: startURL(process.argv) || store.data.home });
    else update();
    return { settings: publicSettings(), themeData, themeError, engines: ENGINES, platform: process.platform, maximized: win.isMaximized(),
      versions: { app: app.getVersion(), chromium: process.versions.chrome } };
  });
  handle('act', (name, arg) => (Object.hasOwn(actions, name) ? actions[name](arg) : undefined));
  handle('save', saveSettings);
  handle('area', (r) => {
    area = { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) };
    layout();
  });
  // Pages are drawn above the UI, so menus and dialogs swap the page for a picture of it.
  handle('snapshot', async () => {
    const t = active();
    if (!t) return '';
    try {
      const image = await t.view.webContents.capturePage();
      return image.isEmpty() ? '' : image.toDataURL();
    } catch { return ''; }
  });
  handle('freeze', (on) => { frozen = !!on; layout(); });
  handle('history', () => store.data.history.slice(0, 200));

  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    loadThemes();
    setupWebSession();
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => store?.flush());
}
