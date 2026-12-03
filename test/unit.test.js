const test = require('node:test');
const assert = require('node:assert');
const data = require('../src/shared/themes.json');
const Theme = require('../src/shared/theme');
const { toURL } = require('../src/shared/address');

test('every mode, theme and color resolves to valid colours', () => {
  for (const theme of data.themes) for (const darkMode of [false, true]) for (const colour of ['default', ...data.colours.map((c) => c.id)]) {
    const r = Theme.resolve(data, { theme: theme.id, darkMode, colour });
    for (const [k, v] of Object.entries(r.vars)) assert.match(v, /^#[0-9a-f]{6,8}$/i, `${theme.id} ${colour} ${k}`);
  }
});

test('Color tint keeps title lightness and sets the selection', () => {
  for (const theme of data.themes) for (const c of data.colours) {
    const r = Theme.resolve(data, { theme: theme.id, darkMode: false, colour: c.id }).vars;
    assert.strictEqual(r.selection, c.value);
    assert.ok(Math.abs(Theme.luminance(r.title1) - Theme.luminance(theme.light.title1)) < 0.02);
  }
});

test('unknown ids fall back to classic', () => {
  const r = Theme.resolve(data, { theme: 'nope', darkMode: false, colour: 'nope' });
  assert.strictEqual(r.vars.face, '#c0c0c0');
});

test('custom themes merge, and bad ones are rejected whole', () => {
  const plum = { themes: [{ id: 'plum', base: 'luna', accent: '#703a6e', light: { face: '#eee0ee' } }] };
  assert.strictEqual(Theme.merge(data, plum).themes.length, 4);
  assert.throws(() => Theme.merge(data, { themes: [{ id: 'x', light: { fce: '#000000' } }] }), /Unknown colour name/);
  assert.throws(() => Theme.merge(data, { themes: [{ id: 'x', light: { face: 'red;}' } }] }), /Bad colour/);
  assert.strictEqual(data.themes.length, 3);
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
  assert.deepStrictEqual(l.docks.bottom, [['find'], ['status']]);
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

test('a custom accent colour is accepted', () => {
  const data = require('../src/shared/themes.json');
  const a = Theme.resolve(data, { theme: 'classic', darkMode: false, colour: '#aa3366' });
  assert.notDeepEqual(a.vars, Theme.resolve(data, { theme: 'classic', darkMode: false, colour: 'default' }).vars);
});
