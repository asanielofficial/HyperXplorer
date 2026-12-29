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
header{padding:14px 24px;background:linear-gradient(90deg,var(--title1),var(--title2));color:var(--title-text)}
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
  return shell('Home', theme, `<header><h1>${isPrivate ? `${Brand.svg(Brand.mark({ prefix: 'p', detail: false }), { size: 28 })} InPrivate Browsing` : Brand.wordmark({ prefix: 'h', size: 30, colour: 'var(--title-text)' })}</h1></header><main>
${isPrivate ? '<fieldset><legend>InPrivate Browsing is turned on</legend><p>Pages you view in private tabs are not added to History. Cookies and temporary files are deleted when the last private tab closes. Downloads, Favorites and Links you add are kept.</p></fieldset><br>' : ''}<form action="${esc(action)}" method="get"><fieldset><legend>Search with ${esc(engine.name)}</legend>
<input name="q" autofocus aria-label="Search"> <button>Search</button></fieldset></form>
<h3>Favorites</h3>${favs ? `<ul>${favs}</ul>` : '<p>Press Ctrl+D on any page to add it here.</p>'}</main>`);
}

function error(theme, url, reason, insecure = '') {
  if (/^http:\/\//i.test(insecure)) {
    return shell('Secure connection not available', theme, `<header><h1>This site does not offer a secure connection</h1></header><main>
<p>HTTPS-only mode tried <code>${esc(url)}</code> and could not connect (${esc(reason)}).</p>
<p>If you continue, anything you send or receive can be read by others on the network. Do not enter passwords or personal details.</p>
<p><a href="${esc(insecure)}">Continue to the unencrypted page</a> (allowed for this site for two minutes)</p></main>`);
  }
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

const ICON = {
  folder: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 3h5l1.500 1.500H15V13H1z" fill="#e8b830" stroke="#8a6a00"/></svg>',
  file: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 1h7l3 3v11H3z" fill="#fff" stroke="#667"/><path d="M10 1v3h3" fill="none" stroke="#667"/></svg>',
};
const size = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' bytes');

// A folder shown like Explorer's details view. entries: [{ name, url, folder, size, modified }]
function folder(theme, { path: dirPath, parent, entries, sort = 'name', dir = 'asc', truncated = false }) {
  const key = { name: (e) => e.name.toLowerCase(), size: (e) => e.size || 0, modified: (e) => e.modified || 0, type: (e) => (e.folder ? '' : (e.name.split('.').pop() || '').toLowerCase()) }[sort] || ((e) => e.name.toLowerCase());
  const sorted = [...entries].sort((a, b) => (a.folder === b.folder ? 0 : a.folder ? -1 : 1) || (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * (dir === 'desc' ? -1 : 1));
  const head = (id, label) => `<th><a href="?sort=${id}&dir=${sort === id && dir === 'asc' ? 'desc' : 'asc'}">${label}${sort === id ? (dir === 'asc' ? ' &#9650;' : ' &#9660;') : ''}</a></th>`;
  const rows = sorted.map((e) => `<tr><td><a href="${esc(e.url)}">${e.folder ? ICON.folder : ICON.file} ${esc(e.name)}</a></td><td class="r">${e.folder ? '' : size(e.size || 0)}</td><td>${e.folder ? 'Folder' : esc((e.name.includes('.') ? e.name.split('.').pop().toUpperCase() + ' file' : 'File'))}</td><td>${e.modified ? new Date(e.modified).toLocaleString() : ''}</td></tr>`).join('');
  return shell(`Folder: ${dirPath}`, theme, `<header><h1>${ICON.folder} ${esc(dirPath)}</h1></header><style>main{max-width:none}table{border-collapse:collapse;width:100%}th{text-align:left;background:var(--face);border:1px solid var(--border);padding:2px 8px}td{padding:2px 8px;border-bottom:1px solid var(--face);white-space:nowrap}td.r{text-align:right}tr:hover td{background:var(--selection,#cde);}td a{text-decoration:none;color:var(--text)}th a{color:var(--text);text-decoration:none}</style><main>
${parent ? `<p><a href="${esc(parent)}">&#8593; Up one level</a></p>` : ''}<table><tr>${head('name', 'Name')}${head('size', 'Size')}${head('type', 'Type')}${head('modified', 'Modified')}</tr>${rows || '<tr><td colspan="4">This folder is empty.</td></tr>'}</table>${truncated ? '<p>Only the first entries are shown.</p>' : ''}</main>`);
}

module.exports = { home, error, reader, folder };
