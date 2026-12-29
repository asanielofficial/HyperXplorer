// Contacts as vCards (.vcf) and as Google / Outlook CSV files. Plain functions, no Electron.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VCard = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const unfold = (text) => String(text).replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '');
  const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const unesc = (s) => String(s).replace(/\\([nN,;\\])/g, (_m, c) => (c === 'n' || c === 'N' ? '\n' : c));
  // Splits on a separator that is not escaped with a backslash.
  const splitUnescaped = (s, sep) => { const out = []; let cur = ''; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') { cur += s[i] + (s[i + 1] ?? ''); i++; } else if (s[i] === sep) { out.push(cur); cur = ''; } else cur += s[i]; } out.push(cur); return out; };

  function decodeQP(v) {
    const bytes = [];
    const s = String(v).replace(/=\n/g, '');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '=' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
      else bytes.push(...Buffer.from(s[i]));
    }
    return Buffer.from(bytes).toString('utf8');
  }

  const kind = (params, fallback) => {
    const t = params.filter((p) => /^(type=)?/i.test(p)).map((p) => p.replace(/^type=/i, '').toLowerCase()).filter((p) => !/^(pref|internet|voice)$/i.test(p));
    return t[0] || fallback;
  };

  const blank = () => ({ name: '', first: '', last: '', org: '', title: '', emails: [], phones: [], addresses: [], birthday: '', notes: '', url: '', categories: [] });

  // Reads every card in a .vcf file.
  function parse(text) {
    const cards = [];
    let cur = null;
    for (const raw of unfold(text).split('\n')) {
      const line = raw.trimEnd();
      if (!line) continue;
      if (/^BEGIN:VCARD$/i.test(line)) { cur = blank(); continue; }
      if (/^END:VCARD$/i.test(line)) { if (cur) { finish(cur); cards.push(cur); } cur = null; continue; }
      if (!cur) continue;
      const colon = line.indexOf(':');
      if (colon < 1) continue;
      const head = line.slice(0, colon).split(';');
      const prop = head[0].replace(/^.*\./, '').toUpperCase();
      const params = head.slice(1);
      let value = line.slice(colon + 1);
      if (params.some((p) => /^encoding=quoted-printable$/i.test(p))) value = decodeQP(value);
      switch (prop) {
        case 'UID': cur.uid = value; break;
        case 'FN': cur.name = unesc(value); break;
        case 'N': { const p = splitUnescaped(value, ';').map(unesc); cur.last = p[0] || ''; cur.first = p[1] || ''; break; }
        case 'ORG': cur.org = splitUnescaped(value, ';').map(unesc).filter(Boolean).join(', '); break;
        case 'TITLE': cur.title = unesc(value); break;
        case 'EMAIL': if (value.trim()) cur.emails.push({ type: kind(params, 'other'), value: unesc(value).trim() }); break;
        case 'TEL': if (value.trim()) cur.phones.push({ type: kind(params, 'other'), value: unesc(value).trim() }); break;
        case 'ADR': { const p = splitUnescaped(value, ';').map(unesc); const text = [p[2], p[3], [p[5], p[4]].filter(Boolean).join(' '), p[6]].filter(Boolean).join(', '); if (text) cur.addresses.push({ type: kind(params, 'other'), value: text }); break; }
        case 'BDAY': { const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value); cur.birthday = m ? `${m[1]}-${m[2]}-${m[3]}` : ''; break; }
        case 'NOTE': cur.notes = unesc(value); break;
        case 'URL': cur.url = value; break;
        case 'CATEGORIES': cur.categories = splitUnescaped(value, ',').map(unesc).map((s) => s.trim()).filter(Boolean); break;
        default:
      }
    }
    return cards;
  }

  function finish(c) {
    if (!c.name) c.name = [c.first, c.last].filter(Boolean).join(' ') || c.org || c.emails[0]?.value || '';
    if (!c.first && !c.last && c.name) { const parts = c.name.split(/\s+/); c.last = parts.length > 1 ? parts.pop() : ''; c.first = parts.join(' '); }
  }

  const fold = (line) => { const out = []; let rest = line; while (Buffer.byteLength(rest) > 74) { let n = 74; while (Buffer.byteLength(rest.slice(0, n)) > 74) n--; out.push(rest.slice(0, n)); rest = ' ' + rest.slice(n); } out.push(rest); return out.join('\r\n'); };
  const typeParam = (t) => (t && t !== 'other' ? `;TYPE=${String(t).toUpperCase().replace(/[^A-Z0-9-]/g, '')}` : '');

  // One contact as a vCard 3.0 card.
  function serialize(c) {
    const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
    if (c.uid) lines.push('UID:' + c.uid);
    lines.push(`N:${esc(c.last)};${esc(c.first)};;;`, 'FN:' + esc(c.name || [c.first, c.last].filter(Boolean).join(' ')));
    if (c.org) lines.push('ORG:' + esc(c.org));
    if (c.title) lines.push('TITLE:' + esc(c.title));
    for (const e of c.emails || []) lines.push(`EMAIL${typeParam(e.type)}:${esc(e.value)}`);
    for (const p of c.phones || []) lines.push(`TEL${typeParam(p.type)}:${esc(p.value)}`);
    for (const a of c.addresses || []) lines.push(`ADR${typeParam(a.type)}:;;${esc(a.value)};;;;`);
    if (c.birthday) lines.push('BDAY:' + c.birthday);
    if (c.url) lines.push('URL:' + c.url);
    if (c.categories?.length) lines.push('CATEGORIES:' + c.categories.map(esc).join(','));
    if (c.notes) lines.push('NOTE:' + esc(c.notes));
    lines.push('END:VCARD');
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  const serializeAll = (list) => list.map(serialize).join('');

  // ---- CSV ----
  function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    const s = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c !== '')) rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell);
    if (row.some((c) => c !== '')) rows.push(row);
    return rows;
  }
  const csvCell = (v) => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

  // Google Contacts and Outlook export different column names; this understands both.
  function fromCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase());
    return rows.slice(1).map((r) => {
      const get = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0 && r[i]?.trim()) return r[i].trim(); } return ''; };
      const c = blank();
      c.first = get('first name', 'given name');
      c.last = get('last name', 'family name');
      c.name = get('name', 'display name', 'file as') || [c.first, c.last].filter(Boolean).join(' ');
      c.org = get('company', 'organization name', 'organization 1 - name');
      c.title = get('job title', 'organization title', 'organization 1 - title');
      const seen = new Set();
      for (let i = 0; i < head.length; i++) {
        const h = head[i], v = (r[i] || '').trim();
        if (!v) continue;
        if (/^(e-mail( \d+)?|e-mail address|e-mail \d+ address|email address|email \d+ - value|e-mail \d+ value|e-mail display name)$/.test(h) || /^e-?mail( \d+)? ?(-|address|value)/.test(h)) {
          if (/display name|type|label/.test(h)) continue;
          for (const part of v.split(/\s*:::\s*/)) if (part.includes('@') && !seen.has(part.toLowerCase())) { seen.add(part.toLowerCase()); c.emails.push({ type: 'other', value: part }); }
        } else if (/phone|mobile|telephone/.test(h) && !/type|label/.test(h)) {
          for (const part of v.split(/\s*:::\s*/)) c.phones.push({ type: /mobile/.test(h) ? 'cell' : /home/.test(h) ? 'home' : /business|work/.test(h) ? 'work' : 'other', value: part });
        }
      }
      c.birthday = (/^\d{4}-\d{2}-\d{2}$/.test(get('birthday')) ? get('birthday') : '');
      c.notes = get('notes');
      const street = get('home street', 'address 1 - street'); if (street) c.addresses.push({ type: 'home', value: [street, get('home city', 'address 1 - city'), get('home postal code', 'address 1 - postal code'), get('home country/region', 'address 1 - country')].filter(Boolean).join(', ') });
      const groups = get('labels', 'group membership', 'categories');
      if (groups) c.categories = groups.split(/\s*:::\s*|\s*;\s*/).map((g) => g.replace(/^\*\s*/, '')).filter((g) => g && g !== 'myContacts');
      finish(c);
      return c;
    }).filter((c) => c.name || c.emails.length || c.phones.length);
  }

  const CSV_COLUMNS = ['First Name', 'Last Name', 'Name', 'Company', 'Job Title', 'E-mail Address', 'E-mail 2 Address', 'Mobile Phone', 'Home Phone', 'Business Phone', 'Birthday', 'Notes', 'Categories'];
  function toCSV(list) {
    const phone = (c, ...types) => (c.phones.find((p) => types.includes(p.type)) || {}).value || '';
    const rows = list.map((c) => [c.first, c.last, c.name, c.org, c.title, c.emails[0]?.value, c.emails[1]?.value, phone(c, 'cell', 'mobile'), phone(c, 'home'), phone(c, 'work'), c.birthday, c.notes, (c.categories || []).join('; ')]);
    return [CSV_COLUMNS, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  return { parse, serialize, serializeAll, parseCSV, fromCSV, toCSV, blank };
}));
