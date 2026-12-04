// Reading bookmarks from other browsers: Chrome-family "Bookmarks" files, Firefox backups (.json / .jsonlz4) and the HTML export every browser has.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const usable = (url) => /^(https?|ftp|file):/i.test(url || '');
const entry = (title, url) => ({ title: String(title || url).trim().slice(0, 200) || url, url: String(url).trim() });

function fromChrome(json) {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'url' && usable(node.url)) out.push(entry(node.name, node.url));
    for (const child of node.children || []) walk(child);
  };
  for (const root of Object.values(json.roots || {})) if (root && typeof root === 'object') walk(root);
  return out;
}

function fromFirefox(json) {
  const out = [];
  const walk = (node) => {
    if (node.uri && usable(node.uri)) out.push(entry(node.title, node.uri));
    for (const child of node.children || []) walk(child);
  };
  walk(json);
  return out;
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decode = (s) => s.replace(/&(#?\w+);/g, (m, e) => entities[e] ?? m).replace(/<[^>]*>/g, '');

function fromHtml(text) {
  const out = [];
  for (const m of text.matchAll(/<a\s[^>]*?href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = decode(m[2] ?? m[3] ?? '');
    if (usable(url)) out.push(entry(decode(m[4]), url));
  }
  return out;
}

// Firefox's compressed backups: "mozLz40\0", the size, then one LZ4 block.
function lz4(src, size) {
  const out = Buffer.alloc(size);
  let i = 0, o = 0;
  while (i < src.length) {
    const token = src[i++];
    let n = token >> 4;
    if (n === 15) { let b; do { b = src[i++]; n += b; } while (b === 255); }
    src.copy(out, o, i, i + n); i += n; o += n;
    if (i >= src.length) break;
    const offset = src[i] | (src[i + 1] << 8); i += 2;
    let len = token & 15;
    if (len === 15) { let b; do { b = src[i++]; len += b; } while (b === 255); }
    len += 4;
    if (!offset || offset > o) throw new Error('Damaged backup');
    for (let k = 0; k < len; k++, o++) out[o] = out[o - offset];
  }
  return out.subarray(0, o);
}

function mozlz4(buf) {
  if (buf.subarray(0, 8).toString('latin1') !== 'mozLz40\0') throw new Error('Not a Firefox backup');
  return lz4(buf.subarray(12), buf.readUInt32LE(8));
}

// Works out the kind of file from what is inside it.
function parse(buf, name = '') {
  let data = buf;
  if (buf.subarray(0, 7).toString('latin1') === 'mozLz40') data = mozlz4(buf);
  const text = data.toString('utf8').replace(/^﻿/, '');
  if (/^\s*[{[]/.test(text)) {
    const json = JSON.parse(text);
    return json.roots ? fromChrome(json) : fromFirefox(json);
  }
  if (/<a\s/i.test(text)) return fromHtml(text);
  throw new Error(`${name || 'That file'} does not look like a bookmarks file.`);
}

const parseFile = (file) => parse(fs.readFileSync(file), path.basename(file));

// Browser profiles installed here: where their bookmarks and history live.
function detect(home = os.homedir(), env = process.env, platform = process.platform) {
  const found = [];
  const dirs = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  const chrome = platform === 'win32'
    ? { Chrome: 'Google/Chrome/User Data', Edge: 'Microsoft/Edge/User Data', Brave: 'BraveSoftware/Brave-Browser/User Data', Chromium: 'Chromium/User Data', Vivaldi: 'Vivaldi/User Data' }
    : { Chrome: 'google-chrome', Edge: 'microsoft-edge', Brave: 'BraveSoftware/Brave-Browser', Chromium: 'chromium', Vivaldi: 'vivaldi' };
  const base = platform === 'win32' ? (env.LOCALAPPDATA || path.join(home, 'AppData/Local')) : path.join(home, '.config');
  for (const [name, rel] of Object.entries(chrome)) {
    const root = path.join(base, rel);
    for (const p of dirs(root).filter((d) => d === 'Default' || /^Profile \d+$/.test(d))) {
      const dir = path.join(root, p);
      const file = path.join(dir, 'Bookmarks'), history = path.join(dir, 'History');
      if (fs.existsSync(file) || fs.existsSync(history)) found.push({ id: dir, kind: 'chrome', label: `${name} (${p})`, dir, file: fs.existsSync(file) ? file : '', history: fs.existsSync(history) ? history : '' });
    }
  }
  const ff = platform === 'win32'
    ? [path.join(env.APPDATA || path.join(home, 'AppData/Roaming'), 'Mozilla/Firefox/Profiles')]
    : ['.mozilla/firefox', 'snap/firefox/common/.mozilla/firefox', '.var/app/org.mozilla.firefox/.mozilla/firefox'].map((p) => path.join(home, p));
  for (const root of ff) {
    for (const profile of dirs(root)) {
      const dir = path.join(root, profile);
      const backups = path.join(dir, 'bookmarkbackups');
      const latest = dirs(backups).filter((f) => /\.jsonlz4$/.test(f)).sort().pop();
      const history = path.join(dir, 'places.sqlite');
      if (latest || fs.existsSync(history)) found.push({ id: dir, kind: 'firefox', label: `Firefox (${profile.replace(/^[^.]*\./, '') || profile})`, dir, file: latest ? path.join(backups, latest) : '', history: fs.existsSync(history) ? history : '' });
    }
  }
  return found;
}

module.exports = { parse, parseFile, detect, fromChrome, fromFirefox, fromHtml, mozlz4, lz4 };
