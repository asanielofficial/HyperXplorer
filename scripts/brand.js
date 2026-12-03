// Draws every logo file from src/shared/brand.js. Developer tool: needs Playwright and its Chromium (npm i --no-save playwright).
const fs = require('node:fs');
const path = require('node:path');
const Brand = require('../src/shared/brand');

const root = path.join(__dirname, '..');
const out = (...p) => path.join(root, ...p);
const C = Brand.COLOURS;

const logoSVG = Brand.svg(Brand.mark({ prefix: 'logo' }), { size: 512 });
const iconSVG = Brand.tile({ prefix: 'icon', size: 512 });
const spinSVG = Brand.svg(`<style>.hx-spin{transform-box:view-box;transform-origin:50% 50%;animation:s 1.2s linear infinite}@keyframes s{to{transform:rotate(360deg)}}</style>${Brand.mark({ prefix: 'spin', ring: 'spin', detail: false })}`, { size: 128 });
fs.writeFileSync(out('brand/logo.svg'), logoSVG);
fs.writeFileSync(out('brand/icon.svg'), iconSVG);
fs.writeFileSync(out('brand/throbber.svg'), spinSVG);

const page = (body, css = '') => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:16px 'Segoe UI',Tahoma,'DejaVu Sans',sans-serif;color:#eee}${css}</style>${body}`;

const banner = page(`<div class="b"><div class="logo">${Brand.svg(Brand.mark({ prefix: 'bn' }), { size: 260 })}</div>
<div><div class="name">${Brand.wordmark({ prefix: 'bw', size: 96, colour: '#fff' })}</div>
<div class="tag">A classic-look web browser on modern Chromium</div></div></div>`,
`.b{width:1280px;height:360px;display:flex;align-items:center;gap:48px;padding:0 90px;background:radial-gradient(circle at 20% 40%,#4a1f9a 0,#1a0838 45%,#07010f 100%);border-bottom:6px solid ${C.gold}}
.name{text-shadow:0 4px 0 #000,0 0 30px #9b4dff}.tag{margin-top:20px;font-size:26px;color:#d9c2ff;letter-spacing:.04em}.logo{filter:drop-shadow(0 0 24px #9b4dff88)}`);

const swatch = (name, hex, dark = true) => `<div class="sw" style="background:${hex};color:${dark ? '#fff' : '#000'}"><b>${name}</b><br>${hex}</div>`;
const sheet = page(`<div class="s"><h1>HyperXplorer brand sheet</h1>
<div class="row"><div class="card"><h2>Mark</h2>${Brand.svg(Brand.mark({ prefix: 's1' }), { size: 300 })}</div>
<div class="card"><h2>App icon</h2>${Brand.tile({ prefix: 's2', size: 300 })}</div>
<div class="card"><h2>Sizes</h2><div class="sizes">${[96, 48, 32, 24, 16].map((n, i) => Brand.svg(Brand.mark({ prefix: 's3' + i, detail: n > 40 }), { size: n })).join('')}</div>
<p>Under 40 px the sparkle and highlights are dropped (detail off).</p><h2>Spinner</h2><div class="spin">${Brand.svg(Brand.mark({ prefix: 's4', ring: 'spin', detail: false }), { size: 64 })}</div><p>The ring turns while a page loads; at rest it is the plain mark.</p></div></div>
<div class="card wide"><h2>Wordmark</h2><div style="padding:16px 0">${Brand.wordmark({ prefix: 's5', size: 72, colour: '#fff' })}</div><p>"Hyper" + the mark as the X + "plorer". Bold italic, tight spacing. Keep the mark at 1.5x the cap height, sitting on the baseline.</p></div>
<div class="row"><div class="card wide"><h2>Colour</h2><div class="sws">${swatch('Obsidian', C.black)}${swatch('Deep violet', C.deep)}${swatch('Violet', C.violet)}${swatch('Lilac', C.sky, false)}${swatch('Gold', C.gold, false)}${swatch('Orange', C.orange, false)}${swatch('Rust', C.rust)}</div>
<p>Blades: obsidian to violet chrome with a white edge line. Ring: gold to orange to rust, the one warm accent.</p></div></div>
<div class="card wide"><h2>Use</h2><p>Leave clear space of one quarter of the mark's width around it. Do not recolour the blades, stretch the mark, or put the ring behind the X (the front half must pass over it). On light backgrounds use the app icon tile.</p></div></div>`,
`.s{width:1500px;padding:40px;background:#120628}h1{margin:0 0 24px;font-size:34px}h2{margin:0 0 12px;font-size:16px;color:#c9a8ff;text-transform:uppercase;letter-spacing:.1em}.row{display:flex;gap:24px;margin-bottom:24px}.card{background:#1d0b3d;border:1px solid #3d1f7a;padding:24px;border-radius:10px}.card.wide{flex:1;margin-bottom:24px}.sizes{display:flex;gap:18px;align-items:flex-end}.sws{display:flex}.sw{flex:1;padding:36px 12px 12px;font-size:14px}p{color:#cbb8ee;margin:12px 0 0}`);

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const shot = async (html, file, w, h, opts = {}) => {
    const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: opts.scale || 1 });
    await p.setContent(html);
    await p.screenshot({ path: file, omitBackground: !!opts.transparent, ...(opts.clip ? { clip: opts.clip } : { fullPage: true }) });
    await p.close();
  };
  await shot(`<body style="margin:0;background:transparent">${Brand.tile({ prefix: 'a', size: 1024 })}</body>`, out('build/icon.png'), 1024, 1024, { transparent: true });
  await shot(`<body style="margin:0;background:transparent">${Brand.tile({ prefix: 'a', size: 256 })}</body>`, out('src/assets/icon.png'), 256, 256, { transparent: true });
  await shot(`<body style="margin:0;background:transparent">${Brand.svg(Brand.mark({ prefix: 'a' }), { size: 1024 })}</body>`, out('brand/logo.png'), 1024, 1024, { transparent: true });
  await shot(banner, out('brand/banner.png'), 1280, 360);
  await shot(sheet, out('brand/brand-sheet.png'), 1580, 1000);
  await browser.close();
})();
