/* global suite, el, tool, sep, dialog, confirmBox, alertBox, menuAt, menuBelow, setStatus, fail, row, debounce, fmtDate, ICONS, close */
// The mail window: accounts, folders, message list, reader and composer.
function startMail() {
  let accounts = [], presets = {}, vaultInfo = {}, accId = '', folders = [], folder = 'INBOX', list = [], found = 0, total = 0, offset = 0, query = '', sel = null, detail = null, loading = 0;
  const foldersPane = el('div', { className: 'pane list', id: 'folders' });
  const listPane = el('div', { className: 'pane', id: 'msglist' });
  const reader = el('div', { className: 'pane', id: 'reader', style: 'overflow:hidden' });
  const search = el('input', { type: 'search', placeholder: 'Search this folder', ariaLabel: 'Search mail' });
  const bar = document.getElementById('appbar');
  const KB = 1024;
  const sizeText = (n) => (n > KB * KB ? (n / KB / KB).toFixed(1) + ' MB' : Math.max(1, Math.round(n / KB)) + ' KB');
  const account = () => accounts.find((a) => a.id === accId);
  const special = (kind) => folders.find((f) => f.special === kind)?.path;

  bar.replaceChildren(
    tool('New Message', 'mail', () => compose()), sep(),
    tool('Reply', '', () => reply(false)), tool('Reply All', '', () => reply(true)), tool('Forward', '', forward), sep(),
    tool('Delete', '', del), tool('Flag', '', () => flagSel('flagged')), tool('Unread', '', () => flagSel('seen', false), 'Mark as unread'),
    tool('Move to...', '', (e) => moveMenu(e.currentTarget)), sep(),
    tool('Refresh', '', () => refresh()), tool('Accounts', '', (e) => menuBelow(e.currentTarget, [
      { label: 'Add Account...', run: () => accountDialog() }, ...(account() ? [{ label: 'Edit Account...', run: () => accountDialog(account()) }, { label: 'Remove Account', run: removeAccount }, '-', { label: 'New Folder...', run: newFolder }] : [])])),
    el('span', { className: 'grow' }), el('span', { className: 'field' }, search));
  document.getElementById('content').replaceChildren(foldersPane, listPane, reader);

  // ---- loading ----
  async function loadAccounts() {
    ({ accounts, presets, vault: vaultInfo } = await suite.call('mailAccounts'));
    if (!accounts.some((a) => a.id === accId)) accId = accounts[0]?.id || '';
    if (!accId) { folders = []; list = []; draw(); drawWelcome(); return; }
    await loadFolders();
    await loadList();
  }

  // Runs a request; if the vault is missing or locked, asks for it and tries once more.
  async function call(name, ...args) {
    let r = await suite.call(name, ...args);
    if (!r.ok && (r.error === 'LOCKED' || r.error === 'NEEDVAULT')) {
      if (await vaultDialog(r.error)) r = await suite.call(name, ...args); else return { ok: false, error: 'The password vault is needed to use your mail password.', silent: true };
    }
    return r;
  }

  function vaultDialog(kind) {
    return new Promise((resolve) => {
      const err = el('div', { className: 'err' });
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      if (kind === 'LOCKED') {
        const pw = el('input', { type: 'password' });
        dialog('Unlock Password Vault', el('div', { className: 'form' }, el('div', { className: 'wide', textContent: 'Your mail passwords are kept in the encrypted password vault. Enter the vault master password.' }), ...row('Master password', pw), el('div', { className: 'wide' }, err)),
          [['Unlock', async () => { const r = await suite.call('mailVaultUnlock', pw.value); if (!r.ok) { err.textContent = r.error; return false; } finish(true); }], ['Cancel', () => finish(false)]]);
        return;
      }
      const mode = el('select', {}, ...(vaultInfo.keychain ? [el('option', { value: 'keychain', textContent: "Use my computer's keychain (no password to type)" })] : []), el('option', { value: 'master', textContent: 'Protect it with a master password' }));
      const pw = el('input', { type: 'password', placeholder: 'At least 8 characters' }), pw2 = el('input', { type: 'password', placeholder: 'Again' });
      dialog('Set Up Password Vault', el('div', { className: 'form' }, el('div', { className: 'wide', textContent: 'Mail passwords are stored encrypted in HyperXplorer\'s password vault, the same one the browser uses. Set it up once.' }), ...row('Protection', mode), ...row('Master password', pw), ...row('Repeat', pw2), el('div', { className: 'wide' }, err)),
        [['Create', async () => {
          if (mode.value === 'master' && (pw.value.length < 8 || pw.value !== pw2.value)) { err.textContent = 'Use at least 8 characters, typed the same twice.'; return false; }
          const r = await suite.call('mailVaultSetup', mode.value, pw.value); if (!r.ok) { err.textContent = r.error; return false; } finish(true);
        }], ['Cancel', () => finish(false)]]);
    });
  }

  async function loadFolders() {
    const r = await call('mailFolders', accId);
    if (!r.ok) { if (!r.silent) setStatus('Could not load folders: ' + r.error); folders = [{ path: 'INBOX', name: 'Inbox', special: '\\Inbox', unseen: 0, depth: 0 }]; return draw(); }
    folders = r.value;
    if (!folders.some((f) => f.path === folder)) folder = folders.find((f) => f.special === '\\Inbox')?.path || folders[0]?.path || 'INBOX';
    draw();
  }

  async function loadList(more = false) {
    if (!accId) return;
    const mine = ++loading;
    setStatus('Loading messages...');
    const r = await call('mailMessages', accId, folder, { offset: more ? list.length : 0, query });
    if (mine !== loading) return;
    if (!r.ok) { setStatus(r.silent ? 'Ready' : 'Could not load messages: ' + r.error); if (!r.silent) listPane.replaceChildren(el('h3', { textContent: folderName() }), el('div', { className: 'empty err', textContent: r.error })); return; }
    list = more ? list.concat(r.value.messages) : r.value.messages;
    found = r.value.found; total = r.value.total;
    setStatus('Ready', `${found} messages${query ? ' found' : ''}, ${list.filter((m) => !m.seen).length} unread shown`);
    draw();
  }
  const refresh = () => Promise.all([loadFolders(), loadList()]);
  const folderName = () => folders.find((f) => f.path === folder)?.name || folder;

  // ---- drawing ----
  function draw() {
    const acc = account();
    const head = el('h3', { textContent: acc ? acc.email : 'Mail' });
    foldersPane.replaceChildren(head, ...(accounts.length > 1 ? [el('select', { onchange: (e) => { accId = e.target.value; folder = 'INBOX'; sel = null; detail = null; loadAccounts(); }, style: 'margin:3px;max-width:96%' }, ...accounts.map((a) => el('option', { value: a.id, textContent: a.email, selected: a.id === accId })))] : []),
      ...folders.map((f) => el('div', { className: 'item' + (f.path === folder ? ' on' : ''), style: `padding-left:${8 + f.depth * 12}px`, onclick: () => { folder = f.path; sel = null; detail = null; query = ''; search.value = ''; list = []; draw(); drawReader(); loadList(); },
        ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const uid = Number(e.dataTransfer.getData('text/plain')); if (uid) moveTo(f.path, [uid]); } },
        el('span', { textContent: f.name }), el('span', { className: 'count', textContent: f.unseen ? String(f.unseen) : '' }))));
    const rows = list.map((m) => {
      const node = el('div', { className: 'msg' + (m.seen ? '' : ' unread') + (sel === m.uid ? ' on' : ''), draggable: true, onclick: () => open(m), ondblclick: () => open(m),
        ondragstart: (e) => e.dataTransfer.setData('text/plain', String(m.uid)),
        oncontextmenu: (e) => { sel = m.uid; open(m); menuAt(e, [{ label: 'Reply', run: () => reply(false) }, { label: 'Forward', run: forward }, '-', { label: m.seen ? 'Mark as Unread' : 'Mark as Read', run: () => flagSel('seen', !m.seen) }, { label: m.flagged ? 'Remove Flag' : 'Flag', run: () => flagSel('flagged') }, { label: 'Delete', run: del }]); } },
        el('span', { className: 'dotu' }), el('span', { className: 'from', textContent: (m.flagged ? '⚑ ' : '') + (m.from || '(unknown)') }), el('span', { className: 'date', textContent: shortDate(m.date) }),
        el('span', { className: 'subject', textContent: (m.attachment ? '📎 ' : '') + (m.subject || '(No subject)') }));
      return node;
    });
    listPane.replaceChildren(el('h3', { textContent: folderName() + (query ? ` - results for "${query}"` : '') }), ...(rows.length ? rows : [el('div', { className: 'empty', textContent: accId ? (loading ? 'Loading...' : query ? 'Nothing found.' : 'This folder is empty.') : '' })]),
      ...(list.length < found ? [el('button', { className: 'push', textContent: 'Load older messages', style: 'margin:6px', onclick: () => loadList(true) })] : []));
  }
  const shortDate = (ms) => { const d = new Date(ms), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.getFullYear() === n.getFullYear() ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleDateString(); };

  function drawWelcome() {
    reader.replaceChildren(el('div', { className: 'empty' }, el('h2', { textContent: 'Welcome to Mail' }), el('p', { textContent: 'Read and send email from Gmail, Outlook, iCloud, Yahoo, Fastmail or any IMAP/SMTP server.' }),
      el('button', { className: 'push', textContent: 'Add Account...', onclick: () => accountDialog() })));
  }

  const nameOf = (a) => (a.name ? `${a.name} <${a.address}>` : a.address);
  function drawReader() {
    if (!detail) { if (accounts.length) reader.replaceChildren(el('div', { className: 'empty', textContent: 'Select a message to read it.' })); return; }
    const d = detail;
    const meta = el('div', { className: 'meta' }, el('b', { textContent: 'From' }), el('span', { textContent: d.from.map(nameOf).join(', ') }), el('b', { textContent: 'To' }), el('span', { textContent: d.to.map(nameOf).join(', ') }),
      ...(d.cc.length ? [el('b', { textContent: 'Cc' }), el('span', { textContent: d.cc.map(nameOf).join(', ') })] : []), el('b', { textContent: 'Date' }), el('span', { textContent: new Date(d.date).toLocaleString() }));
    const parts = [el('div', { id: 'readhead' }, el('h2', { textContent: d.subject || '(No subject)' }), meta)];
    if (d.attachments.length) parts.push(el('div', { className: 'atts' }, ...d.attachments.map((a) => el('button', { className: 'push', title: 'Click to open, right-click to save', textContent: `📎 ${a.filename} (${sizeText(a.size)})`, onclick: async () => fail(await suite.call('mailOpenAttachment', d.key, a.index)), oncontextmenu: (e) => menuAt(e, [{ label: 'Open', run: async () => fail(await suite.call('mailOpenAttachment', d.key, a.index)) }, { label: 'Save As...', run: async () => { const r = await suite.call('mailSaveAttachment', d.key, a.index); if (!fail(r) && r.value) setStatus('Saved to ' + r.value); } }]) }))));
    if (d.html && d.remote) parts.push(el('div', { className: 'banner', textContent: 'Pictures and styles from the internet are blocked to protect your privacy.' }));
    if (d.html) {
      const frame = el('iframe', { id: 'readbody', sandbox: 'allow-same-origin', title: 'Message' });
      frame.srcdoc = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>body{font:14px/1.45 sans-serif;margin:12px;overflow-wrap:anywhere;color:#000;background:#fff}img{max-width:100%;height:auto}a{color:#0645ad}</style>${d.html}`;
      frame.onload = () => { try { frame.contentDocument.addEventListener('click', (e) => { const a = e.target.closest?.('a[href]'); if (!a) return; e.preventDefault(); const h = a.getAttribute('href'); if (/^mailto:/i.test(h)) compose({ to: [{ name: '', address: decodeURIComponent(h.slice(7).split('?')[0]) }] }); else if (/^https?:/i.test(h)) suite.call('openLink', h); }); } catch { /* sandboxed */ } };
      parts.push(frame);
    } else parts.push(el('pre', { id: 'readtext', textContent: d.text }));
    reader.replaceChildren(...parts);
  }

  async function open(m) {
    sel = m.uid;
    draw();
    reader.replaceChildren(el('div', { className: 'empty', textContent: 'Loading...' }));
    const r = await call('mailMessage', accId, folder, m.uid);
    if (sel !== m.uid) return;
    if (!r.ok) { reader.replaceChildren(el('div', { className: 'empty err', textContent: r.error })); return; }
    detail = r.value;
    if (!m.seen) { m.seen = true; const f = folders.find((x) => x.path === folder); if (f && f.unseen) f.unseen--; }
    draw(); drawReader();
  }
  const current = () => list.find((m) => m.uid === sel);

  // ---- actions on messages ----
  async function flagSel(flag, on) {
    const m = current(); if (!m) return;
    const key = flag === 'seen' ? 'seen' : 'flagged';
    const value = on === undefined ? !m[key] : on;
    const r = await call('mailFlag', accId, folder, [m.uid], flag, value);
    if (!fail(r)) { m[key] = value; draw(); loadFolders(); }
  }
  async function del() {
    const m = current(); if (!m) return;
    const r = await call('mailDelete', accId, folder, [m.uid]);
    if (fail(r)) return;
    list = list.filter((x) => x.uid !== m.uid); sel = null; detail = null; draw(); drawReader(); loadFolders();
    setStatus(r.value.trashed ? 'Moved to Trash' : 'Deleted');
  }
  async function moveTo(dest, uids) {
    const r = await call('mailMove', accId, folder, uids, dest);
    if (fail(r)) return;
    list = list.filter((x) => !uids.includes(x.uid)); if (uids.includes(sel)) { sel = null; detail = null; drawReader(); }
    draw(); loadFolders(); setStatus('Moved');
  }
  function moveMenu(button) { const m = current(); if (!m) return; menuBelow(button, folders.filter((f) => f.path !== folder).map((f) => ({ label: f.name, run: () => moveTo(f.path, [m.uid]) }))); }
  async function newFolder() {
    const name = el('input', { type: 'text' });
    dialog('New Folder', el('div', { className: 'form' }, ...row('Name', name)), [['Create', async () => { if (!name.value.trim()) return false; fail(await call('mailCreateFolder', accId, name.value)); loadFolders(); }], ['Cancel']]);
  }

  // ---- accounts ----
  async function removeAccount() {
    const a = account();
    if (a && await confirmBox('Remove Account', `Remove ${a.email} from Mail? Messages stay on the server. The saved password is deleted.`, 'Remove')) { await suite.call('mailRemoveAccount', a.id); accId = ''; await loadAccounts(); }
  }

  function accountDialog(a) {
    const o = a || { preset: 'gmail', imap: { port: 993, secure: true }, smtp: { port: 465, secure: true } };
    const preset = el('select', {}, ...Object.entries(presets).map(([k, p]) => el('option', { value: k, textContent: p.label, selected: k === o.preset })));
    const name = el('input', { type: 'text', value: o.name || '', placeholder: 'Your name' }), email = el('input', { type: 'text', value: o.email || '', placeholder: 'you@example.com' });
    const user = el('input', { type: 'text', value: a?.user && a.user !== a.email ? a.user : '', placeholder: 'Same as the email address' });
    const pass = el('input', { type: 'password', placeholder: a ? 'Leave empty to keep the saved password' : 'App password or password' });
    const ih = el('input', { type: 'text', value: o.imap.host || '' }), ip = el('input', { type: 'number', value: o.imap.port, style: 'width:80px' }), isec = el('select', {}, el('option', { value: 'ssl', textContent: 'SSL/TLS', selected: o.imap.secure !== false }), el('option', { value: 'starttls', textContent: 'STARTTLS', selected: o.imap.secure === false }));
    const sh = el('input', { type: 'text', value: o.smtp.host || '' }), sp = el('input', { type: 'number', value: o.smtp.port, style: 'width:80px' }), ssec = el('select', {}, el('option', { value: 'ssl', textContent: 'SSL/TLS', selected: !!o.smtp.secure }), el('option', { value: 'starttls', textContent: 'STARTTLS', selected: !o.smtp.secure }));
    const sig = el('textarea', { value: o.signature || '', placeholder: 'Added to the end of new messages', style: 'min-height:50px' });
    const note = el('div', { className: 'wide', style: 'opacity:.8;font-size:.9em;user-select:text' });
    const err = el('div', { className: 'err' });
    const fill = () => { const p = presets[preset.value]; note.textContent = p.note; if (!a || preset.value !== o.preset) { ih.value = p.imap.host; ip.value = p.imap.port; isec.value = p.imap.secure ? 'ssl' : 'starttls'; sh.value = p.smtp.host; sp.value = p.smtp.port; ssec.value = p.smtp.secure ? 'ssl' : 'starttls'; } };
    preset.onchange = () => { o.preset = null; fill(); }; fill();
    const form = el('div', { className: 'form' }, ...row('Provider', preset), note, ...row('Your name', name), ...row('Email', email), ...row('Password', pass), ...row('User name', user),
      ...row('Incoming (IMAP)', el('div', { style: 'display:flex;gap:4px' }, ih, ip, isec)), ...row('Outgoing (SMTP)', el('div', { style: 'display:flex;gap:4px' }, sh, sp, ssec)), ...row('Signature', sig), el('div', { className: 'wide' }, err));
    dialog(a ? 'Edit Account' : 'Add Account', form, [['Save', async () => {
      err.textContent = 'Checking the settings...';
      const r = await call('mailSaveAccount', { ...(a ? { id: a.id } : {}), preset: preset.value, name: name.value, email: email.value, user: user.value || email.value, signature: sig.value,
        imap: { host: ih.value, port: ip.value, secure: isec.value === 'ssl' }, smtp: { host: sh.value, port: sp.value, secure: ssec.value === 'ssl' } }, pass.value);
      if (!r.ok) { err.textContent = r.silent ? '' : r.error; return false; }
      accId = r.value.id; await loadAccounts();
    }], ['Cancel']], 'wide');
  }

  // ---- composing ----
  const parseAddrs = (text) => text.split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((s) => { const m = /^(.*?)\s*<([^>]+)>$/.exec(s); return m ? { name: m[1].replace(/^"|"$/g, ''), address: m[2].trim() } : { name: '', address: s }; });
  const addrText = (l) => l.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ');
  const quote = (d) => `\n\nOn ${new Date(d.date).toLocaleString()}, ${d.from.map(nameOf).join(', ')} wrote:\n` + (d.text || '').split('\n').map((l) => '> ' + l).join('\n');
  function reply(all) {
    if (!detail) return;
    const d = detail, me = account()?.email.toLowerCase();
    const to = (d.replyTo.length ? d.replyTo : d.from);
    const cc = all ? [...d.to, ...d.cc].filter((a) => a.address.toLowerCase() !== me && !to.some((t) => t.address === a.address)) : [];
    compose({ to, cc, subject: /^re:/i.test(d.subject) ? d.subject : 'Re: ' + d.subject, body: quote(d), inReplyTo: d.messageId, references: [...d.references, d.messageId].filter(Boolean) });
  }
  function forward() {
    if (!detail) return;
    const d = detail;
    compose({ subject: /^fwd?:/i.test(d.subject) ? d.subject : 'Fwd: ' + d.subject, body: `\n\n---------- Forwarded message ----------\nFrom: ${d.from.map(nameOf).join(', ')}\nDate: ${new Date(d.date).toLocaleString()}\nSubject: ${d.subject}\nTo: ${d.to.map(nameOf).join(', ')}\n\n${d.text}` });
  }

  // An address box that suggests people from the address book as you type.
  function addressBox(value) {
    const input = el('input', { type: 'text', value, autocomplete: 'off' });
    const box = el('div', { style: 'position:relative;flex:1;display:flex' }, input);
    let items = [], at = -1, menu = null;
    const hide = () => { menu?.remove(); menu = null; items = []; at = -1; };
    const choose = (s) => { const parts = input.value.split(/[,;]/); parts.pop(); parts.push(' ' + (s.name ? `${s.name} <${s.email}>` : s.email)); input.value = parts.map((p) => p.trim()).filter(Boolean).join(', ') + ', '; hide(); input.focus(); };
    input.oninput = debounce(async () => {
      const token = input.value.split(/[,;]/).pop().trim();
      if (token.length < 1) return hide();
      items = await suite.call('contactSuggest', token);
      menu?.remove(); at = -1;
      if (!items.length) return;
      menu = el('div', { className: 'suggest', style: 'left:0' }, ...items.map((s, i) => el('div', { textContent: s.name && s.name !== s.email ? `${s.name} <${s.email}>` : s.email, onmousedown: (e) => { e.preventDefault(); choose(s); } })));
      box.append(menu);
    }, 120);
    input.onkeydown = (e) => {
      if (!menu) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; [...menu.children].forEach((c, i) => c.classList.toggle('on', i === at)); }
      else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); choose(items[at]); } else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
    };
    input.onblur = () => setTimeout(hide, 150);
    box.input = input;
    return box;
  }

  function compose(init = {}) {
    if (!accounts.length) { accountDialog(); return; }
    const from = el('select', {}, ...accounts.map((a) => el('option', { value: a.id, textContent: a.name ? `${a.name} <${a.email}>` : a.email, selected: a.id === accId })));
    const to = addressBox(addrText(init.to || [])), cc = addressBox(addrText(init.cc || [])), bcc = addressBox('');
    const subject = el('input', { type: 'text', value: init.subject || '' });
    const files = [];
    const fileRow = el('div', { className: 'atts', style: 'background:transparent;padding:0' });
    const drawFiles = () => fileRow.replaceChildren(...files.map((f, i) => el('button', { className: 'push', title: 'Remove', textContent: `📎 ${f.name} (${sizeText(f.size)}) ×`, onclick: () => { files.splice(i, 1); drawFiles(); } })));
    const sigText = () => { const s = accounts.find((a) => a.id === from.value)?.signature; return s ? `\n\n-- \n${s}` : ''; };
    const body = el('textarea', { value: (init.body || '') + sigText() });
    body.setSelectionRange(0, 0);
    const line = (label, node) => el('div', { className: 'line' }, el('label', { textContent: label }), node);
    const err = el('div', { className: 'err' });
    const form = el('div', { className: 'compose', style: 'padding:0;min-height:380px' }, line('From', from), line('To', to), line('Cc', cc), line('Bcc', bcc), line('Subject', subject),
      el('div', { className: 'line' }, el('label'), el('button', { className: 'tool', textContent: '📎 Attach...', onclick: async () => { const picked = await suite.call('mailPickFiles'); files.push(...picked); drawFiles(); } }), fileRow), body, err);
    dialog('New Message', form, [['Send', async () => {
      err.textContent = 'Sending...';
      const r = await call('mailSend', from.value, { to: parseAddrs(to.input.value), cc: parseAddrs(cc.input.value), bcc: parseAddrs(bcc.input.value), subject: subject.value, text: body.value, attachments: files.map((f) => f.path), inReplyTo: init.inReplyTo, references: init.references });
      if (!r.ok) { err.textContent = r.silent ? '' : r.error; return false; }
      setStatus(r.value.saved ? 'Message sent.' : 'Message sent (a copy could not be saved to the Sent folder).');
      if (folders.find((f) => f.path === folder)?.special === '\\Sent') loadList();
    }], ['Cancel']], 'huge');
    (init.to?.length ? body : to.input).focus();
  }

  search.onkeydown = (e) => { if (e.key === 'Enter') { query = search.value.trim(); list = []; draw(); loadList(); } else if (e.key === 'Escape' && query) { search.value = ''; query = ''; loadList(); } };
  suite.on('compose', (p) => compose(p || {}));
  suite.on('changed', (what) => { if (what === 'mail') loadAccounts(); });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dialog') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === 'Delete') del();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); compose(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') { e.preventDefault(); reply(e.shiftKey); }
    else if (e.key === 'F5') refresh();
  });
  setInterval(() => { if (accId && !document.querySelector('.dialog') && document.hasFocus() && !query) refresh(); }, 180000);
  drawWelcome();
  loadAccounts().then(async () => { const p = await suite.call('mailPending'); if (p) compose(p); });
}
