/* global act, el, dialog, openOverlay, closeOverlay, overlay */
// Remembered site permissions: what a site was allowed or blocked from doing with "Remember my choice".

const PERMISSION_NAMES = { media: 'Camera and microphone', geolocation: 'Location', notifications: 'Notifications', 'clipboard-read': 'Clipboard (reading)' };

async function sitePermissions(note = '') {
  if (!(await openOverlay('dialog'))) return;
  const items = await act('permList');
  let sel = -1;
  const list = el('div', { className: 'extlist pwlist' });
  const message = el('p', { className: 'note', textContent: note });
  const draw = () => {
    list.replaceChildren(...(items.length ? items.map((p, i) => {
      const row = el('div', { className: 'row pwrow' + (sel === i ? ' on' : ''), tabIndex: 0 },
        el('span', { textContent: p.origin }), el('span', { textContent: PERMISSION_NAMES[p.permission] || p.permission }), el('span', { textContent: p.value === 'allow' ? 'Allowed' : 'Blocked' }));
      row.onclick = () => { sel = i; draw(); };
      return row;
    }) : [el('div', { className: 'empty', textContent: 'No remembered choices. Tick "Remember my choice" when a site asks.' })]));
  };
  draw();
  const btn = (text, fn) => el('button', { className: 'push', textContent: text, onclick: fn });
  dialog('Site Permissions', el('div', {}, list,
    el('div', { className: 'btnrow' },
      btn('Forget', async () => { if (sel < 0) { message.textContent = 'Select a site first.'; return; } await act('permRemove', items[sel].key); sitePermissions('Forgotten. The site will ask again.'); }),
      btn('Forget All', async () => { await act('permClear'); sitePermissions('All choices forgotten.'); })), message),
  [['Close', closeOverlay]]);
  overlay.querySelector('.dialog').style.width = '560px';
}

// ---- cookies and site data ------------------------------------------------------------------------------

async function cookieManager(note = '', pick = '') {
  if (!(await openOverlay('dialog'))) return;
  const sites = await act('cookieList');
  let sel = pick;
  const message = el('p', { className: 'note', textContent: note });
  const search = el('input', { placeholder: 'Search sites', spellcheck: false });
  const list = el('div', { className: 'extlist pwlist' });
  const detail = el('div', { className: 'extlist', style: 'height:90px;max-height:90px' });
  const btn = (text, fn) => el('button', { className: 'push', textContent: text, onclick: fn });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const rows = sites.filter((s) => !q || s.domain.toLowerCase().includes(q));
    list.replaceChildren(...(rows.length ? rows.map((s) => {
      const row = el('div', { className: 'row pwrow' + (sel === s.domain ? ' on' : ''), tabIndex: 0 }, el('span', { textContent: s.domain }), el('span', { className: 'flag', textContent: `${s.count} cookie${s.count === 1 ? '' : 's'}` }));
      row.onclick = () => { sel = s.domain; draw(); };
      return row;
    }) : [el('div', { className: 'empty', textContent: sites.length ? 'No matches.' : 'No cookies stored.' })]));
    const site = sites.find((s) => s.domain === sel);
    detail.replaceChildren(...(site ? site.cookies.map((c) => el('div', { className: 'row' },
      el('span', { textContent: `${c.name}${c.secure ? '  (secure)' : ''}${c.session ? '  (this session)' : ''}` }),
      btn('Remove', async () => { await act('cookieRemove', c.domain, c.path, c.name, c.secure); cookieManager('Cookie removed.', sel); }))) : [el('div', { className: 'empty', textContent: 'Select a site to see its cookies.' })]));
  };
  search.oninput = draw; draw();
  dialog(`Cookies and Site Data (${sites.length} sites)`, el('div', {}, el('div', { className: 'field' }, search), list, detail,
    el('div', { className: 'btnrow' },
      btn('Delete Site Data', async () => { if (!sel) { message.textContent = 'Select a site first.'; return; } await act('cookieClearSite', sel); cookieManager(`Deleted cookies and stored data for ${sel}.`); }),
      btn('Delete All Cookies', async () => { await act('cookieClearAll'); cookieManager('All cookies deleted.'); })), message),
  [['Close', closeOverlay]]);
  overlay.querySelector('.dialog').style.width = '560px';
}

// ---- what is known about the page on screen ------------------------------------------------------------

async function siteInfo() {
  const info = await act('siteInfo');
  if (!info) return;
  if (!(await openOverlay('dialog'))) return;
  const line = (label, value) => el('div', { className: 'setting' }, el('b', { textContent: label }), el('span', { textContent: value }));
  const body = el('div', {});
  if (info.kind === 'internal' || info.kind === 'file') {
    body.append(el('p', { textContent: info.kind === 'file' ? 'This page is a file on this computer. It has no web connection.' : 'This is a page that HyperXplorer shows itself.' }));
  } else {
    body.append(
      line('Address', info.url.length > 70 ? info.url.slice(0, 70) + '…' : info.url),
      line('Connection', info.kind === 'secure' ? 'Encrypted (HTTPS). Others on the network cannot read what you send.' : 'Not encrypted (HTTP). Do not enter passwords or personal details.'),
      line('Cookies', info.private ? 'Private tab: nothing is kept after it closes.' : `${info.cookies} stored for this site`),
      line('Trackers', `${info.blocked} blocked on this page`),
      line('HTTPS-only', info.httpsOnly ? 'On' : 'Off (Internet Options > Privacy)'),
      el('p', { textContent: info.perms.length ? 'Remembered permissions for this site:' : 'No remembered permissions for this site.' }),
      ...info.perms.map((p) => el('div', { className: 'row' }, el('span', { textContent: `${PERMISSION_NAMES[p.permission] || p.permission}: ${p.value === 'allow' ? 'allowed' : 'blocked'}` }),
        el('button', { className: 'push', textContent: 'Forget', onclick: async () => { await act('permRemove', p.key); await closeOverlay(); siteInfo(); } }))));
  }
  const buttons = [['Close', closeOverlay]];
  if (info.host && !info.private) buttons.unshift(['Cookies and Site Data...', async () => { await closeOverlay(); cookieManager('', info.host.replace(/^www\./, '')); }]);
  dialog('Site Information', body, buttons);
}
