const { app, BrowserWindow, WebContentsView, ipcMain, Notification, session, protocol, dialog, clipboard, shell, screen, net, safeStorage, nativeImage, ClipboardItem } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const os = require('os');
const { Store } = require('./store');
const pages = require('./pages');
const Theme = require('../shared/theme');
const Layout = require('../shared/layout');
const Privacy = require('../shared/privacy');
const Keys = require('../shared/keys');
const Scale = require('../shared/scale');
const { Blocking } = require('./blocking');
const { Extensions } = require('./extensions');
const { Downloads } = require('./downloads');
const { Updates, isDefault, makeDefault } = require('./upkeep');
const Bookmarks = require('./bookmarks');
const { readHistory, mergeHistory } = require('./history-import');
const crypto = require('crypto');
const { Vault } = require('./vault');
const { Logins } = require('./logins');
const { Suite } = require('./suite');
const { toURL, ENGINES } = require('../shared/address');

app.setName('HyperXplorer');
if (process.env.HYPERXPLORER_PROFILE) app.setPath('userData', process.env.HYPERXPLORER_PROFILE);

protocol.registerSchemesAsPrivileged([{ scheme: 'classic', privileges: { standard: true, secure: true } }]);

const UI_FILE = path.join(__dirname, '..', 'ui', 'index.html');
const MAX_TABS = 40;
const WEB = 'persist:web'; // normal tabs; 'private' has no persist: prefix, so it lives in memory only
const PRIVATE = 'private';
const GESTURE_MS = 2000;
const readers = new Map(); // reader-view pages by token
let suite, vault, logins, store, blocking, extensions, downloads, updates, restored = false, themeData, themeError = '';
const windows = new Map(); // UI webContents id -> window state { win, tabs, activeId, area, frozen, htmlFullscreen, private }
const owners = new Map(); // tab webContents id -> window state
let lastFocused = null;

const live = (w) => w && !w.win.isDestroyed();
const send = (w, channel, payload) => { if (live(w)) w.win.webContents.send(channel, payload); };
const sendAll = (channel, payload) => { for (const w of windows.values()) send(w, channel, payload); if (channel === 'settings') suite?.settingsChanged(); };
const active = (w) => w.tabs.get(w.activeId);
const theme = () => Theme.resolve(store.data);
const privacy = () => Privacy.normalize(store.data.privacy);
const privateTabCount = () => [...owners.values()].reduce((n, w) => n + [...w.tabs.values()].filter((t) => t.private).length, 0);

// The user's own themes.json (Classic Look theme file format). The UI window loads the same text.
function loadThemes() {
  const custom = path.join(app.getPath('userData'), 'themes.json');
  try {
    const text = fs.readFileSync(custom, 'utf8');
    Theme.loadThemes(text);
    themeFile = text;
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
  const host = Privacy.hostOf(url);
  return {
    id: t.id, url: url === 'classic://home/' || url === 'about:blank' ? '' : url,
    title: wc.getTitle() || 'Blank Page', icon: t.icon, loading: t.loading,
    canGoBack: history.canGoBack(), canGoForward: history.canGoForward(), zoom: Math.round(wc.getZoomFactor() * 100),
    private: t.private, pinned: !!t.pinned, audible: wc.isCurrentlyAudible(), muted: wc.audioMuted,
    login: t.login?.has ? { origin: t.login.origin, host: Privacy.hostOf(t.login.origin), signup: !!t.login.signup, matches: logins.forTab(t).length, locked: vault.exists && !vault.unlocked } : null, blocked: t.blocked, site: host,
    siteBlockingOff: Privacy.matches(host, privacy().allowSites), sitePopupsAllowed: Privacy.matches(host, privacy().popupSites),
  };
}

// The tabs open now, kept for "start with the tabs from last time". Private tabs are never kept.
function saveSession() {
  if (!store) return;
  const urls = [], pinned = [];
  for (const w of windows.values()) {
    if (w.private || !live(w)) continue;
    for (const t of w.tabs.values()) {
      // A window that is closing can already have torn its views down.
      const wc = t?.view?.webContents;
      const u = t?.private || !wc || wc.isDestroyed() ? '' : wc.getURL();
      if (t && /^(https?|file):/i.test(u)) (t.pinned ? pinned : urls).push(u);
    }
  }
  if (!urls.length && !pinned.length) return;
  const next = { session: urls.slice(0, MAX_TABS), pinned: pinned.slice(0, 20) };
  if (JSON.stringify(next) !== JSON.stringify({ session: store.data.session, pinned: store.data.pinned })) store.set(next);
}

function update(w) {
  if (!live(w)) return;
  clearTimeout(update.timer);
  update.timer = setTimeout(saveSession, 1500);
  for (const gid of [...(w.groups?.keys() || [])]) if (![...w.tabs.values()].some((t) => t.group === gid)) w.groups.delete(gid);
  if (w.split && !w.split.every((id) => w.tabs.has(id))) w.split = null;
  const list = [...w.tabs.values()].filter((t) => t?.view?.webContents && !t.view.webContents.isDestroyed()).sort((a, b) => !!b.pinned - !!a.pinned)
    .map((t) => ({ ...tabState(t), group: t.group || '', split: w.split ? (w.split[0] === t.id ? 'left' : w.split[1] === t.id ? 'right' : '') : '' }));
  send(w, 'tabs', { tabs: list, activeId: w.activeId, private: w.private, groups: [...(w.groups || [])].map(([id, g]) => ({ id, ...g })) });
  const t = list.find((x) => x.id === w.activeId);
  if (extensions && !w.private && w.activeId !== w.told) {
    const active = w.tabs.get(w.activeId);
    if (active && !active.private && !active.view.webContents.isDestroyed()) { w.told = w.activeId; extensions.chrome.selectTab(active.view.webContents); }
  }
  if (t) w.win.setTitle(`${t.title} - HyperXplorer${t.private ? ' [InPrivate]' : ''}`);
}

// The tabs on screen: the active one, or the two of a split view when the active one is part of it. Left side first.
function shown(w) {
  const s = w.split;
  if (s && !w.htmlFullscreen && s.includes(w.activeId) && s.every((id) => w.tabs.has(id))) return s;
  return w.tabs.has(w.activeId) ? [w.activeId] : [];
}
function rectsFor(w, ids) {
  const a = w.area;
  if (ids.length < 2) return [a];
  const gap = 4, left = Math.floor((a.width - gap) / 2);
  return [{ ...a, width: left }, { ...a, x: a.x + left + gap, width: a.width - left - gap }];
}

function layout(w) {
  if (!live(w)) return;
  const ids = shown(w), rects = rectsFor(w, ids);
  for (const t of w.tabs.values()) {
    const at = ids.indexOf(t.id);
    const show = at >= 0 && !w.frozen;
    t.view.setVisible(show);
    if (!show) continue;
    if (w.htmlFullscreen) {
      const [width, height] = w.win.getContentSize();
      t.view.setBounds({ x: 0, y: 0, width, height });
    } else t.view.setBounds(rects[at]);
  }
}

const GROUP_COLORS = ['#c4392f', '#d9822b', '#c9b32b', '#4f9a3a', '#2f8fb8', '#3d5fc4', '#8a4fc4', '#c44f8f'];
function reorder(w, ids) { const next = new Map(); for (const id of ids) next.set(id, w.tabs.get(id)); w.tabs = next; }

function record(t, url, title) {
  if (t.private || !/^(https?|file):/i.test(url)) return;
  const history = store.data.history.filter((h) => h.url !== url);
  history.unshift({ url, title: title || url, time: Date.now() });
  store.set({ history: history.slice(0, 3000) });
}

async function fetchIcon(w, t, urls) {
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
    update(w);
  } catch { /* a missing icon is not worth reporting */ }
}

// Pages may only be sent to web addresses and our own pages.
const webMayOpen = (url) => /^(https?|blob|data|about):/i.test(url) || /^classic:\/\/(home|error)/.test(url);
// HTTPS-only mode: plain http addresses are tried as https. If that fails, the error page offers the http page
// and the site is let through for a couple of minutes.
const httpAllowed = new Map(); // host -> time until which http is fine
function secure(t, url) {
  if (!privacy().httpsOnly) return url;
  const up = Privacy.upgrade(url);
  if (!up || (httpAllowed.get(Privacy.hostOf(url)) || 0) > Date.now()) return url;
  t.upgraded = up;
  t.plain = url;
  return up;
}

// A whole page as one image, by asking Chromium to draw beyond the visible area (taller than 16000 pixels is cut off).
async function fullPageImage(wc) {
  const dbg = wc.debugger;
  const attach = !dbg.isAttached();
  try {
    if (attach) dbg.attach('1.3');
    const m = await dbg.sendCommand('Page.getLayoutMetrics');
    const size = m.cssContentSize || m.contentSize;
    const r = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 16000), scale: 1 } });
    return nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
  } finally { if (attach) { try { dbg.detach(); } catch { /* already gone */ } } }
}

async function wipeBrowsingData() {
  const ses = session.fromPartition(WEB);
  await ses.clearStorageData();
  await ses.clearCache();
  store.set({ history: [] });
  store.flush();
}

const GESTURES = new Set(['mouseDown', 'mouseUp', 'keyDown', 'rawKeyDown', 'char', 'touchStart', 'touchEnd']);

function wire(w, t) {
  const wc = t.view.webContents;
  const up = () => update(w);
  wc.on('did-start-loading', () => { t.loading = true; up(); });
  wc.on('did-stop-loading', () => { t.loading = false; up(); });
  wc.on('audio-state-changed', up);
  // Clicking into the other side of a split view makes it the active tab.
  wc.on('focus', () => { if (w.split?.includes(t.id) && w.activeId !== t.id) { w.activeId = t.id; update(w); } });
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    t.icon = '';
    t.blocked = 0;
    t.login = null;
    if (!d.url.startsWith('classic://error')) t.failed = '';
  });
  wc.on('did-navigate', () => {
    const z = store.data.zooms?.[Privacy.hostOf(wc.getURL())];
    if (z) wc.setZoomFactor(z); else if (wc.getZoomFactor() !== 1) wc.setZoomFactor(1);
    up();
  });
  wc.on('did-navigate-in-page', (_e, url, main) => { if (main) { record(t, url, wc.getTitle()); up(); } });
  wc.on('did-finish-load', () => { if (!t.failed) record(t, wc.getURL(), wc.getTitle()); up(); });
  wc.on('page-title-updated', up);
  wc.on('page-favicon-updated', (_e, urls) => fetchIcon(w, t, urls));
  wc.on('did-fail-load', (_e, code, reason, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || url.startsWith('classic:')) return; // -3: stopped or replaced
    const insecure = t.upgraded && url === t.upgraded ? t.plain : '';
    if (insecure) httpAllowed.set(Privacy.hostOf(insecure), Date.now() + 2 * 60 * 1000);
    t.failed = insecure || url;
    wc.loadURL(`classic://error/?url=${encodeURIComponent(url)}&reason=${encodeURIComponent(reason || code)}${insecure ? '&insecure=' + encodeURIComponent(insecure) : ''}`).catch(() => {});
  });
  wc.on('render-process-gone', (_e, d) => send(w, 'status', `This tab stopped working (${d.reason}). Press Refresh.`));
  wc.on('update-target-url', (_e, url) => send(w, 'hover', url));
  wc.on('found-in-page', (_e, r) => send(w, 'found', { current: r.activeMatchOrdinal, total: r.matches }));
  wc.on('enter-html-full-screen', () => { w.htmlFullscreen = true; layout(w); });
  wc.on('leave-html-full-screen', () => { w.htmlFullscreen = false; layout(w); });
  wc.on('focus', () => send(w, 'page-focus'));
  wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown') t.gesture = Date.now(); onKey(w, e, input); });
  wc.on('input-event', (_e, ev) => { if (GESTURES.has(ev.type)) t.gesture = Date.now(); });
  wc.on('context-menu', (_e, p) => {
    if (t.id !== w.activeId) return;
    send(w, 'context-menu', {
      x: p.x + w.area.x, y: p.y + w.area.y, link: p.linkURL, image: p.mediaType === 'image' ? p.srcURL : '',
      selection: p.selectionText, editable: p.isEditable,
    });
  });
  wc.on('will-redirect', (e) => {
    const s = secure(t, e.url);
    if (s !== e.url) { e.preventDefault(); wc.loadURL(s).catch(() => {}); }
  });
  wc.on('will-navigate', (e) => {
    const s = secure(t, e.url);
    if (s !== e.url) { e.preventDefault(); wc.loadURL(s).catch(() => {}); return; }
    if (webMayOpen(e.url) || (e.url.startsWith('file:') && wc.getURL().startsWith('file:'))) return;
    e.preventDefault();
    send(w, 'status', 'Blocked a link this browser does not open: ' + e.url.slice(0, 80));
  });
  wc.on('destroyed', () => removeTab(w, t.id));
  // window.open and target=_blank become tabs, keeping window.opener for sign-in pop-ups.
  // Pop-ups the person did not ask for (no click or key press just before) are blocked.
  wc.setWindowOpenHandler((details) => {
    if (w.tabs.size >= MAX_TABS || !webMayOpen(details.url)) return { action: 'deny' };
    const p = privacy();
    const host = Privacy.hostOf(wc.getURL());
    if (p.blockPopups && Date.now() - (t.gesture || 0) > GESTURE_MS && !Privacy.matches(host, p.popupSites)) {
      const target = Privacy.hostOf(details.url) || details.url.slice(0, 60);
      t.popups = (t.popups || 0) + 1;
      send(w, 'status', `Pop-up blocked (${target}). Tools > Pop-ups can allow it for this site.`);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      createWindow: (options) => createTab(w, { options, background: details.disposition === 'background-tab', private: t.private }).view.webContents,
    };
  });
}

function createTab(w, { url, options, background, private: priv } = {}) {
  const isPrivate = !!(priv || w.private);
  const view = new WebContentsView(options?.webContents ? { webContents: options.webContents } : {
    webPreferences: { partition: isPrivate ? PRIVATE : WEB, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  view.setBackgroundColor('#ffffff');
  const t = { id: view.webContents.id, view, icon: '', loading: false, failed: '', private: isPrivate, blocked: 0, popups: 0, gesture: 0 };
  w.tabs.set(t.id, t);
  owners.set(t.id, w);
  w.win.contentView.addChildView(view);
  wire(w, t);
  if (extensions && !isPrivate) extensions.chrome.addTab(view.webContents, w.win);
  if (!background || w.activeId === null) w.activeId = t.id;
  layout(w);
  if (url) view.webContents.loadURL(secure(t, url)).catch(() => {});
  update(w);
  return t;
}

function removeTab(w, id) {
  const t = w.tabs.get(id);
  if (!t) return;
  const index = [...w.tabs.keys()].indexOf(id);
  const closedURL = t.private || t.view.webContents.isDestroyed() ? '' : t.view.webContents.getURL();
  if (/^(https?|file):/i.test(closedURL)) { (w.closed ||= []).push({ url: closedURL, pinned: !!t.pinned }); w.closed = w.closed.slice(-20); }
  w.tabs.delete(id);
  if (w.split?.includes(id)) w.split = null;
  owners.delete(id);
  if (extensions && !t.private && !t.view.webContents.isDestroyed()) extensions.chrome.removeTab(t.view.webContents);
  if (t.private && privateTabCount() === 0) forgetPrivate();
  if (!live(w)) return;
  w.win.contentView.removeChildView(t.view);
  if (!t.view.webContents.isDestroyed()) t.view.webContents.close();
  if (!w.tabs.size) return w.win.close();
  if (w.activeId === id) {
    const rest = [...w.tabs.keys()];
    w.activeId = rest[Math.min(index, rest.length - 1)];
    w.htmlFullscreen = false;
    layout(w);
  }
  update(w);
}

// When the last private tab closes, everything it stored goes with it.
function forgetPrivate() {
  const ses = session.fromPartition(PRIVATE);
  ses.clearStorageData().catch(() => {});
  ses.clearCache().catch(() => {});
}

function selectTab(w, id) {
  if (!w.tabs.has(id)) return;
  active(w)?.view.webContents.stopFindInPage('clearSelection');
  w.activeId = id;
  layout(w);
  update(w);
}

function goBack(w) {
  const t = active(w);
  if (!t) return;
  const h = t.view.webContents.navigationHistory;
  const i = h.getActiveIndex();
  // Skip the address that failed, or Back would only show the error again.
  if (t.failed && i >= 2 && h.getEntryAtIndex(i - 1)?.url === t.failed) h.goToIndex(i - 2);
  else if (h.canGoBack()) h.goBack();
}

// ---- commands from the UI ---------------------------------------------------

const wcOf = (w) => active(w)?.view.webContents;

const actions = {
  back: goBack,
  forward: (w) => wcOf(w)?.navigationHistory.goForward(),
  reload: (w) => {
    const t = active(w);
    if (!t) return;
    if (t.failed) t.view.webContents.loadURL(t.failed).catch(() => {});
    else t.view.webContents.reload();
  },
  hardReload: (w) => wcOf(w)?.reloadIgnoringCache(),
  stop: (w) => wcOf(w)?.stop(),
  home: (w) => wcOf(w)?.loadURL(store.data.home).catch(() => {}),
  navigate: (w, text) => {
    const url = pathURL(text) || toURL(text, store.data.search);
    if (!url || !active(w)) return;
    active(w).view.webContents.loadURL(secure(active(w), url)).catch(() => {});
    active(w).view.webContents.focus();
  },
  newTab: (w, url) => {
    if (w.tabs.size >= MAX_TABS) return;
    createTab(w, { url: url && webMayOpen(url) ? url : store.data.home, private: !!url && !!active(w)?.private });
    if (!url) send(w, 'command', 'focusAddress');
  },
  newPrivateTab: (w) => {
    if (w.tabs.size >= MAX_TABS) return;
    createTab(w, { url: store.data.home, private: true });
    send(w, 'command', 'focusAddress');
  },
  newPrivateWindow: () => { createWindow({ private: true }); },
  closeTab: (w, id) => removeTab(w, id ?? w.activeId),
  pinTab: (w, id) => { const t = w.tabs.get(id); if (t) { t.pinned = !t.pinned; if (t.pinned) delete t.group; update(w); saveSession(); } },
  duplicateTab: (w, id) => {
    const t = w.tabs.get(id);
    if (t && w.tabs.size < MAX_TABS) createTab(w, { url: t.view.webContents.getURL() || store.data.home, private: t.private });
  },
  closeOthers: (w, id) => { for (const k of [...w.tabs.keys()]) if (k !== id && !w.tabs.get(k).pinned) removeTab(w, k); },
  closeRight: (w, id) => {
    const order = [...w.tabs.values()].sort((a, b) => !!b.pinned - !!a.pinned).map((t) => t.id);
    for (const k of order.slice(order.indexOf(id) + 1)) if (!w.tabs.get(k)?.pinned) removeTab(w, k);
  },
  reopenTab: (w) => {
    const last = w.closed?.pop();
    if (!last || w.private || w.tabs.size >= MAX_TABS) return;
    const t = createTab(w, { url: last.url });
    t.pinned = last.pinned;
    update(w);
  },
  groupTab: (w, id, gid) => {
    const t = w.tabs.get(id);
    if (!t || t.pinned) return {};
    w.groups ||= new Map();
    if (!gid || !w.groups.has(gid)) {
      w.groupSeq = (w.groupSeq || 0) + 1;
      gid = 'g' + w.groupSeq;
      w.groups.set(gid, { name: '', color: GROUP_COLORS[(w.groupSeq - 1) % GROUP_COLORS.length], collapsed: false });
    }
    const was = [...w.tabs.keys()];
    t.group = gid;
    // A group's tabs stay together: the tab goes after the last tab already in the group (or stays put for a new group).
    const ids = was.filter((k) => k !== id);
    let last = -1;
    ids.forEach((k, i) => { if (w.tabs.get(k).group === gid) last = i; });
    ids.splice(last >= 0 ? last + 1 : Math.min(was.indexOf(id), ids.length), 0, id);
    reorder(w, ids);
    update(w);
    return { id: gid };
  },
  ungroupTab: (w, id) => { const t = w.tabs.get(id); if (t) { delete t.group; update(w); } },
  groupEdit: (w, gid, patch = {}) => {
    const g = w.groups?.get(gid);
    if (!g) return;
    if (typeof patch.name === 'string') g.name = patch.name.trim().slice(0, 30);
    if (GROUP_COLORS.includes(patch.color)) g.color = patch.color;
    if (typeof patch.collapsed === 'boolean') g.collapsed = patch.collapsed;
    update(w);
  },
  ungroup: (w, gid) => { for (const t of w.tabs.values()) if (t.group === gid) delete t.group; update(w); },
  closeGroup: (w, gid) => { for (const t of [...w.tabs.values()]) if (t.group === gid && !t.pinned) removeTab(w, t.id); },
  // Two tabs side by side: the active one on the left and the tab given on the right (a new Home tab when none is given).
  splitView: (w, id) => {
    if (w.split) { w.split = null; layout(w); update(w); return; }
    const left = w.activeId;
    if (!left || w.htmlFullscreen) return;
    let right = id && id !== left && w.tabs.has(id) ? id : 0;
    if (!right) {
      if (w.tabs.size >= MAX_TABS) return;
      right = createTab(w, { url: store.data.home, private: active(w)?.private }).id;
    }
    w.split = [left, right];
    w.activeId = right;
    layout(w); update(w);
    w.tabs.get(right)?.view.webContents.focus();
  },
  swapSplit: (w) => { if (w.split) { w.split.reverse(); layout(w); update(w); } },
  // Cookies and site data (normal tabs only; private browsing keeps nothing to look at).
  cookieList: async () => {
    const all = await session.fromPartition(WEB).cookies.get({});
    const sites = new Map();
    for (const c of all) {
      const domain = c.domain.replace(/^\./, '');
      if (!sites.has(domain)) sites.set(domain, []);
      sites.get(domain).push({ name: c.name, path: c.path, secure: !!c.secure, session: !c.expirationDate, domain: c.domain });
    }
    return [...sites].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 1500).map(([domain, cookies]) => ({ domain, cookies: cookies.slice(0, 200), count: cookies.length }));
  },
  cookieRemove: async (_w, domain, path, name, secure) => {
    const host = String(domain).replace(/^\./, '');
    await session.fromPartition(WEB).cookies.remove(`${secure ? 'https' : 'http'}://${host}${path || '/'}`, String(name));
  },
  cookieClearSite: async (_w, domain) => {
    const ses = session.fromPartition(WEB), host = String(domain).replace(/^\./, '');
    for (const c of await ses.cookies.get({})) {
      const d = c.domain.replace(/^\./, '');
      if (d === host || d.endsWith('.' + host)) await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${d}${c.path}`, c.name).catch(() => {});
    }
    for (const scheme of ['https', 'http']) await ses.clearStorageData({ origin: `${scheme}://${host}` }).catch(() => {});
  },
  cookieClearAll: async () => { await session.fromPartition(WEB).clearStorageData({ storages: ['cookies'] }); },
  siteInfo: async (w) => {
    const t = active(w);
    if (!t) return null;
    const url = t.view.webContents.getURL();
    let u;
    try { u = new URL(url); } catch { return { url, host: '', kind: 'internal' }; }
    if (!/^https?:$/.test(u.protocol)) return { url, host: '', kind: u.protocol === 'file:' ? 'file' : 'internal' };
    const host = u.hostname;
    const cookies = t.private ? [] : (await session.fromPartition(WEB).cookies.get({})).filter((c) => { const d = c.domain.replace(/^\./, ''); return host === d || host.endsWith('.' + d); });
    const perms = Object.entries(store.data.sitePerms || {}).filter(([k]) => k.startsWith(u.origin + ' ')).map(([key, value]) => ({ key, permission: key.slice(u.origin.length + 1), value }));
    return { url, host, kind: u.protocol === 'https:' ? 'secure' : 'plain', private: t.private, cookies: cookies.length, perms, blocked: t.blocked, httpsOnly: !!privacy().httpsOnly };
  },
  uiZoom: (w, dir) => {
    const now = Scale.normalize(store.data.scale);
    saveSettings(w, { scale: { ...now, ui: Scale.step(now.ui, dir) } });
    return { ui: Scale.normalize(store.data.scale).ui };
  },
  muteTab: (w, id) => { const t = w.tabs.get(id ?? w.activeId); if (t) { t.view.webContents.audioMuted = !t.view.webContents.audioMuted; update(w); } },
  // Drag-and-drop ordering: put the tab before another one (or last). A tab dropped inside a group joins it.
  moveTabTo: (w, id, beforeId) => {
    const t = w.tabs.get(id);
    if (!t || id === beforeId) return;
    const ids = [...w.tabs.keys()].filter((k) => k !== id);
    const at = beforeId && ids.includes(beforeId) ? ids.indexOf(beforeId) : ids.length;
    ids.splice(at, 0, id);
    const prev = w.tabs.get(ids[at - 1]), next = w.tabs.get(ids[at + 1]);
    if (t.pinned) delete t.group;
    else if (prev?.group && prev.group === next?.group) t.group = prev.group;
    else if (t.group && prev?.group !== t.group && next?.group !== t.group) delete t.group;
    reorder(w, ids);
    update(w);
  },
  notesGet: () => String(store.data.notes || ''),
  notesSet: (_w, text) => { store.set({ notes: String(text || '').slice(0, 50000) }); },
  moveTab: (w, id) => {
    const t = w.tabs.get(id);
    if (!t || w.tabs.size < 2) return;
    if (t.private) return send(w, 'status', 'Private tabs stay in their window.');
    const nw = createWindow();
    nw.initial = [t.view.webContents.getURL() || store.data.home];
    removeTab(w, id);
  },
  screenshot: async (w, mode = 'visible') => {
    const wc = wcOf(w);
    if (!wc) return;
    try {
      const img = mode === 'full' ? await fullPageImage(wc) : await wc.capturePage();
      if (img.isEmpty()) return send(w, 'status', 'There is nothing to capture on this page.');
      if (mode === 'copy') {
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]);
        return send(w, 'status', 'Screenshot copied.');
      }
      const host = Privacy.hostOf(wc.getURL()) || 'page';
      const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
      const r = await dialog.showSaveDialog(w.win, { defaultPath: path.join(downloads.dir, `Screenshot ${host} ${stamp}.png`), filters: [{ name: 'PNG image', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return;
      fs.writeFileSync(r.filePath, img.toPNG());
      send(w, 'status', 'Saved ' + path.basename(r.filePath));
    } catch (e) { send(w, 'status', 'Could not take the screenshot: ' + e.message); }
  },
  pip: async (w) => {
    const wc = wcOf(w);
    if (!wc || wc.getURL().startsWith('classic:')) return;
    const r = await wc.executeJavaScript(`(async () => {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'exit'; }
      const area = (v) => v.videoWidth * v.videoHeight;
      const v = [...document.querySelectorAll('video')].filter((x) => x.readyState > 0 && !x.disablePictureInPicture).sort((a, b) => (a.paused - b.paused) || (area(b) - area(a)))[0];
      if (!v) return 'none';
      await v.requestPictureInPicture();
      return 'ok';
    })().catch((e) => 'error')`, true).catch(() => 'error');
    send(w, 'status', { ok: 'Video is in a small window.', exit: 'Video is back in the page.', none: 'There is no video on this page.' }[r] || 'This video cannot be shown in a small window.');
    return { result: r };
  },
  permList: () => Object.entries(store.data.sitePerms || {}).map(([key, value]) => {
    const i = key.lastIndexOf(' ');
    return { key, origin: key.slice(0, i), permission: key.slice(i + 1), value };
  }).sort((a, b) => a.origin.localeCompare(b.origin)),
  permRemove: (_w, key) => { const p = { ...(store.data.sitePerms || {}) }; delete p[key]; store.set({ sitePerms: p }); },
  permClear: () => { store.set({ sitePerms: {} }); },
  savePDF: async (w) => {
    const wc = wcOf(w);
    if (!wc || wc.getURL().startsWith('classic:')) return;
    const name = (wc.getTitle() || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'page';
    const r = await dialog.showSaveDialog(w.win, { defaultPath: path.join(downloads.dir, name + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return;
    try { fs.writeFileSync(r.filePath, await wc.printToPDF({ printBackground: true })); send(w, 'status', 'Saved ' + path.basename(r.filePath)); }
    catch (e) { send(w, 'status', 'Could not save the PDF: ' + e.message); }
  },
  reader: async (w) => {
    const wc = wcOf(w);
    if (!wc) return;
    const url = wc.getURL();
    if (url.startsWith('classic://reader/')) { const o = readers.get(new URL(url).pathname.slice(1))?.url; if (o) wc.loadURL(o); return; }
    if (!/^(https?|file):/i.test(url)) return send(w, 'status', 'Reader view works on web pages.');
    try {
      const src = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8');
      const art = await wc.executeJavaScript(`(() => { ${src}\n;const r = new Readability(document.cloneNode(true)).parse(); return r && { title: r.title, content: r.content, byline: r.byline }; })()`);
      if (!art?.content) return send(w, 'status', 'This page has no article to show in Reader view.');
      const token = crypto.randomBytes(8).toString('hex');
      readers.set(token, { ...art, url });
      if (readers.size > 30) readers.delete(readers.keys().next().value);
      wc.loadURL(`classic://reader/${token}`);
    } catch (e) { send(w, 'status', 'Reader view failed: ' + e.message); }
  },
  selectTab,
  zoom: (w, step) => {
    const wc = wcOf(w);
    if (!wc) return;
    const factor = step === 0 ? 1 : Math.min(3, Math.max(0.5, Math.round((wc.getZoomFactor() + step * 0.1) * 10) / 10));
    wc.setZoomFactor(factor);
    const host = Privacy.hostOf(wc.getURL()), t = active(w);
    if (host && !t?.private) {
      const zooms = { ...store.data.zooms };
      if (factor === 1) delete zooms[host]; else zooms[host] = factor;
      store.set({ zooms });
    }
    update(w);
  },
  find: (w, { text, forward = true, next = false }) => {
    const wc = wcOf(w);
    if (!wc) return;
    if (text) wc.findInPage(text, { forward, findNext: !next });
    else wc.stopFindInPage('clearSelection');
  },
  edit: (w, what) => {
    if (['cut', 'copy', 'paste', 'selectAll', 'undo', 'redo'].includes(what)) wcOf(w)?.[what]();
  },
  print: (w) => wcOf(w)?.print(),
  savePage: async (w) => {
    const wc = wcOf(w);
    if (!wc) return;
    const name = (wc.getTitle() || 'page').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
    const r = await dialog.showSaveDialog(w.win, { defaultPath: name + '.html' });
    if (!r.canceled) await wc.savePage(r.filePath, 'HTMLComplete').catch((e) => send(w, 'status', e.message));
  },
  openPath: (w, p) => {
    const url = typeof p === 'string' ? pathURL(p) : null;
    if (url) createTab(w, { url, private: w.private });
  },
  openFile: async (w) => {
    const r = await dialog.showOpenDialog(w.win, { properties: ['openFile'] });
    if (!r.canceled) wcOf(w)?.loadURL(pathToFileURL(r.filePaths[0]).href).catch(() => {});
  },
  viewSource: (w) => {
    const t = active(w);
    const url = t?.view.webContents.getURL();
    if (url && /^(https?|file):/i.test(url)) createTab(w, { url: 'view-source:' + url, private: t.private });
  },
  devTools: (w) => wcOf(w)?.toggleDevTools(),
  copyText: (_w, text) => clipboard.writeText(String(text)),
  clearData: async (w) => {
    const r = await dialog.showMessageBox(w.win, {
      type: 'question', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Delete history, cookies and temporary files?', detail: 'Favorites are kept.',
    });
    if (r.response !== 0) return;
    const ses = session.fromPartition(WEB);
    await ses.clearStorageData();
    await ses.clearCache();
    store.set({ history: [] });
    sendAll('settings', publicSettings());
    send(w, 'status', 'History and temporary files deleted.');
  },
  // One site's switches, from the shield button and the Tools menu.
  toggleSiteBlocking: (w) => toggleSite(w, 'allowSites', 'Blocking'),
  toggleSitePopups: (w) => toggleSite(w, 'popupSites', 'Pop-ups'),
  updateFilters: () => blocking.rebuild(true),
  exportLayout: async (w, { name, toolbars }) => {
    const safe = String(name || 'layout').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    const r = await dialog.showSaveDialog(w.win, { defaultPath: safe + '.hxlayout.json', filters: [{ name: 'HyperXplorer layout', extensions: ['json'] }] });
    if (r.canceled) return '';
    try {
      fs.writeFileSync(r.filePath, JSON.stringify({ hyperxplorer: 'layout', version: 1, name: String(name), toolbars: Layout.normalize(toolbars) }, null, 2));
      return r.filePath;
    } catch (e) { return { error: e.message }; }
  },
  importLayout: async (w) => {
    const r = await dialog.showOpenDialog(w.win, { properties: ['openFile'], filters: [{ name: 'HyperXplorer layout', extensions: ['json'] }] });
    if (r.canceled) return null;
    try {
      if (fs.statSync(r.filePaths[0]).size > 200000) throw new Error('That file is too large to be a layout.');
      const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
      if (data?.hyperxplorer !== 'layout' || typeof data.toolbars !== 'object') throw new Error('That file is not a HyperXplorer layout.');
      return { name: String(data.name || path.basename(r.filePaths[0]).replace(/\.hxlayout\.json$|\.json$/i, '')).slice(0, 60), toolbars: Layout.normalize(data.toolbars) };
    } catch (e) { return { error: e.message }; }
  },
  captureKeys: (w, on) => { w.capturing = !!on; },
  // ---- passwords ----
  pwList: () => logins.list(),
  pwGet: (_w, id) => logins.full(id),
  pwGenerate: (_w, opts) => logins.generate(opts),
  pwStrength: (_w, pw) => Passwords.strength(String(pw || '').slice(0, 500)),
  pwSetup: (_w, mode, master) => guard(async () => { await vault.create(mode, mode === 'master' ? master : undefined); logins.touch(); logins.host.changed(); }),
  pwUnlock: (_w, master) => guard(async () => { await vault.unlock(master); logins.touch(); logins.host.changed(); }),
  pwLock: () => { logins.lock(); },
  pwSave: (_w, entry) => guard(async () => ({ id: logins.save(entry && typeof entry === 'object' ? entry : {}) })),
  pwDelete: (_w, id) => { vault.remove(id); logins.host.changed(); },
  pwCopy: (_w, id, what) => logins.copy(id, what),
  pwAnswer: (_w, token, what) => logins.answer(token, what),
  pwFill: (w, id) => { const t = active(w); return !!(t && logins.fill(t, id)); },
  pwFillNew: (w, password) => { const t = active(w); return !!(t && typeof password === 'string' && logins.fillNew(t, password)); },
  pwForgetNever: (_w, origin) => { store.set({ neverSave: logins.never.filter((o) => o !== origin) }); logins.host.changed(); },
  pwChangeMaster: (_w, oldMaster, newMaster) => guard(async () => { await vault.changeMaster(oldMaster, newMaster); logins.touch(); logins.host.changed(); }),
  pwSwitch: (_w, mode, master) => guard(async () => { await vault.switchMode(mode, mode === 'master' ? master : undefined); logins.touch(); logins.host.changed(); }),
  pwReset: async (w) => {
    const r = await dialog.showMessageBox(w.win, { type: 'warning', buttons: ['Delete All Passwords', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Delete the password vault?', detail: 'Every saved password is erased. This cannot be undone (use it if you forgot the master password).' });
    if (r.response !== 0) return false;
    vault.destroy(); logins.host.changed(); return true;
  },
  pwImport: async (w) => {
    const r = await dialog.showOpenDialog(w.win, { properties: ['openFile'], title: 'Choose a password export (CSV)', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, added: 0 };
    return guard(async () => {
      if (!vault.unlocked) throw new Error('Unlock the vault first.');
      const list = Passwords.fromCSV(fs.readFileSync(r.filePaths[0], 'utf8'));
      const added = vault.addMany(list); logins.touch(); logins.host.changed();
      return { added, found: list.length };
    });
  },
  pwExport: async (w) => {
    if (!vault.unlocked) return { ok: false, error: 'Unlock the vault first.' };
    const ask = await dialog.showMessageBox(w.win, { type: 'warning', buttons: ['Export', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Export passwords as plain text?', detail: 'The file is NOT encrypted. Anyone who gets it can read every password. Delete it as soon as you have imported it elsewhere.' });
    if (ask.response !== 0) return { ok: true, saved: false };
    const r = await dialog.showSaveDialog(w.win, { defaultPath: path.join(downloads.dir, 'HyperXplorer Passwords.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return { ok: true, saved: false };
    return guard(async () => { fs.writeFileSync(r.filePath, Passwords.toCSV(vault.entries.filter((e) => !e.origin.startsWith('mail:'))), { mode: 0o600 }); return { saved: true }; });
  },
  downloadList: () => downloads.list(),
  downloadOpen: (_w, id) => downloads.open(id),
  downloadShow: (_w, id) => downloads.show(id),
  downloadCancel: (_w, id) => downloads.cancel(id),
  downloadClear: () => downloads.clear(),
  chooseDownloadDir: async (w) => {
    const r = await dialog.showOpenDialog(w.win, { properties: ['openDirectory', 'createDirectory'], defaultPath: downloads.dir });
    return r.canceled ? '' : r.filePaths[0];
  },
  importSources: () => Bookmarks.detect().map((x) => ({ id: x.id, label: x.label, bookmarks: !!x.file, history: !!x.history })),
  importRun: async (w, id, what = 'bookmarks') => {
    try {
      if (what === 'history') {
        const p = Bookmarks.detect().find((x) => x.id === id && x.history);
        if (!p) throw new Error('That browser has no history to import.');
        const found = readHistory(p.kind, p.history);
        const before = store.data.history.length;
        const merged = mergeHistory(store.data.history, found);
        store.set({ history: merged });
        return { ok: true, what, found: found.length, added: Math.max(0, merged.length - before) };
      }
      let file = id;
      if (id === 'file') {
        const r = await dialog.showOpenDialog(w.win, { properties: ['openFile'], title: 'Choose a bookmarks file',
          filters: [{ name: 'Bookmarks', extensions: ['html', 'htm', 'json', 'jsonlz4'] }, { name: 'All files', extensions: ['*'] }] });
        if (r.canceled || !r.filePaths[0]) return { ok: true, added: 0 };
        file = r.filePaths[0];
      } else {
        const p = Bookmarks.detect().find((x) => x.id === id && x.file);
        if (!p) throw new Error('That browser has no bookmarks to import.');
        file = p.file;
      }
      const found = Bookmarks.parseFile(file);
      const have = new Set(store.data.favorites.map((f) => f.url));
      const fresh = found.filter((f, i) => !have.has(f.url) && found.findIndex((g) => g.url === f.url) === i);
      const room = Math.max(0, 500 - store.data.favorites.length);
      store.set({ favorites: cleanLinks([...store.data.favorites, ...fresh.slice(0, room)]) });
      sendAll('settings', publicSettings());
      return { ok: true, what: 'bookmarks', added: Math.min(fresh.length, room), found: found.length };
    } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 200) }; }
  },
  makeDefault: async () => { const r = await makeDefault(); sendAll('settings', publicSettings()); return r; },
  checkUpdates: () => { updates.check(); },
  installUpdate: () => { updates.install(); },
  extensionList: () => extensions?.list() || [],
  extensionAdd: async (w, kind) => {
    try {
      if (kind === 'folder' || kind === 'zip') {
        const r = await dialog.showOpenDialog(w.win, kind === 'folder' ? { properties: ['openDirectory'], title: 'Choose an unpacked extension folder' }
          : { properties: ['openFile'], filters: [{ name: 'Extension archive', extensions: ['zip'] }] });
        if (r.canceled || !r.filePaths[0]) return { ok: true };
        return { ok: true, name: await extensions.addLocal(r.filePaths[0]) };
      }
      return { ok: true, name: await extensions.addStore(kind) };
    } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 300) }; }
  },
  extensionRemove: async (_w, id) => { if (typeof id === 'string') await extensions?.remove(id); },
  extensionStore: (w) => createTab(w, { url: 'https://chromewebstore.google.com/' }) && undefined,
  openProfile: () => shell.openPath(app.getPath('userData')),
  focusPage: (w) => wcOf(w)?.focus(),
  focusUI: (w) => w.win.webContents.focus(),
  refreshUI: (w) => update(w),
  openApp: (_w, name) => { suite?.open(String(name)); },
  minimize: (w) => w.win.minimize(),
  maximize: (w) => (w.win.isMaximized() ? w.win.unmaximize() : w.win.maximize()),
  fullscreen: (w) => w.win.setFullScreen(!w.win.isFullScreen()),
  close: (w) => w.win.close(),
};

function toggleSite(w, key, label) {
  const t = active(w);
  const host = Privacy.hostOf(t?.view.webContents.getURL() || '');
  if (!host) return send(w, 'status', `${label} can be switched for web sites only.`);
  const p = privacy();
  // A site is listed by its exact host; clear any parent-domain entry that would still match.
  const listed = Privacy.matches(host, p[key]);
  const next = listed ? p[key].filter((h) => !(host === h || host.endsWith('.' + h))) : [...p[key], host];
  store.set({ privacy: { ...p, [key]: next } });
  sendAll('settings', publicSettings());
  if (key === 'allowSites') for (const tab of w.tabs.values()) if (Privacy.hostOf(tab.view.webContents.getURL()) === host) tab.view.webContents.reload();
  send(w, 'status', `${label} ${listed ? 'is on again for' : 'is off for'} ${host}.`);
  update(w);
}

const cleanPresets = (list) => (Array.isArray(list) ? list : [])
  .filter((p) => p && typeof p.name === 'string' && p.name.trim())
  .map((p) => ({ name: p.name.trim().slice(0, 60), toolbars: Layout.normalize(p.toolbars) })).slice(0, 50);

const startup = () => {
  const s = store.data.startup || {};
  return { mode: ['home', 'last', 'pages'].includes(s.mode) ? s.mode : 'home', pages: Array.isArray(s.pages) ? s.pages.filter((u) => typeof u === 'string').slice(0, 10) : [] };
};

const Passwords = require('../shared/passwords');

// Runs a vault job and turns a thrown error into { ok: false, error } so the dialog can show it.
async function guard(job) {
  try { return { ok: true, ...((await job()) || {}) }; } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 200) }; }
}

// The pages a new window opens with.
function startupURLs(first) {
  const s = startup();
  if (!first || s.mode === 'home') return [store.data.home];
  if (s.mode === 'last') return store.data.session?.length ? store.data.session : [store.data.home];
  const pages = s.pages.map((u) => toURL(u, store.data.search)).filter(Boolean);
  return pages.length ? pages : [store.data.home];
}

const cleanLinks = (list) => list.filter((f) => f && typeof f.url === 'string')
  .map((f) => ({ url: f.url, title: String(f.title || f.url) })).slice(0, 500);

function publicSettings() {
  const d = store.data;
  return {
    theme: d.theme, darkMode: d.darkMode, colour: d.colour, home: d.home, search: d.search,
    favorites: d.favorites, history: d.history.slice(0, 200),
    scale: Scale.normalize(d.scale), tabs: Scale.tabs(d.tabs), toolbars: Layout.normalize(d.toolbars), links: Array.isArray(d.links) ? d.links : [],
    presets: cleanPresets(d.presets), privacy: privacy(), extensionCount: extensions ? extensions.all.length : 0,
    downloads: { dir: downloads.settings.dir, ask: downloads.settings.ask, effective: downloads.dir },
    vault: logins.status(), startup: startup(), keys: store.data.keys || {}, autoUpdate: d.autoUpdate !== false, update: updates.info, updatesSupported: updates.supported, defaultBrowser: isDefault(), filters: blocking?.status || { state: 'off', updated: 0, rules: 0, error: '' },
  };
}

function saveSettings(_w, patch) {
  const clean = {};
  if (typeof patch.theme === 'string') clean.theme = patch.theme;
  if (typeof patch.darkMode === 'boolean') clean.darkMode = patch.darkMode;
  if (typeof patch.colour === 'string' && (/^#[0-9a-f]{6}$/i.test(patch.colour) || /^[a-z0-9-]{1,30}$/.test(patch.colour))) clean.colour = patch.colour;
  if (typeof patch.search === 'string' && ENGINES[patch.search]) clean.search = patch.search;
  if (typeof patch.home === 'string') clean.home = toURL(patch.home, store.data.search) || 'classic://home/';
  if (Array.isArray(patch.favorites)) clean.favorites = cleanLinks(patch.favorites);
  if (Array.isArray(patch.links)) clean.links = cleanLinks(patch.links);
  if (Array.isArray(patch.presets)) clean.presets = cleanPresets(patch.presets);
  if (patch.downloads && typeof patch.downloads === 'object') {
    clean.downloads = { dir: typeof patch.downloads.dir === 'string' ? patch.downloads.dir.slice(0, 500) : '', ask: !!patch.downloads.ask };
  }
  if (patch.startup && typeof patch.startup === 'object') {
    const pages = Array.isArray(patch.startup.pages) ? patch.startup.pages : String(patch.startup.pages || '').split('\n');
    clean.startup = { mode: ['home', 'last', 'pages'].includes(patch.startup.mode) ? patch.startup.mode : 'home',
      pages: pages.map((u) => String(u).trim()).filter(Boolean).slice(0, 10) };
  }
  if (patch.keys) clean.keys = Keys.normalize(patch.keys);
  if (patch.passwords && typeof patch.passwords === 'object') {
    const p = patch.passwords, minutes = Number(p.lockMinutes);
    clean.passwords = { autofill: p.autofill !== false, offer: p.offer !== false, lockMinutes: [0, 5, 15, 60].includes(minutes) ? minutes : 15 };
  }
  if (typeof patch.autoUpdate === 'boolean') clean.autoUpdate = patch.autoUpdate;
  if (patch.toolbars) clean.toolbars = Layout.normalize(patch.toolbars);
  if (patch.scale && typeof patch.scale === 'object') clean.scale = Scale.normalize(patch.scale);
  if (patch.tabs && typeof patch.tabs === 'object') clean.tabs = Scale.tabs(patch.tabs);
  let lists = false;
  if (patch.privacy) {
    clean.privacy = Privacy.normalize(patch.privacy);
    const before = privacy();
    lists = ['blockAds', 'blockTrackers', 'blockAnnoyances'].some((k) => before[k] !== clean.privacy[k]);
  }
  store.set(clean);
  // Redraw built-in pages when something they show has changed.
  if (Object.keys(clean).some((k) => !['toolbars', 'links', 'presets', 'privacy', 'downloads', 'startup', 'autoUpdate', 'keys', 'passwords', 'scale', 'tabs'].includes(k))) {
    for (const w of windows.values()) for (const t of w.tabs.values()) if (t.view.webContents.getURL().startsWith('classic:')) t.view.webContents.reload();
  }
  if (clean.scale) applyScale();
  sendAll('settings', publicSettings());
  if (lists) blocking.rebuild();
}

// The whole-interface scale is Chromium's zoom for the window that holds the toolbars; pages keep their own zoom.
function applyScale(w) {
  const factor = Scale.normalize(store.data.scale).ui / 100;
  for (const x of w ? [w] : windows.values()) if (live(x)) x.win.webContents.setZoomFactor(factor);
}

// Shortcuts work whether the page or the toolbar has focus.
function onKey(w, event, input) {
  if (input.type !== 'keyDown' || w.capturing) return;
  const accel = Keys.fromInput({ ctrl: input.control || input.meta, alt: input.alt, shift: input.shift, key: input.key });
  const command = accel && keyMap().get(accel);
  if (!command) return;
  event.preventDefault();
  send(w, 'command', command);
}

let keyCache = null;
function keyMap() {
  const sig = JSON.stringify(store.data.keys || {});
  if (!keyCache || keyCache.sig !== sig) keyCache = { sig, map: Keys.lookup(store.data.keys) };
  return keyCache.map;
}

// file:// pages: folders get an Explorer-style listing, everything else loads as usual.
function fileHandler(request) {
  try {
    const u = new URL(request.url);
    const bare = new URL(u.href); bare.search = ''; bare.hash = '';
    const dir = fileURLToPath(bare);
    if (fs.statSync(dir).isDirectory() && request.method === 'GET') {
      const all = fs.readdirSync(dir, { withFileTypes: true });
      const entries = all.slice(0, 5000).map((d) => {
        let st = null; try { st = fs.statSync(path.join(dir, d.name)); } catch { /* broken link */ }
        const url = pathToFileURL(path.join(dir, d.name)).href;
        return { name: d.name, url: st?.isDirectory() ? url + '/' : url, folder: !!st?.isDirectory(), size: st?.size, modified: st?.mtimeMs };
      });
      const up = path.dirname(dir);
      const html = pages.folder(theme(), { path: dir, parent: up !== dir ? pathToFileURL(up).href + '/' : '', entries, truncated: all.length > 5000,
        sort: u.searchParams.get('sort') || 'name', dir: u.searchParams.get('dir') || 'asc' });
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
  } catch { /* fall through: the normal loader reports the error */ }
  return net.fetch(request, { bypassCustomProtocolHandlers: true });
}

function setupSession(ses) {
  ses.protocol.handle('file', fileHandler);
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'autofill-preload.js') });
  // Look like ordinary Chrome so sites do not turn the browser away.
  ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|HyperXplorer)\/\S+/gi, ''));
  ses.protocol.handle('classic', (request) => {
    const u = new URL(request.url);
    const isPrivate = ses === session.fromPartition(PRIVATE);
    const html = u.host === 'home' ? pages.home(theme(), store.data, { private: isPrivate })
      : u.host === 'reader' ? (readers.has(u.pathname.slice(1)) ? pages.reader(theme(), readers.get(u.pathname.slice(1))) : null)
      : u.host === 'error' ? pages.error(theme(), u.searchParams.get('url') || '', u.searchParams.get('reason') || '', u.searchParams.get('insecure') || '')
        : null;
    return html === null ? new Response('Not found', { status: 404 })
      : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  const harmless = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];
  const askable = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard' };
  const granted = new Set(); // forgotten when the browser closes
  const origin = (u) => { try { return new URL(u).origin; } catch { return ''; } };
  const isPrivate = ses === session.fromPartition(PRIVATE);
  // Choices ticked "Remember" are kept on disk for normal tabs (Tools > Site Permissions lists and forgets them).
  const remembered = (from, permission) => (isPrivate ? '' : (store.data.sitePerms || {})[`${from} ${permission}`] || '');
  ses.setPermissionCheckHandler((_wc, permission, from) => harmless.includes(permission) || granted.has(`${origin(from)} ${permission}`) || remembered(origin(from), permission) === 'allow');
  ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (harmless.includes(permission)) return callback(true);
    const from = origin(details.requestingUrl);
    const w = owners.get(wc.id) || lastFocused;
    if (!askable[permission] || !from || !live(w)) return callback(false);
    const known = remembered(from, permission);
    if (known) return callback(known === 'allow');
    const r = await dialog.showMessageBox(w.win, {
      type: 'question', buttons: ['Allow', 'Block'], defaultId: 1, cancelId: 1, message: `Allow ${from} to ${askable[permission]}?`,
      ...(isPrivate ? {} : { checkboxLabel: 'Remember my choice for this site' }),
    });
    if (r.checkboxChecked && !isPrivate) {
      const all = { ...(store.data.sitePerms || {}), [`${from} ${permission}`]: r.response === 0 ? 'allow' : 'block' };
      store.set({ sitePerms: Object.fromEntries(Object.entries(all).slice(-500)) });
    }
    if (r.response === 0) granted.add(`${from} ${permission}`);
    callback(r.response === 0);
  });
  ses.on('will-download', (_e, item, wc) => {
    const w = owners.get(wc?.id) || lastFocused;
    const name = item.getFilename();
    downloads.track(item, { private: ses === session.fromPartition(PRIVATE) });
    send(w, 'status', `Downloading ${name}...`);
    item.on('updated', () => {
      const total = item.getTotalBytes();
      if (total) send(w, 'status', `Downloading ${name}: ${Math.floor((item.getReceivedBytes() / total) * 100)}%`);
    });
    item.once('done', (_ev, state) => send(w, 'status', state === 'completed' ? `Downloaded ${name}` : `Download ${state}: ${name}`));
  });
  blocking.attach(ses);
}

function createWindow({ private: isPrivate = false } = {}) {
  const b = store.data.bounds;
  const onScreen = !isPrivate && b.x !== undefined && screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + 40 > a.y && b.y >= a.y - 10);
  const offset = isPrivate ? { x: (lastFocused?.win.getBounds().x ?? 60) + 30, y: (lastFocused?.win.getBounds().y ?? 60) + 30 } : {};
  const win = new BrowserWindow({
    width: b.width, height: b.height, ...(onScreen ? { x: b.x, y: b.y } : offset),
    minWidth: 640, minHeight: 420, frame: false, icon: path.join(__dirname, '..', 'assets', 'icon.png'), show: false, title: isPrivate ? 'HyperXplorer [InPrivate]' : 'HyperXplorer',
    webPreferences: { preload: path.join(__dirname, fs.existsSync(path.join(__dirname, 'preload.bundle.js')) ? 'preload.bundle.js' : 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const w = { win, tabs: new Map(), activeId: null, area: { x: 0, y: 0, width: 0, height: 0 }, frozen: false, htmlFullscreen: false, private: isPrivate };
  windows.set(win.webContents.id, w);
  lastFocused = w;
  win.setMenu(null);
  const ui = win.webContents;
  ui.on('will-navigate', (e) => e.preventDefault());
  ui.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.on('before-input-event', (e, input) => onKey(w, e, input));
  win.once('ready-to-show', () => win.show());
  for (const ev of ['maximize', 'unmaximize']) win.on(ev, () => send(w, 'maximized', win.isMaximized()));
  win.on('focus', () => { lastFocused = w; send(w, 'window-focus', true); });
  win.on('blur', () => send(w, 'window-focus', false));
  win.on('resize', () => { if (w.htmlFullscreen) layout(w); });
  win.on('close', () => {
    if (!isPrivate && !win.isMaximized() && !win.isFullScreen()) store.set({ bounds: win.getBounds() });
    if (!isPrivate && [...windows.values()].filter((x) => !x.private && live(x)).length <= 1) saveSession();
    store.flush();
  });
  win.on('closed', () => {
    windows.delete(ui.id);
    for (const id of [...w.tabs.keys()]) owners.delete(id);
    w.tabs.clear();
    w.activeId = null;
    if (lastFocused === w) lastFocused = [...windows.values()].pop() || null;
    if (isPrivate && privateTabCount() === 0) forgetPrivate();
  });
  ui.on('did-finish-load', () => applyScale(w));
  win.loadFile(UI_FILE);
  return w;
}

function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const w = windows.get(e.sender.id);
    if (!w || !live(w)) throw new Error('Not allowed');
    return fn(w, ...args);
  });
}

// A path the person typed or dropped, as a file:// address (only if it exists).
function pathURL(text, cwd = process.cwd()) {
  let p = String(text).trim().replace(/^["']|["']$/g, '');
  if (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return null;
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = path.join(os.homedir(), p.slice(1));
  if (!path.isAbsolute(p) && cwd && !/^\.{1,2}[\\/]/.test(p)) return null;
  try { p = path.resolve(cwd || '/', p); return fs.existsSync(p) ? pathToFileURL(p).href : null; } catch { return null; }
}

// What a launch asked for: an address, or a file or folder.
function startURL(argv, cwd) {
  const args = (app.isPackaged ? argv.slice(1) : argv.slice(2)).filter((a) => a && !a.startsWith('-') && path.resolve(a) !== app.getAppPath());
  for (const a of args) { if (/^(https?|file):\/\//i.test(a)) return a; const u = pathURL(a, cwd); if (u) return u; }
  return '';
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv, cwd) => {
    const w = [...windows.values()].find((x) => !x.private && live(x)) || lastFocused;
    if (!live(w)) return;
    if (w.win.isMinimized()) w.win.restore();
    w.win.focus();
    const asked = startURL(argv, cwd);
    if (asked) actions.newTab(w, asked);
  });

  handle('init', (w) => {
    if (!w.tabs.size) {
      const first = !w.private && !restored && !w.initial;
      if (first) restored = true;
      const urls = w.initial || (w.private ? [store.data.home] : startupURLs(first));
      const asked = !w.private && first ? startURL(process.argv) : '';
      const pins = first && Array.isArray(store.data.pinned) ? store.data.pinned.slice(0, 20) : [];
      pins.forEach((url) => { createTab(w, { url, background: true }).pinned = true; });
      urls.forEach((url, i) => createTab(w, { url, background: i > 0 || pins.length > 0 }));
      if (pins.length) selectTab(w, [...w.tabs.keys()][pins.length]);
      if (asked) createTab(w, { url: asked });
    }
    else update(w);
    return { settings: publicSettings(), themeFile, themeError, engines: ENGINES, platform: process.platform, maximized: w.win.isMaximized(),
      private: w.private, versions: { app: app.getVersion(), chromium: process.versions.chrome } };
  });
  handle('act', (w, name, ...args) => (Object.hasOwn(actions, name) ? actions[name](w, ...args) : undefined));
  handle('save', saveSettings);
  handle('area', (w, r) => {
    w.area = { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) };
    layout(w);
  });
  // Pages are drawn above the UI, so menus and dialogs swap the page for a picture of it.
  handle('snapshot', async (w) => {
    const ids = shown(w);
    if (!ids.length) return '';
    try {
      const images = await Promise.all(ids.map((id) => w.tabs.get(id).view.webContents.capturePage()));
      if (ids.length === 1) return images[0].isEmpty() ? '' : images[0].toDataURL();
      const rects = rectsFor(w, ids);
      return images.map((img, i) => ({ data: img.isEmpty() ? '' : img.toDataURL(), x: rects[i].x - w.area.x, y: 0, width: rects[i].width, height: rects[i].height }));
    } catch { return ''; }
  });
  handle('freeze', (w, on) => { w.frozen = !!on; layout(w); });
  handle('history', () => store.data.history.slice(0, 200));

  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    vault = new Vault(path.join(app.getPath('userData'), 'vault.json'), safeStorage);
    logins = new Logins({ vault, store, host: {
      tabFor: (wc) => { const w = owners.get(wc.id); const t = w?.tabs.get(wc.id); return t ? { w, t } : null; },
      send: (w, channel, payload) => send(w, channel, payload),
      refresh: (w) => update(w),
      changed: () => sendAll('settings', publicSettings()),
    } });
    downloads = new Downloads(store, () => {});
    suite = new Suite({
      afterVault: () => { logins.touch(); logins.host.changed(); },
      mailOptions: process.env.HYPERXPLORER_MAIL_TEST ? JSON.parse(process.env.HYPERXPLORER_MAIL_TEST) : {}, // lets the automated tests talk to a fake mail server
      electron: { BrowserWindow, ipcMain, dialog, Notification, net, screen, shell }, dir: app.getPath('userData'), store, vault, version: app.getVersion(),
      settings: () => { const d = store.data; return { theme: d.theme, darkMode: d.darkMode, colour: d.colour, scale: Scale.normalize(d.scale) }; },
      themeData: () => themeData, scale: () => Scale.normalize(store.data.scale),
      openExternal: (url) => shell.openExternal(url),
      browser: { focus: () => {
        const w = [...windows.values()].find((x) => !x.private && live(x));
        if (!w) return createWindow();
        if (w.win.isMinimized()) w.win.restore();
        w.win.show(); w.win.focus();
        return w;
      } },
    });
    let told = '';
    updates = new Updates(async () => {
      sendAll('settings', publicSettings());
      if (updates.info.state !== 'ready' || told === updates.info.version || !live(lastFocused)) return;
      told = updates.info.version;
      const r = await dialog.showMessageBox(lastFocused.win, { type: 'info', buttons: ['Restart Now', 'Later'], defaultId: 0, cancelId: 1,
        message: `HyperXplorer ${updates.info.version} is ready`, detail: 'Restart to finish updating. It also installs when you next close the browser.' });
      if (r.response === 0) updates.install();
    });
    loadThemes();
    blocking = new Blocking({
      dir: app.getPath('userData'),
      privacy,
      fetchText: async (url) => {
        const res = await net.fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      },
      onStatus: () => sendAll('settings', publicSettings()),
      onBlocked: (id) => {
        const w = owners.get(id);
        const t = w?.tabs.get(id);
        if (!t) return;
        t.blocked++;
        clearTimeout(w.blockTimer);
        w.blockTimer = setTimeout(() => update(w), 250);
      },
    });
    for (const name of [WEB, PRIVATE]) setupSession(session.fromPartition(name));
    extensions = new Extensions({
      dir: app.getPath('userData'), session: session.fromPartition(WEB),
      onChange: () => sendAll('settings', publicSettings()),
      approve: async (d) => {
        const r = await dialog.showMessageBox(lastFocused?.win, {
          type: 'question', buttons: ['Add extension', 'Cancel'], defaultId: 1, cancelId: 1,
          message: `Add "${d.localizedName}"?`, detail: 'Extensions can read and change the pages you visit. Only add ones you trust. They do not run in private tabs.',
        });
        return r.response === 0;
      },
      tabs: {
        createTab: async (details) => {
          const w = [...windows.values()].find((x) => !x.private && live(x) && x === lastFocused) || [...windows.values()].find((x) => !x.private && live(x));
          if (!w) throw new Error('No window');
          const t = createTab(w, { url: details.url, background: details.active === false });
          return [t.view.webContents, w.win];
        },
        selectTab: (wc) => { const w = owners.get(wc.id); if (w) selectTab(w, wc.id); },
        removeTab: (wc) => { const w = owners.get(wc.id); if (w) removeTab(w, wc.id); },
      },
    });
    extensions.start().catch((e) => console.error(e));
    createWindow();
    setTimeout(() => blocking.rebuild(), 1500);
    updates.start();
    const checkUpdates = () => { if (store.data.autoUpdate !== false) updates.check(); };
    setTimeout(checkUpdates, 8000);
    setInterval(checkUpdates, 6 * 3600 * 1000).unref();
    // Offer to become the default browser (installed builds only), unless the person said not to ask.
    if (app.isPackaged && store.data.askDefault !== false) setTimeout(async () => {
      if (isDefault() || !live(lastFocused)) return;
      const r = await dialog.showMessageBox(lastFocused.win, { type: 'question', buttons: ['Make Default', 'Not Now'], defaultId: 0, cancelId: 1,
        message: 'Make HyperXplorer your default browser?', checkboxLabel: "Don't ask again" });
      if (r.checkboxChecked) store.set({ askDefault: false });
      if (r.response === 0) { await makeDefault(); sendAll('settings', publicSettings()); }
    }, 4000);
    app.on('activate', () => { if (!windows.size) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
  let wiped = false;
  app.on('before-quit', (e) => {
    saveSession(); store?.flush(); suite?.close();
    if (wiped || !store || !privacy().clearOnExit) return;
    e.preventDefault();
    wiped = true;
    Promise.race([wipeBrowsingData(), new Promise((r) => setTimeout(r, 5000))]).catch(() => {}).finally(() => app.quit());
  });
}
