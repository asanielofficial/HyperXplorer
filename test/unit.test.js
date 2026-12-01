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
