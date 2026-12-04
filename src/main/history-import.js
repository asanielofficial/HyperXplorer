// Reads browsing history out of another browser's database. The browser may be running, so a copy is read, never the original.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const usable = (u) => /^https?:\/\//i.test(u || '');

// kind: 'chrome' (the "History" file) or 'firefox' (places.sqlite). Returns [{ url, title, time }], newest first.
function readHistory(kind, file, limit = 3000) {
  const { DatabaseSync } = require('node:sqlite');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-import-'));
  try {
    const copy = path.join(tmp, 'db.sqlite');
    fs.copyFileSync(file, copy);
    if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', copy + '-wal');
    const db = new DatabaseSync(copy, { readOnly: kind === 'chrome' });
    try {
      const rows = kind === 'chrome'
        ? db.prepare('SELECT url, title, last_visit_time / 1000 AS t FROM urls WHERE hidden = 0 ORDER BY last_visit_time DESC LIMIT ?').all(limit * 2)
        : db.prepare('SELECT url, title, last_visit_date / 1000 AS t FROM moz_places WHERE last_visit_date IS NOT NULL ORDER BY last_visit_date DESC LIMIT ?').all(limit * 2);
      const out = [];
      for (const r of rows) {
        if (!usable(r.url)) continue;
        // Divided to milliseconds in SQL (the raw microsecond counts are too big for a JavaScript number). Chrome counts from 1601, Firefox from 1970.
        const time = kind === 'chrome' ? Number(r.t) - 11644473600000 : Number(r.t);
        out.push({ url: String(r.url).slice(0, 2000), title: String(r.title || r.url).slice(0, 200), time });
        if (out.length >= limit) break;
      }
      return out;
    } finally { db.close(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Adds imported visits to the existing list: newest time per address, newest first, capped.
function mergeHistory(existing, imported, cap = 3000) {
  const byUrl = new Map();
  for (const h of [...existing, ...imported]) {
    const old = byUrl.get(h.url);
    if (!old || h.time > old.time) byUrl.set(h.url, { ...h, title: h.title || old?.title || h.url });
  }
  return [...byUrl.values()].sort((a, b) => b.time - a.time).slice(0, cap);
}

module.exports = { readHistory, mergeHistory };
