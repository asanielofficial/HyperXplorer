// The password vault: an encrypted file holding every saved login.
// Two ways to lock it: a master password (the key comes from the password and is never stored), or the operating
// system's keychain (a random key kept by Electron's safeStorage, so nothing to type).
const crypto = require('node:crypto');
const fs = require('node:fs');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const AAD = Buffer.from('hyperxplorer-vault-v1');
const KDF = { N: 2 ** 15, r: 8, p: 1 };

class Vault {
  // file: where the vault lives. safeStorage: { isEncryptionAvailable, encryptString, decryptString }, or null.
  constructor(file, safeStorage = null, kdf = KDF) {
    this.file = file;
    this.safe = safeStorage;
    this.kdf = kdf;
    this.header = null;
    this.key = null;
    this.entries = [];
    this.load();
  }

  load() {
    try { this.header = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.header = null; }
    if (this.header && ![1].includes(this.header.v)) this.header = null;
  }

  get exists() { return !!this.header; }
  get mode() { return this.header?.mode || null; }
  get unlocked() { return !!this.key; }
  get keychainAvailable() { try { return !!this.safe?.isEncryptionAvailable(); } catch { return false; } }
  status() { return { exists: this.exists, mode: this.mode, unlocked: this.unlocked, keychain: this.keychainAvailable, count: this.unlocked ? this.entries.length : undefined }; }

  async derive(master, salt, kdf = this.kdf) {
    return scrypt(Buffer.from(String(master).normalize('NFKC')), salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * 1024 * 1024 });
  }

  encrypt(key, entries) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(AAD);
    const data = Buffer.concat([c.update(JSON.stringify({ entries }), 'utf8'), c.final()]);
    return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
  }

  decrypt(key, h) {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(h.iv, 'base64'));
    d.setAAD(AAD);
    d.setAuthTag(Buffer.from(h.tag, 'base64'));
    const text = Buffer.concat([d.update(Buffer.from(h.data, 'base64')), d.final()]).toString('utf8');
    return JSON.parse(text).entries;
  }

  // Makes a new, empty vault (or replaces the whole thing).
  async create(mode, master) {
    if (mode === 'master') {
      if (!master || String(master).length < 8) throw new Error('The master password must be at least 8 characters.');
      const salt = crypto.randomBytes(16);
      const key = await this.derive(master, salt);
      this.header = { v: 1, mode, kdf: { ...this.kdf, salt: salt.toString('base64') } };
      this.key = key;
    } else if (mode === 'keychain') {
      if (!this.keychainAvailable) throw new Error("This computer has no secure keychain available. Use a master password instead.");
      this.key = crypto.randomBytes(32);
      this.header = { v: 1, mode, wrapped: this.safe.encryptString(this.key.toString('base64')).toString('base64') };
    } else throw new Error('Unknown vault type.');
    this.entries = [];
    this.save();
  }

  async unlock(master) {
    if (!this.header) throw new Error('There is no vault yet.');
    let key;
    if (this.header.mode === 'master') {
      key = await this.derive(master ?? '', Buffer.from(this.header.kdf.salt, 'base64'), this.header.kdf);
    } else {
      try { key = Buffer.from(this.safe.decryptString(Buffer.from(this.header.wrapped, 'base64')), 'base64'); }
      catch { throw new Error('The keychain would not release the vault key.'); }
    }
    try { this.entries = this.decrypt(key, this.header); }
    catch { throw new Error(this.header.mode === 'master' ? 'That master password is not right.' : 'The vault could not be read.'); }
    this.key = key;
  }

  lock() { this.key = null; this.entries = []; }

  save() {
    if (!this.key) throw new Error('The vault is locked.');
    const body = { ...this.header, ...this.encrypt(this.key, this.entries) };
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.header = body;
  }

  // Logins for one site (origin), newest used first.
  forOrigin(origin) { return this.entries.filter((e) => e.origin === origin).sort((a, b) => (b.used || 0) - (a.used || 0)); }
  get(id) { return this.entries.find((e) => e.id === id); }

  add(e) {
    const now = Date.now();
    const entry = { id: crypto.randomUUID(), origin: e.origin, name: e.name || '', username: e.username || '', password: e.password || '', notes: e.notes || '', created: now, modified: now, used: 0 };
    this.entries.push(entry);
    this.save();
    return entry;
  }

  update(id, patch) {
    const e = this.get(id);
    if (!e) return null;
    for (const k of ['origin', 'name', 'username', 'password', 'notes']) if (typeof patch[k] === 'string') e[k] = patch[k];
    e.modified = Date.now();
    this.save();
    return e;
  }

  touch(id) { const e = this.get(id); if (e) { e.used = Date.now(); this.save(); } }
  remove(id) { const n = this.entries.length; this.entries = this.entries.filter((e) => e.id !== id); if (this.entries.length !== n) this.save(); }

  // Adds imported logins, skipping ones already saved (same site, user and password). Returns how many were new.
  addMany(list) {
    let added = 0;
    for (const e of list) {
      if (this.entries.some((x) => x.origin === e.origin && x.username === e.username && x.password === e.password)) continue;
      const now = Date.now();
      this.entries.push({ id: crypto.randomUUID(), origin: e.origin, name: e.name || '', username: e.username || '', password: e.password, notes: e.notes || '', created: now, modified: now, used: 0 });
      added++;
    }
    if (added) this.save();
    return added;
  }

  async changeMaster(oldMaster, newMaster) {
    if (this.mode !== 'master') throw new Error('The vault does not use a master password.');
    await this.unlock(oldMaster);
    await this.create('master', newMaster).catch((e) => { throw e; });
  }

  // Moves to the other way of locking, keeping every login.
  async switchMode(mode, master) {
    if (!this.unlocked) throw new Error('Unlock the vault first.');
    const keep = this.entries;
    await this.create(mode, master);
    this.entries = keep;
    this.save();
  }

  destroy() { this.lock(); this.header = null; try { fs.rmSync(this.file, { force: true }); } catch { /* already gone */ } }
}

module.exports = { Vault };
