// Password helpers shared by the browser and the tests: strength, generation, site names and CSV.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Passwords = factory();
})(this, function () {
  const COMMON = ['password', 'passw0rd', '123456', '12345678', '123456789', 'qwerty', 'qwertyuiop', 'letmein', 'welcome', 'admin', 'iloveyou', 'monkey', 'dragon', 'football',
    'baseball', 'abc123', '111111', '000000', 'login', 'princess', 'sunshine', 'master', 'hello', 'freedom', 'whatever', 'trustno1', 'changeme', 'secret'];

  // How hard a password is to guess, roughly: character pool and length, less for obvious patterns.
  function strength(pw = '') {
    if (!pw) return { score: 0, label: 'Empty', bits: 0 };
    const pool = (/[a-z]/.test(pw) ? 26 : 0) + (/[A-Z]/.test(pw) ? 26 : 0) + (/\d/.test(pw) ? 10 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 33 : 0);
    let bits = pw.length * Math.log2(Math.max(pool, 2));
    const lower = pw.toLowerCase();
    if (COMMON.some((c) => lower === c || lower.replace(/[^a-z]/g, '') === c)) bits = Math.min(bits, 10);
    else if (COMMON.some((c) => lower.includes(c))) bits -= 14;
    if (/(.)\1{2,}/.test(pw)) bits -= 8;
    if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|wert|erty|asdf|zxcv)/i.test(pw)) bits -= 10;
    if (new Set(pw).size <= Math.ceil(pw.length / 3)) bits -= 10;
    bits = Math.max(0, Math.round(bits));
    const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
    return { score, bits, label: ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score] };
  }

  const SETS = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits: '23456789', symbols: '!@#$%^&*-_=+?' };

  // rand(n) must return a secure random whole number from 0 to n - 1.
  function generate({ length = 18, lower = true, upper = true, digits = true, symbols = true } = {}, rand) {
    const chosen = Object.entries({ lower, upper, digits, symbols }).filter(([, on]) => on).map(([k]) => SETS[k]);
    if (!chosen.length) chosen.push(SETS.lower);
    const n = Math.max(chosen.length, Math.min(64, Math.max(6, Math.round(length))));
    const all = chosen.join('');
    const out = chosen.map((set) => set[rand(set.length)]);
    while (out.length < n) out.push(all[rand(all.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = rand(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join('');
  }

  // scheme://host[:port] of an address, the unit a saved login belongs to. '' when it is not a web address.
  function originOf(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.origin : '';
    } catch { return ''; }
  }

  const hostOf = (origin) => { try { return new URL(origin).host.replace(/^www\./, ''); } catch { return String(origin || ''); } };

  // Logins may be filled on https pages, and on plain http only for this computer.
  const fillable = (origin) => {
    try {
      const u = new URL(origin);
      return u.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    } catch { return false; }
  };

  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    const s = String(text).replace(/^﻿/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(field); field = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
      else field += c;
    }
    row.push(field);
    if (row.some((x) => x !== '')) rows.push(row);
    return rows;
  }

  const csvField = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

  // Chrome, Edge, Firefox and Bitwarden password exports, recognised by their column names.
  function fromCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('That file has no passwords in it.');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const iUrl = col('url', 'login_uri', 'hostname', 'origin', 'website', 'web site'), iUser = col('username', 'login_username', 'user', 'login', 'email');
    const iPass = col('password', 'login_password'), iName = col('name', 'title'), iNote = col('note', 'notes');
    if (iUrl < 0 || iPass < 0) throw new Error('That does not look like a password export (it needs url and password columns).');
    const out = [];
    for (const r of rows.slice(1)) {
      const origin = originOf((r[iUrl] || '').trim().replace(/^(?!https?:\/\/)(?=[^/]+\.)/i, 'https://'));
      const password = r[iPass] || '';
      if (!origin || !password) continue;
      out.push({ origin, username: (iUser >= 0 ? r[iUser] : '') || '', password, name: (iName >= 0 ? r[iName] : '') || hostOf(origin), notes: (iNote >= 0 ? r[iNote] : '') || '' });
    }
    return out;
  }

  const toCSV = (entries) => ['name,url,username,password,note', ...entries.map((e) => [e.name || hostOf(e.origin), e.origin, e.username, e.password, e.notes].map(csvField).join(','))].join('\r\n') + '\r\n';

  return { strength, generate, originOf, hostOf, fillable, parseCSV, fromCSV, toCSV };
});
