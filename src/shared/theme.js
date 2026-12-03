// Classic Look for the web: THEMING.md sections 2 and 4. Used by the UI and the built-in pages.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassicTheme = factory();
})(this, function () {
  const hexToRgb = (h) => {
    let s = h.slice(1);
    if (s.length === 8) s = s.slice(2); // #aarrggbb
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
  };
  const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  const darker = (h, a) => rgbToHex(hexToRgb(h).map((c) => c / (1 + a)));
  const brighter = (h, a) => rgbToHex(hexToRgb(h).map((c) => 1 - (1 - c) / (1 + a)));
  const luminance = (h) => {
    const [r, g, b] = hexToRgb(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const isDark = (face) => {
    const [r, g, b] = hexToRgb(face);
    return Math.sqrt(0.241 * r * r + 0.691 * g * g + 0.068 * b * b) < 0.5;
  };
  const hsb = (h) => {
    const [r, g, b] = hexToRgb(h);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let hue = 0;
    if (d) hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [hue / 6, max ? d / max : 0, max];
  };
  const fromHsb = (h, s, v) => rgbToHex([5, 3, 1].map((n) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  }));
  const sameLuminance = (c, hue, sat) => {
    const target = luminance(c);
    const fade = luminance(fromHsb(hue, sat, 1)) < target;
    const trial = (x) => (fade ? fromHsb(hue, sat * (1 - x), 1) : fromHsb(hue, sat, x));
    let low = 0, high = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (luminance(trial(mid)) < target) low = mid; else high = mid;
    }
    return trial((low + high) / 2);
  };

  function withColour(base, style, colour) {
    const p = { ...base };
    const dark = isDark(base.face), luna = style === 'luna', aero = style === 'aero';
    const [hue, sat] = hsb(colour);
    const strength = Math.min(1, sat * 2);
    const tint = (c) => sameLuminance(c, hue, hsb(c)[1] * strength);
    p.selection = colour;
    p.selectionText = contrast('#ffffff', colour) >= contrast('#000000', colour) ? '#ffffff' : '#000000';
    p.wave = dark ? brighter(colour, 0.5) : colour;
    p.title1 = tint(base.title1);
    p.title2 = tint(base.title2);
    const worst = (t) => Math.min(contrast(t, p.title1), contrast(t, p.title2));
    if (worst(p.titleText) < 3) p.titleText = worst('#ffffff') >= worst('#000000') ? '#ffffff' : '#000000';
    p.border = tint(base.border);
    if (luna || aero) {
      p.buttonOutline = tint(base.buttonOutline || (luna ? (dark ? '#6d8fc2' : '#24518f') : base.dark));
      p.titleButton = tint(base.titleButton || (luna ? '#2f6fea' : dark ? '#46627f' : '#bdd3ea'));
    }
    if (aero) {
      p.hover = tint(base.hover);
      p.hoverTop = tint(base.hoverTop || (dark ? '#40637f' : '#eaf6fd'));
      p.hoverBottom = tint(base.hoverBottom || (dark ? '#27465f' : '#a7d9f5'));
    }
    return p;
  }

  // Returns { style, dark, vars } where vars is every CSS custom property the UI reads.
  function resolve(data, choice) {
    const theme = data.themes.find((t) => t.id === choice.theme) || data.themes.find((t) => t.id === 'classic');
    const style = theme.style;
    let p = { ...(choice.darkMode ? theme.dark : theme.light) };
    const colour = data.colours.find((c) => c.id === choice.colour) || (/^#[0-9a-f]{6}$/i.test(choice.colour) ? { value: choice.colour } : null);
    if (colour) p = withColour(p, style, colour.value);
    const dark = isDark(p.face), luna = style === 'luna', aero = style === 'aero';

    p.buttonOutline = p.buttonOutline || (luna ? (dark ? '#6d8fc2' : '#24518f') : p.dark);
    p.hoverTop = p.hoverTop || (dark ? '#40637f' : '#eaf6fd');
    p.hoverBottom = p.hoverBottom || (dark ? '#27465f' : '#a7d9f5');
    p.closeButton = p.closeButton || (luna ? '#e0603c' : '#c75050');
    p.titleButton = p.titleButton || (luna ? '#2f6fea' : dark ? '#46627f' : '#bdd3ea');
    p.tooltip = p.tooltip || (dark ? p.window : '#ffffe1');
    p.tooltipText = p.tooltipText || p.text;
    p.tooltipOutline = p.tooltipOutline || (dark ? p.border : '#000000');
    p.menu = style === 'bevel' ? p.face : p.window;
    p.minGlyph = p.titleGlyph || (luna || dark ? '#ffffff' : '#000000');
    p.closeGlyph = p.titleGlyph || '#ffffff';
    p.buttonTopDown = darker(p.buttonBottom, 0.08);
    p.buttonBottomDown = darker(p.buttonTop, 0.08);
    p.glassTop = darker(p.buttonTop, 0.03);
    p.glassBottom = brighter(p.buttonBottom, 0.05);
    p.titleButtonLight = brighter(p.titleButton, 0.25);
    p.closeButtonLight = brighter(p.closeButton, 0.25);
    return { style, dark, vars: p };
  }

  const cssVars = (resolved) => Object.entries(resolved.vars).map(([k, v]) => `--${k}:${v}`).join(';');

  // Merges a user's themes file (same shape as themes.json). Throws on any problem, changing nothing.
  function merge(data, extra) {
    const known = Object.keys(data.themes[0].light).concat(['buttonOutline', 'hoverTop', 'hoverBottom', 'closeButton',
      'titleButton', 'titleGlyph', 'tooltip', 'tooltipText', 'tooltipOutline']);
    const isColour = (v) => typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);
    const isId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
    const out = JSON.parse(JSON.stringify(data));
    for (const t of extra.themes || []) {
      if (!isId(t.id)) throw new Error('Every theme needs a simple "id"');
      const base = out.themes.find((x) => x.id === (t.base || t.id)) || out.themes[0];
      const style = t.style || base.style;
      if (!['bevel', 'luna', 'aero'].includes(style)) throw new Error(`Unknown style "${style}"`);
      const made = { id: t.id, name: String(t.name || t.id), style, light: { ...base.light }, dark: { ...base.dark } };
      for (const mode of ['light', 'dark']) {
        const accent = (t[mode] && t[mode].accent) || t.accent;
        if (accent) {
          if (!isColour(accent)) throw new Error(`Bad accent in "${t.id}"`);
          made[mode].selection = accent;
          made[mode].selectionText = contrast('#ffffff', accent) >= contrast('#000000', accent) ? '#ffffff' : '#000000';
          made[mode].wave = isDark(made[mode].face) ? brighter(accent, 0.5) : accent;
        }
        for (const [k, v] of Object.entries(t[mode] || {})) {
          if (k === 'accent') continue;
          if (!known.includes(k)) throw new Error(`Unknown colour name "${k}" in "${t.id}"`);
          if (!isColour(v)) throw new Error(`Bad colour "${v}" in "${t.id}"`);
          made[mode][k] = v;
        }
      }
      const i = out.themes.findIndex((x) => x.id === t.id);
      if (i < 0) out.themes.push(made); else out.themes[i] = made;
    }
    for (const c of extra.colours || []) {
      if (!isId(c.id) || c.id === 'default' || !isColour(c.value)) throw new Error('Bad entry in "colours"');
      const made = { id: c.id, name: String(c.name || c.id), value: c.value };
      const i = out.colours.findIndex((x) => x.id === c.id);
      if (i < 0) out.colours.push(made); else out.colours[i] = made;
    }
    return out;
  }

  return { resolve, cssVars, merge, contrast, luminance };
});
