// HyperXplorer's logo: a chrome 90s X ringed by an orbit. One source for the app icon, the title bar, the spinner and the pages.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Brand = factory();
})(this, function () {
  const COLOURS = {
    navy: '#07010f', blue: '#7a2ff0', sky: '#e2c8ff', deep: '#1c0646', violet: '#9b4dff', black: '#07010f',
    gold: '#ffd23f', orange: '#ff8a00', rust: '#c24a00', white: '#ffffff',
  };

  // Strokes of the X, before the italic lean.
  // Two scimitar blades that are not copies of each other: a long sweeping one and a shorter, thinner one crossing it.
  const BLADE_A = 'M32 240C42 120 120 36 236 16C176 82 116 162 32 240Z';
  const BLADE_B = 'M30 34C98 156 156 214 232 238C186 196 96 124 30 34Z';
  const LEAN = '';
  const RING = 'rotate(-28 128 128)';

  // The mark on a 256 x 256 canvas. prefix keeps gradient ids unique when several are on one page.
  // options: ring 'still' | 'spin' (gives the ring a class so CSS can turn it), detail false for small sizes.
  function mark({ prefix = 'hx', ring = 'still', detail = true } = {}) {
    const id = (n) => `${prefix}-${n}`;
    const strokeW = detail ? 12 : 20;
    const sparkle = detail ? `<path d="M236 24l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" fill="${COLOURS.white}" opacity=".95"/>` : '';
    const shine = detail ? `
      <g clip-path="url(#${id('clipA')})"><path d="${BLADE_A}" fill="url(#${id('shine')})"/><path d="${BLADE_A}" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3"/></g>
      <g clip-path="url(#${id('clipB')})"><path d="${BLADE_B}" fill="url(#${id('shine')})"/><path d="${BLADE_B}" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3"/></g>` : '';
    const ringEllipse = (extra = '') => `<ellipse cx="128" cy="128" rx="120" ry="42" fill="none" stroke="url(#${id('ring')})" stroke-width="${strokeW}" ${extra}/>`;
    return `<defs>
    <linearGradient id="${id('chrome')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${COLOURS.sky}"/><stop offset=".22" stop-color="${COLOURS.violet}"/><stop offset=".5" stop-color="${COLOURS.deep}"/><stop offset=".52" stop-color="#0d0221"/><stop offset=".8" stop-color="#2a0b5c"/><stop offset="1" stop-color="#6a2ad0"/></linearGradient>
    <linearGradient id="${id('shine')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id('ring')}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${COLOURS.gold}"/><stop offset=".5" stop-color="${COLOURS.orange}"/><stop offset="1" stop-color="${COLOURS.rust}"/></linearGradient>
    <clipPath id="${id('clipA')}"><path d="${BLADE_A}"/></clipPath>
    <clipPath id="${id('clipB')}"><path d="${BLADE_B}"/></clipPath>
    <clipPath id="${id('front')}"><rect x="-20" y="128" width="300" height="140"/></clipPath>
    <filter id="${id('drop')}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity=".45"/></filter>
  </defs>
  <g class="hx-ring-back${ring === 'spin' ? ' hx-spin' : ''}"><g transform="${RING}">${ringEllipse()}</g></g>
  <g filter="url(#${id('drop')})">
    <path d="${BLADE_A}" fill="url(#${id('chrome')})" stroke="${COLOURS.black}" stroke-width="7" stroke-linejoin="miter" stroke-miterlimit="8"/>
    <path d="${BLADE_B}" fill="url(#${id('chrome')})" stroke="${COLOURS.black}" stroke-width="7" stroke-linejoin="miter" stroke-miterlimit="8"/>
    ${shine}
  </g>
  <g class="hx-ring-front${ring === 'spin' ? ' hx-spin' : ''}"><g transform="${RING}"><g clip-path="url(#${id('front')})">${ringEllipse()}</g></g></g>
  ${sparkle}`;
  }

  const svg = (inner, { size = 256, viewBox = '0 0 256 256', attrs = '' } = {}) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${size}" height="${size}" ${attrs}>${inner}</svg>`;

  // Rounded dark tile for the application icon.
  function tile({ prefix = 'hxt', size = 1024 } = {}) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}">
  <defs><linearGradient id="${prefix}-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c1260"/><stop offset="1" stop-color="#07010f"/></linearGradient>
  <radialGradient id="${prefix}-glow" cx=".5" cy=".38" r=".6"><stop offset="0" stop-color="#a063ff" stop-opacity=".5"/><stop offset="1" stop-color="#a063ff" stop-opacity="0"/></radialGradient></defs>
  <rect x="6" y="6" width="244" height="244" rx="54" fill="url(#${prefix}-bg)" stroke="#000" stroke-width="4"/>
  <rect x="6" y="6" width="244" height="244" rx="54" fill="url(#${prefix}-glow)"/>
  <rect x="12" y="12" width="232" height="232" rx="48" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="3"/>
  <g transform="translate(128 128) scale(.88) translate(-128 -128)">${mark({ prefix })}</g></svg>`;
  }

  // "Hyper" + the logo as the X + "plorer", as HTML that carries its own styling so it works in any page.
  function wordmark({ prefix = 'wm', size = 28, colour = 'currentColor' } = {}) {
    const glyph = svg(mark({ prefix, detail: false }), { size: Math.round(size * 1.5), attrs: `style="vertical-align:${-Math.round(size * 0.32)}px;margin:0 ${Math.round(size * 0.02)}px"` });
    return `<span style="font:italic 800 ${size}px/1 'Trebuchet MS','Arial Black',Verdana,sans-serif;letter-spacing:-.02em;color:${colour};white-space:nowrap">Hyper${glyph}plorer</span>`;
  }

  return { COLOURS, mark, svg, tile, wordmark };
});
