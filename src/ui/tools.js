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
