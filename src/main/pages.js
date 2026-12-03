// The built-in classic:// pages: home and "cannot display".
const { cssVars } = require('../shared/theme');
const { ENGINES } = require('../shared/address');
const Brand = require('../shared/brand');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function shell(title, theme, body) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action https:">
<title>${esc(title)}</title><style>
:root{${cssVars(theme)}}
body{margin:0;background:var(--window);color:var(--text);font:13px Tahoma,Geneva,system-ui,sans-serif}
header{padding:14px 24px;background:linear-gradient(90deg,var(--title1),var(--title2));color:var(--titleText)}
h1{margin:0;font-size:20px}main{padding:20px 24px;max-width:640px}
fieldset{border:1px solid var(--border);padding:12px}a{color:var(--wave)}
input{font:inherit;background:var(--window);color:var(--text);border:1px solid var(--border);padding:4px;width:70%}
button{font:inherit;background:var(--face);color:var(--text);border:2px outset var(--light);padding:3px 18px}
li{margin:3px 0}code{overflow-wrap:anywhere}
</style></head><body>${body}</body></html>`;
}

function home(theme, settings, { private: isPrivate = false } = {}) {
  const engine = ENGINES[settings.search] || ENGINES.duckduckgo;
  const action = engine.url.split('?')[0];
  const favs = settings.favorites.slice(0, 20)
    .filter((f) => /^https?:/i.test(f.url))
    .map((f) => `<li><a href="${esc(f.url)}">${esc(f.title || f.url)}</a></li>`).join('');
  return shell('Home', theme, `<header><h1>${isPrivate ? `${Brand.svg(Brand.mark({ prefix: 'p', detail: false }), { size: 28 })} InPrivate Browsing` : Brand.wordmark({ prefix: 'h', size: 30, colour: 'var(--titleText)' })}</h1></header><main>
${isPrivate ? '<fieldset><legend>InPrivate Browsing is turned on</legend><p>Pages you view in private tabs are not added to History. Cookies and temporary files are deleted when the last private tab closes. Downloads, Favorites and Links you add are kept.</p></fieldset><br>' : ''}<form action="${esc(action)}" method="get"><fieldset><legend>Search with ${esc(engine.name)}</legend>
<input name="q" autofocus aria-label="Search"> <button>Search</button></fieldset></form>
<h3>Favorites</h3>${favs ? `<ul>${favs}</ul>` : '<p>Press Ctrl+D on any page to add it here.</p>'}</main>`);
}

function error(theme, url, reason) {
  const retry = /^(https?|file):/i.test(url) ? `<p><a href="${esc(url)}">Try again</a></p>` : '';
  return shell('Cannot display the page', theme, `<header><h1>The page cannot be displayed</h1></header><main>
<p><code>${esc(url)}</code></p><p>Error: <b>${esc(reason)}</b></p>
<ul><li>Check the address for typing mistakes.</li><li>Check your network connection.</li></ul>${retry}</main>`);
}

function reader(theme, art) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'">
<title>${esc(art.title || 'Reader view')}</title><style>
:root{${cssVars(theme)}}
body{margin:0;background:var(--window);color:var(--text);font:18px/1.65 Georgia,'Times New Roman',serif}
main{max-width:42em;margin:0 auto;padding:24px 20px 80px}
h1{font:bold 28px/1.25 system-ui,sans-serif}.by{color:var(--shadow);font:13px system-ui,sans-serif}
img,video,svg{max-width:100%;height:auto}a{color:var(--wave)}pre{overflow:auto}blockquote{border-left:3px solid var(--border);margin-left:0;padding-left:1em}
</style></head><body><main><h1>${esc(art.title || '')}</h1><div class="by">${esc(art.byline || '')} <a href="${esc(art.url)}">Original page</a></div><hr>${art.content}</main></body></html>`;
}

module.exports = { home, error, reader };
