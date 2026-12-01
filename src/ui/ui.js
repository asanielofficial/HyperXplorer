/* global browser, ClassicTheme, ICONS */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let settings, themeData, engines, versions;
let state = { tabs: [], activeId: null };
let explorerMode = '';
let hoverURL = '';
let message = '';
let messageTimer;
let addressDirty = false;
let shownURL = null;

const current = () => state.tabs.find((t) => t.id === state.activeId);
const act = (name, arg) => browser.act(name, arg);

// ---- theme ------------------------------------------------------------------

function applyTheme(choice, target = document.documentElement) {
  const r = ClassicTheme.resolve(themeData, choice);
  target.dataset.style = r.style;
  target.dataset.mode = r.dark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(r.vars)) target.style.setProperty('--' + k, v);
}

// ---- overlay: menus and dialogs -----------------------------------------------

const overlay = $('overlay');
let overlayToken = 0;
let overlayKind = '';

async function openOverlay(kind) {
  const token = ++overlayToken;
  if (!overlayKind) {
    overlayKind = kind;
    const data = await browser.snapshot();
    if (token !== overlayToken) return false;
    const shot = $('shot');
    if (data) {
      shot.src = data;
      await shot.decode().catch(() => {});
      shot.hidden = false;
    }
    await browser.freeze(true);
    if (token !== overlayToken) return false;
    await browser.act('focusUI');
  }
  overlayKind = kind;
  overlay.replaceChildren();
  overlay.classList.add('open');
  return true;
}

async function closeOverlay() {
  if (!overlayKind) return;
  overlayToken++;
  overlayKind = '';
  overlay.replaceChildren();
  overlay.classList.remove('open');
  document.querySelectorAll('.menutitle.on').forEach((b) => b.classList.remove('on'));
  await browser.freeze(false);
  $('shot').hidden = true;
}

// items: { label, key, run, checked, disabled } or '-'
async function showMenu(x, y, items, title) {
  if (!(await openOverlay('menu'))) return;
  const menu = el('div', { className: 'menu', role: 'menu' });
  for (const item of items) {
    if (item === '-') { menu.append(el('hr')); continue; }
    const button = el('button', { role: 'menuitem', disabled: !!item.disabled },
      el('span', { textContent: item.checked ? '✓' : '' }),
      el('span', { className: 'label', textContent: item.label }),
      el('span', { textContent: item.key || '' }));
    button.onclick = async () => { await closeOverlay(); item.run(); };
    menu.append(button);
  }
  overlay.append(menu);
  menu.style.left = Math.max(0, Math.min(x, innerWidth - menu.offsetWidth - 2)) + 'px';
  menu.style.top = Math.max(0, Math.min(y, innerHeight - menu.offsetHeight - 2)) + 'px';
  document.querySelectorAll('.menutitle').forEach((b) => b.classList.toggle('on', b.textContent === title));
}

overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && overlayKind === 'menu') closeOverlay(); });

function dialog(title, body, buttons) {
  const close = el('button', { className: 'tb', ariaLabel: 'Close' }, el('i'));
  close.id = 'close';
  close.onclick = closeOverlay;
  const row = el('div', { className: 'buttons' });
  for (const [label, run] of buttons) row.append(el('button', { className: 'push', textContent: label, onclick: run }));
  const box = el('div', { className: 'dialog', role: 'dialog' },
    el('div', { className: 'caption' }, el('span', { textContent: title }), close), el('div', { className: 'body' }, body), row);
  overlay.replaceChildren(box);
  row.firstChild?.focus();
}

// ---- favorites, history -------------------------------------------------------

function addFavorite() {
  const t = current();
  if (!t?.url) return setStatus('There is no page to add to Favorites.');
  if (settings.favorites.some((f) => f.url === t.url)) return setStatus('That page is already in Favorites.');
  browser.save({ favorites: [...settings.favorites, { url: t.url, title: t.title }] });
  setStatus('Added to Favorites.');
}

async function renderExplorer() {
  $('explorer').hidden = !explorerMode;
  for (const mode of ['favorites', 'history']) $('tool-' + mode).classList.toggle('on', explorerMode === mode);
  if (!explorerMode) return;
  const favorites = explorerMode === 'favorites';
  const items = favorites ? settings.favorites : await browser.history();
  $('explorertitle').textContent = favorites ? 'Favorites' : 'History';
  const button = $('explorerbutton');
  button.textContent = favorites ? 'Add...' : 'Clear...';
  button.onclick = favorites ? addFavorite : () => act('clearData');
  const list = $('explorerlist');
  list.replaceChildren(...items.map((item) => {
    const link = el('button', { className: 'link', textContent: item.title || item.url, title: item.url });
    link.onclick = () => act('navigate', item.url);
    const li = el('li', {}, link);
    if (favorites) {
      const remove = el('button', { className: 'remove', textContent: '×', title: 'Remove' });
      remove.onclick = () => browser.save({ favorites: settings.favorites.filter((f) => f.url !== item.url) });
      li.append(remove);
    }
    return li;
  }));
  if (!items.length) list.append(el('li', { className: 'empty', textContent: favorites ? 'No favorites yet.' : 'No history yet.' }));
}

function toggleExplorer(mode) {
  explorerMode = explorerMode === mode ? '' : mode;
  renderExplorer();
}

// ---- preferences ----------------------------------------------------------------

async function preferences(page = 'themes') {
  if (!(await openOverlay('dialog'))) return;
  const draft = { theme: settings.theme, darkMode: settings.darkMode, colour: settings.colour, home: settings.home, search: settings.search };

  const draw = () => {
    const tabs = el('div', { className: 'tabs' });
    for (const [id, name] of [['general', 'General'], ['themes', 'Themes']]) {
      const tab = el('button', { className: 'tab' + (page === id ? ' on' : ''), textContent: name });
      tab.onclick = () => { page = id; draw(); };
      tabs.append(tab);
    }
    const body = el('div', {}, tabs);

    const radios = (label, name, options, value, set) => {
      const box = el('div', { className: 'choices' });
      for (const [v, text] of options) {
        const input = el('input', { type: 'radio', name, checked: v === value });
        input.onchange = () => { set(v); draw(); };
        box.append(el('label', {}, input, text));
      }
      return el('div', { className: 'setting' }, el('b', { textContent: label }), box);
    };

    if (page === 'general') {
      const home = el('input', { value: draft.home === 'classic://home/' ? 'about:home' : draft.home, spellcheck: false });
      home.oninput = () => { draft.home = home.value; };
      const search = el('select');
      for (const [id, e] of Object.entries(engines)) search.append(el('option', { value: id, textContent: e.name, selected: id === draft.search }));
      search.onchange = () => { draft.search = search.value; };
      body.append(
        el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Home page' }), el('div', { className: 'field' }, home)),
        el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Search with' }), search));
    } else {
      body.append(radios('Mode', 'mode', [[false, 'Light'], [true, 'Dark']], draft.darkMode, (v) => { draft.darkMode = v; }));
      body.append(radios('Theme', 'theme', themeData.themes.map((t) => [t.id, t.name]), draft.theme, (v) => { draft.theme = v; }));
      body.append(radios('Color', 'colour', [['default', 'Default'], ...themeData.colours.map((c) => [c.id, c.name])], draft.colour, (v) => { draft.colour = v; }));
      const preview = el('div', { className: 'preview' },
        el('div', { className: 'caption' }, el('span', { textContent: 'Preview' })),
        el('ul', { className: 'field' }, el('li', { textContent: 'My Documents' }), el('li', { className: 'on', textContent: 'My Pictures' }), el('li', { textContent: 'My Music' })),
        el('button', { className: 'push', textContent: 'Button' }));
      applyTheme(draft, preview);
      body.append(preview);
    }
    const apply = () => browser.save(draft);
    dialog('Internet Options', body, [['OK', async () => { await apply(); closeOverlay(); }], ['Cancel', closeOverlay], ['Apply', apply]]);
  };
  draw();
}

async function about() {
  if (!(await openOverlay('dialog'))) return;
  dialog('About HyperXplorer', el('div', {},
    el('p', { textContent: `HyperXplorer ${versions.app}` }),
    el('p', { textContent: `Web engine: Chromium ${versions.chromium}` }),
    el('p', { textContent: 'Themed with Classic Look. GPL-3.0.' })), [['OK', closeOverlay]]);
}

// ---- commands and menus ----------------------------------------------------------

const commands = {
  back: () => act('back'), forward: () => act('forward'), reload: () => act('reload'), hardReload: () => act('hardReload'),
  stop: () => act('stop'), home: () => act('home'), newTab: () => act('newTab'), closeTab: () => act('closeTab'),
  openFile: () => act('openFile'), savePage: () => act('savePage'), print: () => act('print'), viewSource: () => act('viewSource'),
  devTools: () => act('devTools'), clearData: () => act('clearData'), fullscreen: () => act('fullscreen'),
  zoomIn: () => act('zoom', 1), zoomOut: () => act('zoom', -1), zoomReset: () => act('zoom', 0),
  nextTab: () => stepTab(1), prevTab: () => stepTab(-1),
  focusAddress: async () => { await closeOverlay(); await act('focusUI'); $('address').focus(); $('address').select(); },
  addFavorite, preferences: () => preferences(), showFavorites: () => toggleExplorer('favorites'), showHistory: () => toggleExplorer('history'),
  findBar: async () => { await closeOverlay(); $('findbar').hidden = false; await act('focusUI'); $('findtext').focus(); $('findtext').select(); },
};

function stepTab(step) {
  const i = state.tabs.findIndex((t) => t.id === state.activeId);
  if (i >= 0) act('selectTab', state.tabs[(i + step + state.tabs.length) % state.tabs.length].id);
}

const item = (label, command, key, extra = {}) => ({ label, key, run: commands[command], ...extra });
const save = (patch) => () => browser.save(patch);

const menus = {
  File: () => [item('New Tab', 'newTab', 'Ctrl+T'), item('Close Tab', 'closeTab', 'Ctrl+W'), '-',
    item('Open...', 'openFile', 'Ctrl+O'), item('Save As...', 'savePage', 'Ctrl+S'), item('Print...', 'print', 'Ctrl+P'), '-',
    { label: 'Exit', run: () => act('close') }],
  Edit: () => [...[['Undo', 'undo', 'Ctrl+Z'], ['Cut', 'cut', 'Ctrl+X'], ['Copy', 'copy', 'Ctrl+C'], ['Paste', 'paste', 'Ctrl+V'], ['Select All', 'selectAll', 'Ctrl+A']]
    .map(([label, what, key]) => ({ label, key, run: () => act('edit', what) })), '-', item('Find on This Page...', 'findBar', 'Ctrl+F')],
  View: () => [item('Stop', 'stop'), item('Refresh', 'reload', 'F5'), '-',
    item('Zoom In', 'zoomIn', 'Ctrl++'), item('Zoom Out', 'zoomOut', 'Ctrl+-'), item('Actual Size', 'zoomReset', 'Ctrl+0'), '-',
    item('Source', 'viewSource', 'Ctrl+U'), item('Developer Tools', 'devTools', 'F12'), item('Full Screen', 'fullscreen', 'F11')],
  Favorites: () => [item('Add to Favorites', 'addFavorite', 'Ctrl+D'), item('Show Favorites Bar', 'showFavorites', 'Ctrl+I'), '-',
    ...settings.favorites.slice(0, 25).map((f) => ({ label: f.title, run: () => act('navigate', f.url) }))],
  Tools: () => [item('Delete Browsing History...', 'clearData', 'Ctrl+Shift+Del'), '-',
    { label: 'Dark Mode', checked: settings.darkMode, run: save({ darkMode: !settings.darkMode }) },
    { label: 'Theme  ▸', run: () => choiceMenu('theme', themeData.themes) },
    { label: 'Color  ▸', run: () => choiceMenu('colour', [{ id: 'default', name: 'Default' }, ...themeData.colours]) },
    { label: 'Open Settings Folder', run: () => act('openProfile') }, '-',
    item('Internet Options...', 'preferences', 'Ctrl+,')],
  Help: () => [{ label: 'About HyperXplorer', run: about }],
};

function openMenu(name) {
  const b = [...document.querySelectorAll('.menutitle')].find((x) => x.textContent === name).getBoundingClientRect();
  showMenu(b.left, b.bottom, menus[name](), name);
}

function choiceMenu(key, list) {
  const b = [...document.querySelectorAll('.menutitle')].find((x) => x.textContent === 'Tools').getBoundingClientRect();
  showMenu(b.left, b.bottom, list.map((c) => ({ label: c.name, checked: settings[key] === c.id, run: save({ [key]: c.id }) })), 'Tools');
}

function contextMenu(p) {
  const items = [];
  if (p.link) items.push({ label: 'Open Link in New Tab', run: () => act('newTab', p.link) }, { label: 'Copy Link Address', run: () => act('copyText', p.link) }, '-');
  if (p.image) items.push({ label: 'Open Image in New Tab', run: () => act('newTab', p.image) }, { label: 'Copy Image Address', run: () => act('copyText', p.image) }, '-');
  if (p.editable) items.push(...['Cut', 'Copy', 'Paste'].map((l) => ({ label: l, run: () => act('edit', l.toLowerCase()) })), '-');
  else if (p.selection) items.push({ label: 'Copy', run: () => act('edit', 'copy') }, '-');
  const t = current();
  items.push(item('Back', 'back', '', { disabled: !t?.canGoBack }), item('Forward', 'forward', '', { disabled: !t?.canGoForward }), item('Refresh', 'reload'), '-',
    item('Add to Favorites', 'addFavorite'), item('View Source', 'viewSource'));
  showMenu(p.x, p.y, items);
}

// ---- drawing the window ------------------------------------------------------------

function buildChrome() {
  for (const name of Object.keys(menus)) {
    const b = el('button', { className: 'menutitle', textContent: name, type: 'button' });
    b.onclick = () => openMenu(name);
    b.onmouseenter = () => { if (overlayKind === 'menu') openMenu(name); };
    $('menubar').append(b);
  }
  const tools = [['back', 'Back', 'back', true], ['forward', '', 'forward'], ['stop', '', 'stop'], ['reload', '', 'reload'], ['home', '', 'home'], null,
    ['search', 'Search', 'search', true], ['favorites', 'Favorites', 'showFavorites', true], ['history', 'History', 'showHistory', true], null, ['print', '', 'print']];
  const names = { forward: 'Forward', stop: 'Stop', reload: 'Refresh', home: 'Home', print: 'Print' };
  for (const spec of tools) {
    if (!spec) { $('toolbar').append(el('div', { className: 'separator' })); continue; }
    const [id, label, command, showLabel] = spec;
    const b = el('button', { className: 'tool', id: 'tool-' + id, title: label || names[id], type: 'button' }, el('img', { src: ICONS[id], alt: label || names[id] }));
    if (showLabel) b.append(el('span', { textContent: label }));
    b.onclick = command === 'search'
      ? () => act('navigate', engines[settings.search].url.split('/').slice(0, 3).join('/'))
      : commands[command];
    $('toolbar').append(b);
  }
  $('titleicon').src = ICONS.app;
}

function setStatus(text) {
  message = text;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { message = ''; drawStatus(); }, 5000);
  drawStatus();
}

function drawStatus() {
  const t = current();
  let text = hoverURL || message;
  if (!text) text = t?.loading ? `Opening ${t.url || 'page'}...` : 'Done';
  $('status').textContent = text;
}

function render() {
  const t = current();
  const strip = $('tabs');
  strip.replaceChildren(...state.tabs.map((tab) => {
    const close = el('button', { className: 'tool', textContent: '×', title: 'Close Tab (Ctrl+W)' });
    close.onclick = (e) => { e.stopPropagation(); act('closeTab', tab.id); };
    const node = el('div', { className: 'tab' + (tab.id === state.activeId ? ' on' : ''), role: 'tab', tabIndex: 0, title: tab.title },
      el('img', { src: tab.icon || ICONS.page, alt: '' }), el('span', { textContent: tab.title }), close);
    node.onclick = () => act('selectTab', tab.id);
    node.onkeydown = (e) => { if (e.key === 'Enter') act('selectTab', tab.id); };
    node.onauxclick = (e) => { if (e.button === 1) act('closeTab', tab.id); };
    return node;
  }));
  if (!t) return;
  $('title').textContent = `${t.title} - HyperXplorer`;
  $('tool-back').disabled = !t.canGoBack;
  $('tool-forward').disabled = !t.canGoForward;
  $('tool-stop').disabled = !t.loading;
  // Keep what the user is typing, unless the tab or its address changed.
  const key = `${t.id} ${t.url}`;
  if (key !== shownURL) { shownURL = key; addressDirty = false; }
  if (!addressDirty && $('address').value !== t.url) $('address').value = t.url;
  $('addressicon').src = t.icon || ICONS.page;
  document.body.classList.toggle('busy', t.loading);
  $('zoom').textContent = t.zoom + '%';
  const secure = t.url.startsWith('https:');
  const zone = $('zone');
  zone.replaceChildren(el('img', { src: secure ? ICONS.lock : ICONS.app, alt: '' }),
    secure ? 'Secure Internet' : t.url.startsWith('http:') ? 'Not secure' : t.url.startsWith('file:') ? 'My Computer' : 'Internet');
  drawStatus();
}

function reportArea() {
  const r = $('page').getBoundingClientRect();
  browser.area({ x: r.x, y: r.y, width: r.width, height: r.height });
}

function find(next, forward = true) {
  act('find', { text: $('findtext').value, next, forward });
  if (!$('findtext').value) $('findcount').textContent = '';
}

function closeFind() {
  $('findbar').hidden = true;
  $('findcount').textContent = '';
  act('find', { text: '' });
  act('focusPage');
}

async function start() {
  const init = await browser.init();
  ({ settings, themeData, engines, versions } = init);
  applyTheme(settings);
  buildChrome();
  document.body.classList.toggle('maximized', init.maximized);
  new ResizeObserver(reportArea).observe($('page'));
  addEventListener('resize', () => { reportArea(); if (overlayKind === 'menu') closeOverlay(); });

  $('min').onclick = () => act('minimize');
  $('max').onclick = () => act('maximize');
  $('titlebar').querySelector('#close').onclick = () => act('close');
  $('addressrow').onsubmit = (e) => { e.preventDefault(); addressDirty = false; act('navigate', $('address').value); };
  $('address').oninput = () => { addressDirty = true; };
  $('address').onfocus = () => setTimeout(() => $('address').select(), 0);
  $('address').onkeydown = (e) => {
    if (e.key === 'Escape') { addressDirty = false; $('address').value = current()?.url || ''; act('focusPage'); }
  };
  $('newtab').onclick = commands.newTab;
  $('explorerclose').onclick = () => toggleExplorer(explorerMode);
  $('findtext').oninput = () => find(false);
  $('findtext').onkeydown = (e) => { if (e.key === 'Enter') find(true, !e.shiftKey); if (e.key === 'Escape') closeFind(); };
  $('findnext').onclick = () => find(true);
  $('findprev').onclick = () => find(true, false);
  $('findclose').onclick = closeFind;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlayKind) return closeOverlay();
    if (overlayKind === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const all = [...overlay.querySelectorAll('.menu button:not(:disabled)')];
      const i = all.indexOf(document.activeElement);
      all[e.key === 'ArrowDown' ? (i + 1) % all.length : (i <= 0 ? all.length : i) - 1]?.focus();
      e.preventDefault();
    }
  });

  browser.on('tabs', (s) => { state = s; render(); if (explorerMode === 'history' && !current()?.loading) renderExplorer(); });
  browser.on('settings', (s) => { settings = s; applyTheme(settings); renderExplorer(); });
  browser.on('status', setStatus);
  browser.on('hover', (url) => { hoverURL = url; drawStatus(); });
  browser.on('found', (r) => { $('findcount').textContent = r.total ? `${r.current} of ${r.total}` : 'No matches'; });
  browser.on('command', (name) => { if (overlayKind !== 'dialog') commands[name]?.(); });
  browser.on('context-menu', contextMenu);
  browser.on('page-focus', () => { if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); });
  browser.on('maximized', (on) => document.body.classList.toggle('maximized', on));
  browser.on('window-focus', (on) => document.body.classList.toggle('inactive', !on));

  render();
  reportArea();
  // The first update may have been sent before we were listening.
  act('refreshUI');
  if (init.themeError) setStatus(init.themeError);
}

start();
