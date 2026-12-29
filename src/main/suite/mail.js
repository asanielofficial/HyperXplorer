// Mail: IMAP for reading, SMTP for sending. Account settings are kept in mail.json; account passwords live in the encrypted vault.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ImapFlow } = require('imapflow');
const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');
const { simpleParser } = require('mailparser');
const { Doc } = require('./store');

const PRESETS = {
  gmail: { label: 'Gmail', imap: { host: 'imap.gmail.com', port: 993, secure: true }, smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, note: 'Turn on 2-Step Verification, then create an App Password at myaccount.google.com/apppasswords and use it here.', savesSent: true },
  outlook: { label: 'Outlook / Microsoft 365', imap: { host: 'outlook.office365.com', port: 993, secure: true }, smtp: { host: 'smtp.office365.com', port: 587, secure: false }, note: 'Work and school accounts may need their administrator to allow IMAP. Personal Outlook.com accounts no longer accept plain passwords for third-party apps.' },
  icloud: { label: 'iCloud Mail', imap: { host: 'imap.mail.me.com', port: 993, secure: true }, smtp: { host: 'smtp.mail.me.com', port: 587, secure: false }, note: 'Create an app-specific password at account.apple.com and use it here.' },
  yahoo: { label: 'Yahoo Mail', imap: { host: 'imap.mail.yahoo.com', port: 993, secure: true }, smtp: { host: 'smtp.mail.yahoo.com', port: 465, secure: true }, note: 'Create an app password in Yahoo account security and use it here.' },
  fastmail: { label: 'Fastmail', imap: { host: 'imap.fastmail.com', port: 993, secure: true }, smtp: { host: 'smtp.fastmail.com', port: 465, secure: true }, note: 'Create an app password in Fastmail settings and use it here.' },
  custom: { label: 'Other (IMAP / SMTP)', imap: { host: '', port: 993, secure: true }, smtp: { host: '', port: 465, secure: true }, note: '' },
};

const PAGE = 50;
const SPECIAL = ['\\Inbox', '\\Drafts', '\\Sent', '\\Archive', '\\Junk', '\\Trash'];
const quiet = () => {};

function cleanAccount(a, old = {}) {
  const port = (n, d) => { n = Number(n); return Number.isInteger(n) && n > 0 && n < 65536 ? n : d; };
  const host = (h) => String(h || '').trim().toLowerCase();
  const out = {
    id: old.id || crypto.randomUUID(), name: String(a.name || '').trim().slice(0, 100), email: String(a.email || '').trim(), user: String(a.user || a.email || '').trim(),
    preset: Object.hasOwn(PRESETS, a.preset) ? a.preset : 'custom', signature: String(a.signature || '').slice(0, 2000),
    imap: { host: host(a.imap?.host), port: port(a.imap?.port, 993), secure: a.imap?.secure !== false },
    smtp: { host: host(a.smtp?.host), port: port(a.smtp?.port, 465), secure: !!a.smtp?.secure },
  };
  if (!/^[^\s@]+@[^\s@]+$/.test(out.email)) throw new Error('Enter a valid email address.');
  if (!out.imap.host || !out.smtp.host) throw new Error('Enter the IMAP and SMTP server names.');
  if (!out.user) throw new Error('Enter the user name.');
  return out;
}

const addr = (list) => (list || []).map((a) => ({ name: a.name || '', address: a.address || '' })).filter((a) => a.address);
const fmtAddr = (a) => (a.name ? `"${a.name.replace(/"/g, '')}" <${a.address}>` : a.address);

function hasAttachment(node) {
  if (!node) return false;
  if (node.disposition && /^attachment$/i.test(node.disposition)) return true;
  return (node.childNodes || []).some(hasAttachment);
}

class Mail {
  // deps: dir, vault, afterVault() (refresh the password manager), contacts, imapOptions (for tests)
  constructor(deps) {
    this.d = deps;
    this.doc = new Doc(path.join(deps.dir, 'mail.json'), { accounts: [] });
    this.attDir = path.join(deps.dir, 'mail-attachments');
    this.recent = new Map(); // parsed messages by key, so attachments can be saved without fetching again
  }

  get accounts() { return this.doc.data.accounts; }
  account(id) { const a = this.accounts.find((x) => x.id === id); if (!a) throw new Error('That account no longer exists.'); return a; }

  vaultEntry(id) { return this.d.vault.unlocked ? this.d.vault.entries.find((e) => e.origin === 'mail:' + id) : null; }
  password(id) {
    const v = this.d.vault;
    if (!v.exists) throw new Error('NEEDVAULT');
    if (!v.unlocked) throw new Error('LOCKED');
    const e = this.vaultEntry(id);
    if (!e) throw new Error('There is no saved password for this account. Edit the account and enter it again.');
    return e.password;
  }
  setPassword(id, email, password) {
    const v = this.d.vault;
    const e = this.vaultEntry(id);
    if (e) v.update(e.id, { password, username: email });
    else v.add({ origin: 'mail:' + id, name: 'Mail: ' + email, username: email, password });
    this.d.afterVault?.();
  }

  list() {
    return { accounts: this.accounts.map((a) => ({ ...a, hasPassword: this.d.vault.unlocked ? !!this.vaultEntry(a.id) : null })), presets: PRESETS,
      vault: { exists: this.d.vault.exists, unlocked: this.d.vault.unlocked, mode: this.d.vault.mode, keychain: this.d.vault.keychainAvailable } };
  }

  imapConfig(a, pass) {
    return { host: a.imap.host, port: a.imap.port, secure: a.imap.secure, auth: { user: a.user, pass }, logger: false, emitLogs: false, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000, ...(this.d.imapOptions || {}) };
  }
  smtpConfig(a, pass) {
    return { host: a.smtp.host, port: a.smtp.port, secure: a.smtp.secure, auth: { user: a.user, pass }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000, ...(this.d.smtpOptions || {}) };
  }

  async withClient(id, fn) {
    const a = this.account(id);
    const c = new ImapFlow(this.imapConfig(a, this.password(id)));
    c.on('error', quiet);
    try { await c.connect(); return await fn(c, a); }
    catch (e) { throw nice(e); }
    finally { try { await c.logout(); } catch { try { c.close(); } catch { /* gone */ } } }
  }

  // Checks the settings before an account is saved.
  async test(input, password) {
    const a = cleanAccount(input);
    const c = new ImapFlow(this.imapConfig(a, password));
    c.on('error', quiet);
    try { await c.connect(); } catch (e) { throw new Error('Receiving (IMAP): ' + nice(e).message); } finally { try { await c.logout(); } catch { try { c.close(); } catch { /* gone */ } } }
    const t = nodemailer.createTransport(this.smtpConfig(a, password));
    try { await t.verify(); } catch (e) { throw new Error('Sending (SMTP): ' + nice(e).message); } finally { t.close(); }
    return true;
  }

  async saveAccount(input, password, { skipTest = false } = {}) {
    const old = input.id ? this.accounts.find((x) => x.id === input.id) : null;
    const a = cleanAccount(input, old || {});
    if (!old && !password) throw new Error('Enter the password.');
    if (!this.d.vault.unlocked) throw new Error(this.d.vault.exists ? 'LOCKED' : 'NEEDVAULT');
    const pass = password || this.password(a.id);
    if (!skipTest) await this.test(a, pass);
    if (password) this.setPassword(a.id, a.email, password);
    if (old) Object.assign(old, a); else this.accounts.push(a);
    this.doc.save();
    return a;
  }

  removeAccount(id) {
    const e = this.vaultEntry(id);
    if (e) { this.d.vault.remove(e.id); this.d.afterVault?.(); }
    this.doc.data.accounts = this.accounts.filter((a) => a.id !== id);
    this.doc.save();
  }

  async folders(id) {
    return this.withClient(id, async (c) => {
      const list = (await c.list()).filter((f) => !f.flags.has('\\Noselect') && !f.flags.has('\\NonExistent'));
      const out = [];
      for (const f of list) {
        let unseen = 0;
        try { unseen = (await c.status(f.path, { unseen: true })).unseen || 0; } catch { /* skip */ }
        out.push({ path: f.path, name: f.name, delimiter: f.delimiter, special: f.specialUse || (f.path.toUpperCase() === 'INBOX' ? '\\Inbox' : ''), unseen, depth: f.path.split(f.delimiter || '/').length - 1 });
      }
      const rank = (f) => { const i = SPECIAL.indexOf(f.special); return i < 0 ? 99 : i; };
      return out.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
    });
  }

  async messages(id, folder, { offset = 0, query = '' } = {}) {
    return this.withClient(id, async (c) => {
      const lock = await c.getMailboxLock(folder, { readOnly: true });
      try {
        const total = c.mailbox.exists;
        let range, opts = {};
        let found = total;
        if (query) {
          const q = String(query).slice(0, 200);
          const uids = await c.search({ or: [{ from: q }, { to: q }, { subject: q }, { body: q }] }, { uid: true });
          found = uids.length;
          const page = uids.slice(Math.max(0, uids.length - offset - PAGE), uids.length - offset);
          if (!page.length) return { total, found, messages: [] };
          range = page.join(','); opts = { uid: true };
        } else {
          if (!total) return { total: 0, found: 0, messages: [] };
          const hi = total - offset;
          if (hi < 1) return { total, found, messages: [] };
          range = `${Math.max(1, hi - PAGE + 1)}:${hi}`;
        }
        const out = [];
        for await (const m of c.fetch(range, { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true }, opts)) {
          const from = m.envelope.from?.[0] || {};
          out.push({ uid: m.uid, subject: m.envelope.subject || '', from: from.name || from.address || '', fromAddress: from.address || '', date: +new Date(m.envelope.date || m.internalDate),
            seen: m.flags.has('\\Seen'), flagged: m.flags.has('\\Flagged'), answered: m.flags.has('\\Answered'), attachment: hasAttachment(m.bodyStructure) });
        }
        return { total, found, messages: out.sort((a, b) => b.date - a.date) };
      } finally { lock.release(); }
    });
  }

  async message(id, folder, uid, { markSeen = true } = {}) {
    return this.withClient(id, async (c) => {
      const lock = await c.getMailboxLock(folder);
      try {
        const m = await c.fetchOne(uid, { source: true, flags: true }, { uid: true });
        if (!m) throw new Error('That message is no longer in this folder.');
        const mail = await simpleParser(m.source);
        if (markSeen && !m.flags.has('\\Seen')) await c.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
        return this.present(id, folder, uid, mail);
      } finally { lock.release(); }
    });
  }

  present(id, folder, uid, mail) {
    const key = `${id}|${folder}|${uid}`;
    this.recent.set(key, mail);
    if (this.recent.size > 10) this.recent.delete(this.recent.keys().next().value);
    let html = typeof mail.html === 'string' ? mail.html : '';
    // Pictures sent inside the message are shown; everything else that would load from the internet is blocked by the window's policy.
    if (html) for (const att of mail.attachments || []) if (att.cid && /^image\//i.test(att.contentType) && att.size < 5 * 1024 * 1024) html = html.split(`cid:${att.cid}`).join(`data:${att.contentType};base64,${att.content.toString('base64')}`);
    return {
      key, id: mail.messageId || '', subject: mail.subject || '', from: addr(mail.from?.value), to: addr(mail.to?.value), cc: addr(mail.cc?.value), replyTo: addr(mail.replyTo?.value), date: +new Date(mail.date || Date.now()),
      text: mail.text || '', html, remote: /<img[^>]+src=["']?https?:|url\(\s*["']?https?:/i.test(html), references: [].concat(mail.references || []), messageId: mail.messageId || '',
      attachments: (mail.attachments || []).filter((a) => !(a.related && a.cid && html.includes('data:' + a.contentType))).map((a, i) => ({ index: (mail.attachments || []).indexOf(a), filename: a.filename || `attachment-${i + 1}`, size: a.size, type: a.contentType })),
    };
  }

  async saveAttachment(key, index, file) {
    const mail = this.recent.get(key);
    const a = mail?.attachments?.[index];
    if (!a) throw new Error('Open the message again, then save the attachment.');
    fs.writeFileSync(file, a.content);
    return file;
  }
  attachmentName(key, index) { return this.recent.get(key)?.attachments?.[index]?.filename || 'attachment'; }
  // A copy in the temp folder, for opening with the system's default program.
  tempAttachment(key, index) {
    const a = this.recent.get(key)?.attachments?.[index];
    if (!a) throw new Error('Open the message again, then open the attachment.');
    const dir = path.join(this.attDir, crypto.randomUUID());
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, (a.filename || 'attachment').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_'));
    fs.writeFileSync(file, a.content);
    return file;
  }
  cleanTemp() { try { fs.rmSync(this.attDir, { recursive: true, force: true }); } catch { /* fine */ } }

  async flag(id, folder, uids, flag, on) {
    const names = { seen: '\\Seen', flagged: '\\Flagged' };
    if (!names[flag]) throw new Error('Unknown flag.');
    return this.withClient(id, async (c) => {
      const lock = await c.getMailboxLock(folder);
      try { await (on ? c.messageFlagsAdd : c.messageFlagsRemove).call(c, uids, [names[flag]], { uid: true }); } finally { lock.release(); }
    });
  }

  async move(id, folder, uids, dest) {
    return this.withClient(id, async (c) => {
      const lock = await c.getMailboxLock(folder);
      try { await c.messageMove(uids, dest, { uid: true }); } finally { lock.release(); }
    });
  }

  // Deleting moves to Trash; deleting from Trash removes for good.
  async remove(id, folder, uids) {
    return this.withClient(id, async (c) => {
      const list = await c.list();
      const trash = list.find((f) => f.specialUse === '\\Trash') || list.find((f) => /^(trash|deleted( items| messages)?|bin)$/i.test(f.name));
      const lock = await c.getMailboxLock(folder);
      try {
        if (trash && trash.path !== folder) await c.messageMove(uids, trash.path, { uid: true });
        else await c.messageDelete(uids, { uid: true });
      } finally { lock.release(); }
      return { trashed: !!trash && trash.path !== folder };
    });
  }

  async createFolder(id, name) { return this.withClient(id, async (c) => { await c.mailboxCreate(name); }); }

  // msg: { to, cc, bcc: [{name, address}], subject, text, attachments: [path], inReplyTo, references }
  async send(id, msg) {
    const a = this.account(id);
    const list = (l) => (l || []).filter((x) => x.address).map(fmtAddr);
    if (!list(msg.to).length && !list(msg.cc).length && !list(msg.bcc).length) throw new Error('Add at least one recipient.');
    const mail = {
      from: fmtAddr({ name: a.name, address: a.email }), to: list(msg.to), cc: list(msg.cc), bcc: list(msg.bcc), subject: String(msg.subject || ''), text: String(msg.text || ''),
      attachments: (msg.attachments || []).map((p) => ({ path: p })),
      ...(msg.inReplyTo ? { inReplyTo: msg.inReplyTo, references: msg.references || msg.inReplyTo } : {}),
    };
    for (const att of mail.attachments) { const st = fs.statSync(att.path); if (!st.isFile()) throw new Error('Cannot attach ' + att.path); if (st.size > 25 * 1024 * 1024) throw new Error(`${path.basename(att.path)} is larger than 25 MB.`); }
    const pass = this.password(id);
    const t = nodemailer.createTransport(this.smtpConfig(a, pass));
    try { await t.sendMail(mail); } catch (e) { throw nice(e); } finally { t.close(); }
    // Keep a copy in Sent (Gmail does this by itself).
    let saved = true;
    if (!PRESETS[a.preset]?.savesSent) {
      try {
        const raw = await new MailComposer(mail).compile().build();
        await this.withClient(id, async (c) => {
          const sent = (await c.list()).find((f) => f.specialUse === '\\Sent') || (await c.list()).find((f) => /^sent( items| mail| messages)?$/i.test(f.name));
          if (sent) await c.append(sent.path, raw, ['\\Seen']); else saved = false;
        });
      } catch { saved = false; }
    }
    this.d.contacts?.learn([...(msg.to || []), ...(msg.cc || [])]);
    return { saved };
  }

  close() { this.doc.flush(); this.cleanTemp(); }
}

// IMAP and SMTP errors in plain words.
function nice(e) {
  if (!e) return new Error('Something went wrong.');
  if (e.message === 'LOCKED' || e.message === 'NEEDVAULT') return e;
  const t = `${e.response || ''} ${e.responseText || ''} ${e.message || ''}`;
  let m = e.responseText || e.message || String(e);
  if (e.authenticationFailed || /auth|login|credentials|password/i.test(t) && /fail|invalid|denied|incorrect|rejected|535|534/i.test(t)) m = 'The server did not accept the user name or password. Many providers need an app password instead of your normal password.';
  else if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') m = `Could not find the server "${e.hostname || ''}". Check the server name and your internet connection.`;
  else if (e.code === 'ECONNREFUSED') m = 'The server refused the connection. Check the port and the security setting.';
  else if (e.code === 'ETIMEDOUT' || e.code === 'ETIMEOUT' || /timeout|timed out/i.test(t)) m = 'The server took too long to answer.';
  else if (/certificate|self.signed|CERT_|ERR_SSL|wrong version number/i.test(t)) m = 'A secure connection could not be made (' + (e.code || e.message) + '). Check the port and the security setting.';
  const err = new Error(m);
  err.cause = e;
  return err;
}

module.exports = { Mail, PRESETS, cleanAccount, nice };
