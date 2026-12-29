/* global suite, el, tool, sep, dialog, confirmBox, alertBox, menuAt, menuBelow, setStatus, fail, debounce, row, ICONS */
// The address book window.
function startContacts() {
  let contacts = [], groups = [], group = '', query = '', selected = new Set(), current = null;
  const search = el('input', { type: 'search', placeholder: 'Search contacts', ariaLabel: 'Search contacts' });
  const groupList = el('div', { className: 'pane list', id: 'groups' });
  const peopleList = el('div', { className: 'pane list', id: 'people' });
  const card = el('div', { className: 'pane card' });
  groupList.style.width = '170px'; groupList.style.flex = 'none';
  peopleList.style.width = '300px'; peopleList.style.flex = 'none';
  card.style.flex = '1';

  const bar = document.getElementById('appbar');
  bar.replaceChildren(
    tool('New Contact', 'contacts', () => edit()), tool('New Group', '', newGroup, 'Add a group'),
    sep(), tool('Delete', '', removeSelected), sep(),
    tool('Import...', 'open', () => importFile(), 'Import .vcf or .csv (Google, Outlook)'),
    tool('Export...', 'save', (e) => menuBelow(e.currentTarget, [
      { label: 'All contacts as vCard (.vcf)', run: () => exportFile('vcf') }, { label: 'All contacts as CSV', run: () => exportFile('csv') }, '-',
      { label: 'Selected as vCard (.vcf)', disabled: !selected.size, run: () => exportFile('vcf', [...selected]) }]), 'Export contacts'),
    el('span', { className: 'grow' }), el('span', { className: 'field' }, search));
  document.getElementById('content').replaceChildren(groupList, peopleList, card);

  const visible = () => {
    const q = query.toLowerCase();
    return contacts.filter((c) => (!group || c.categories.includes(group))
      && (!q || [c.name, c.org, c.notes, ...c.emails.map((e) => e.value), ...c.phones.map((p) => p.value)].some((s) => String(s || '').toLowerCase().includes(q))))
      .sort((a, b) => (a.last || a.name).localeCompare(b.last || b.name) || a.name.localeCompare(b.name));
  };

  async function load() {
    ({ contacts, groups } = await suite.call('contactList'));
    if (group && !groups.some((g) => g.name === group)) group = '';
    selected = new Set([...selected].filter((id) => contacts.some((c) => c.id === id)));
    draw();
  }

  function draw() {
    const item = (label, name, count) => el('div', { className: 'item' + (group === name ? ' on' : ''), onclick: () => { group = name; draw(); },
      oncontextmenu: (e) => name && menuAt(e, [{ label: 'Rename Group...', run: () => renameGroup(name) }, { label: 'Delete Group', run: () => deleteGroup(name) }]) },
      el('span', { textContent: label }), el('span', { className: 'count', textContent: String(count) }));
    groupList.replaceChildren(el('h3', { textContent: 'Groups' }), item('All Contacts', '', contacts.length), ...groups.map((g) => item(g.name, g.name, g.count)));
    const list = visible();
    peopleList.replaceChildren(el('h3', { textContent: group || 'All Contacts' }),
      ...(list.length ? list.map((c) => el('div', { className: 'item' + (selected.has(c.id) ? ' on' : ''), onclick: (e) => pick(c, e), ondblclick: () => edit(c),
        oncontextmenu: (e) => { pick(c, e, true); menuAt(e, [{ label: 'Edit...', run: () => edit(c) }, { label: 'Send Email', disabled: !c.emails.length, run: () => mailTo(c) }, '-', { label: 'Delete', run: removeSelected }]); } },
        el('span', { textContent: c.name || '(No name)' }), el('small', { textContent: c.emails[0]?.value || c.phones[0]?.value || c.org || '' })))
        : [el('div', { className: 'empty', textContent: contacts.length ? 'No contacts match.' : 'No contacts yet. Use New Contact or Import.' })]));
    current = selected.size === 1 ? contacts.find((c) => c.id === [...selected][0]) : null;
    drawCard();
    setStatus('Ready', `${list.length} of ${contacts.length} contacts`);
  }

  function pick(c, e, keep) {
    if (e.ctrlKey || e.metaKey) { selected.has(c.id) ? selected.delete(c.id) : selected.add(c.id); }
    else if (!(keep && selected.has(c.id))) selected = new Set([c.id]);
    draw();
  }

  function drawCard() {
    if (!current) { card.replaceChildren(el('div', { className: 'empty', textContent: selected.size > 1 ? `${selected.size} contacts selected` : 'Select a contact to see its details.' })); return; }
    const c = current;
    const dl = el('dl');
    const add = (k, ...v) => { if (v.some((x) => x && (x.textContent !== '' ))) dl.append(el('dt', { textContent: k }), el('dd', {}, ...v)); };
    for (const e of c.emails) add(`Email (${e.type})`, el('a', { textContent: e.value, onclick: () => mailTo(c, e.value) }));
    for (const p of c.phones) add(`Phone (${p.type})`, el('span', { textContent: p.value }));
    for (const a of c.addresses) add(`Address (${a.type})`, el('span', { textContent: a.value }));
    if (c.birthday) add('Birthday', el('span', { textContent: new Date(c.birthday + 'T00:00').toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }) }));
    if (c.url) add('Website', el('a', { textContent: c.url, onclick: () => suite.call('openLink', c.url) }));
    if (c.categories.length) add('Groups', el('span', { textContent: c.categories.join(', ') }));
    if (c.notes) add('Notes', el('span', { textContent: c.notes, style: 'white-space:pre-wrap' }));
    card.replaceChildren(el('div', {}, el('h2', { textContent: c.name || '(No name)' }), el('div', { textContent: [c.title, c.org].filter(Boolean).join(' at ') })), dl,
      el('div', { className: 'actions' }, el('button', { className: 'push', textContent: 'Edit...', onclick: () => edit(c) }),
        el('button', { className: 'push', textContent: 'Send Email', disabled: !c.emails.length, onclick: () => mailTo(c) })));
  }

  function mailTo(c, address) { suite.call('mailCompose', { to: [{ name: c.name, address: address || c.emails[0]?.value }] }).then((r) => { if (r?.ok === false) alertBox('Mail', r.error); }); }

  // Several values of one kind (emails, phones, addresses), one per line.
  function multi(values, types, placeholder) {
    const box = el('div', { className: 'multi' });
    const add = (v = { type: types[0], value: '' }) => {
      const sel = el('select', {}, ...types.map((t) => el('option', { value: t, textContent: t, selected: t === v.type })));
      if (!types.includes(v.type)) sel.append(el('option', { value: v.type, textContent: v.type, selected: true }));
      const line = el('div', { className: 'line' }, sel, el('input', { type: 'text', value: v.value, placeholder }), el('button', { className: 'tool', textContent: '×', title: 'Remove', onclick: () => line.remove() }));
      box.append(line);
    };
    (values.length ? values : [undefined]).forEach(add);
    box.append(el('button', { className: 'tool', textContent: '+ Add', onclick: (e) => { add(); box.append(e.currentTarget); } }));
    box.read = () => [...box.querySelectorAll('.line')].map((l) => ({ type: l.querySelector('select').value, value: l.querySelector('input').value.trim() })).filter((x) => x.value);
    return box;
  }

  function edit(c) {
    const o = c || { emails: [], phones: [], addresses: [], categories: group ? [group] : [] };
    const f = (k, type = 'text') => el('input', { type, value: o[k] || '' });
    const first = f('first'), last = f('last'), org = f('org'), title = f('title'), bday = f('birthday', 'date'), url = f('url');
    const emails = multi(o.emails, ['home', 'work', 'other'], 'name@example.com');
    const phones = multi(o.phones, ['cell', 'home', 'work', 'other'], 'Phone number');
    const addrs = multi(o.addresses, ['home', 'work', 'other'], 'Street, city, country');
    const grp = el('input', { type: 'text', value: (o.categories || []).join(', '), placeholder: 'Friends, Work' });
    const notes = el('textarea', { value: o.notes || '' });
    const err = el('div', { className: 'err' });
    const form = el('div', { className: 'form' }, ...row('First name', first), ...row('Last name', last), ...row('Company', org), ...row('Job title', title),
      ...row('Email', emails), ...row('Phone', phones), ...row('Address', addrs), ...row('Birthday', bday), ...row('Website', url), ...row('Groups', grp), ...row('Notes', notes), el('div', { className: 'wide' }, err));
    dialog(c ? 'Edit Contact' : 'New Contact', form, [['Save', async () => {
      const r = await suite.call('contactSave', { ...o, first: first.value.trim(), last: last.value.trim(), name: [first.value.trim(), last.value.trim()].filter(Boolean).join(' ') || o.name || '',
        org: org.value, title: title.value, emails: emails.read(), phones: phones.read(), addresses: addrs.read(), birthday: bday.value, url: url.value,
        categories: grp.value.split(',').map((s) => s.trim()).filter(Boolean), notes: notes.value });
      if (!r.ok) { err.textContent = r.error; return false; }
      selected = new Set([r.value.id]);
    }], ['Cancel']], 'wide');
  }

  async function removeSelected() {
    if (!selected.size) return;
    if (await confirmBox('Delete Contacts', selected.size === 1 ? `Delete ${current?.name || 'this contact'}?` : `Delete ${selected.size} contacts?`, 'Delete')) { await suite.call('contactDelete', [...selected]); selected.clear(); }
  }

  function newGroup() {
    const name = el('input', { type: 'text' });
    dialog('New Group', el('div', { className: 'form' }, ...row('Name', name), el('div', { className: 'wide', textContent: 'Groups are labels. Add a contact to the group from its Groups box, or drop contacts in by selecting them and using the right-click menu.', style: 'opacity:.75;font-size:.9em' })), [['Create', async () => {
      const n = name.value.trim(); if (!n) return false;
      const ids = [...selected]; // a new group starts with the selected contacts
      for (const id of ids) { const c = contacts.find((x) => x.id === id); if (c && !c.categories.includes(n)) await suite.call('contactSave', { ...c, categories: [...c.categories, n] }); }
      group = n; await load();
    }], ['Cancel']]);
  }
  async function renameGroup(name) {
    const input = el('input', { type: 'text', value: name });
    dialog('Rename Group', el('div', { className: 'form' }, ...row('Name', input)), [['Rename', async () => {
      const n = input.value.trim(); if (!n) return false;
      for (const c of contacts.filter((x) => x.categories.includes(name))) await suite.call('contactSave', { ...c, categories: c.categories.map((g) => (g === name ? n : g)) });
      group = n; await load();
    }], ['Cancel']]);
  }
  async function deleteGroup(name) {
    if (!(await confirmBox('Delete Group', `Remove the group "${name}"? The contacts stay in your address book.`, 'Delete'))) return;
    for (const c of contacts.filter((x) => x.categories.includes(name))) await suite.call('contactSave', { ...c, categories: c.categories.filter((g) => g !== name) });
    group = ''; await load();
  }

  async function importFile() {
    const r = await suite.call('contactImport');
    if (fail(r) || !r.value) return;
    setStatus(`Imported ${r.value.added} new contacts, merged ${r.value.merged} into existing ones.`);
  }
  async function exportFile(kind, ids) { const r = await suite.call('contactExport', kind, ids); if (!fail(r) && r.value) setStatus('Exported to ' + r.value); }

  search.oninput = debounce(() => { query = search.value; draw(); }, 120);
  suite.on('changed', (what) => { if (what === 'contacts') load(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' && document.activeElement === document.body) removeSelected();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); edit(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); search.focus(); }
  });
  load();
}
