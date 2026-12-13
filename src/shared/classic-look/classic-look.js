// Classic Look for the web: Mode, Theme and Color as CSS custom properties.
// Same results as the JUCE module (tested against spec/golden.json), including JUCE's single-precision
// arithmetic, which is why the maths below rounds to 32-bit floats.
import { builtIn, requiredTokens, optionalTokens } from './tokens.js';

export const tokenNames = [...requiredTokens, ...optionalTokens];
const f = Math.fround;

// ---- Colours: { r, g, b, a } with 0 to 255 integers; null means "not set" -------------------------
const rgb = (v) => ({ r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255, a: 255 });
const WHITE = rgb(0xffffff), BLACK = rgb(0x000000);
const same = (x, y) => x.r === y.r && x.g === y.g && x.b === y.b && x.a === y.a;

/** "#rrggbb" or "#aarrggbb" to a colour, or null if it is not one. */
export function parseColour(text) {
  const m = typeof text === 'string' && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(text);
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return m[1].length === 6 ? rgb(v) : { a: (v >>> 24) & 255, r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

export function toHex(c) {
  const h = (n) => n.toString(16).padStart(2, '0');
  return '#' + (c.a === 255 ? '' : h(c.a)) + h(c.r) + h(c.g) + h(c.b);
}

// JUCE rounds halves to the even number
function roundToInt(x) {
  const fl = Math.floor(x), d = x - fl;
  return d < 0.5 ? fl : d > 0.5 ? fl + 1 : fl % 2 === 0 ? fl : fl + 1;
}
const byteOf = (v) => roundToInt(v);

function toHSB(c) {
  const { r, g, b } = c;
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
  const out = { hue: 0, saturation: 0, brightness: 0 };
  if (hi > 0) {
    out.saturation = f((hi - lo) / hi);
    if (out.saturation > 0) {
      let hue = 0;
      if (hi !== lo) {
        const inv = f(1 / (hi - lo));
        const red = f(f(hi - r) * inv), green = f(f(hi - g) * inv), blue = f(f(hi - b) * inv);
        if (r === hi) hue = f(blue - green);
        else if (g === hi) hue = f(f(2 + red) - blue);
        else hue = f(f(4 + green) - red);
        hue = f(hue * f(1 / 6));
        if (hue < 0) hue = f(hue + 1);
      }
      out.hue = hue;
    }
    out.brightness = f(hi / 255);
  }
  return out;
}

function fromHSB(h, s, v, a = 255) {
  v = Math.min(255, Math.max(0, f(v * 255)));
  const intV = byteOf(v);
  if (s <= 0) return { r: intV, g: intV, b: intV, a };
  s = Math.min(1, s);
  h = f(f(f(h - Math.floor(h)) * 360) / 60);
  const fr = f(h - Math.floor(h));
  const x = byteOf(f(v * f(1 - s)));
  const up = () => byteOf(f(v * f(1 - f(s * f(1 - fr)))));  // rising channel
  const down = () => byteOf(f(v * f(1 - f(s * fr))));        // falling channel
  if (h < 1) return { r: intV, g: up(), b: x, a };
  if (h < 2) return { r: down(), g: intV, b: x, a };
  if (h < 3) return { r: x, g: intV, b: up(), a };
  if (h < 4) return { r: x, g: down(), b: intV, a };
  if (h < 5) return { r: up(), g: x, b: intV, a };
  return { r: intV, g: x, b: down(), a };
}

const linear = (v) => (v <= f(0.04045) ? f(v / f(12.92)) : f(Math.pow(f(f(v + f(0.055)) / f(1.055)), f(2.4))));
const luminance = (c) =>
  f(f(f(f(0.2126) * linear(f(c.r / 255))) + f(f(0.7152) * linear(f(c.g / 255)))) + f(f(0.0722) * linear(f(c.b / 255))));

/** WCAG contrast ratio, from 1 (none) to 21. 4.5 is the usual minimum for text. */
export function contrastRatio(a, b) {
  const x = luminance(a), y = luminance(b);
  return f(f(Math.max(x, y) + f(0.05)) / f(Math.min(x, y) + f(0.05)));
}

function perceivedBrightness(c) {
  const r = f(c.r / 255), g = f(c.g / 255), b = f(c.b / 255);
  return f(Math.sqrt(f(f(f(f(0.241) * f(r * r)) + f(f(0.691) * f(g * g))) + f(f(0.068) * f(b * b)))));
}

/** True if the palette's face colour is dark. */
export const isDark = (p) => perceivedBrightness(p.face) < f(0.5);

const brighter = (c, amount) => {
  amount = f(1 / f(1 + amount));
  const ch = (v) => Math.trunc(f(255 - f(amount * (255 - v))));
  return { r: ch(c.r), g: ch(c.g), b: ch(c.b), a: c.a };
};
const orElse = (c, fallback) => c ?? fallback;

// ---- Palettes ---------------------------------------------------------------------------------------
/** Recolours the highlights: selection, its text (black or white, whichever reads better) and wave. */
export function withAccent(p, accent) {
  return {
    ...p,
    selection: accent,
    selectionText: contrastRatio(accent, WHITE) >= contrastRatio(accent, BLACK) ? WHITE : BLACK,
    wave: isDark(p) ? brighter(accent, f(0.5)) : accent,
  };
}

// c with another hue, at the same luminance, so it is as light to the eye as before.
function withHueAtSameLuminance(c, hue, saturation) {
  const lightness = (x) => contrastRatio(x, BLACK);
  const target = lightness(c);
  // Hues that are too dark even at full brightness give up some saturation instead.
  const fade = lightness(fromHSB(hue, saturation, 1)) < target;
  const trial = (x) => (fade ? fromHSB(hue, f(saturation * f(1 - x)), 1) : fromHSB(hue, saturation, x));
  let low = 0, high = 1;
  for (let i = 0; i < 16; ++i) {
    const mid = f(f(low + high) * f(0.5));
    if (lightness(trial(mid)) < target) low = mid; else high = mid;
  }
  return { ...trial(f(f(low + high) * f(0.5))), a: c.a };
}

/** Gives the highlights, title bar and tinted edges the hue of the colour. Title bars and edges keep their
 *  own lightness, so a theme keeps its character, and greys stay grey. */
export function withColour(original, colour) {
  const p = withAccent(original, colour);
  const hsb = toHSB(colour);
  const strength = Math.min(1, f(hsb.saturation * 2));
  const tint = (c) => withHueAtSameLuminance(c, hsb.hue, f(toHSB(c).saturation * strength));
  const dark = isDark(original), gel = original.style === 'gel', glass = original.style === 'glass';

  p.title1 = tint(original.title1);
  p.title2 = tint(original.title2);
  const worst = (text) => Math.min(contrastRatio(text, p.title1), contrastRatio(text, p.title2));
  if (worst(p.titleText) < 3) p.titleText = worst(WHITE) >= worst(BLACK) ? WHITE : BLACK;

  p.border = tint(original.border);
  if (gel || glass) {
    const outline = gel ? rgb(dark ? 0x6d8fc2 : 0x24518f) : original.dark;
    p.buttonOutline = tint(orElse(original.buttonOutline, outline));
    p.titleButton = tint(orElse(original.titleButton, rgb(gel ? 0x2f6fea : dark ? 0x46627f : 0xbdd3ea)));
  }
  if (glass) { // gel keeps its contrasting hover ring
    p.hover = tint(original.hover);
    p.hoverTop = tint(orElse(original.hoverTop, rgb(dark ? 0x40637f : 0xeaf6fd)));
    p.hoverBottom = tint(orElse(original.hoverBottom, rgb(dark ? 0x27465f : 0xa7d9f5)));
  }
  return p;
}

/** A copy with every optional colour filled in from the style's usual value. */
export function resolve(p) {
  const dark = isDark(p), gel = p.style === 'gel';
  return {
    ...p,
    buttonOutline: orElse(p.buttonOutline, gel ? rgb(dark ? 0x6d8fc2 : 0x24518f) : p.dark),
    hoverTop: orElse(p.hoverTop, rgb(dark ? 0x40637f : 0xeaf6fd)),
    hoverBottom: orElse(p.hoverBottom, rgb(dark ? 0x27465f : 0xa7d9f5)),
    closeButton: orElse(p.closeButton, rgb(gel ? 0xe0603c : 0xc75050)),
    titleButton: orElse(p.titleButton, rgb(gel ? 0x2f6fea : dark ? 0x46627f : 0xbdd3ea)),
    titleGlyph: orElse(p.titleGlyph, WHITE),
    tooltip: orElse(p.tooltip, dark ? p.window : rgb(0xffffe1)),
    tooltipText: orElse(p.tooltipText, p.text),
    tooltipOutline: orElse(p.tooltipOutline, dark ? p.border : BLACK),
  };
}

// ---- Registry ---------------------------------------------------------------------------------------
function fromTable(t, mode) {
  const p = { id: t.id, name: t.name, style: t.style };
  for (const k of requiredTokens) p[k] = parseColour(t[mode][k]);
  for (const k of optionalTokens) p[k] = null;
  return p;
}
const registry = {
  light: builtIn.themes.map((t) => fromTable(t, 'light')),
  dark: builtIn.themes.map((t) => fromTable(t, 'dark')),
  colours: [{ id: 'default', name: 'Default', colour: null },
            ...builtIn.colours.map((c) => ({ id: c.id, name: c.name, colour: parseColour(c.value) }))],
};

export const themes = (dark = false) => (dark ? registry.dark : registry.light);
export const colourChoices = () => registry.colours;
/** Ids from earlier versions still work: classic is bevel, luna is gel, aero is glass. */
export const canonicalId = (id) => ({ classic: 'bevel', luna: 'gel', aero: 'glass' })[id] ?? id;
export const contains = (id) => registry.light.some((t) => t.id === canonicalId(id));

/** The theme with this id, or the first theme if there is none. */
export const find = (id, dark = false) => themes(dark).find((t) => t.id === canonicalId(id)) ?? themes(dark)[0];

/** Adds a theme, or replaces the one with the same id. */
export function addTheme(light, dark) {
  dark = { ...dark, id: light.id, name: light.name, style: light.style };
  for (const [mode, source] of [['light', light], ['dark', dark]]) {
    const list = registry[mode], i = list.findIndex((t) => t.id === source.id);
    if (i >= 0) list[i] = source; else list.push(source);
  }
}

/** Adds a colour, or replaces the one with the same id. "default" cannot be changed. */
export function addColourChoice({ id, name = id, colour }) {
  if (!id || id === 'default') return;
  const i = registry.colours.findIndex((c) => c.id === id);
  const entry = { id, name, colour };
  if (i >= 0) registry.colours[i] = entry; else registry.colours.push(entry);
}

/** The palette for all three settings. Unknown ids fall back to the first theme and "default". */
export function makePalette(theme, dark = false, colour = 'default') {
  const base = find(theme, dark);
  const choice = colourChoices().find((c) => c.id === colour && c.colour);
  return choice ? withColour(base, choice.colour) : base;
}

// ---- Effects: the gradients and overlays that give each style its look ------------------------------------
/** Names of the effect parameters. radius and titleRadius are pixels; the others are strengths from 0 to 1
 *  (glow is the hover ring's opacity). */
export const effectNames = Object.keys(builtIn.effects.bevel);

/** The effects of a palette: its style's defaults with any values the theme sets itself. */
export const effectsOf = (p) => ({ ...builtIn.effects[p.style] ?? builtIn.effects.bevel, ...p.effects });

function readEffects(object, where) {
  if (object === undefined) return undefined;
  if (object === null || typeof object !== 'object' || Array.isArray(object)) throw new Error(`${where}.effects must be an object`);
  const result = {};
  for (const [key, value] of Object.entries(object)) {
    if (!effectNames.includes(key)) throw new Error(`${where}: unknown effect "${key}"`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > (key.endsWith('adius') ? 32 : 1))
      throw new Error(`${where}.effects.${key}: ${key.endsWith('adius') ? 'a number from 0 to 32' : 'a number from 0 to 1'}`);
    result[key] = value;
  }
  return result;
}

// ---- Theme files (same format as spec/themes.json) -----------------------------------------------------
const STYLES = ['bevel', 'gel', 'glass'];
const STYLE_ALIASES = { classic: 'bevel', luna: 'gel', aero: 'glass' };

function readColours(object, palette, where) {
  if (object === undefined) return;
  if (object === null || typeof object !== 'object' || Array.isArray(object)) throw new Error(`${where} must be an object`);
  for (const [key, value] of Object.entries(object)) {
    if (key === 'accent') continue;
    const colour = parseColour(value);
    if (!colour) throw new Error(`${where}.${key}: expected "#rrggbb" or "#aarrggbb"`);
    if (!tokenNames.includes(key)) throw new Error(`${where}: unknown colour "${key}"`);
    palette[key] = colour;
  }
}

/** Adds or replaces the themes, and any "colours", in a theme file (JSON text or an object). Anything a theme
 *  leaves out comes from its "base" theme: by default the theme with the same id, else the first.
 *  Throws, changing nothing, if the file is wrong. */
export function loadThemes(source) {
  const root = typeof source === 'string' ? JSON.parse(source) : source;
  if (root === null || typeof root !== 'object') throw new Error('Expected an object');
  if ('version' in root && root.version !== 1) throw new Error('Unsupported theme file version');
  if (!('themes' in root) && !('colours' in root)) throw new Error('Expected a "themes" array');
  const entries = 'themes' in root ? root.themes : [];
  if (!Array.isArray(entries)) throw new Error('Expected a "themes" array');

  const colourEntries = [];
  if ('colours' in root) {
    if (!Array.isArray(root.colours)) throw new Error('"colours" must be an array');
    for (const e of root.colours) {
      if (!e?.id || e.id === 'default') throw new Error('Every colour needs an "id" other than "default"');
      const colour = parseColour(e.value);
      if (!colour) throw new Error(`${e.id}: expected "value": "#rrggbb"`);
      colourEntries.push({ id: e.id, name: e.name || e.id, colour });
    }
  }

  const loaded = [];
  const lookUp = (id) => {
    const earlier = [...loaded].reverse().find((t) => t.light.id === canonicalId(id));
    if (earlier) return { light: earlier.light, dark: earlier.dark };
    return contains(id) ? { light: find(id, false), dark: find(id, true) } : null;
  };

  for (const entry of entries) {
    const id = entry?.id && canonicalId(entry.id);
    if (!id) throw new Error('Every theme needs an "id"');
    const existing = lookUp(id);
    let start = existing;
    if ('base' in entry) {
      start = lookUp(entry.base);
      if (!start) throw new Error(`${id}: unknown base "${entry.base}"`);
    } else if (!existing) start = lookUp(builtIn.themes[0].id);

    const name = 'name' in entry ? String(entry.name) : existing ? existing.light.name : id;
    let style = start.light.style;
    if ('style' in entry) {
      const wanted = STYLE_ALIASES[entry.style] ?? entry.style;
      if (!STYLES.includes(wanted)) throw new Error(`${id}: style must be bevel, gel or glass`);
      style = wanted;
    }
    const effects = readEffects(entry.effects, id);
    const pair = {};
    for (const mode of ['light', 'dark']) {
      let palette = { ...start[mode], id, name, style };
      const colours = entry[mode];
      const accent = colours && typeof colours === 'object' && 'accent' in colours ? colours.accent : entry.accent;
      if (accent !== undefined) {
        const colour = parseColour(accent);
        if (!colour) throw new Error(`${id}: bad accent colour`);
        palette = withAccent(palette, colour);
      }
      readColours(colours, palette, `${id}.${mode}`);
      if (effects) palette = { ...palette, effects: { ...palette.effects, ...effects } };
      pair[mode] = palette;
    }
    loaded.push(pair);
  }
  for (const t of loaded) addTheme(t.light, t.dark);
  for (const c of colourEntries) addColourChoice(c);
}

// ---- The user's choice --------------------------------------------------------------------------------
/** { theme, darkMode, colour }. Same storage keys as the other frameworks. */
export const defaultChoice = () => ({ theme: 'bevel', darkMode: false, colour: 'default' });

export function loadChoice(storage = globalThis.localStorage) {
  const choice = defaultChoice();
  try {
    choice.theme = storage.getItem('theme') ?? choice.theme;
    choice.darkMode = storage.getItem('darkMode') === 'true';
    choice.colour = storage.getItem('colour') ?? choice.colour;
  } catch { /* storage unavailable: keep the defaults */ }
  return choice;
}

export function saveChoice(choice, storage = globalThis.localStorage) {
  try {
    storage.setItem('theme', choice.theme);
    storage.setItem('darkMode', String(choice.darkMode));
    storage.setItem('colour', choice.colour);
  } catch { /* storage unavailable */ }
}

const kebab = (name) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

/** Sets one CSS custom property per token (--face, --selection-text, ...) and the attributes data-theme,
 *  data-style, data-mode and data-colour on the root element, plus its colour-scheme. */
export function applyToDocument(choice, root = globalThis.document?.documentElement) {
  const p = resolve(makePalette(choice.theme, choice.darkMode, choice.colour));
  for (const name of tokenNames) root.style.setProperty('--' + kebab(name), toHex(p[name]));
  root.style.setProperty('color-scheme', isDark(p) ? 'dark' : 'light');
  root.setAttribute('data-theme', p.id);
  root.setAttribute('data-style', p.style);
  root.setAttribute('data-mode', isDark(p) ? 'dark' : 'light');
  root.setAttribute('data-colour', choice.colour);
  const dim = isDark(p) ? 0.5 : 1; // highlights are quieter on dark faces
  for (const [key, value] of Object.entries(effectsOf(p))) {
    const strength = key.endsWith('adius') ? value + 'px' : String(+(value * (key === 'windowGradient' ? 1 : dim)).toFixed(3));
    root.style.setProperty('--fx-' + kebab(key), strength);
  }
  return p;
}
