/* global suite, ClassicTheme, Scale, ICONS */
// What the Mail, Calendar and Contacts windows share: the frame, the theme, dialogs, menus and a few helpers.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const TITLES = { mail: 'Mail', calendar: 'Calendar', contacts: 'Contacts' };
let settings, themeData, appName = '';

function applyTheme() {
  const r = ClassicTheme.resolve(themeData, settings);
  document.documentElement.dataset.style = r.style;
  document.documentElement.dataset.mode = r.dark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(r.vars)) document.documentElement.style.setProperty('--' + k, v);
  for (const [k, v] of Object.entries(Scale.vars(settings.scale))) document.documentElement.style.setProperty('--' + k, String(v));
}

async function boot() {
  const init = await suite.call('init');
  ({ settings, themeData } = init);
  appName = init.app;
  applyTheme();
  document.title = 'HyperXplorer ' + TITLES[appName];
  $('title').textContent = TITLES[appName];
  $('titleicon').src = ICONS[appName] || ICONS.app;
  document.body.classList.toggle('maximized', init.maximized);
  $('min').onclick = () => suite.call('winMin');
  $('max').onclick = () => suite.call('winMax');
  $('close').onclick = () => suite.call('winClose');
  $('titlebar').ondblclick = (e) => { if (e.target.closest('#winbtns')) return; suite.call('winMax'); };
  const apps = el('span', { id: 'suitebtns', style: 'display:flex;gap:2px' }, ...[['browser', 'Browser', 'app'], ['mail', 'Mail', 'mail'], ['calendar', 'Calendar', 'calendar'], ['contacts', 'Contacts', 'contacts']].map(([id, label, icon]) =>
    el('button', { className: 'tool' + (id === appName ? ' on' : ''), title: label, ariaLabel: label, onclick: () => suite.call('openApp', id) }, el('img', { src: ICONS[icon], alt: '', style: 'width:calc(16px*var(--is));height:calc(16px*var(--is))' }))));
  $('appstatus').prepend(apps);
  suite.on('maximized', (on) => document.body.classList.toggle('maximized', on));
  suite.on('window-focus', (on) => document.body.classList.toggle('inactive', !on));
  suite.on('settings', (s) => { settings = s; applyTheme(); });
  suite.on('reminder', (r) => setStatus(`Reminder: ${r.title || '(No title)'}`));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlayOpen()) close(); });
  return init;
}

// ---- status bar ----
let statusTimer;
function setStatus(text, info) {
  $('statusmsg').textContent = text;
  if (info !== undefined) $('statusinfo').textContent = info;
  clearTimeout(statusTimer);
  if (text && text !== 'Ready') statusTimer = setTimeout(() => { $('statusmsg').textContent = 'Ready'; }, 6000);
}

// ---- overlay: dialogs and menus ----
const overlay = $('overlay');
const overlayOpen = () => overlay.classList.contains('open');
function close() { overlay.classList.remove('open'); overlay.replaceChildren(); overlay.onkeydown = null; }

// buttons: [[label, fn, {default}]]; a fn returning false keeps the dialog open.
function dialog(title, body, buttons = [['OK']], cls = '') {
  const x = el('button', { className: 'tb', ariaLabel: 'Close' }, el('i'));
  x.onclick = close;
  const row = el('div', { className: 'buttons' });
  for (const [label, run] of buttons) row.append(el('button', { className: 'push', textContent: label, onclick: async () => { if ((await run?.()) !== false) close(); } }));
  const box = el('div', { className: 'dialog ' + cls, role: 'dialog' }, el('div', { className: 'caption' }, el('span', { textContent: title }), x), el('div', { className: 'body' }, body), row);
  overlay.replaceChildren(box);
  overlay.classList.add('open');
  (box.querySelector('input:not([type=checkbox]), textarea, select') || row.firstChild)?.focus();
  return { box, close };
}
const confirmBox = (title, text, yes = 'OK') => new Promise((resolve) => {
  dialog(title, el('div', { textContent: text }), [[yes, () => resolve(true)], ['Cancel', () => resolve(false)]]);
});
const alertBox = (title, text) => dialog(title, el('div', { textContent: text, style: 'user-select:text;white-space:pre-wrap' }));

function menu(x, y, items) {
  close();
  const m = el('div', { className: 'menu', role: 'menu' });
  for (const item of items) {
    if (item === '-') { m.append(el('hr')); continue; }
    m.append(el('button', { role: 'menuitem', disabled: !!item.disabled, onclick: () => { close(); item.run(); } },
      el('span', { textContent: item.checked ? '✓' : '' }), el('span', { className: 'label', textContent: item.label }), el('span', { textContent: item.key || '' })));
  }
  overlay.append(m);
  overlay.classList.add('open');
  const z = (settings?.scale?.ui || 100) / 100;
  m.style.left = Math.max(0, Math.min(x / z, innerWidth - m.offsetWidth - 2)) + 'px';
  m.style.top = Math.max(0, Math.min(y / z, innerHeight - m.offsetHeight - 2)) + 'px';
}
overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && overlay.querySelector('.menu')) close(); });
const menuAt = (event, items) => { event.preventDefault(); const r = event.currentTarget?.getBoundingClientRect?.(); menu(event.clientX || r?.left || 0, event.clientY || (r ? r.bottom : 0), items); };
const menuBelow = (button, items) => { const r = button.getBoundingClientRect(); menu(r.left, r.bottom, items); };

// ---- small helpers ----
const tool = (label, icon, run, title) => el('button', { className: 'tool', title: title || label, onclick: run }, ...(icon && ICONS[icon] ? [el('img', { src: ICONS[icon], alt: '' })] : []), el('span', { textContent: label }));
const sep = () => el('span', { className: 'sep' });
const pad2 = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const timeText = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDate = (ms, o = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) => new Date(ms).toLocaleDateString([], o);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fail = (r) => { if (r && r.ok === false) { alertBox('Something went wrong', r.error); return true; } return false; };
const ignore = () => {};
// A labelled form row: returns [label, input]
const row = (label, input) => [el('label', { textContent: label }), input];
