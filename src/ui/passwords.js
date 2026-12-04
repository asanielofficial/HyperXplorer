/* global browser, ICONS, act, el, $, dialog, openOverlay, closeOverlay, showMenu, settings, current, setStatus */
// Password manager screens: the save bar, the key button's menu, setup/unlock dialogs and the vault manager.
// The page-side work and the encryption live in the main process; passwords reach this window only when one is opened for editing.

const vaultState = () => settings.vault || { exists: false, mode: '', unlocked: false, keychain: false, settings: {}, never: [] };

// ---- the save bar (under the toolbars, like Internet Explorer's) -------------------------------------

function showInfobar(prompt) {
  const bar = $('infobar');
  const say = (text) => { bar.replaceChildren(el('span', { className: 'msg', textContent: text }), el('button', { className: 'push', textContent: 'OK', onclick: () => { bar.hidden = true; } })); };
  const answer = async (what) => {
    const r = await act('pwAnswer', prompt.token, what);
    if (r?.need === 'setup') { const ok = await setupDialog(`Choose how to protect your passwords, then ${prompt.host} will be saved.`); if (ok) return answer(what); return; }
    if (r?.need === 'unlock') { const ok = await unlockDialog(); if (ok) return answer(what); return; }
    if (!r?.ok) return say(r?.error || 'That did not work.');
    if (what === 'save') { say(`Password for ${prompt.host} saved.`); setTimeout(() => { bar.hidden = true; }, 3000); } else bar.hidden = true;
  };
  const verb = prompt.kind === 'update' ? 'Update' : 'Save';
  bar.replaceChildren(
    el('img', { src: ICONS.key, alt: '' }),
    el('span', { className: 'msg', textContent: prompt.kind === 'update' ? `Update the saved password for ${prompt.username || 'this account'} on ${prompt.host}?` : `Save the password for ${prompt.username || 'this account'} on ${prompt.host}?` }),
    el('button', { className: 'push', textContent: verb, onclick: () => answer('save') }),
    el('button', { className: 'push', textContent: 'Not now', onclick: () => answer('dismiss') }),
    el('button', { className: 'push', textContent: 'Never for this site', onclick: () => answer('never') }));
  bar.hidden = false;
  if (typeof reportArea === 'function') setTimeout(reportArea, 0);
}

// ---- dialogs ----------------------------------------------------------------------------------------

// Resolves true when the vault was created.
function setupDialog(intro = '') {
  return new Promise(async (resolve) => {
    if (!(await openOverlay('dialog'))) return resolve(false);
    const v = vaultState();
    const note = el('p', { className: 'note' });
    const master = el('input', { type: 'password', placeholder: 'Master password (8 or more characters)', autocomplete: 'off' });
    const again = el('input', { type: 'password', placeholder: 'Type it again', autocomplete: 'off' });
    const mode = el('select', {}, el('option', { value: 'master', textContent: 'Master password (recommended)' }),
      el('option', { value: 'keychain', textContent: 'This computer\'s keychain', disabled: !v.keychain }));
    const fields = el('div', {}, el('div', { className: 'field' }, master), el('div', { className: 'field' }, again));
    const explain = () => {
      fields.hidden = mode.value !== 'master';
      note.textContent = mode.value === 'master'
        ? 'Your passwords are encrypted with a key made from the master password. It is never stored, so nobody can recover it for you if it is lost.'
        : 'Your passwords are encrypted with a key held by your operating system and tied to your user account. Anyone signed in as you on this computer can open them.';
    };
    mode.onchange = explain; explain();
    const go = async () => {
      if (mode.value === 'master' && master.value !== again.value) { note.textContent = 'The two passwords are not the same.'; return; }
      const r = await act('pwSetup', mode.value, master.value);
      if (!r.ok) { note.textContent = r.error; return; }
      await closeOverlay(); resolve(true);
    };
    dialog('Set Up Password Manager', el('div', {}, el('p', { textContent: intro || 'Saved passwords are kept in an encrypted vault on this computer.' }),
      el('p', {}, mode), fields, ...(v.keychain ? [] : [el('p', { className: 'note', textContent: 'The system keychain is not available here, so only a master password can be used.' })]), note),
    [['Create', go], ['Cancel', async () => { await closeOverlay(); resolve(false); }]]);
    master.focus();
  });
}

// Resolves true when the vault was unlocked.
function unlockDialog() {
  return new Promise(async (resolve) => {
    if (!(await openOverlay('dialog'))) return resolve(false);
    const note = el('p', { className: 'note' });
    const master = el('input', { type: 'password', placeholder: 'Master password', autocomplete: 'off' });
    const go = async () => {
      const r = await act('pwUnlock', master.value);
      if (!r.ok) { note.textContent = r.error; master.select(); return; }
      await closeOverlay(); resolve(true);
    };
    master.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    dialog('Unlock Passwords', el('div', {}, el('p', { textContent: 'Enter your master password to use saved passwords.' }), el('div', { className: 'field' }, master), note),
      [['Unlock', go], ['Cancel', async () => { await closeOverlay(); resolve(false); }]]);
    master.focus();
  });
}

// Makes sure the vault exists and is open; returns whether it is.
async function openVault() {
  const v = vaultState();
  if (!v.exists) return setupDialog();
  if (!v.unlocked) return unlockDialog();
  return true;
}

// ---- the key button -------------------------------------------------------------------------------------

function drawKeyButton(t) {
  const b = $('keybtn');
  if (!b) return;
  b.hidden = !t?.login;
  if (t?.login) b.title = t.login.locked ? 'Saved passwords are locked' : t.login.matches ? `Fill a saved login (${t.login.matches})` : 'Passwords';
}

async function keyMenu() {
  const t = current();
  if (!t?.login) return;
  const r = $('keybtn').getBoundingClientRect();
  const v = vaultState();
  const items = [];
  if (v.exists && !v.unlocked) items.push({ label: 'Unlock Saved Passwords...', run: async () => { if (await unlockDialog()) keyMenu(); } });
  else if (!v.exists) items.push({ label: 'Set Up Password Manager...', run: () => setupDialog() });
  else {
    const list = (await act('pwList')).filter((e) => e.origin === t.login.origin || e.host === t.login.host);
    for (const e of list) items.push({ label: `Fill ${e.username || '(no user name)'}`, run: () => act('pwFill', e.id) });
    if (!list.length) items.push({ label: 'No saved logins for this site', disabled: true });
  }
  if (t.login.signup && v.unlocked && !t.private) {
    items.push('-', { label: 'Suggest a Strong Password', run: async () => { const p = await act('pwGenerate', {}); const ok = await act('pwFillNew', p); setStatus(ok ? 'A strong password was filled in. You will be asked to save it when you sign up.' : 'Could not fill the password.'); } });
  }
  items.push('-', { label: 'Manage Passwords...', key: 'Ctrl+Shift+K', run: () => passwordManager() });
  showMenu(r.left, r.bottom, items);
}

function fillLogin() {
  const t = current();
  if (!t?.login) return setStatus('There is no sign-in form on this page.');
  keyMenu();
}

// ---- the manager ------------------------------------------------------------------------------------------

async function passwordManager(note = '') {
  if (!(await openVault())) return;
  if (!(await openOverlay('dialog'))) return;
  const v = vaultState();
  const entries = await act('pwList');
  let shown = entries, sel = null, tab = 'logins';
  const message = el('p', { className: 'note', textContent: note });
  const say = (text) => { message.textContent = text; };

  const search = el('input', { placeholder: 'Search', spellcheck: false });
  const list = el('div', { className: 'extlist pwlist' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    shown = entries.filter((e) => !q || (e.host + ' ' + e.username + ' ' + e.name).toLowerCase().includes(q));
    list.replaceChildren(...(shown.length ? shown.map((e) => {
      const flags = [e.weak ? 'weak' : '', e.reused ? 'reused' : ''].filter(Boolean).join(', ');
      const row = el('div', { className: 'row pwrow' + (sel === e.id ? ' on' : ''), tabIndex: 0 },
        el('span', { textContent: e.host }), el('span', { textContent: e.username || '(none)' }), el('span', { className: 'flag', textContent: flags }));
      row.onclick = () => { sel = e.id; draw(); };
      row.ondblclick = () => edit(e.id);
      return row;
    }) : [el('div', { className: 'empty', textContent: entries.length ? 'No matches.' : 'No saved passwords yet.' })]));
  };
  search.oninput = draw;

  const actions = (text, fn) => el('button', { className: 'push', textContent: text, onclick: fn });
  const needSel = (fn) => () => (sel ? fn(sel) : say('Select a login first.'));
  const reload = (n) => passwordManager(n);

  const logins = el('div', {}, el('div', { className: 'field' }, search), list,
    el('div', { className: 'btnrow' },
      actions('Add...', () => edit(null)), actions('Edit...', needSel(edit)),
      actions('Copy User', needSel(async (id) => { await act('pwCopy', id, 'username'); say('User name copied.'); })),
      actions('Copy Password', needSel(async (id) => { await act('pwCopy', id, 'password'); say('Password copied. The clipboard is cleared in 30 seconds.'); })),
      actions('Delete', needSel(async (id) => { await act('pwDelete', id); sel = null; reload('Deleted.'); }))),
    el('div', { className: 'btnrow' },
      actions('Import CSV...', async () => { const r = await act('pwImport'); reload(r.ok ? (r.found === undefined ? '' : `Imported ${r.added} of ${r.found} logins (duplicates skipped).`) : r.error); }),
      actions('Export CSV...', async () => { const r = await act('pwExport'); say(r.ok ? (r.saved ? 'Exported. The file is not encrypted, so delete it when you are done.' : '') : r.error); })),
    message);

  const options = () => {
    const s = v.settings || {};
    const box = (label, key) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: s[key] !== false, onchange: (e) => browser.save({ passwords: { [key]: e.target.checked } }) }), ' ' + label);
    const lock = el('select', { onchange: (e) => browser.save({ passwords: { lockMinutes: Number(e.target.value) } }) },
      ...[[0, 'Never (until I lock it or quit)'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [60, 'After 1 hour']].map(([n, l]) => el('option', { value: n, textContent: l, selected: (s.lockMinutes ?? 15) === n })));
    const never = v.never || [];
    return el('div', {},
      box('Offer to save passwords', 'offer'), box('Fill a login automatically when I click on a page with one saved login', 'autofill'),
      v.mode === 'master' ? el('p', {}, 'Lock the vault: ', lock) : el('p', { className: 'note', textContent: 'The vault is protected by this computer\'s keychain, so it stays open while you are signed in.' }),
      el('p', { textContent: `Sites that never offer to save (${never.length}):` }),
      el('div', { className: 'extlist' }, ...(never.length ? never.map((o) => el('div', { className: 'row' }, el('span', { textContent: o }),
        el('button', { className: 'push', textContent: 'Remove', onclick: async () => { await act('pwForgetNever', o); setTimeout(() => reload(), 100); } })))
        : [el('div', { className: 'empty', textContent: 'None.' })])),
      el('div', { className: 'btnrow' },
        ...(v.mode === 'master' ? [actions('Change Master Password...', changeMaster)] : []),
        actions(v.mode === 'master' ? 'Use Keychain...' : 'Use Master Password...', switchMode),
        actions('Delete Vault...', async () => { if (await act('pwReset')) { await closeOverlay(); setStatus('Password vault deleted.'); } })),
      message);
  };

  const tabs = el('div', { className: 'tabs' });
  const body = el('div', { className: 'pwbody' });
  const paint = () => {
    tabs.replaceChildren(...[['logins', 'Logins'], ['generator', 'Generator'], ['options', 'Options']].map(([id, name]) => {
      const b = el('button', { className: 'tab' + (tab === id ? ' on' : ''), textContent: name });
      b.onclick = () => { tab = id; paint(); };
      return b;
    }));
    body.replaceChildren(tab === 'logins' ? logins : tab === 'generator' ? generatorPane() : options());
    if (tab === 'logins') draw();
  };
  dialog(`Passwords (${entries.length})`, el('div', {}, tabs, body), [['Lock Now', async () => { await act('pwLock'); await closeOverlay(); }], ['Close', closeOverlay]]);
  overlay.querySelector('.dialog').style.width = '640px';
  paint();
}

// A strength meter that reads a password as it is typed.
function meter() {
  const bar = el('div', { className: 'meter' }, el('div'));
  const label = el('span', { className: 'meterlabel' });
  const colours = ['#c4392f', '#d9822b', '#c9b32b', '#6fa83a', '#2f8f3a'];
  return { node: el('div', { className: 'meterrow' }, bar, label), set: (s) => { bar.firstChild.style.width = (s.score + 1) * 20 + '%'; bar.firstChild.style.background = colours[s.score]; label.textContent = `${s.label}`; } };
}
async function strengthOf(pw) { const m = await browser.act('pwStrength', pw); return m; }

function generatorPane(onUse) {
  const opts = { length: 18, lower: true, upper: true, digits: true, symbols: true };
  const out = el('input', { readOnly: true, className: 'mono' });
  const m = meter();
  const regen = async () => { out.value = await act('pwGenerate', opts); m.set(await strengthOf(out.value)); };
  const len = el('input', { type: 'range', min: 8, max: 64, value: opts.length, oninput: (e) => { opts.length = Number(e.target.value); lenLabel.textContent = opts.length; regen(); } });
  const lenLabel = el('b', { textContent: opts.length });
  const chk = (label, key) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: true, onchange: (e) => { opts[key] = e.target.checked; if (!['lower', 'upper', 'digits', 'symbols'].some((k) => opts[k])) { opts.lower = true; } regen(); } }), ' ' + label);
  const pane = el('div', {}, el('div', { className: 'field' }, out), m.node,
    el('p', {}, 'Length: ', lenLabel, ' ', len), chk('a-z', 'lower'), chk('A-Z', 'upper'), chk('0-9', 'digits'), chk('Symbols', 'symbols'),
    el('div', { className: 'btnrow' }, el('button', { className: 'push', textContent: 'New', onclick: regen }),
      el('button', { className: 'push', textContent: 'Copy', onclick: () => navigator.clipboard?.writeText(out.value).catch(() => {}) }),
      ...(onUse ? [el('button', { className: 'push', textContent: 'Use', onclick: () => onUse(out.value) })] : [])));
  regen();
  return pane;
}

// Add or edit one login. This is the only place a saved password is sent to this window.
async function edit(id) {
  const old = id ? await act('pwGet', id) : null;
  if (id && !old) return passwordManager('That login no longer exists.');
  if (!(await openOverlay('dialog'))) return;
  const note = el('p', { className: 'note' });
  const input = (value, props = {}) => el('input', { value: value || '', spellcheck: false, autocomplete: 'off', ...props });
  const site = input(old?.origin, { placeholder: 'https://example.com' });
  const user = input(old?.username);
  const pass = input(old?.password, { type: 'password' });
  const notes = el('textarea', { rows: 3, value: old?.notes || '' });
  const m = meter();
  const check = async () => m.set(await strengthOf(pass.value));
  pass.oninput = check; check();
  const show = el('button', { className: 'push', textContent: 'Show', onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; show.textContent = pass.type === 'password' ? 'Show' : 'Hide'; } });
  const gen = el('button', { className: 'push', textContent: 'Generate', onclick: async () => { pass.value = await act('pwGenerate', {}); pass.type = 'text'; show.textContent = 'Hide'; check(); } });
  const row = (label, ...c) => el('div', { className: 'setting' }, el('label', { textContent: label }), ...c);
  dialog(old ? 'Edit Login' : 'Add Login', el('div', {},
    row('Site', el('div', { className: 'field' }, site)), row('User name', el('div', { className: 'field' }, user)),
    row('Password', el('div', { className: 'field' }, pass), show, gen), m.node, row('Notes', notes), note),
  [['Save', async () => {
    const r = await act('pwSave', { id: old?.id, origin: site.value, username: user.value, password: pass.value, notes: notes.value });
    if (!r.ok) { note.textContent = r.error; return; }
    passwordManager('Saved.');
  }], ['Cancel', () => passwordManager()]]);
}

async function changeMaster() {
  if (!(await openOverlay('dialog'))) return;
  const note = el('p', { className: 'note' });
  const f = (ph) => el('input', { type: 'password', placeholder: ph, autocomplete: 'off' });
  const a = f('Current master password'), b = f('New master password (8 or more)'), c = f('New master password again');
  dialog('Change Master Password', el('div', {}, ...[a, b, c].map((i) => el('div', { className: 'field' }, i)), note),
    [['Change', async () => {
      if (b.value !== c.value) { note.textContent = 'The new passwords are not the same.'; return; }
      const r = await act('pwChangeMaster', a.value, b.value);
      if (!r.ok) { note.textContent = r.error; return; }
      passwordManager('Master password changed.');
    }], ['Cancel', () => passwordManager()]]);
  a.focus();
}

async function switchMode() {
  const v = vaultState();
  const toMaster = v.mode !== 'master';
  if (!toMaster && !v.keychain) return passwordManager('The system keychain is not available on this computer.');
  if (!(await openOverlay('dialog'))) return;
  const note = el('p', { className: 'note' });
  const a = el('input', { type: 'password', placeholder: 'New master password (8 or more)', autocomplete: 'off' });
  const b = el('input', { type: 'password', placeholder: 'Again', autocomplete: 'off' });
  dialog(toMaster ? 'Use a Master Password' : 'Use the System Keychain',
    el('div', {}, el('p', { textContent: toMaster ? 'Your passwords will be re-encrypted with a key made from a master password.' : 'Your passwords will be re-encrypted with a key held by your operating system. Anyone signed in as you on this computer can then open them.' }),
      ...(toMaster ? [el('div', { className: 'field' }, a), el('div', { className: 'field' }, b)] : []), note),
    [['Switch', async () => {
      if (toMaster && a.value !== b.value) { note.textContent = 'The two passwords are not the same.'; return; }
      const r = await act('pwSwitch', toMaster ? 'master' : 'keychain', a.value);
      if (!r.ok) { note.textContent = r.error; return; }
      passwordManager('Protection changed.');
    }], ['Cancel', () => passwordManager()]]);
  a.focus();
}

browser.on('pw-prompt', showInfobar);
