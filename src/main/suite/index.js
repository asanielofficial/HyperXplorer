// The suite: Mail, Calendar and Contacts, each in a window of its own.
const path = require('node:path');
const fs = require('node:fs');
const { Contacts } = require('./contacts');
const { Calendars } = require('./calendar');
const { Mail } = require('./mail');

const APPS = { mail: 'Mail', calendar: 'Calendar', contacts: 'Contacts' };
const PAGE = path.join(__dirname, '..', '..', 'suite', 'suite.html');

class Suite {
  // deps: electron { BrowserWindow, ipcMain, dialog, Notification, net }, dir, store, settings(), themeData(), scale(), vault, browser { focus(), newWindow() }
  constructor(deps) {
    this.d = deps;
    this.windows = new Map(); // app -> BrowserWindow
    const dir = deps.dir;
    this.contacts = new Contacts(path.join(dir, 'contacts.json'));
    this.calendars = new Calendars(path.join(dir, 'calendar.json'), {
      fetchText: async (url) => { const r = await deps.electron.net.fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); },
      notify: (o, minutes) => this.remind(o, minutes),
    });
    this.mail = new Mail({ dir, vault: deps.vault, contacts: this.contacts, afterVault: deps.afterVault, ...(deps.mailOptions || {}) });
    this.extra = [this.mail];
    this.pendingCompose = null;
    this.api = this.buildApi();
    deps.electron.ipcMain.handle('suite:call', (e, name, ...args) => {
      const win = deps.electron.BrowserWindow.fromWebContents(e.sender);
      if (!win || ![...this.windows.values()].includes(win)) throw new Error('Not allowed');
      if (!Object.hasOwn(this.api, name)) throw new Error('Unknown request: ' + name);
      return this.api[name](win, ...args);
    });
    this.timer = setInterval(() => this.calendars.tick(), 30000);
    this.timer.unref?.();
    this.refresher = setInterval(() => this.calendars.refreshAll().then(() => this.changed('calendar')).catch(() => {}), 3600000);
    this.refresher.unref?.();
    setTimeout(() => this.calendars.refreshAll().then(() => this.changed('calendar')).catch(() => {}), 20000).unref?.();
  }

  remind(o, minutes) {
    const { Notification } = this.d.electron;
    const when = o.allDay ? 'all day' : new Date(o.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    try {
      const n = new Notification({ title: o.title || '(No title)', body: minutes ? `Starts in ${minutes >= 60 && minutes % 60 === 0 ? minutes / 60 + ' hours' : minutes + ' minutes'} (${when})${o.location ? ' - ' + o.location : ''}` : `Starting now (${when})` });
      n.on('click', () => this.open('calendar'));
      n.show();
    } catch { /* notifications are not available here */ }
    for (const win of this.windows.values()) this.send(win, 'reminder', { title: o.title, start: o.start, minutes });
  }

  send(win, channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
  broadcast(channel, payload) { for (const win of this.windows.values()) this.send(win, channel, payload); }
  changed(what) { this.broadcast('changed', what); }
  settingsChanged() { for (const win of this.windows.values()) { this.send(win, 'settings', this.d.settings()); this.zoom(win); } }
  zoom(win) { if (!win.isDestroyed()) win.webContents.setZoomFactor(this.d.scale().ui / 100); }
  isOpen(app) { return this.windows.has(app); }

  open(app) {
    if (app === 'browser') return this.d.browser.focus();
    if (!Object.hasOwn(APPS, app)) return;
    const have = this.windows.get(app);
    if (have && !have.isDestroyed()) { if (have.isMinimized()) have.restore(); have.show(); have.focus(); return have; }
    const { BrowserWindow, screen } = this.d.electron;
    const saved = (this.d.store.data.suiteBounds || {})[app];
    const onScreen = saved && screen.getAllDisplays().some(({ workArea: a }) => saved.x < a.x + a.width && saved.x + saved.width > a.x && saved.y < a.y + a.height && saved.y + 40 > a.y && saved.y >= a.y - 10);
    const win = new BrowserWindow({
      width: saved?.width || 1000, height: saved?.height || 700, ...(onScreen ? { x: saved.x, y: saved.y } : {}),
      minWidth: 560, minHeight: 380, frame: false, show: false, title: 'HyperXplorer ' + APPS[app],
      icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, '..', 'suite-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: ['--suite-app=' + app] },
    });
    win.setMenu(null);
    this.windows.set(app, win);
    const wc = win.webContents;
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto):/i.test(url)) this.d.openExternal(url); return { action: 'deny' }; });
    win.once('ready-to-show', () => win.show());
    for (const ev of ['maximize', 'unmaximize']) win.on(ev, () => this.send(win, 'maximized', win.isMaximized()));
    win.on('focus', () => this.send(win, 'window-focus', true));
    win.on('blur', () => this.send(win, 'window-focus', false));
    win.on('close', () => { if (!win.isMaximized() && !win.isFullScreen()) { this.d.store.set({ suiteBounds: { ...(this.d.store.data.suiteBounds || {}), [app]: win.getBounds() } }); } });
    win.on('closed', () => { if (app === 'mail') this.mailReady = false; if (this.windows.get(app) === win) this.windows.delete(app); this.d.onWindowsChanged?.(); });
    wc.on('did-finish-load', () => this.zoom(win));
    win.loadFile(PAGE, { query: { app } });
    this.d.onWindowsChanged?.();
    return win;
  }

  appOf(win) { for (const [k, v] of this.windows) if (v === win) return k; return ''; }
  close() { clearInterval(this.timer); clearInterval(this.refresher); this.contacts.doc.flush(); this.calendars.doc.flush(); this.extra.forEach((x) => x.close?.()); }

  async pick(win, options) { const r = await this.d.electron.dialog.showOpenDialog(win, options); return r.canceled ? null : r.filePaths; }
  async saveAs(win, options, text) { const r = await this.d.electron.dialog.showSaveDialog(win, options); if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, text); return r.filePath; }
  fail(fn) { return Promise.resolve().then(fn).then((v) => ({ ok: true, value: v }), (e) => ({ ok: false, error: e.message || String(e) })); }

  buildApi() {
    const { contacts, calendars } = this;
    const self = this;
    const readText = (p) => { if (fs.statSync(p).size > 50 * 1024 * 1024) throw new Error('That file is too big.'); return fs.readFileSync(p, 'utf8'); };
    return {
      init: (win) => ({ app: self.appOf(win), settings: self.d.settings(), themeData: self.d.themeData(), maximized: win.isMaximized(), platform: process.platform, version: self.d.version }),
      winMin: (win) => win.minimize(),
      winMax: (win) => (win.isMaximized() ? win.unmaximize() : win.maximize()),
      winClose: (win) => win.close(),
      openApp: (_win, app) => { self.open(app); },
      openLink: (_win, url) => { if (/^(https?|mailto):/i.test(url)) self.d.openExternal(url); },

      contactList: () => ({ contacts: contacts.all(), groups: contacts.groups() }),
      contactSave: (_win, c) => self.fail(() => { const r = contacts.save(c); self.changed('contacts'); return r; }),
      contactDelete: (_win, ids) => { const n = contacts.remove(ids); self.changed('contacts'); return n; },
      contactSuggest: (_win, text) => contacts.suggest(text),
      contactImport: (win) => self.fail(async () => {
        const files = await self.pick(win, { title: 'Import contacts', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Contacts (.vcf, .csv)', extensions: ['vcf', 'csv'] }] });
        if (!files) return null;
        let added = 0, merged = 0;
        for (const f of files) { const t = readText(f); const r = /\.csv$/i.test(f) ? contacts.importCSV(t) : contacts.importVCF(t); added += r.added; merged += r.merged; }
        self.changed('contacts');
        return { added, merged };
      }),
      contactExport: (win, kind, ids) => self.fail(() => (kind === 'csv'
        ? self.saveAs(win, { title: 'Export contacts', defaultPath: 'contacts.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] }, contacts.exportCSV(ids))
        : self.saveAs(win, { title: 'Export contacts', defaultPath: 'contacts.vcf', filters: [{ name: 'vCard', extensions: ['vcf'] }] }, contacts.exportVCF(ids)))),

      mailAccounts: () => self.mail.list(),
      mailSaveAccount: (_win, a, password) => self.fail(async () => { const r = await self.mail.saveAccount(a || {}, password || ''); self.changed('mail'); return r; }),
      mailTest: (_win, a, password) => self.fail(() => self.mail.test(a || {}, password || '')),
      mailRemoveAccount: (_win, id) => { self.mail.removeAccount(id); self.changed('mail'); },
      mailVaultSetup: (_win, mode, master) => self.fail(async () => { await self.d.vault.create(mode, mode === 'master' ? master : undefined); self.d.afterVault?.(); }),
      mailVaultUnlock: (_win, master) => self.fail(async () => { await self.d.vault.unlock(master); self.d.afterVault?.(); }),
      mailFolders: (_win, id) => self.fail(() => self.mail.folders(id)),
      mailMessages: (_win, id, folder, opts) => self.fail(() => self.mail.messages(id, folder, opts || {})),
      mailMessage: (_win, id, folder, uid) => self.fail(() => self.mail.message(id, folder, uid)),
      mailFlag: (_win, id, folder, uids, flag, on) => self.fail(() => self.mail.flag(id, folder, uids, flag, on)),
      mailMove: (_win, id, folder, uids, dest) => self.fail(() => self.mail.move(id, folder, uids, dest)),
      mailDelete: (_win, id, folder, uids) => self.fail(() => self.mail.remove(id, folder, uids)),
      mailCreateFolder: (_win, id, name) => self.fail(() => self.mail.createFolder(id, String(name || '').trim())),
      mailSend: (_win, id, msg) => self.fail(() => self.mail.send(id, msg || {})),
      mailPickFiles: async (win) => { const files = await self.pick(win, { title: 'Attach files', properties: ['openFile', 'multiSelections'] }); return (files || []).map((p) => ({ path: p, name: path.basename(p), size: fs.statSync(p).size })); },
      mailSaveAttachment: (win, key, index) => self.fail(async () => {
        const r = await self.d.electron.dialog.showSaveDialog(win, { title: 'Save attachment', defaultPath: self.mail.attachmentName(key, index) });
        if (r.canceled || !r.filePath) return null;
        return self.mail.saveAttachment(key, index, r.filePath);
      }),
      mailOpenAttachment: (_win, key, index) => self.fail(async () => { const err = await self.d.electron.shell.openPath(self.mail.tempAttachment(key, index)); if (err) throw new Error(err); }),
      mailCompose: (_win, payload) => self.fail(() => {
        const win = self.open('mail');
        if (win && !win.webContents.isLoading() && self.mailReady) self.send(win, 'compose', payload);
        else self.pendingCompose = payload;
      }),
      mailPending: () => { self.mailReady = true; const p = self.pendingCompose; self.pendingCompose = null; return p; },

      calList: () => ({ calendars: calendars.calendars, defaultCal: calendars.defaultCal() }),
      calRange: (_win, from, to) => calendars.range(Number(from), Number(to)),
      calSaveCalendar: (_win, c) => self.fail(() => { const r = calendars.saveCalendar(c); self.changed('calendar'); return r; }),
      calRemoveCalendar: (_win, id) => self.fail(() => { calendars.removeCalendar(id); self.changed('calendar'); }),
      calHide: (_win, id, hidden) => { calendars.setHidden(id, hidden); self.changed('calendar'); },
      calGetEvent: (_win, id) => calendars.events.find((e) => e.id === id) || null,
      calSaveEvent: (_win, e) => self.fail(() => { const r = calendars.saveEvent(e); self.changed('calendar'); return r; }),
      calDeleteEvent: (_win, id, key) => { if (key) calendars.skipOccurrence(id, key); else calendars.removeEvent(id); self.changed('calendar'); },
      calImport: (win, calId) => self.fail(async () => {
        const files = await self.pick(win, { title: 'Import events', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Calendar (.ics)', extensions: ['ics'] }] });
        if (!files) return null;
        let added = 0, updated = 0;
        for (const f of files) { const r = calendars.importICS(readText(f), calId); added += r.added; updated += r.updated; }
        self.changed('calendar');
        return { added, updated };
      }),
      calExport: (win, calId) => self.fail(() => self.saveAs(win, { title: 'Export calendar', defaultPath: 'calendar.ics', filters: [{ name: 'Calendar', extensions: ['ics'] }] }, calendars.exportICS(calId))),
      calSubscribe: (_win, url, name) => self.fail(async () => { const c = await calendars.subscribe(url, name); self.changed('calendar'); return c; }),
      calRefresh: (_win, id) => self.fail(async () => { await calendars.refresh(id); self.changed('calendar'); }),
    };
  }
}

module.exports = { Suite, APPS };
