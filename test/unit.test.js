const test = require('node:test');
const assert = require('node:assert');
const Theme = require('../src/shared/theme');
const { toURL } = require('../src/shared/address');
const themeIds = Theme.themes().map((t) => t.id);
const colourIds = Theme.colours().map((c) => c.id);

test('Classic Look has Bevel, Gel and Glass and the colors (Default plus six)', () => {
  assert.deepStrictEqual(themeIds, ['bevel', 'gel', 'glass']);
  assert.deepStrictEqual(colourIds, ['teal', 'green', 'purple', 'red', 'orange', 'graphite']);
});

test('every mode, theme and color resolves to valid colours and effects', () => {
  for (const theme of themeIds) for (const darkMode of [false, true]) for (const colour of ['default', ...colourIds]) {
    const r = Theme.resolve({ theme, darkMode, colour });
    assert.strictEqual(r.id, theme);
    assert.strictEqual(r.dark, darkMode);
    for (const [k, v] of Object.entries(r.vars)) {
      if (k.startsWith('fx-')) assert.match(v, /^\d*\.?\d+(px)?$/, `${theme} ${colour} ${k}`);
      else assert.match(v, /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, `${theme} ${colour} ${k}`);
    }
  }
});

test('Color sets the selection and keeps the title bars as light as before', () => {
  for (const theme of themeIds) for (const c of Theme.colours()) {
    const plain = Theme.resolve({ theme, darkMode: false, colour: 'default' }).vars;
    const r = Theme.resolve({ theme, darkMode: false, colour: c.id }).vars;
    assert.strictEqual(r.selection, c.value);
    for (const k of ['title1', 'title2']) {
      const white = '#ffffff';
      assert.ok(Math.abs(Theme.contrastRatio(Theme.parseColour(r[k]), Theme.parseColour(white)) - Theme.contrastRatio(Theme.parseColour(plain[k]), Theme.parseColour(white))) < 0.6, `${theme} ${c.id} ${k}`);
    }
  }
});

test('effects: bevel is flat, gel and glass have gloss, dark palettes are quieter', () => {
  const fx = (theme, darkMode) => Theme.resolve({ theme, darkMode, colour: 'default' }).vars;
  assert.strictEqual(fx('bevel', false)['fx-gloss'], '0');
  assert.strictEqual(fx('bevel', false)['fx-radius'], '0px');
  assert.strictEqual(fx('gel', false)['fx-gloss'], '0.28');
  assert.strictEqual(fx('glass', false)['fx-gloss'], '0.45');
  assert.strictEqual(fx('glass', true)['fx-gloss'], '0.225');
  assert.strictEqual(fx('glass', true)['fx-window-gradient'], '0.06'); // the window gradient is not halved
});

test('old theme ids and unknown ids fall back sensibly', () => {
  assert.strictEqual(Theme.resolve({ theme: 'classic', darkMode: false, colour: 'default' }).id, 'bevel');
  assert.strictEqual(Theme.resolve({ theme: 'luna', darkMode: true, colour: 'default' }).id, 'gel');
  assert.strictEqual(Theme.resolve({ theme: 'aero', darkMode: false, colour: 'default' }).id, 'glass');
  const r = Theme.resolve({ theme: 'nope', darkMode: false, colour: 'nope' });
  assert.strictEqual(r.id, 'bevel');
  assert.strictEqual(r.vars.face, '#c0c0c0');
});

test('a custom accent colour is accepted', () => {
  const a = Theme.resolve({ theme: 'bevel', darkMode: false, colour: '#aa3366' });
  assert.strictEqual(a.vars.selection, '#aa3366');
  assert.notDeepEqual(a.vars, Theme.resolve({ theme: 'bevel', darkMode: false, colour: 'default' }).vars);
});

test('custom themes load, and bad ones are rejected whole', () => {
  assert.throws(() => Theme.loadThemes({ themes: [{ id: 'ok-first', light: { face: '#eeeeee' } }, { id: 'x', light: { fce: '#000000' } }] }), /unknown colour/);
  assert.ok(!Theme.themes().some((t) => t.id === 'ok-first'), 'nothing is added when a file is wrong');
  assert.throws(() => Theme.loadThemes({ themes: [{ id: 'x', light: { face: 'red;}' } }] }), /expected/);
  assert.throws(() => Theme.loadThemes({ themes: [{ id: 'x', effects: { gloss: 2 } }] }), /0 to 1/);
  Theme.loadThemes({ themes: [{ id: 'plum', base: 'luna', accent: '#703a6e', light: { face: '#eee0ee' }, effects: { gloss: 0.5 } }], colours: [{ id: 'sky', value: '#3399cc' }] });
  assert.deepStrictEqual(Theme.themes().map((t) => t.id), [...themeIds, 'plum']);
  assert.ok(Theme.colours().some((c) => c.id === 'sky'));
  const r = Theme.resolve({ theme: 'plum', darkMode: false, colour: 'default' });
  assert.strictEqual(r.style, 'gel');
  assert.strictEqual(r.vars.face, '#eee0ee');
  assert.strictEqual(r.vars.selection, '#703a6e');
  assert.strictEqual(r.vars['fx-gloss'], '0.5');
});

test('saved settings with old theme ids are upgraded', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { Store } = require('../src/main/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-store-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ theme: 'aero', darkMode: true }));
  assert.strictEqual(new Store(dir).data.theme, 'glass');
  assert.strictEqual(new Store(path.join(dir, 'empty')).data.theme, 'bevel');
});

test('address bar', () => {
  assert.strictEqual(toURL('example.com'), 'https://example.com');
  assert.strictEqual(toURL('example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.strictEqual(toURL('localhost:3000'), 'http://localhost:3000');
  assert.strictEqual(toURL('http://a.test/'), 'http://a.test/');
  assert.match(toURL('how to cook rice'), /^https:\/\/duckduckgo\.com\/\?q=how%20/);
  assert.match(toURL('javascript:alert(1)'), /duckduckgo/);
  assert.match(toURL('3.14'), /duckduckgo/);
  assert.strictEqual(toURL('  '), null);
});

const Layout = require('../src/shared/layout');

test('layout: damaged settings become a usable layout', () => {
  assert.deepStrictEqual(Layout.normalize(null), Layout.defaults());
  const l = Layout.normalize({ docks: { top: [['buttons', 'buttons', 'nope']], left: [['address', 'links']] }, hidden: ['menu', 'links'], buttons: ['back', 'back', '|', '|', 'x'] });
  assert.deepStrictEqual(l.docks.left, [['links']]);
  assert.deepStrictEqual(l.docks.top, [['buttons'], ['menu'], ['address'], ['extensions'], ['tabs']]);
  assert.deepStrictEqual(l.docks.bottom, [['find'], ['suite'], ['status']]);
  assert.deepStrictEqual(l.hidden, ['links']);
  assert.deepStrictEqual(l.buttons, ['back', '|', '|']);
});

test('layout: moving, sharing rows and docking', () => {
  const start = Layout.defaults();
  const shared = Layout.move(start, 'address', { dock: 'top', row: 1, index: 1 });
  assert.deepStrictEqual(shared.docks.top, [['menu'], ['buttons', 'address'], ['extensions'], ['links'], ['tabs']]);
  const swapped = Layout.move(shared, 'buttons', { dock: 'top', row: 1, index: 2 });
  assert.deepStrictEqual(swapped.docks.top[1], ['address', 'buttons']);
  const side = Layout.move(start, 'buttons', { dock: 'left', row: 0, newRow: true });
  assert.deepStrictEqual(side.docks.left, [['buttons']]);
  const down = Layout.move(start, 'menu', { dock: 'top', row: 2, newRow: true });
  assert.deepStrictEqual(down.docks.top, [['buttons'], ['menu'], ['address', 'extensions'], ['links'], ['tabs']]);
  assert.strictEqual(Layout.move(start, 'address', { dock: 'left' }), start);
  assert.deepStrictEqual(start, Layout.defaults());
});

test('layout: panel, status parts, old files and presets', () => {
  const l = Layout.normalize({ panel: { side: 'right', width: 99999 }, statusParts: ['zoom', 'zoom', 'x', 'status'], statusBar: false, titleBar: false });
  assert.deepStrictEqual(l.panel, { side: 'right', width: 800 });
  assert.deepStrictEqual(l.statusParts, ['zoom', 'status']);
  assert.deepStrictEqual(l.hidden, ['status']);
  assert.strictEqual(l.titleBar, false);
  assert.deepStrictEqual(Layout.normalize({ statusParts: [] }).statusParts, ['status']);
  assert.ok(!Layout.canDock('find', 'left') && Layout.canDock('tabs', 'right') && Layout.canDock('status', 'left'));
  for (const p of Layout.PRESETS()) assert.deepStrictEqual(Layout.normalize(p.toolbars), p.toolbars, p.name);
});

const Privacy = require('../src/shared/privacy');

test('privacy: settings, sites and lists', () => {
  assert.deepStrictEqual(Privacy.normalize(null), Privacy.DEFAULT);
  const p = Privacy.normalize({ blockAds: false, blockPopups: 'yes', allowSites: ['Example.com', 'example.com', 'bad host', '<x>'] });
  assert.strictEqual(p.blockAds, false);
  assert.strictEqual(p.blockPopups, true);
  assert.deepStrictEqual(p.allowSites, ['example.com']);
  assert.strictEqual(Privacy.hostOf('https://www.Example.com/a?b'), 'example.com');
  assert.strictEqual(Privacy.hostOf('classic://home/'), '');
  assert.ok(Privacy.matches('news.example.com', ['example.com']));
  assert.ok(!Privacy.matches('notexample.com', ['example.com']));
  assert.ok(!Privacy.matches('', ['example.com']));
  assert.deepStrictEqual(Privacy.toggle(['a.com'], 'b.com'), ['a.com', 'b.com']);
  assert.deepStrictEqual(Privacy.toggle(['a.com'], 'a.com'), []);
  assert.strictEqual(Privacy.DEFAULT.allowSites.length, 0);
});

test('bookmark files from Chrome, Firefox and HTML exports are read', () => {
  const B = require('../src/main/bookmarks');
  const chrome = Buffer.from(JSON.stringify({ roots: { bookmark_bar: { children: [{ type: 'url', name: 'A', url: 'https://a.com' }, { type: 'folder', children: [{ type: 'url', name: 'B', url: 'https://b.com' }, { type: 'url', name: 'js', url: 'javascript:1' }] }] } } }));
  assert.deepEqual(B.parse(chrome).map((x) => x.url), ['https://a.com', 'https://b.com']);
  const firefox = Buffer.from(JSON.stringify({ children: [{ uri: 'https://f.com', title: 'F' }, { uri: 'place:sort=1', title: 'x' }] }));
  assert.deepEqual(B.parse(firefox), [{ title: 'F', url: 'https://f.com' }]);
  assert.deepEqual(B.parse(Buffer.from('<DT><A HREF="https://x.org/?a=1&amp;b=2">X &amp; Y</A>')), [{ title: 'X & Y', url: 'https://x.org/?a=1&b=2' }]);
  const raw = Buffer.from('{"children":[{"uri":"https://z.com","title":"Z"}]}');
  const head = Buffer.alloc(12); head.write('mozLz40\0'); head.writeUInt32LE(raw.length, 8);
  assert.deepEqual(B.parse(Buffer.concat([head, Buffer.from([0xf0, raw.length - 15]), raw])), [{ title: 'Z', url: 'https://z.com' }]);
  assert.equal(B.lz4(Buffer.from([(3 << 4) | 5, 97, 98, 99, 3, 0]), 12).toString(), 'abcabcabcabc');
  assert.throws(() => B.parse(Buffer.from('hello')));
});

test('bar widths are kept only for real bars and in range', () => {
  const out = Layout.normalize({ widths: { address: 300.4, tabs: 5, nope: 100, links: 'x' } });
  assert.deepEqual(out.widths, { address: 300, tabs: 40 });
  assert.deepEqual(Layout.normalize({}).widths, {});
});

test('shortcuts: names, validation, rebinding', () => {
  const K = require('../src/shared/keys');
  assert.equal(K.fromInput({ ctrl: true, shift: true, key: 't' }), 'Ctrl+Shift+T');
  assert.equal(K.fromInput({ ctrl: true, key: '+', shift: true }), 'Ctrl++');
  assert.equal(K.fromInput({ alt: true, key: 'ArrowLeft' }), 'Alt+Left');
  assert.equal(K.fromInput({ ctrl: true, key: 'Control' }), null);
  assert.equal(K.valid('A'), false);
  assert.equal(K.valid('F5'), true);
  assert.equal(K.lookup().get('Ctrl+T'), 'newTab');
  const moved = K.assign({}, 'downloads', 'Ctrl+T');
  assert.equal(K.lookup(moved).get('Ctrl+T'), 'downloads');
  assert.deepEqual(K.bindings(moved).newTab, []);
  assert.deepEqual(K.diff(K.bindings({})), {});
  assert.deepEqual(K.normalize({ newTab: ['x', 'Ctrl+K'], bogus: ['Ctrl+Q'] }), { newTab: ['Ctrl+K'] });
});

test('history is read from Chrome and Firefox databases and merged', async (t) => {
  let sqlite; try { sqlite = require('node:sqlite'); } catch { return t.skip('needs node:sqlite'); }
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { readHistory, mergeHistory } = require('../src/main/history-import');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-t-'));
  const c = new sqlite.DatabaseSync(path.join(dir, 'History'));
  c.exec('CREATE TABLE urls (url TEXT, title TEXT, last_visit_time INTEGER, hidden INTEGER)');
  const chromeTime = (ms) => (ms + 11644473600000) * 1000;
  c.prepare('INSERT INTO urls VALUES (?,?,?,?)').run('https://a.test/', 'A', chromeTime(1700000000000), 0);
  c.prepare('INSERT INTO urls VALUES (?,?,?,?)').run('https://hidden.test/', 'H', chromeTime(1700000001000), 1);
  c.prepare('INSERT INTO urls VALUES (?,?,?,?)').run('javascript:1', 'J', chromeTime(1700000002000), 0);
  c.close();
  assert.deepEqual(readHistory('chrome', path.join(dir, 'History')), [{ url: 'https://a.test/', title: 'A', time: 1700000000000 }]);
  const f = new sqlite.DatabaseSync(path.join(dir, 'places.sqlite'));
  f.exec('CREATE TABLE moz_places (url TEXT, title TEXT, last_visit_date INTEGER)');
  f.prepare('INSERT INTO moz_places VALUES (?,?,?)').run('https://f.test/', null, 1700000005000 * 1000);
  f.prepare('INSERT INTO moz_places VALUES (?,?,?)').run('https://never.test/', 'N', null);
  f.close();
  assert.deepEqual(readHistory('firefox', path.join(dir, 'places.sqlite')), [{ url: 'https://f.test/', title: 'https://f.test/', time: 1700000005000 }]);
  const merged = mergeHistory([{ url: 'https://a.test/', title: 'A', time: 5 }], [{ url: 'https://a.test/', title: 'A', time: 9 }, { url: 'https://b.test/', title: 'B', time: 7 }]);
  assert.deepEqual(merged.map((h) => [h.url, h.time]), [['https://a.test/', 9], ['https://b.test/', 7]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('password strength, generator, sites and CSV', () => {
  const P = require('../src/shared/passwords');
  assert.equal(P.strength('password').score, 0);
  assert.ok(P.strength('Tr0ub4dor&3xyz-plus-more').score >= 3);
  assert.ok(P.strength('abcd1234').score <= 1);
  const rand = (n) => require('node:crypto').randomInt(n);
  const g = P.generate({ length: 20 }, rand);
  assert.equal(g.length, 20);
  assert.ok(/[a-z]/.test(g) && /[A-Z]/.test(g) && /\d/.test(g) && /[^A-Za-z0-9]/.test(g));
  assert.match(P.generate({ length: 12, upper: false, symbols: false, digits: false }, rand), /^[a-z]{12}$/);
  assert.equal(P.originOf('https://Example.com:8443/a?b#c'), 'https://example.com:8443');
  assert.equal(P.originOf('file:///x'), '');
  assert.equal(P.fillable('http://example.com'), false);
  assert.equal(P.fillable('http://localhost:3000'), true);
  assert.equal(P.fillable('https://example.com'), true);
  const chrome = 'name,url,username,password,note\nEx,https://ex.test/login,me@ex.test,"p,\n""w""",hi\nNo,,x,y,\n';
  assert.deepEqual(P.fromCSV(chrome), [{ origin: 'https://ex.test', username: 'me@ex.test', password: 'p,\n"w"', name: 'Ex', notes: 'hi' }]);
  const ff = 'url,username,password,httpRealm,formActionOrigin,guid\nhttps://f.test,u,pw,,,{1}\n';
  assert.equal(P.fromCSV(ff)[0].origin, 'https://f.test');
  const bw = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,B,,,0,https://b.test/x,bu,bp,\n';
  assert.equal(P.fromCSV(bw)[0].password, 'bp');
  assert.throws(() => P.fromCSV('a,b\n1,2\n'));
  const out = P.toCSV([{ origin: 'https://ex.test', name: 'Ex', username: '=cmd', password: 'a"b', notes: '' }]);
  assert.match(out, /'=cmd/);
  assert.deepEqual(P.fromCSV(out).map((e) => e.password), ['a"b']);
});

test('vault: master password and keychain modes, wrong password, tampering', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { Vault } = require('../src/main/vault');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-v-'));
  const file = path.join(dir, 'vault.json');
  const fast = { N: 1024, r: 8, p: 1 };
  const v = new Vault(file, null, fast);
  assert.equal(v.exists, false);
  await assert.rejects(v.create('master', 'short'));
  await v.create('master', 'correct horse battery');
  const e = v.add({ origin: 'https://a.test', username: 'u', password: 'secret-pw-123' });
  assert.ok(!fs.readFileSync(file, 'utf8').includes('secret-pw-123'), 'not stored in the clear');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('a.test'));
  const again = new Vault(file, null, fast);
  assert.equal(again.unlocked, false);
  await assert.rejects(again.unlock('wrong password!'), /not right/);
  await again.unlock('correct horse battery');
  assert.equal(again.forOrigin('https://a.test')[0].password, 'secret-pw-123');
  assert.equal(again.addMany([{ origin: 'https://a.test', username: 'u', password: 'secret-pw-123' }, { origin: 'https://b.test', username: 'v', password: 'x' }]), 1);
  again.update(e.id, { password: 'changed' });
  again.lock();
  assert.equal(again.entries.length, 0);
  const t = JSON.parse(fs.readFileSync(file, 'utf8')); t.data = Buffer.from('tampered').toString('base64'); fs.writeFileSync(file, JSON.stringify(t));
  await assert.rejects(new Vault(file, null, fast).unlock('correct horse battery'));
  // keychain mode with a fake safeStorage
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s.split('').reverse().join('')), decryptString: (b) => b.toString().split('').reverse().join('') };
  const k = new Vault(path.join(dir, 'k.json'), safe, fast);
  await k.create('keychain');
  k.add({ origin: 'https://k.test', username: 'k', password: 'kp' });
  const k2 = new Vault(path.join(dir, 'k.json'), safe, fast);
  await k2.unlock();
  assert.equal(k2.entries[0].password, 'kp');
  await k2.switchMode('master', 'another master pass');
  const k3 = new Vault(path.join(dir, 'k.json'), safe, fast);
  assert.equal(k3.mode, 'master');
  await k3.unlock('another master pass');
  assert.equal(k3.entries.length, 1);
  await assert.rejects(new Vault(path.join(dir, 'n.json'), { isEncryptionAvailable: () => false }, fast).create('keychain'), /no secure keychain/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('https-only upgrades only addresses that can have a certificate', () => {
  const P = require('../src/shared/privacy');
  assert.equal(P.upgrade('http://example.com/a?b=1#c'), 'https://example.com/a?b=1#c');
  assert.equal(P.upgrade('http://example.com:80/'), 'https://example.com/');
  assert.equal(P.upgrade('https://example.com/'), '');
  for (const u of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://192.168.1.5/', 'http://printer/', 'http://nas.local/', 'http://[::1]/', 'file:///x', 'nonsense']) assert.equal(P.upgrade(u), '', u);
  assert.equal(P.normalize({ httpsOnly: true, clearOnExit: true }).httpsOnly, true);
  assert.equal(P.normalize({}).clearOnExit, false);
  assert.equal(P.normalize({ httpsOnly: 'yes' }).httpsOnly, false);
});

test('interface scale is clamped, stepped and turned into CSS variables', () => {
  const S = require('../src/shared/scale');
  assert.deepEqual(S.normalize(undefined), { ui: 100, text: 100, icons: 100, title: 100 });
  assert.deepEqual(S.normalize({ ui: 500, text: 10, icons: 'x', title: 120.4 }), { ui: 200, text: 80, icons: 100, title: 120 });
  assert.equal(S.step(100, 1), 110); assert.equal(S.step(100, -1), 90); assert.equal(S.step(100, 0), 100);
  assert.equal(S.step(200, 1), 200); assert.equal(S.step(75, -1), 75); assert.equal(S.step(130, 1), 150);
  assert.deepEqual(S.vars({ text: 120, icons: 150, title: 200 }), { ts: 1.2, is: 1.5, ti: 1.5, tb: 2 });
  for (const [, preset] of S.PRESETS) assert.deepEqual(S.normalize(preset), preset);
});

test('vCard round trip keeps names, emails, groups and awkward characters', () => {
  const V = require('../src/shared/vcard');
  const [c] = V.parse(V.serializeAll([{ uid: 'u1', name: 'Ada, Lovelace', first: 'Ada', last: 'Lovelace', emails: [{ type: 'work', value: 'ada@x.org' }], phones: [{ type: 'cell', value: '+1 555' }], notes: 'a\nb; c', birthday: '1815-12-10', categories: ['Friends', 'Work'] }]));
  assert.equal(c.name, 'Ada, Lovelace'); assert.equal(c.emails[0].value, 'ada@x.org'); assert.equal(c.notes, 'a\nb; c'); assert.deepEqual(c.categories, ['Friends', 'Work']); assert.equal(c.birthday, '1815-12-10');
});

test('contacts CSV import understands Google and Outlook columns', () => {
  const V = require('../src/shared/vcard');
  const g = V.fromCSV('Given Name,Family Name,E-mail 1 - Value,Phone 1 - Value\nCy,Dee,cy@a.com ::: cy2@a.com,12\n');
  assert.equal(g[0].name, 'Cy Dee'); assert.equal(g[0].emails.length, 2);
  const o = V.fromCSV('First Name,Last Name,E-mail Address,Mobile Phone,Notes\nBob,Ray,bob@a.com,555,"hi, ""x"""\n');
  assert.equal(o[0].notes, 'hi, "x"'); assert.equal(o[0].phones[0].type, 'cell');
});

test('calendar: weekly repeats honour BYDAY, UNTIL and skipped dates; .ics round trip', () => {
  const C = require('../src/main/suite/calendar');
  const ev = C.cleanEvent({ id: '1', start: new Date(2026, 11, 28, 15).toISOString(), end: new Date(2026, 11, 28, 16).toISOString(), title: 'S', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE', until: '2027-01-20', exdates: [new Date(2027, 0, 4, 15).toISOString()], reminders: [10] });
  const occ = C.expand(ev, new Date(2026, 11, 1).getTime(), new Date(2027, 1, 1).getTime());
  const days = occ.map((o) => new Date(o.start).getDay());
  assert.ok(days.every((d) => d === 1 || d === 3)); assert.equal(occ.length, 7); // Dec 28, 30, Jan 6, 11, 13, 18, 20 (Jan 4 skipped, until Jan 20 included)
  assert.ok(occ.every((o) => new Date(o.start).getHours() === 15));
  const back = C.parseICS(C.toICS([ev]))[0];
  assert.equal(back.rrule, 'FREQ=WEEKLY;BYDAY=MO,WE'); assert.equal(back.until, '2027-01-20'); assert.deepEqual(back.reminders, [10]); assert.equal(back.exdates.length, 1);
});

test('calendar: all-day events and reminders', () => {
  const C = require('../src/main/suite/calendar');
  const e = C.cleanEvent({ id: 'a', start: '2026-12-25', end: '2026-12-26', allDay: true, title: 'Xmas', rrule: 'FREQ=YEARLY' });
  assert.equal(C.expand(e, new Date(2027, 11, 20).getTime(), new Date(2027, 11, 30).getTime()).length, 1);
  const cal = new C.Calendars(require('node:path').join(require('node:os').tmpdir(), 'cal-' + Date.now() + '.json'), { notify: (o, m) => (cal.hits = (cal.hits || []).concat([[o.title, m]])) });
  const start = new Date(Date.now() + 20 * 60000);
  cal.saveEvent({ title: 'Soon', start: start.toISOString(), end: new Date(+start + 3600000).toISOString(), reminders: [10] });
  cal.lastCheck = Date.now(); cal.tick(Date.now() + 11 * 60000);
  assert.deepEqual(cal.hits, [['Soon', 10]]);
  cal.tick(Date.now() + 12 * 60000); assert.equal(cal.hits.length, 1); // fires only once
});
