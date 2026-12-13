// HyperXplorer's use of Classic Look (./classic-look, copied from the Classic-Look repository, web/src).
// Works in the main process and in tests with require(), and in the UI window through the bundle that
// scripts/bundle.js writes (global ClassicTheme).
const CL = require('./classic-look/classic-look.js');

const HEX = /^#[0-9a-f]{6}$/i;
const kebab = (name) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
// Classic Look writes #aarrggbb; CSS wants #rrggbbaa.
const css = (c) => '#' + [c.r, c.g, c.b].concat(c.a === 255 ? [] : [c.a]).map((n) => n.toString(16).padStart(2, '0')).join('');

/** { theme, darkMode, colour } to a palette. Old ids (classic, luna, aero) and any #rrggbb colour work. */
function palette(choice) {
  const dark = !!choice.darkMode;
  if (HEX.test(choice.colour)) return CL.withColour(CL.find(choice.theme, dark), CL.parseColour(choice.colour));
  return CL.makePalette(choice.theme, dark, choice.colour);
}

/** Everything the UI and the built-in pages read: { id, style, dark, vars } where vars maps CSS custom property
 *  names (without the dashes) to values: the colour tokens (--face, --selection-text, ...), the effects
 *  (--fx-gloss, ...) and the title bar glyph colours. */
function resolve(choice) {
  const own = palette(choice);
  const p = CL.resolve(own);
  const dark = CL.isDark(p);
  const vars = {};
  for (const name of CL.tokenNames) vars[kebab(name)] = css(p[name]);
  const white = '#ffffff';
  vars['min-glyph'] = own.titleGlyph ? css(own.titleGlyph) : p.style === 'gel' || dark ? white : '#000000';
  vars['close-glyph'] = own.titleGlyph ? css(own.titleGlyph) : white;
  const dim = dark ? 0.5 : 1; // highlights are quieter on dark faces
  for (const [key, value] of Object.entries(CL.effectsOf(p))) {
    vars['fx-' + kebab(key)] = key.endsWith('adius') ? value + 'px' : String(+(value * (key === 'windowGradient' ? 1 : dim)).toFixed(3));
  }
  return { id: p.id, style: p.style, dark, vars };
}

const cssVars = (resolved) => Object.entries(resolved.vars).map(([k, v]) => `--${k}:${v}`).join(';');

/** Sets the custom properties and the data-theme, data-style and data-mode attributes on an element. */
function apply(choice, target) {
  const r = resolve(choice);
  target.setAttribute('data-theme', r.id);
  target.setAttribute('data-style', r.style);
  target.setAttribute('data-mode', r.dark ? 'dark' : 'light');
  for (const [k, v] of Object.entries(r.vars)) target.style.setProperty('--' + k, v);
  return r;
}

const themes = () => CL.themes(false).map((t) => ({ id: t.id, name: t.name }));
const colours = () => CL.colourChoices().filter((c) => c.colour).map((c) => ({ id: c.id, name: c.name, value: css(c.colour) }));

module.exports = {
  resolve, cssVars, apply, themes, colours,
  loadThemes: CL.loadThemes, canonicalId: CL.canonicalId, contrastRatio: CL.contrastRatio, parseColour: CL.parseColour,
};
