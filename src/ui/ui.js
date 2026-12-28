/* global browser, Scale, sitePermissions, siteInfo, cookieManager, drawKeyButton, passwordManager, fillLogin, keyMenu, ClassicTheme, ICONS, Layout, Toolbars */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let settings, themeData, engines, versions, privateWindow = false;
let state = { tabs: [], activeId: null };
let explorerMode = '';
let hoverURL = '';
let message = '';
let messageTimer;
let addressDirty = false;
let shownURL = null;

const current = () => state.tabs.find((t) => t.id === state.activeId);
const act = (name, ...args) => browser.act(name, ...args);

// ---- theme ------------------------------------------------------------------

// Text, icon and title bar sizes become CSS variables. The interface scale itself is Chromium's zoom, set by the main process.
function applyScale(scale) {
  for (const [k, v] of Object.entries(Scale.vars(scale))) document.documentElement.style.setProperty('--' + k, String(v));
}
const interfaceZoom = () => (settings?.scale?.ui || 100) / 100;

function applyTheme(choice, target = document.documentElement) {
  const r = ClassicTheme.resolve(themeData, choice);
  target.dataset.style = r.style;
  target.dataset.mode = r.dark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(r.vars)) target.style.setProperty('--' + k, v);
}

// ---- overlay: menus and dialogs -----------------------------------------------

const overlay = $('overlay');
$('keybtn').onclick = () => keyMenu();
$('zone').onclick = () => siteInfo();
$('zone').style.cursor = 'pointer';
let overlayToken = 0;
let overlayKind = '';

async function openOverlay(kind) {
  const token = ++overlayToken;
  if (!overlayKind) {
    overlayKind = kind;
    const data = await browser.snapshot();
    if (token !== overlayToken) return false;
    const shot = $('shot');
    if (Array.isArray(data)) {
      // Split view: one picture per side, placed where each page was.
      const box = $('shots');
      box.replaceChildren(...data.map((p) => { const i = el('img', { alt: '', src: p.data }); const k = interfaceZoom(); Object.assign(i.style, { left: p.x / k + 'px', top: p.y / k + 'px', width: p.width / k + 'px', height: p.height / k + 'px' }); return i; }));
      await Promise.all([...box.children].map((i) => i.decode().catch(() => {})));
      box.hidden = false;
    } else if (data) {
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
  document.body.classList.add('overlay-open');
  return true;
}

let keysCaptured = false; // the main process is not running shortcuts while a new one is being typed
async function closeOverlay() {
  if (!overlayKind) return;
  if (keysCaptured) { keysCaptured = false; act('captureKeys', false); }
  overlayToken++;
  overlayKind = '';
  overlay.replaceChildren();
  overlay.classList.remove('open');
  document.body.classList.remove('overlay-open');
  document.querySelectorAll('.menutitle.on').forEach((b) => b.classList.remove('on'));
  await browser.freeze(false);
  $('shot').hidden = true;
  $('shots').hidden = true;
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

const PANELS = [['favorites', 'Favorites'], ['history', 'History'], ['downloads', 'Downloads'], ['notes', 'Notes']];
let explorerTimer = 0, notesSave = 0;

async function renderExplorer() {
  $('explorer').hidden = !explorerMode;
  Toolbars.state();
  clearInterval(explorerTimer);
  if (!explorerMode) return;
  const mode = explorerMode;
  $('explorertitle').textContent = PANELS.find(([id]) => id === mode)[1];
  $('explorertabs').replaceChildren(...PANELS.map(([id, name]) => {
    const b = el('button', { className: 'push' + (id === mode ? ' on' : ''), type: 'button', textContent: name, role: 'tab', ariaSelected: String(id === mode) });
    b.dataset.panel = id;
    b.onclick = () => { explorerMode = id; renderExplorer(); };
    return b;
  }));
  const button = $('explorerbutton'), list = $('explorerlist'), notes = $('explorernotes');
  list.hidden = mode === 'notes';
  notes.hidden = mode !== 'notes';
  button.hidden = mode === 'notes';
  if (mode === 'notes') {
    if (document.activeElement !== notes) notes.value = await act('notesGet');
    notes.oninput = () => { clearTimeout(notesSave); notesSave = setTimeout(() => act('notesSet', notes.value), 400); };
    return;
  }
  if (mode === 'downloads') {
    button.textContent = 'Clear List';
    button.onclick = async () => { await act('downloadClear'); renderExplorer(); };
    const draw = async () => {
      if (explorerMode !== 'downloads') return;
      const items = await act('downloadList');
      list.replaceChildren(...(items.length ? items.map((d) => {
        const busy = d.state === 'progressing' || d.state === 'paused';
        const text = d.state === 'completed' ? (d.exists ? size(d.received) : 'File moved or deleted') : busy
          ? `${size(d.received)}${d.total ? ' of ' + size(d.total) : ''}${d.state === 'paused' ? ' (paused)' : ''}` : d.state === 'cancelled' ? 'Cancelled' : 'Failed';
        const link = el('button', { className: 'link', title: d.url }, el('span', { textContent: d.name }), el('small', { textContent: text }));
        link.onclick = () => (d.state === 'completed' && d.exists ? act('downloadOpen', d.id) : d.path ? act('downloadShow', d.id) : null);
        const li = el('li', { className: 'dl' }, link);
        if (busy) li.append(el('button', { className: 'remove', textContent: '×', title: 'Cancel', onclick: () => act('downloadCancel', d.id) }));
        else if (d.path) li.append(el('button', { className: 'remove', textContent: '…', title: 'Show in folder', onclick: () => act('downloadShow', d.id) }));
        return li;
      }) : [el('li', { className: 'empty', textContent: 'Nothing has been downloaded.' })]));
    };
    await draw();
    explorerTimer = setInterval(draw, 900);
    return;
  }
  const favorites = mode === 'favorites';
  const items = favorites ? settings.favorites : await browser.history();
  button.textContent = favorites ? 'Add...' : 'Clear...';
  button.onclick = favorites ? addFavorite : () => act('clearData');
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

function updateText() {
  const u = settings.update || {};
  return { idle: 'Updates: not checked yet.', checking: 'Updates: checking...', current: 'HyperXplorer is up to date.',
    downloading: `Downloading version ${u.version} (${u.percent || 0}%)...`, ready: `Version ${u.version} is ready. Restart to install it.`,
    error: `Could not check for updates: ${u.error || ''}`, unsupported: 'This build does not update itself.' }[u.state] || '';
}

// ---- downloads and importing ---------------------------------------------------------

const size = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

async function downloadsWindow() {
  if (!(await openOverlay('dialog'))) return;
  const box = el('div', { className: 'extlist', id: 'downloadlist' });
  const draw = async () => {
    const list = await act('downloadList');
    box.replaceChildren(...(list.length ? list.map((d) => {
      const state = d.state === 'completed' ? (d.exists ? size(d.received) : 'File moved or deleted') : d.state === 'progressing'
        ? `${size(d.received)}${d.total ? ' of ' + size(d.total) : ''}` : d.state === 'paused' ? 'Paused' : d.state === 'cancelled' ? 'Cancelled' : 'Failed';
      const row = el('div', { className: 'row', title: d.url }, el('span', { textContent: `${d.name} - ${state}` }));
      if (d.state === 'completed' && d.exists) row.append(el('button', { className: 'push', textContent: 'Open', onclick: () => act('downloadOpen', d.id) }));
      if (d.path) row.append(el('button', { className: 'push', textContent: 'Show', onclick: () => act('downloadShow', d.id) }));
      if (d.state === 'progressing' || d.state === 'paused') row.append(el('button', { className: 'push', textContent: 'Cancel', onclick: () => act('downloadCancel', d.id) }));
      return row;
    }) : [el('div', { className: 'empty', textContent: 'Nothing has been downloaded.' })]));
  };
  const timer = setInterval(draw, 800);
  await draw();
  const done = () => { clearInterval(timer); closeOverlay(); };
  dialog('Downloads', el('div', {}, box, el('p', { className: 'note', textContent: 'Saved to ' + settings.downloads.effective })),
    [['Clear List', async () => { await act('downloadClear'); draw(); }], ['Close', done]]);
}

async function tabSearch() {
  if (!(await openOverlay('dialog'))) return;
  const input = el('input', { placeholder: 'Search open tabs', spellcheck: false, id: 'tabsearch' });
  const box = el('div', { className: 'extlist', id: 'tabresults' });
  let shown = [];
  const go = async (tab) => { await closeOverlay(); act('selectTab', tab.id); };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = state.tabs.filter((x) => !q || `${x.title} ${x.url}`.toLowerCase().includes(q));
    box.replaceChildren(...(shown.length ? shown.map((x) => {
      const row = el('div', { className: 'row', title: x.url }, el('img', { src: x.icon || ICONS.page, width: 14, height: 14, alt: '' }), el('span', { textContent: (x.pinned ? '(pinned) ' : '') + x.title }));
      row.onclick = () => go(x);
      return row;
    }) : [el('div', { className: 'empty', textContent: 'No matching tabs.' })]));
  };
  input.oninput = draw;
  input.onkeydown = (e) => { if (e.key === 'Enter' && shown[0]) go(shown[0]); };
  draw();
  dialog('Search Tabs', el('div', {}, el('div', { className: 'field' }, input), box), [['Close', closeOverlay]]);
  input.focus();
}

async function importFavorites(message = '') {
  if (!(await openOverlay('dialog'))) return;
  const sources = await act('importSources');
  const note = el('p', { id: 'importnote', textContent: message });
  const run = async (id, what) => {
    note.textContent = 'Importing...';
    const r = await act('importRun', id, what);
    importFavorites(!r.ok ? r.error : r.found === undefined ? '' : r.what === 'history' ? `Imported ${r.found} history entries.` : `Added ${r.added} of ${r.found} bookmarks.`);
  };
  const list = el('div', { className: 'extlist' }, ...(sources.length ? sources.map((s) => el('div', { className: 'row' }, el('span', { textContent: s.label }),
    el('button', { className: 'push', textContent: 'Bookmarks', disabled: !s.bookmarks, onclick: () => run(s.id, 'bookmarks') }),
    el('button', { className: 'push', textContent: 'History', disabled: !s.history, onclick: () => run(s.id, 'history') })))
    : [el('div', { className: 'empty', textContent: 'No other browsers were found.' })]));
  dialog('Import from Another Browser', el('div', {}, el('p', { textContent: 'Bookmarks go to your Favorites and history is merged into yours. Nothing is changed in the other browser.' }), list, note,
    el('p', { className: 'note', textContent: 'For other browsers, export bookmarks (an HTML file or a Firefox backup) and choose it with From File. Passwords are imported from a CSV file in Tools > Passwords.' })),
  [['From File...', () => run('file')], ['Close', closeOverlay]]);
}

async function preferences(page = 'general') {
  if (page === 'themes') page = 'appearance';
  if (!(await openOverlay('dialog'))) return;
  const draft = { scale: { ...settings.scale }, theme: settings.theme, darkMode: settings.darkMode, colour: settings.colour, home: settings.home, search: settings.search,
    privacy: JSON.parse(JSON.stringify(settings.privacy)), downloads: { ...settings.downloads }, startup: { ...settings.startup, pages: [...settings.startup.pages] }, autoUpdate: settings.autoUpdate, keys: JSON.parse(JSON.stringify(settings.keys || {})), tabs: Scale.tabs(settings.tabs), passwords: { ...settings.vault?.settings } };
  const layout0 = JSON.stringify(settings.toolbars);
  let layout = JSON.parse(layout0);
  let capturing = null;
  const stopCapture = () => { capturing = null; if (keysCaptured) { keysCaptured = false; act('captureKeys', false); } };

  const draw = () => {
    const tabs = el('div', { className: 'tabs' });
    for (const [id, name] of [['general', 'General'], ['appearance', 'Appearance'], ['tabs', 'Tabs'], ['privacy', 'Privacy'], ['security', 'Security'], ['downloads', 'Downloads'], ['keyboard', 'Keyboard']]) {
      const tab = el('button', { className: 'tab' + (page === id ? ' on' : ''), textContent: name });
      tab.onclick = () => { stopCapture(); page = id; draw(); };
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

    if (page === 'keyboard') {
      const all = Keys.bindings(draft.keys);
      const rows = Object.entries(Keys.COMMANDS).map(([command, [name]]) => {
        const shown = all[command];
        const change = el('button', { className: 'push', type: 'button', textContent: capturing === command ? 'Press keys...' : (shown.join(', ') || 'None') });
        change.dataset.command = command;
        change.onclick = async () => {
          stopCapture();
          capturing = command;
          keysCaptured = true;
          await act('captureKeys', true);
          draw();
          const onKey = (e) => {
            e.preventDefault(); e.stopPropagation();
            if (e.key === 'Escape') { removeEventListener('keydown', onKey, true); stopCapture(); return draw(); }
            const accel = Keys.fromInput({ ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey, key: e.key });
            if (!accel) return;
            if (!Keys.valid(accel)) { note.textContent = 'Use Ctrl or Alt with the key (or a function key).'; return; }
            removeEventListener('keydown', onKey, true);
            draft.keys = Keys.assign(draft.keys, command, accel);
            stopCapture(); draw();
          };
          addEventListener('keydown', onKey, true);
        };
        const reset = el('button', { className: 'push', type: 'button', textContent: 'Reset', disabled: !draft.keys[command], onclick: () => { stopCapture(); delete draft.keys[command]; draw(); } });
        return el('div', { className: 'row' }, el('span', { textContent: name }), change, reset);
      });
      const note = el('p', { className: 'note', id: 'keynote', textContent: 'Click a shortcut, then press the keys you want. Esc cancels. A key already in use moves to the new command.' });
      body.append(note, el('div', { className: 'extlist', id: 'keylist', style: 'max-height:260px' }, ...rows),
        el('button', { className: 'push', type: 'button', textContent: 'Reset All', onclick: () => { stopCapture(); draft.keys = {}; draw(); } }));
    } else if (page === 'general') {
      const home = el('input', { value: draft.home === 'classic://home/' ? 'about:home' : draft.home, spellcheck: false });
      home.oninput = () => { draft.home = home.value; };
      const search = el('select');
      for (const [id, e] of Object.entries(engines)) search.append(el('option', { value: id, textContent: e.name, selected: id === draft.search }));
      search.onchange = () => { draft.search = search.value; };
      body.append(
        el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Home page' }), el('div', { className: 'field' }, home)),
        el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Search with' }), search));
      body.append(radios('Start with', 'startup', [['home', 'My home page'], ['last', 'The tabs from last time'], ['pages', 'These pages']], draft.startup.mode, (v) => { draft.startup.mode = v; }));
      if (draft.startup.mode === 'pages') {
        const pages = el('textarea', { rows: 3, spellcheck: false, placeholder: 'One address per line', value: draft.startup.pages.join('\n') });
        pages.oninput = () => { draft.startup.pages = pages.value.split('\n'); };
        body.append(el('div', { className: 'setting' }, el('label', { className: 'name', textContent: '' }), el('div', { className: 'field', style: 'height:auto' }, pages)));
      }
      const def = el('div', { className: 'note', textContent: settings.defaultBrowser ? 'HyperXplorer is your default browser.' : 'HyperXplorer is not your default browser.' });
      const makeDef = el('button', { className: 'push', type: 'button', id: 'make-default', textContent: 'Make Default', disabled: settings.defaultBrowser });
      makeDef.onclick = async () => { const r = await act('makeDefault'); def.textContent = r.message; };
      body.append(el('div', { className: 'setting' }, el('b', { textContent: 'Default' }), def, makeDef));
      if (settings.updatesSupported) {
        const auto = el('input', { type: 'checkbox', checked: draft.autoUpdate });
        auto.onchange = () => { draft.autoUpdate = auto.checked; };
        body.append(el('label', { className: 'check' }, auto, 'Download and install updates automatically'),
          el('div', { className: 'note', textContent: updateText() }));
      }
    } else if (page === 'downloads') {
      const folder = el('input', { value: draft.downloads.dir, placeholder: settings.downloads.effective, spellcheck: false });
      folder.oninput = () => { draft.downloads.dir = folder.value; };
      const browse = el('button', { className: 'push', type: 'button', textContent: 'Browse...', onclick: async () => { const d = await act('chooseDownloadDir'); if (d) { draft.downloads.dir = d; draw(); } } });
      const ask = el('input', { type: 'checkbox', checked: draft.downloads.ask });
      ask.onchange = () => { draft.downloads.ask = ask.checked; };
      body.append(el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Downloads' }), el('div', { className: 'field' }, folder), browse),
        el('label', { className: 'check' }, ask, 'Ask where to save each download'));
      body.append(el('div', { className: 'setting' }, el('b', { textContent: 'List' }), el('button', { className: 'push', type: 'button', textContent: 'Show Downloads', onclick: () => { closeOverlay(); commands.downloads(); } }),
        el('span', { className: 'note', textContent: 'Ctrl+Shift+J shows them in the side bar.' })));
    } else if (page === 'privacy') {
      const check = (label, key) => {
        const input = el('input', { type: 'checkbox', checked: draft.privacy[key] });
        input.onchange = () => { draft.privacy[key] = input.checked; };
        return el('label', { className: 'check' }, input, label);
      };
      const f = settings.filters;
      const text = f.state === 'loading' ? 'Filter lists: downloading...' : f.state === 'ready'
        ? `Filter lists: ${f.rules.toLocaleString()} rules, updated ${new Date(f.updated).toLocaleDateString()}${f.error ? ' (some lists failed)' : ''}`
        : f.state === 'error' ? 'Filter lists are not available: ' + f.error : 'Filter lists: nothing to load';
      const status = el('div', { className: 'note', textContent: text });
      const update = el('button', { className: 'push', type: 'button', textContent: 'Update Now', id: 'update-lists' });
      update.onclick = () => { act('updateFilters'); status.textContent = 'Filter lists: updating... (reopen this window to see the result)'; };
      const sites = (label, key) => {
        const select = el('select', { size: 5, ariaLabel: label });
        for (const host of draft.privacy[key]) select.append(el('option', { textContent: host }));
        const remove = el('button', { className: 'push', type: 'button', textContent: 'Remove', onclick: () => {
          if (select.selectedIndex >= 0) { draft.privacy[key].splice(select.selectedIndex, 1); draw(); }
        } });
        return el('div', {}, el('b', { textContent: label }), select, remove);
      };
      body.append(check('Block ads', 'blockAds'), check('Block trackers', 'blockTrackers'),
        check('Block cookie banners and other annoyances (can break some sites)', 'blockAnnoyances'), check('Block pop-ups I did not ask for', 'blockPopups'),
        status, update,
        el('div', { className: 'sitelists' }, sites('Blocking is off for', 'allowSites'), sites('Pop-ups allowed from', 'popupSites')));
    } else if (page === 'security') {
      const check = (label, key) => {
        const input = el('input', { type: 'checkbox', checked: draft.privacy[key] });
        input.onchange = () => { draft.privacy[key] = input.checked; };
        return el('label', { className: 'check' }, input, label);
      };
      const pw = (label, key) => {
        const input = el('input', { type: 'checkbox', checked: draft.passwords[key] !== false });
        input.onchange = () => { draft.passwords[key] = input.checked; };
        return el('label', { className: 'check' }, input, label);
      };
      const lock = el('select', { ariaLabel: 'Lock passwords' }, ...[[0, 'Never (until I lock it or quit)'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [60, 'After 1 hour']]
        .map(([n, l]) => el('option', { value: n, textContent: l, selected: (draft.passwords.lockMinutes ?? 15) === n })));
      lock.onchange = () => { draft.passwords.lockMinutes = Number(lock.value); };
      const open = (text, fn) => el('button', { className: 'push', type: 'button', textContent: text, onclick: () => { closeOverlay(); fn(); } });
      body.append(el('b', { textContent: 'Connections' }),
        check('HTTPS-only: open web sites securely, and warn before using plain http', 'httpsOnly'),
        el('b', { textContent: 'Leaving no trace' }),
        check('Delete history, cookies and temporary files when I close the browser', 'clearOnExit'),
        el('b', { textContent: 'Saved passwords' }),
        pw('Offer to save passwords', 'offer'), pw('Fill a login when I click on a page with one saved login', 'autofill'),
        ...(settings.vault?.mode === 'master' ? [el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Lock' }), lock)] : []),
        el('b', { textContent: 'Manage' }),
        el('div', { className: 'btnrow' }, open('Passwords...', commands.passwords), open('Cookies and Site Data...', commands.cookies), open('Site Permissions...', commands.sitePermissions)));
    } else if (page === 'tabs') {
      const t = draft.tabs;
      const where = (() => { const f = Layout.find(layout, 'tabs'); if (!f) return 'none'; if (f.dock !== 'top') return f.dock; return layout.docks.top[f.row].includes('menu') ? 'menu' : f.row === 0 ? 'above' : 'below'; })();
      const place = (to) => {
        let l = Layout.move(layout, 'tabs', { dock: 'bottom', newRow: true });
        if (to === 'above') l = Layout.move(l, 'tabs', { dock: 'top', row: 0, newRow: true });
        else if (to === 'below') l = Layout.move(l, 'tabs', { dock: 'top', newRow: true });
        else if (to === 'menu') { const m = Layout.find(l, 'menu'); l = Layout.move(l, 'tabs', { dock: 'top', row: m.row, newRow: false }); }
        else if (to === 'left') l = Layout.move(l, 'tabs', { dock: 'left', newRow: true });
        layout = l; draw();
      };
      const width = el('input', { type: 'range', min: 100, max: 260, step: 10, value: t.width, id: 'tab-width', style: 'flex:1', ariaLabel: 'Tab width' });
      const wv = el('span', { textContent: t.width + ' px', style: 'width:52px;text-align:right' });
      width.oninput = () => { t.width = Number(width.value); wv.textContent = t.width + ' px'; };
      body.append(
        radios('Look', 'tabstyle', [['classic', 'Classic (IE 6 and 7)'], ['rounded', 'Rounded (IE 8 and 9)']], t.style, (v) => { t.style = v; }),
        radios('Close button', 'tabclose', [['always', 'Always show'], ['hover', 'Only on the active tab or when hovering']], t.close, (v) => { t.close = v; }),
        el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Width' }), width, wv),
        el('div', { className: 'setting' }, el('b', { textContent: 'Position' }),
          el('div', { className: 'choices' }, ...[['above', 'Above the toolbars'], ['menu', 'Beside the menu bar'], ['below', 'Below the toolbars'], ['bottom', 'Bottom of the window'], ['left', 'Left side']].map(([v, text]) => {
            const input = el('input', { type: 'radio', name: 'tabpos', checked: v === where });
            input.onchange = () => place(v);
            return el('label', {}, input, text);
          }))),
        el('p', { className: 'note', textContent: 'Drag a tab to put it in a different place, or drag it away from the tab strip to open it in a new window. Drag toolbars themselves with View > Toolbars > Customize.' }));
    } else {
      body.append(radios('Mode', 'mode', [[false, 'Light'], [true, 'Dark']], draft.darkMode, (v) => { draft.darkMode = v; }));
      body.append(radios('Theme', 'theme', themeData.themes.map((t) => [t.id, t.name]), draft.theme, (v) => { draft.theme = v; }));
      body.append(radios('Color', 'colour', [['default', 'Default'], ...themeData.colours.map((c) => [c.id, c.name])], draft.colour, (v) => { draft.colour = v; }));
      const custom = el('input', { type: 'color', id: 'customcolour', value: /^#[0-9a-f]{6}$/i.test(draft.colour) ? draft.colour : '#3a6ea5', title: 'Pick any colour' });
      custom.onchange = () => { draft.colour = custom.value; draw(); };
      body.append(el('div', { className: 'setting' }, el('label', { className: 'name', textContent: 'Custom' }), custom,
        el('span', { className: 'note', textContent: /^#/.test(draft.colour) ? draft.colour : 'Pick any colour for your own accent' })));
      const sizes = el('div', {});
      const redrawSizes = () => {
        const parts = [['ui', 'Interface'], ['text', 'Text'], ['icons', 'Icons'], ['title', 'Title bar']];
        sizes.replaceChildren(
          el('div', { className: 'setting' }, el('b', { textContent: 'Size' }),
            ...Scale.PRESETS.map(([name, values]) => el('button', { className: 'push', type: 'button', textContent: name, style: 'min-width:0',
              onclick: () => { draft.scale = { ...values }; redrawSizes(); } }))),
          ...parts.map(([key, label]) => {
            const [lo, hi] = Scale.LIMITS[key];
            const value = el('span', { textContent: draft.scale[key] + '%', style: 'width:44px;text-align:right' });
            const slider = el('input', { type: 'range', min: lo, max: hi, step: 5, value: draft.scale[key], ariaLabel: label, id: 'scale-' + key, style: 'flex:1' });
            slider.oninput = () => { draft.scale[key] = Number(slider.value); value.textContent = slider.value + '%'; };
            return el('div', { className: 'setting' }, el('label', { className: 'name', textContent: label }), slider, value);
          }),
          el('p', { className: 'note', textContent: 'Interface sizes everything, the title bar and window frame included. Text, icons and title bar then adjust those parts on their own. Press Apply to see the result. Ctrl+Alt+Plus and Ctrl+Alt+Minus change the interface size quickly.' }));
      };
      draft.scale = Scale.normalize(draft.scale);
      redrawSizes();
      body.append(sizes);
      const preview = el('div', { className: 'preview' },
        el('div', { className: 'caption' }, el('span', { textContent: 'Preview' })),
        el('ul', { className: 'field' }, el('li', { textContent: 'My Documents' }), el('li', { className: 'on', textContent: 'My Pictures' }), el('li', { textContent: 'My Music' })),
        el('button', { className: 'push', textContent: 'Button' }));
      applyTheme(draft, preview);
      body.append(preview);
    }
    const apply = () => {
      stopCapture();
      const out = { ...draft };
      if (JSON.stringify(layout) !== layout0) out.toolbars = layout;
      return browser.save(out);
    };
    dialog('Preferences', body, [['OK', async () => { await apply(); closeOverlay(); }], ['Cancel', closeOverlay], ['Apply', apply]]);
    overlay.querySelector('.dialog').style.width = '580px';
  };
  draw();
}

// ---- extensions -------------------------------------------------------------------

async function extensions(message = '') {
  if (!(await openOverlay('dialog'))) return;
  const list = await act('extensionList');
  const note = el('p', { textContent: message });
  const busy = async (job) => {
    note.textContent = 'Working...';
    const r = await job();
    if (r && !r.ok) return extensions(r.error);
    extensions(r?.name ? `Added ${r.name}.` : '');
  };
  const rows = list.map((x) => {
    const remove = el('button', { className: 'push', textContent: 'Remove' });
    remove.onclick = () => busy(async () => { await act('extensionRemove', x.id); return { ok: true }; });
    return el('div', { className: 'row', title: x.description }, el('span', { textContent: `${x.name} ${x.version}` }), remove);
  });
  const box = el('div', { className: 'extlist' }, ...(rows.length ? rows : [el('div', { className: 'empty', textContent: 'No extensions are installed.' })]));
  const id = el('input', { placeholder: 'Chrome Web Store address', spellcheck: false });
  const install = el('button', { className: 'push', textContent: 'Install', onclick: () => busy(() => act('extensionAdd', id.value)) });
  dialog('Manage Extensions', el('div', {}, box, note,
    el('p', { textContent: 'Extensions can read and change the pages you visit, so only add ones you trust. They do not run in private tabs.' }),
    el('div', { className: 'field' }, id), el('p', {}, install),
    el('p', { textContent: 'Or add one from disk (an unpacked folder, or a .zip of one):' })),
  [['Add Folder...', () => busy(() => act('extensionAdd', 'folder'))], ['Add .zip...', () => busy(() => act('extensionAdd', 'zip'))],
    ['Web Store', async () => { await closeOverlay(); act('extensionStore'); }], ['Close', closeOverlay]]);
}

async function about() {
  if (!(await openOverlay('dialog'))) return;
  const logo = el('div', { className: 'about' });
  logo.innerHTML = Brand.svg(Brand.mark({ prefix: 'ab' }), { size: 84 }) + `<div>${Brand.wordmark({ prefix: 'abw', size: 26 })}<p>Version ${versions.app}</p></div>`;
  dialog('About HyperXplorer', el('div', {}, logo,
    el('p', { textContent: `Web engine: Chromium ${versions.chromium}` }),
    el('p', { textContent: 'Themed with Classic Look. MIT License.' })), [['OK', closeOverlay]]);
}

// ---- commands and menus ----------------------------------------------------------

const commands = {
  back: () => act('back'), forward: () => act('forward'), reload: () => act('reload'), hardReload: () => act('hardReload'),
  stop: () => act('stop'), home: () => act('home'), newTab: () => act('newTab'), closeTab: () => act('closeTab'),
  openFile: () => act('openFile'), savePage: () => act('savePage'), print: () => act('print'), viewSource: () => act('viewSource'),
  devTools: () => act('devTools'), clearData: () => act('clearData'), fullscreen: () => act('fullscreen'),
  uiZoomIn: () => act('uiZoom', 1), uiZoomOut: () => act('uiZoom', -1), uiZoomReset: () => act('uiZoom', 0),
  zoomIn: () => act('zoom', 1), zoomOut: () => act('zoom', -1), zoomReset: () => act('zoom', 0),
  reopenTab: () => act('reopenTab'), reader: () => act('reader'), savePDF: () => act('savePDF'), tabSearch: () => tabSearch(),
  nextTab: () => stepTab(1), prevTab: () => stepTab(-1),
  focusAddress: async () => { await closeOverlay(); await Toolbars.reveal('address'); await act('focusUI'); $('address').focus(); $('address').select(); },
  addFavorite, preferences: () => preferences(), showFavorites: () => toggleExplorer('favorites'), showHistory: () => toggleExplorer('history'), showDownloadsPanel: () => toggleExplorer('downloads'), showNotes: () => toggleExplorer('notes'),
  newPrivateTab: () => act('newPrivateTab'), newPrivateWindow: () => act('newPrivateWindow'),
  toggleSiteBlocking: () => act('toggleSiteBlocking'), toggleSitePopups: () => act('toggleSitePopups'),
  search: () => act('navigate', engines[settings.search].url.split('/').slice(0, 3).join('/')),
  screenshot: () => act('screenshot', 'visible'), screenshotFull: () => act('screenshot', 'full'), screenshotCopy: () => act('screenshot', 'copy'), pip: () => act('pip'),
  sitePermissions: () => sitePermissions(), siteInfo: () => siteInfo(), cookies: () => cookieManager(),
  splitView: () => act('splitView'), swapSplit: () => act('swapSplit'),
  passwords: () => passwordManager(), fillLogin: () => fillLogin(),
  customize: () => Toolbars.customize(), extensions: () => extensions(), downloads: downloadsWindow, importFavorites: () => importFavorites(),
  checkUpdates: () => act(settings.update?.state === 'ready' ? 'installUpdate' : 'checkUpdates'),
  findBar: async () => { await closeOverlay(); await Toolbars.showFind(true); await act('focusUI'); $('findtext').focus(); $('findtext').select(); },
};

function stepTab(step) {
  const i = state.tabs.findIndex((t) => t.id === state.activeId);
  if (i >= 0) act('selectTab', state.tabs[(i + step + state.tabs.length) % state.tabs.length].id);
}

const shortcut = (command, fallback) => {
  const keys = Keys.bindings(settings.keys)[command];
  return keys ? keys[0] || '' : fallback;
};
const item = (label, command, key, extra = {}) => ({ label, key: shortcut(command, key), run: commands[command], ...extra });
const save = (patch) => () => browser.save(patch);

const menus = {
  File: () => [item('New Tab', 'newTab', 'Ctrl+T'), item('New Private Tab', 'newPrivateTab', 'Ctrl+Shift+P'), item('New Private Window', 'newPrivateWindow', 'Ctrl+Shift+N'),
    item('Close Tab', 'closeTab', 'Ctrl+W'), '-',
    item('Open...', 'openFile', 'Ctrl+O'), item('Save As...', 'savePage', 'Ctrl+S'), item('Save as PDF...', 'savePDF'), item('Search Tabs...', 'tabSearch', 'Ctrl+Shift+A'), item('Print...', 'print', 'Ctrl+P'), item('Screenshot...', 'screenshot', 'Ctrl+Shift+S'), item('Screenshot of Whole Page...', 'screenshotFull'), item('Copy Screenshot', 'screenshotCopy'), '-',
    { label: 'Exit', run: () => act('close') }],
  Edit: () => [...[['Undo', 'undo', 'Ctrl+Z'], ['Cut', 'cut', 'Ctrl+X'], ['Copy', 'copy', 'Ctrl+C'], ['Paste', 'paste', 'Ctrl+V'], ['Select All', 'selectAll', 'Ctrl+A']]
    .map(([label, what, key]) => ({ label, key, run: () => act('edit', what) })), '-', item('Find on This Page...', 'findBar', 'Ctrl+F')],
  View: () => [{ label: 'Toolbars  ▸', run: () => anchored('View', Toolbars.menuItems()) },
    { label: 'Layouts...', run: () => Toolbars.layouts() }, '-',
    item('Stop', 'stop'), item('Refresh', 'reload', 'F5'), '-',
    item('Larger Interface', 'uiZoomIn', 'Ctrl+Alt++'), item('Smaller Interface', 'uiZoomOut', 'Ctrl+Alt+-'), item('Normal Interface Size', 'uiZoomReset', 'Ctrl+Alt+0'), '-',
    item('Zoom In', 'zoomIn', 'Ctrl++'), item('Zoom Out', 'zoomOut', 'Ctrl+-'), item('Actual Size', 'zoomReset', 'Ctrl+0'), '-',
    item('Reader View', 'reader', 'Ctrl+Alt+R'), item('Picture in Picture', 'pip', 'Ctrl+Alt+P'), item('Split View', 'splitView', 'Ctrl+Alt+S'), item('Swap Split Sides', 'swapSplit'), item('Source', 'viewSource', 'Ctrl+U'), item('Developer Tools', 'devTools', 'F12'), item('Full Screen', 'fullscreen', 'F11')],
  Favorites: () => [item('Add to Favorites', 'addFavorite', 'Ctrl+D'), item('Import from Another Browser...', 'importFavorites'), item('Show Favorites Bar', 'showFavorites', 'Ctrl+I'), item('Show Downloads Bar', 'showDownloadsPanel', 'Ctrl+Shift+J'), item('Show Notes Bar', 'showNotes', 'Ctrl+Alt+N'), '-',
    ...settings.favorites.slice(0, 25).map((f) => ({ label: f.title, run: () => act('navigate', f.url) }))],
  Tools: () => [item('Delete Browsing History...', 'clearData', 'Ctrl+Shift+Del'), '-',
    { label: 'Block Ads on This Site', checked: !!current()?.site && !current().siteBlockingOff, disabled: !current()?.site, run: () => act('toggleSiteBlocking') },
    { label: 'Allow Pop-ups from This Site', checked: !!current()?.sitePopupsAllowed, disabled: !current()?.site, run: () => act('toggleSitePopups') }, '-',
    { label: 'Dark Mode', checked: settings.darkMode, run: save({ darkMode: !settings.darkMode }) },
    { label: 'Theme  ▸', run: () => choiceMenu('theme', themeData.themes) },
    { label: 'Color  ▸', run: () => choiceMenu('colour', [{ id: 'default', name: 'Default' }, ...themeData.colours]) },
    item('Passwords...', 'passwords', 'Ctrl+Shift+K'), item('Site Information...', 'siteInfo'), item('Cookies and Site Data...', 'cookies'), item('Site Permissions...', 'sitePermissions'), item('Manage Extensions...', 'extensions'), item('Downloads', 'downloads', 'Ctrl+J'),
    { label: 'Open Settings Folder', run: () => act('openProfile') }, '-',
    item('Preferences...', 'preferences', 'Ctrl+,')],
  Help: () => [...(settings.updatesSupported ? [{ label: settings.update?.state === 'ready' ? `Restart to Install ${settings.update.version}` : 'Check for Updates', run: commands.checkUpdates }, '-'] : []), { label: 'About HyperXplorer', run: about }],
};

// Menus open under their title, or beside it when the menu bar stands on a side.
function anchored(name, items) {
  const title = [...document.querySelectorAll('.menutitle')].find((x) => x.textContent === name);
  const b = title.getBoundingClientRect();
  const side = title.closest('.dock')?.id.replace('dock-', '');
  if (side === 'left') return showMenu(b.right, b.top, items, name);
  if (side === 'right') return showMenu(b.left - 200, b.top, items, name);
  return showMenu(b.left, b.bottom, items, name);
}

const openMenu = (name) => anchored(name, menus[name]());

function choiceMenu(key, list) {
  anchored('Tools', list.map((c) => ({ label: c.name, checked: settings[key] === c.id, run: save({ [key]: c.id }) })));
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
  showMenu(p.x / interfaceZoom(), p.y / interfaceZoom(), items);
}

// ---- drawing the window ------------------------------------------------------------

function buildChrome() {
  for (const name of Object.keys(menus)) {
    const b = el('button', { className: 'menutitle', textContent: name, type: 'button' });
    b.onclick = () => openMenu(name);
    b.onmouseenter = () => { if (overlayKind === 'menu') openMenu(name); };
    $('menubar').append(b);
  }
  $('titleicon').src = ICONS.app;
  $('throbber').innerHTML = Brand.svg(Brand.mark({ prefix: 'tb', ring: 'spin', detail: false }), { size: 20 });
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
  const groups = new Map((state.groups || []).map((g) => [g.id, g]));
  const nodes = state.tabs.flatMap((tab, index) => {
    const g = tab.group && groups.get(tab.group);
    const out = [];
    if (g && state.tabs[index - 1]?.group !== tab.group) out.push(groupChip(g));
    if (g?.collapsed && tab.id !== state.activeId) return out;
    out.push(tabNode(tab, g));
    return out;
  });
  strip.replaceChildren(...nodes);
  drawChrome(t);
}

function groupChip(g) {
  const chip = el('button', { className: 'grouptag' + (g.collapsed ? ' collapsed' : ''), type: 'button', textContent: g.name || (g.collapsed ? '…' : '●'), title: g.name ? `${g.name} (click to ${g.collapsed ? 'expand' : 'collapse'})` : 'Tab group' });
  chip.style.background = g.color;
  chip.onclick = () => act('groupEdit', g.id, { collapsed: !g.collapsed });
  chip.oncontextmenu = (e) => {
    e.preventDefault(); e.stopPropagation();
    showMenu(e.clientX, e.clientY, [
      { label: 'Rename Group...', run: () => groupName(g) },
      ...GROUP_COLORS.map(([name, color]) => ({ label: `Color: ${name}${color === g.color ? ' (current)' : ''}`, run: () => act('groupEdit', g.id, { color }) })), '-',
      { label: g.collapsed ? 'Expand Group' : 'Collapse Group', run: () => act('groupEdit', g.id, { collapsed: !g.collapsed }) },
      { label: 'Ungroup', run: () => act('ungroup', g.id) },
      { label: 'Close Group', run: () => act('closeGroup', g.id) },
    ]);
  };
  return chip;
}

const GROUP_COLORS = [['Red', '#c4392f'], ['Orange', '#d9822b'], ['Yellow', '#c9b32b'], ['Green', '#4f9a3a'], ['Blue', '#2f8fb8'], ['Indigo', '#3d5fc4'], ['Purple', '#8a4fc4'], ['Pink', '#c44f8f']];

async function groupName(g) {
  if (!(await openOverlay('dialog'))) return;
  const name = el('input', { value: g.name, maxLength: 30, spellcheck: false });
  const go = async () => { await closeOverlay(); act('groupEdit', g.id, { name: name.value }); };
  name.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  dialog('Name Tab Group', el('div', { className: 'field' }, name), [['OK', go], ['Cancel', closeOverlay]]);
  name.focus(); name.select();
}

function tabNode(tab, g) {
  {
    const sound = el('button', { className: 'tool sound', textContent: tab.muted ? '🔇' : '🔊', title: tab.muted ? 'Unmute Tab' : 'Mute Tab' });
    sound.onclick = (e) => { e.stopPropagation(); act('muteTab', tab.id); };
    const close = el('button', { className: 'tool', textContent: '×', title: 'Close Tab (Ctrl+W)' });
    close.onclick = (e) => { e.stopPropagation(); act('closeTab', tab.id); };
    const node = el('div', { className: 'tab' + (tab.id === state.activeId ? ' on' : '') + (tab.private ? ' private' : '') + (tab.pinned ? ' pinned' : '') + (g ? ' grouped' : '') + (tab.split ? ' split ' + tab.split : ''), role: 'tab', tabIndex: 0, title: tab.title },
      el('img', { src: tab.icon || ICONS.page, alt: '' }), el('span', { textContent: tab.title }), ...(tab.audible || tab.muted ? [sound] : []), close);
    if (g) node.style.setProperty('--group', g.color);
    node.dataset.id = tab.id;
    node.onpointerdown = (e) => startTabDrag(e, tab);
    node.onclick = () => { if (Date.now() - lastDrag > 250) act('selectTab', tab.id); };
    node.onkeydown = (e) => { if (e.key === 'Enter') act('selectTab', tab.id); };
    node.onauxclick = (e) => { if (e.button === 1) act('closeTab', tab.id); };
    node.oncontextmenu = (e) => {
      e.preventDefault(); e.stopPropagation();
      const i = state.tabs.findIndex((x) => x.id === tab.id);
      showMenu(e.clientX, e.clientY, [
        { label: 'New Tab', run: commands.newTab }, '-',
        { label: 'Reload', run: () => { act('selectTab', tab.id); act('reload'); } },
        { label: 'Duplicate', run: () => act('duplicateTab', tab.id) },
        { label: tab.pinned ? 'Unpin Tab' : 'Pin Tab', run: () => act('pinTab', tab.id) },
        { label: tab.muted ? 'Unmute Tab' : 'Mute Tab', run: () => act('muteTab', tab.id) },
        { label: 'Add to New Group', disabled: tab.pinned, run: () => act('groupTab', tab.id) },
        ...(state.groups || []).filter((x) => x.id !== tab.group).map((x) => ({ label: `Add to Group: ${x.name || 'Unnamed'}`, disabled: tab.pinned, run: () => act('groupTab', tab.id, x.id) })),
        ...(tab.group ? [{ label: 'Remove from Group', run: () => act('ungroupTab', tab.id) }] : []),
        { label: tab.split ? 'Close Split View' : tab.id === state.activeId ? 'Open Split View with a New Tab' : 'Show Side by Side with Current Tab', run: () => act('splitView', tab.id) },
        { label: 'Move to New Window', disabled: state.tabs.length < 2 || tab.private, run: () => act('moveTab', tab.id) }, '-',
        { label: 'Close Tab', run: () => act('closeTab', tab.id) },
        { label: 'Close Other Tabs', disabled: state.tabs.length < 2, run: () => act('closeOthers', tab.id) },
        { label: 'Close Tabs to the Right', disabled: i === state.tabs.length - 1, run: () => act('closeRight', tab.id) }, '-',
        item('Reopen Closed Tab', 'reopenTab', 'Ctrl+Shift+T'),
      ]);
    };
    return node;
  }
}

// ---- dragging tabs: reorder them, or pull one out of the strip into its own window -------------------------

let lastDrag = 0;
function startTabDrag(e, tab) {
  if (e.button !== 0 || e.target.closest('button')) return;
  const sx = e.clientX, sy = e.clientY;
  const strip = $('tabs');
  const side = ['left', 'right'].includes(strip.closest('[data-dock]')?.dataset.dock);
  let active = false, before = null, out = false;
  const tabs = () => [...strip.querySelectorAll('.tab')];
  const clear = () => { for (const n of strip.querySelectorAll('.drop-before, .dragging')) n.classList.remove('drop-before', 'dragging'); strip.classList.remove('drop-end', 'tearing'); };
  const move = (ev) => {
    if (!active) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      active = true;
    }
    clear();
    const me = strip.querySelector(`.tab[data-id="${tab.id}"]`);
    me?.classList.add('dragging');
    const r = strip.getBoundingClientRect();
    out = !tab.private && state.tabs.length > 1 && (side ? ev.clientX < r.left - 50 || ev.clientX > r.right + 50 : ev.clientY < r.top - 40 || ev.clientY > r.bottom + 40);
    strip.classList.toggle('tearing', out);
    before = null;
    if (out) return;
    for (const n of tabs()) {
      if (n === me) continue;
      const b = n.getBoundingClientRect();
      if (side ? ev.clientY < b.top + b.height / 2 : ev.clientX < b.left + b.width / 2) { before = Number(n.dataset.id); break; }
    }
    const target = before && strip.querySelector(`.tab[data-id="${before}"]`);
    if (target) target.classList.add('drop-before'); else strip.classList.add('drop-end');
  };
  const up = () => {
    removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    if (!active) return;
    lastDrag = Date.now();
    clear();
    if (out) act('moveTab', tab.id); else act('moveTabTo', tab.id, before);
  };
  addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}

// Tab looks (Preferences > Tabs) are set on the body so the style sheet can follow them.
function applyTabs(tabs) {
  const t = Scale.tabs(tabs);
  document.body.dataset.tabstyle = t.style;
  document.body.dataset.tabclose = t.close;
  document.documentElement.style.setProperty('--tabw', t.width + 'px');
}

function drawChrome(t) {
  if (!t) return;
  $('title').textContent = `${t.title} - HyperXplorer${t.private ? ' [InPrivate]' : ''}`;
  $('privbadge').hidden = !t.private;
  $('blocked').textContent = !t.site ? 'Blocking: n/a' : t.siteBlockingOff ? 'Blocking off' : `${t.blocked} blocked`;
  Toolbars.state();
  drawKeyButton(t);
  // Keep what the user is typing, unless the tab or its address changed.
  const key = `${t.id} ${t.url}`;
  if (key !== shownURL) { shownURL = key; addressDirty = false; }
  if (!addressDirty && $('address').value !== t.url) $('address').value = t.url;
  $('keybtn').style.backgroundImage = `url("${ICONS.key}")`;
  $('addressicon').src = t.icon || ICONS.page;
  document.body.classList.toggle('busy', t.loading);
  $('zoom').textContent = t.zoom + '%';
  const secure = t.url.startsWith('https:');
  const zone = $('zone');
  zone.replaceChildren(el('img', { src: secure ? ICONS.lock : ICONS.zone, alt: '' }),
    secure ? 'Secure Internet' : t.url.startsWith('http:') ? 'Not secure' : t.url.startsWith('file:') ? 'My Computer' : 'Internet');
  drawStatus();
}

function reportArea() {
  const r = $('page').getBoundingClientRect();
  const k = interfaceZoom(); // the main process places pages in device-independent pixels, which zoom turns into more or fewer CSS pixels
  browser.area({ x: r.x * k, y: r.y * k, width: r.width * k, height: r.height * k });
}

function find(next, forward = true) {
  act('find', { text: $('findtext').value, next, forward });
  if (!$('findtext').value) $('findcount').textContent = '';
}

function closeFind() {
  Toolbars.showFind(false);
  $('findcount').textContent = '';
  act('find', { text: '' });
  act('focusPage');
}

async function start() {
  const init = await browser.init();
  ({ settings, themeData, engines, versions } = init);
  privateWindow = init.private;
  document.body.classList.toggle('private-window', privateWindow);
  applyTheme(settings);
  applyScale(settings.scale);
  applyTabs(settings.tabs);
  buildChrome();
  Toolbars.apply();
  document.body.classList.toggle('maximized', init.maximized);
  new ResizeObserver(reportArea).observe($('page'));
  addEventListener('resize', () => { reportArea(); if (overlayKind === 'menu') closeOverlay(); });

  $('min').onclick = () => act('minimize');
  $('max').onclick = () => act('maximize');
  $('close').onclick = () => act('close');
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
  browser.on('settings', (s) => { settings = s; applyTheme(settings); applyScale(settings.scale); applyTabs(settings.tabs); requestAnimationFrame(reportArea); Toolbars.apply(); renderExplorer(); });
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

// Dropping files on the toolbars opens them in tabs, instead of the toolbar window navigating away.
addEventListener('dragover', (e) => { e.preventDefault(); });
addEventListener('drop', (e) => {
  e.preventDefault();
  for (const file of [...(e.dataTransfer?.files || [])].slice(0, 10)) {
    const p = browser.pathOf(file);
    if (p) act('openPath', p);
  }
});
