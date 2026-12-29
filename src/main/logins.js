// Saved logins in the browser: remembers what pages send, offers to save, fills, and runs the vault for the manager window.
const crypto = require('node:crypto');
const { ipcMain, clipboard, safeStorage } = require('electron');
const P = require('../shared/passwords');

const rand = (n) => crypto.randomInt(n);

class Logins {
  // vault: a Vault. host: what the browser provides - tabFor(webContents) -> { w, t } | null, send(w, channel, payload),
  // refresh(w) to redraw tab state, store, and private(t) to tell private tabs.
  constructor({ vault, host, store }) {
    this.vault = vault;
    this.host = host;
    this.store = store;
    this.pending = new Map(); // token -> prompt waiting for an answer
    this.timer = null;
    this.clip = null;
    ipcMain.on('hx:pw', (e, msg) => this.fromPage(e, msg, false));
    ipcMain.handle('hx:pw', (e, msg) => this.fromPage(e, msg, true));
  }

  get settings() { return { autofill: true, offer: true, lockMinutes: 15, ...this.store.data.passwords }; }
  get never() { return Array.isArray(this.store.data.neverSave) ? this.store.data.neverSave : []; }

  status() { return { ...this.vault.status(), settings: this.settings, never: this.never }; }

  // ---- locking ----------------------------------------------------------------------------

  touch() {
    clearTimeout(this.timer);
    const min = this.settings.lockMinutes;
    if (this.vault.unlocked && this.vault.mode === 'master' && min > 0) this.timer = setTimeout(() => this.lock(), min * 60000);
  }

  lock() {
    clearTimeout(this.timer);
    this.vault.lock();
    this.host.changed();
  }

  // ---- messages from pages ----------------------------------------------------------------

  fromPage(e, msg, wantsReply) {
    const found = e.senderFrame && e.senderFrame === e.sender.mainFrame ? this.host.tabFor(e.sender) : null;
    const origin = P.originOf(e.senderFrame?.url || '');
    const reply = (v) => { if (wantsReply) return v; };
    if (!found || !origin || !msg || typeof msg !== 'object') return reply(null);
    const { w, t } = found;
    t.login ||= {};
    if (msg.type === 'state') {
      t.login = { ...t.login, has: !!msg.hasPassword, signup: !!msg.signup, origin };
      // A full page load after a submitted login that no longer has a password field means it worked.
      if (!msg.hasPassword && t.capture && Date.now() - t.capture.time < 60000) this.offer(w, t, origin);
      this.host.refresh(w);
      return reply(null);
    }
    if (msg.type === 'capture') {
      if (typeof msg.password !== 'string' || !msg.password || msg.password.length > 500) return reply(null);
      t.capture = { origin, username: String(msg.username || '').slice(0, 300), password: msg.password, isNew: !!msg.isNew, time: Date.now() };
      return reply(null);
    }
    if (msg.type === 'gone') { if (t.capture) this.offer(w, t, origin); return reply(null); }
    if (msg.type === 'auto') {
      if (!this.settings.autofill || !this.vault.unlocked || !P.fillable(origin)) return reply(null);
      const list = this.vault.forOrigin(origin);
      if (list.length !== 1) return reply(null);
      this.touch();
      this.vault.touch(list[0].id);
      return reply({ username: list[0].username, password: list[0].password });
    }
    return reply(null);
  }

  // After a login was sent: ask whether to keep it.
  offer(w, t, origin) {
    const c = t.capture;
    t.capture = null;
    if (!c || c.origin !== origin || t.private || !this.settings.offer || this.never.includes(origin) || !P.fillable(origin)) return;
    let kind = 'save';
    if (this.vault.unlocked) {
      const same = this.vault.forOrigin(origin).find((x) => x.username === c.username);
      if (same && same.password === c.password) { this.vault.touch(same.id); return; }
      if (same) kind = 'update';
    }
    const token = crypto.randomBytes(8).toString('hex');
    this.pending.set(token, { origin, username: c.username, password: c.password, kind });
    for (const k of this.pending.keys()) if (this.pending.size > 5) this.pending.delete(k); else break;
    this.host.send(w, 'pw-prompt', { token, kind, host: P.hostOf(origin), username: c.username });
  }

  // The person's answer to the prompt: save, never, or dismiss.
  async answer(token, what) {
    const p = this.pending.get(token);
    if (!p) return { ok: false, error: 'That offer has expired.' };
    if (what === 'never') {
      this.store.set({ neverSave: [...new Set([...this.never, p.origin])].slice(0, 500) });
      this.pending.delete(token);
      return { ok: true };
    }
    if (what !== 'save') { this.pending.delete(token); return { ok: true }; }
    if (!this.vault.exists) return { ok: false, need: 'setup' };
    if (!this.vault.unlocked) return { ok: false, need: 'unlock' };
    const same = this.vault.forOrigin(p.origin).find((x) => x.username === p.username);
    if (same) this.vault.update(same.id, { password: p.password }); else this.vault.add({ origin: p.origin, name: P.hostOf(p.origin), username: p.username, password: p.password });
    this.pending.delete(token);
    this.touch();
    this.host.changed();
    return { ok: true };
  }

  // ---- filling ----------------------------------------------------------------------------

  // Logins that fit the page in this tab, for the key button.
  forTab(t) {
    const origin = t.login?.origin;
    if (!origin || !this.vault.unlocked) return [];
    return this.vault.forOrigin(origin).map((e) => ({ id: e.id, username: e.username }));
  }

  fill(t, id) {
    const e = this.vault.get(id);
    const origin = t.login?.origin;
    if (!e || !origin || e.origin !== origin || !P.fillable(origin)) return false;
    t.view.webContents.mainFrame.send('hx:pw', { type: 'fill', username: e.username, password: e.password });
    this.vault.touch(id);
    this.touch();
    return true;
  }

  fillNew(t, password) {
    if (!t.login?.origin || !P.fillable(t.login.origin)) return false;
    t.view.webContents.mainFrame.send('hx:pw', { type: 'fill-new', password });
    t.capture = { origin: t.login.origin, username: '', password, isNew: true, time: Date.now() };
    return true;
  }

  // ---- the manager ------------------------------------------------------------------------

  list() {
    if (!this.vault.unlocked) return [];
    this.touch();
    const counts = new Map();
    const mine = this.vault.entries.filter((e) => !e.origin.startsWith('mail:')); // mail account passwords live in the vault but not in this list
    for (const e of mine) counts.set(e.password, (counts.get(e.password) || 0) + 1);
    return mine.map((e) => ({
      id: e.id, origin: e.origin, host: P.hostOf(e.origin), name: e.name, username: e.username, used: e.used, modified: e.modified,
      weak: P.strength(e.password).score <= 1, reused: counts.get(e.password) > 1,
    })).sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username));
  }

  full(id) {
    const e = this.vault.get(id);
    if (!e) return null;
    this.touch();
    return { ...e, strength: P.strength(e.password) };
  }

  save(entry) {
    const origin = P.originOf(entry.origin || '') || P.originOf('https://' + String(entry.origin || '').replace(/^\/+/, ''));
    if (!origin) throw new Error('Enter the address of the site, for example https://example.com');
    if (!entry.password) throw new Error('The password cannot be empty.');
    const fields = { origin, name: String(entry.name || P.hostOf(origin)).slice(0, 200), username: String(entry.username || '').slice(0, 300), password: String(entry.password).slice(0, 500), notes: String(entry.notes || '').slice(0, 5000) };
    const saved = entry.id && this.vault.get(entry.id) ? this.vault.update(entry.id, fields) : this.vault.add(fields);
    this.touch();
    this.host.changed();
    return saved.id;
  }

  copy(id, what) {
    const e = this.vault.get(id);
    if (!e) return false;
    const text = what === 'username' ? e.username : e.password;
    clipboard.writeText(text);
    clearTimeout(this.clip);
    if (what !== 'username') this.clip = setTimeout(() => { if (clipboard.readText() === text) clipboard.clear(); }, 30000);
    this.touch();
    return true;
  }

  generate(opts) { return P.generate({ length: Number(opts?.length) || 18, lower: opts?.lower !== false, upper: opts?.upper !== false, digits: opts?.digits !== false, symbols: opts?.symbols !== false }, rand); }
}

module.exports = { Logins, safeStorage };
