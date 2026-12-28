// The address book: contacts kept in one JSON file, with vCard and CSV import and export.
const crypto = require('node:crypto');
const { Doc } = require('./store');
const VCard = require('../../shared/vcard');

const FIELDS = ['name', 'first', 'last', 'org', 'title', 'birthday', 'notes', 'url'];

function clean(c) {
  const list = (a, k) => (Array.isArray(a) ? a : []).map((x) => ({ type: String(x?.type || 'other').slice(0, 20), value: String(x?.value || '').trim().slice(0, 500) })).filter((x) => x.value);
  const out = { id: String(c.id || ''), uid: String(c.uid || ''), emails: list(c.emails), phones: list(c.phones), addresses: list(c.addresses),
    categories: [...new Set((Array.isArray(c.categories) ? c.categories : []).map((g) => String(g).trim()).filter(Boolean))] };
  for (const f of FIELDS) out[f] = String(c[f] || '').slice(0, 5000);
  if (!out.name) out.name = [out.first, out.last].filter(Boolean).join(' ') || out.org || out.emails[0]?.value || '';
  if (c.href) { out.href = String(c.href); out.etag = String(c.etag || ''); out.book = String(c.book || ''); }
  return out;
}

class Contacts {
  constructor(file) { this.doc = new Doc(file, { contacts: [] }); this.list = this.doc.data.contacts; }

  all() { return this.list; }
  get(id) { return this.list.find((c) => c.id === id); }

  save(input) {
    const c = clean(input);
    if (!c.name && !c.emails.length && !c.phones.length) throw new Error('Give the contact a name, an email address or a phone number.');
    const old = this.get(c.id);
    if (old) Object.assign(old, c, { modified: Date.now() });
    else { c.id = crypto.randomUUID(); c.uid ||= crypto.randomUUID(); c.created = c.modified = Date.now(); this.list.push(c); }
    this.doc.save();
    return old || c;
  }

  remove(ids) { const set = new Set(ids); const n = this.list.length; this.list.splice(0, n, ...this.list.filter((c) => !set.has(c.id))); this.doc.save(); return n - this.list.length; }

  groups() {
    const counts = new Map();
    for (const c of this.list) for (const g of c.categories) counts.set(g, (counts.get(g) || 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // Adds the contacts from a file; ones with the same UID or the same first email address are merged instead of doubled.
  importCards(cards) {
    let added = 0, merged = 0;
    for (const raw of cards) {
      const c = clean({ ...raw, id: '' });
      if (!c.name && !c.emails.length && !c.phones.length) continue;
      const email = c.emails[0]?.value.toLowerCase();
      const dup = this.list.find((x) => (c.uid && x.uid === c.uid) || (email && x.emails.some((e) => e.value.toLowerCase() === email)));
      if (dup) {
        for (const k of ['emails', 'phones', 'addresses']) for (const v of c[k]) if (!dup[k].some((x) => x.value === v.value)) dup[k].push(v);
        for (const f of FIELDS) if (!dup[f] && c[f]) dup[f] = c[f];
        dup.categories = [...new Set([...dup.categories, ...c.categories])];
        merged++;
      } else { c.id = crypto.randomUUID(); c.uid ||= crypto.randomUUID(); c.created = c.modified = Date.now(); this.list.push(c); added++; }
    }
    if (added || merged) this.doc.save();
    return { added, merged };
  }
  importVCF(text) { return this.importCards(VCard.parse(text)); }
  importCSV(text) { return this.importCards(VCard.fromCSV(text)); }
  exportVCF(ids) { return VCard.serializeAll(ids ? this.list.filter((c) => ids.includes(c.id)) : this.list); }
  exportCSV(ids) { return VCard.toCSV(ids ? this.list.filter((c) => ids.includes(c.id)) : this.list); }

  // Matches for the "To" box in the mail composer.
  suggest(text, limit = 8) {
    const q = String(text).trim().toLowerCase();
    if (!q) return [];
    const out = [];
    for (const c of this.list) for (const e of c.emails) {
      if (c.name.toLowerCase().includes(q) || e.value.toLowerCase().includes(q)) out.push({ name: c.name, email: e.value });
    }
    return out.sort((a, b) => (a.name.toLowerCase().startsWith(q) || a.email.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) || b.email.toLowerCase().startsWith(q) ? 0 : 1)).slice(0, limit);
  }
  // Remembers people you wrote to, so they show up next time (only addresses not already in the book).
  learn(list) {
    let n = 0;
    for (const { name, address } of list) {
      if (!address || this.list.some((c) => c.emails.some((e) => e.value.toLowerCase() === address.toLowerCase()))) continue;
      this.list.push({ ...clean({ name: name || address, emails: [{ type: 'other', value: address }] }), id: crypto.randomUUID(), uid: crypto.randomUUID(), created: Date.now(), modified: Date.now(), auto: true });
      n++;
    }
    if (n) this.doc.save();
  }
}

module.exports = { Contacts, clean };
