// Interface sizes, as percentages. ui scales everything (the whole window, title bar included); text, icons and title
// then adjust those parts on top of it. Shared so the main process and the window agree on the limits.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scale = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT = { ui: 100, text: 100, icons: 100, title: 100 };
  const LIMITS = { ui: [75, 200], text: [80, 200], icons: [75, 250], title: [75, 250] };
  const PRESETS = [
    ['Compact', { ui: 85, text: 100, icons: 100, title: 100 }],
    ['Normal', DEFAULT],
    ['Large', { ui: 125, text: 100, icons: 100, title: 100 }],
    ['Extra Large', { ui: 150, text: 100, icons: 100, title: 100 }],
  ];
  const STEPS = [75, 85, 90, 100, 110, 125, 150, 175, 200];

  const clamp = (key, v) => {
    const n = Math.round(Number(v));
    const [lo, hi] = LIMITS[key];
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : DEFAULT[key];
  };
  const normalize = (source) => {
    const s = source && typeof source === 'object' ? source : {};
    const out = {};
    for (const key of Object.keys(DEFAULT)) out[key] = s[key] === undefined ? DEFAULT[key] : clamp(key, s[key]);
    return out;
  };
  // The next interface size up (1), down (-1) or the default (0).
  const step = (ui, dir) => {
    if (!dir) return DEFAULT.ui;
    const at = dir > 0 ? STEPS.find((n) => n > ui) : [...STEPS].reverse().find((n) => n < ui);
    return at === undefined ? clamp('ui', ui) : at;
  };
  // The CSS variables the window styles read.
  const vars = (s) => {
    const n = normalize(s);
    const text = n.text / 100, icons = n.icons / 100;
    return { ts: text, is: icons, ti: Math.max(text, icons), tb: n.title / 100 };
  };
  // How tabs look: classic (flat, IE6/7) or rounded (IE8/9), their width, and when the close button shows.
  const TABS = { style: 'classic', width: 190, close: 'always' };
  const tabs = (s) => {
    const t = s && typeof s === 'object' ? s : {};
    const w = Math.round(Number(t.width));
    return { style: t.style === 'rounded' ? 'rounded' : 'classic', width: Number.isFinite(w) ? Math.min(260, Math.max(100, w)) : TABS.width, close: t.close === 'hover' ? 'hover' : 'always' };
  };
  return { DEFAULT, LIMITS, PRESETS, STEPS, TABS, tabs, normalize, step, vars };
});
