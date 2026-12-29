/* global suite, el, tool, sep, dialog, confirmBox, alertBox, menuAt, menuBelow, setStatus, fail, row, dayText, parseDay, timeText, fmtTime, fmtDate, pad2 */
// The calendar window: month, week, day and agenda views.
function startCalendar() {
  const DAY = 86400000;
  const REMINDERS = [['None', ''], ['At the start', '0'], ['5 minutes before', '5'], ['10 minutes before', '10'], ['15 minutes before', '15'], ['30 minutes before', '30'], ['1 hour before', '60'], ['1 day before', '1440'], ['1 week before', '10080']];
  const PALETTE = ['#3b78c4', '#c4392f', '#2f8f3a', '#b8860b', '#7b4fb3', '#d2691e', '#1f8f8f', '#a0527c'];
  let view = 'month', anchor = startOfDay(new Date()), cals = [], defaultCal = '', items = [];
  const main = el('div', { className: 'pane', id: 'calmain' });
  const side = el('div', { className: 'pane', id: 'calside' });
  const titleEl = el('b', { style: 'margin:0 10px;min-width:170px;display:inline-block' });
  const viewBtns = {};
  const bar = document.getElementById('appbar');

  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const weekStart = (d) => addDays(startOfDay(d), -d.getDay());

  bar.replaceChildren(
    tool('New Event', 'calendar', () => editEvent(null, anchor)), sep(),
    tool('Today', '', () => go(startOfDay(new Date()))), tool('◀', '', () => step(-1), 'Previous'), tool('▶', '', () => step(1), 'Next'), titleEl, sep(),
    ...[['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['agenda', 'Agenda']].map(([v, l]) => (viewBtns[v] = tool(l, '', () => { view = v; refresh(); }))),
    el('span', { className: 'grow' }),
    tool('Calendars', '', (e) => menuBelow(e.currentTarget, [
      { label: 'New Calendar...', run: () => editCalendar() }, { label: 'Subscribe to Calendar (.ics link)...', run: subscribe }, '-',
      { label: 'Import Events (.ics)...', run: importICS }, { label: 'Export All Events (.ics)...', run: () => exportICS('') }])));
  document.getElementById('content').replaceChildren(side, main);

  function range() {
    if (view === 'month') { const s = weekStart(new Date(anchor.getFullYear(), anchor.getMonth(), 1)); return [s, addDays(s, 42)]; }
    if (view === 'week') { const s = weekStart(anchor); return [s, addDays(s, 7)]; }
    if (view === 'day') return [anchor, addDays(anchor, 1)];
    return [anchor, addDays(anchor, 60)];
  }
  function step(n) {
    if (view === 'month') go(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1));
    else go(addDays(anchor, n * (view === 'week' ? 7 : view === 'day' ? 1 : 30)));
  }
  function go(d) { anchor = d; refresh(); }

  async function loadCals() { ({ calendars: cals, defaultCal } = await suite.call('calList')); }
  async function refresh() {
    if (!cals.length) await loadCals();
    const [from, to] = range();
    items = await suite.call('calRange', from.getTime(), to.getTime());
    for (const [v, b] of Object.entries(viewBtns)) b.classList.toggle('on', v === view);
    titleEl.textContent = view === 'month' ? anchor.toLocaleDateString([], { month: 'long', year: 'numeric' })
      : view === 'day' ? fmtDate(anchor.getTime(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
      : view === 'week' ? `${fmtDate(from.getTime(), { month: 'short', day: 'numeric' })} - ${fmtDate(addDays(to, -1).getTime(), { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Upcoming';
    drawSide();
    ({ month: drawMonth, week: () => drawGrid(7), day: () => drawGrid(1), agenda: drawAgenda })[view]();
    setStatus('Ready', `${items.length} events shown`);
  }

  const chip = (o, timed) => {
    const c = el('span', { className: 'chip' + (timed ? ' timed' : ''), title: `${o.title}${o.location ? ' - ' + o.location : ''}`, textContent: (timed ? fmtTime(o.start) + ' ' : '') + (o.title || '(No title)'), onclick: (e) => { e.stopPropagation(); open(o); } });
    c.style.background = o.color; c.style.setProperty('--c', o.color);
    c.oncontextmenu = (e) => { e.stopPropagation(); menuAt(e, [{ label: 'Open', run: () => open(o) }, { label: 'Delete', run: () => remove(o) }]); };
    return c;
  };
  const onDay = (o, d) => { const s = d.getTime(), e = s + DAY; return o.start < e && (o.end > s || o.start === s); };

  function drawMonth() {
    const [from] = range();
    const grid = el('div', { className: 'month' });
    const names = [...Array(7)].map((_, i) => addDays(from, i).toLocaleDateString([], { weekday: 'short' }));
    names.forEach((n) => grid.append(el('div', { className: 'dow', textContent: n })));
    grid.style.gridTemplateRows = 'auto repeat(6, 1fr)';
    for (let i = 0; i < 42; i++) {
      const d = addDays(from, i);
      const cell = el('div', { className: 'cell-day' + (d.getMonth() !== anchor.getMonth() ? ' other' : '') + (sameDay(d, new Date()) ? ' today' : '') + (sameDay(d, anchor) ? ' sel' : ''),
        onclick: () => { anchor = d; refresh(); }, ondblclick: () => editEvent(null, d) });
      cell.append(el('span', { className: 'num', textContent: String(d.getDate()) }));
      const list = items.filter((o) => onDay(o, d));
      list.slice(0, 3).forEach((o) => cell.append(chip(o, !o.allDay)));
      if (list.length > 3) cell.append(el('div', { className: 'more', textContent: `+${list.length - 3} more`, onclick: (e) => { e.stopPropagation(); anchor = d; view = 'day'; refresh(); } }));
      grid.append(cell);
    }
    main.style.overflow = 'hidden';
    main.replaceChildren(grid);
  }

  function drawGrid(days) {
    const start = days === 7 ? weekStart(anchor) : anchor;
    const cols = [...Array(days)].map((_, i) => addDays(start, i));
    const tpl = `calc(54px * var(--ts)) repeat(${days}, 1fr)`;
    const head = el('div', { className: 'tg-head' }, el('div'), ...cols.map((d) => el('div', { className: sameDay(d, new Date()) ? 'today' : '', textContent: d.toLocaleDateString([], { weekday: 'short', day: 'numeric' }), onclick: () => { anchor = d; view = 'day'; refresh(); } })));
    head.style.gridTemplateColumns = tpl;
    const allday = el('div', { className: 'tg-allday' }, el('div'), ...cols.map((d) => el('div', {}, ...items.filter((o) => (o.allDay || o.end - o.start >= DAY) && onDay(o, d)).map((o) => chip(o, false)))));
    allday.style.gridTemplateColumns = tpl;
    const hours = el('div', { className: 'tg-hours' }, ...[...Array(24)].map((_, h) => el('div', { textContent: h ? new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' }) : '' })));
    const body = el('div', { className: 'tg-body' }, hours);
    body.style.gridTemplateColumns = tpl;
    cols.forEach((d) => {
      const col = el('div', { className: 'tg-col', ondblclick: (e) => { const r = col.getBoundingClientRect(); const min = Math.floor(((e.clientY - r.top) / r.height) * 24) * 60; editEvent(null, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min)); } });
      col.style.height = 'calc(1152px * var(--ts))';
      const evs = items.filter((o) => !o.allDay && o.end - o.start < DAY && onDay(o, d)).map((o) => ({ o, s: Math.max(o.start, d.getTime()), e: Math.min(Math.max(o.end, o.start + 20 * 60000), d.getTime() + DAY) }));
      // Events that overlap share the width of the column.
      const lanes = [];
      for (const ev of evs) { let l = lanes.findIndex((end) => end <= ev.s); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = ev.e; ev.lane = l; }
      for (const ev of evs) {
        const n = Math.max(1, ...evs.filter((x) => x.s < ev.e && x.e > ev.s).map((x) => x.lane + 1));
        const node = el('div', { className: 'tg-event', title: ev.o.title, textContent: `${fmtTime(ev.o.start)} ${ev.o.title || '(No title)'}`, onclick: (e) => { e.stopPropagation(); open(ev.o); },
          oncontextmenu: (e) => { e.stopPropagation(); menuAt(e, [{ label: 'Open', run: () => open(ev.o) }, { label: 'Delete', run: () => remove(ev.o) }]); } });
        node.style.cssText += `;top:${((ev.s - d.getTime()) / DAY) * 100}%;height:${((ev.e - ev.s) / DAY) * 100}%;left:${(ev.lane / n) * 100}%;right:${(1 - (ev.lane + 1) / n) * 100}%;background:${ev.o.color}`;
        col.append(node);
      }
      if (sameDay(d, new Date())) { const now = new Date(); col.append(el('div', { className: 'tg-now', style: `top:${((now - startOfDay(now)) / DAY) * 100}%` })); }
      body.append(col);
    });
    main.style.overflow = 'auto';
    main.replaceChildren(head, allday, body);
    if (!main.dataset.scrolled || main.dataset.scrolled !== view) { main.scrollTop = 7.5 * 48 * ((settings?.scale?.text || 100) / 100); main.dataset.scrolled = view; }
  }

  function drawAgenda() {
    const box = el('div', { className: 'agenda' });
    let last = '';
    for (const o of items) {
      const k = dayText(new Date(o.start));
      if (k !== last) { last = k; box.append(el('div', { className: 'day', textContent: fmtDate(o.start, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) })); }
      const dot = el('span', { className: 'dot' }); dot.style.background = o.color;
      box.append(el('div', { className: 'row', onclick: () => open(o), oncontextmenu: (e) => menuAt(e, [{ label: 'Open', run: () => open(o) }, { label: 'Delete', run: () => remove(o) }]) },
        dot, el('span', { className: 'time', textContent: o.allDay ? 'All day' : `${fmtTime(o.start)} - ${fmtTime(o.end)}` }), el('span', { textContent: o.title || '(No title)' }), el('span', { textContent: o.location ? ' - ' + o.location : '', style: 'opacity:.7' })));
    }
    if (!items.length) box.append(el('div', { className: 'empty', textContent: 'Nothing coming up in the next 60 days.' }));
    main.style.overflow = 'auto';
    main.replaceChildren(box);
  }

  // ---- side: a small month and the list of calendars ----
  let mini = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  function drawSide() {
    if (anchor.getMonth() !== mini.getMonth() || anchor.getFullYear() !== mini.getFullYear()) mini = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const g = el('div', { className: 'minical' },
      el('div', { className: 'hd' }, el('button', { className: 'tool', textContent: '◀', onclick: () => { mini = new Date(mini.getFullYear(), mini.getMonth() - 1, 1); drawSide(); } }), el('span', { textContent: mini.toLocaleDateString([], { month: 'short', year: 'numeric' }) }),
        el('button', { className: 'tool', textContent: '▶', onclick: () => { mini = new Date(mini.getFullYear(), mini.getMonth() + 1, 1); drawSide(); } })));
    const s = weekStart(mini);
    for (let i = 0; i < 7; i++) g.append(el('span', { textContent: addDays(s, i).toLocaleDateString([], { weekday: 'narrow' }), style: 'opacity:.6' }));
    for (let i = 0; i < 42; i++) { const d = addDays(s, i); g.append(el('span', { className: (d.getMonth() !== mini.getMonth() ? 'dim ' : '') + (sameDay(d, new Date()) ? 'today ' : '') + (sameDay(d, anchor) ? 'sel' : ''), textContent: String(d.getDate()), onclick: () => go(d) })); }
    const list = el('div', { className: 'list' }, el('h3', { textContent: 'My Calendars' }),
      ...cals.map((c) => { const dot = el('span', { className: 'dot' }); dot.style.background = c.hidden ? 'transparent' : c.color; dot.style.borderColor = c.color;
        return el('div', { className: 'item', title: c.error || c.url || c.name, onclick: () => suite.call('calHide', c.id, !c.hidden), oncontextmenu: (e) => menuAt(e, [
          { label: 'Edit...', run: () => editCalendar(c) }, { label: 'Export (.ics)...', run: () => exportICS(c.id) }, { label: 'Refresh', disabled: c.source !== 'ics', run: () => refreshCal(c) }, '-', { label: 'Delete', run: () => removeCalendar(c) }]) },
          dot, el('span', { textContent: c.name + (c.source === 'ics' ? ' (subscribed)' : '') })); }));
    side.replaceChildren(g, list);
  }

  // ---- events ----
  async function open(o) {
    const e = await suite.call('calGetEvent', o.eventId);
    if (!e) return;
    const cal = cals.find((c) => c.id === e.cal);
    editEvent(e, new Date(o.start), cal?.readOnly, o);
  }

  function editEvent(e, when, readOnly = false, occ) {
    const base = when || new Date();
    const startDate = e ? new Date(occ ? occ.start : (e.allDay ? parseDay(e.start) : new Date(e.start))) : (when && (when.getHours() || when.getMinutes()) ? when : new Date(base.getFullYear(), base.getMonth(), base.getDate(), new Date().getHours() + 1, 0));
    const dur = e ? (occ ? occ.end - occ.start : (e.allDay ? parseDay(e.end) - parseDay(e.start) : Date.parse(e.end) - Date.parse(e.start))) : 3600000;
    const allDayStart = e && e.allDay;
    const title = el('input', { type: 'text', value: e?.title || '', placeholder: 'Title' });
    const calSel = el('select', {}, ...cals.filter((c) => !c.readOnly || c.id === e?.cal).map((c) => el('option', { value: c.id, textContent: c.name, selected: c.id === (e?.cal || defaultCal) })));
    const allDay = el('input', { type: 'checkbox', checked: !!allDayStart });
    const sd = el('input', { type: 'date', value: dayText(startDate) }), st = el('input', { type: 'time', value: timeText(startDate) });
    const endDate = new Date(startDate.getTime() + dur - (allDayStart ? DAY : 0));
    const ed = el('input', { type: 'date', value: dayText(endDate) }), et = el('input', { type: 'time', value: timeText(new Date(startDate.getTime() + dur)) });
    const loc = el('input', { type: 'text', value: e?.location || '' });
    const rp = e?.rrule ? /FREQ=(\w+)/.exec(e.rrule)[1] : '';
    const freq = el('select', {}, ...[['', 'Does not repeat'], ['DAILY', 'Daily'], ['WEEKLY', 'Weekly'], ['MONTHLY', 'Monthly'], ['YEARLY', 'Yearly']].map(([v, l]) => el('option', { value: v, textContent: l, selected: v === rp })));
    const interval = el('input', { type: 'number', min: 1, max: 99, value: /INTERVAL=(\d+)/.exec(e?.rrule || '')?.[1] || '1', style: 'width:60px' });
    const days = new Set((/BYDAY=([A-Z,]+)/.exec(e?.rrule || '')?.[1] || '').split(',').filter(Boolean));
    const dayBoxes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].map((d, i) => { const b = el('input', { type: 'checkbox', checked: days.has(d) }); b.dataset.d = d; return el('label', { style: 'margin-right:6px;text-align:left' }, b, ' ' + addDays(new Date(2023, 0, 1), i).toLocaleDateString([], { weekday: 'short' })); });
    const endKind = el('select', {}, ...[['never', 'Never ends'], ['until', 'Until date'], ['count', 'After a number of times']].map(([v, l]) => el('option', { value: v, textContent: l, selected: v === (e?.until ? 'until' : /COUNT=/.test(e?.rrule || '') ? 'count' : 'never') })));
    const until = el('input', { type: 'date', value: e?.until || dayText(addDays(startDate, 90)) });
    const count = el('input', { type: 'number', min: 1, max: 999, value: /COUNT=(\d+)/.exec(e?.rrule || '')?.[1] || '10', style: 'width:70px' });
    const rem = el('select', {}, ...REMINDERS.map(([l, v]) => el('option', { value: v, textContent: l, selected: v === String(e?.reminders?.[0] ?? '') })));
    const notes = el('textarea', { value: e?.notes || '' });
    const err = el('div', { className: 'err' });
    const repeatBox = el('div', { className: 'multi' }, el('div', { className: 'line' }, freq, el('span', { textContent: 'every' }), interval), el('div', { className: 'line', style: 'flex-wrap:wrap' }, ...dayBoxes), el('div', { className: 'line' }, endKind, until, count));
    const sync = () => {
      st.hidden = et.hidden = allDay.checked; interval.parentElement.hidden = false;
      repeatBox.children[1].hidden = freq.value !== 'WEEKLY'; repeatBox.children[2].hidden = !freq.value; interval.hidden = !freq.value; interval.previousSibling.hidden = !freq.value;
      until.hidden = endKind.value !== 'until'; count.hidden = endKind.value !== 'count';
    };
    for (const c of [allDay, freq, endKind]) c.onchange = sync;
    const form = el('div', { className: 'form' }, ...row('Title', title), ...row('Calendar', calSel), ...row('All day', allDay), ...row('Starts', el('div', { className: 'line', style: 'display:flex;gap:4px' }, sd, st)), ...row('Ends', el('div', { style: 'display:flex;gap:4px' }, ed, et)),
      ...row('Where', loc), ...row('Repeat', repeatBox), ...row('Reminder', rem), ...row('Notes', notes), el('div', { className: 'wide' }, err));
    sync();
    if (readOnly) for (const x of form.querySelectorAll('input, select, textarea')) x.disabled = true;
    const buttons = [];
    if (!readOnly) buttons.push(['Save', async () => {
      const fromParts = (d, t) => (allDay.checked ? parseDay(d) : new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +t.slice(0, 2) || 0, +t.slice(3, 5) || 0));
      if (!sd.value || !ed.value) { err.textContent = 'Pick a start and end date.'; return false; }
      const s = fromParts(sd.value, st.value || '00:00'), en = fromParts(ed.value, et.value || '00:00');
      if (allDay.checked ? en < s : en <= s) { err.textContent = 'The event must end after it starts.'; return false; }
      let rrule = '';
      if (freq.value) {
        rrule = `FREQ=${freq.value}`;
        if (+interval.value > 1) rrule += `;INTERVAL=${Math.min(99, +interval.value)}`;
        if (freq.value === 'WEEKLY') { const ds = dayBoxes.map((l) => l.firstChild).filter((b) => b.checked).map((b) => b.dataset.d); if (ds.length) rrule += `;BYDAY=${ds.join(',')}`; }
        if (endKind.value === 'count') rrule += `;COUNT=${Math.max(1, +count.value || 1)}`;
      }
      const r = await suite.call('calSaveEvent', { ...(e || {}), title: title.value.trim(), cal: calSel.value, allDay: allDay.checked,
        start: allDay.checked ? dayText(s) : s.toISOString(), end: allDay.checked ? dayText(new Date(en.getTime() + DAY)) : en.toISOString(), location: loc.value, notes: notes.value,
        rrule, until: rrule && endKind.value === 'until' ? until.value : '', reminders: rem.value === '' ? [] : [Number(rem.value)], exdates: e?.exdates || [] });
      if (!r.ok) { err.textContent = r.error; return false; }
    }]);
    if (e && !readOnly) buttons.push(['Delete', async () => { await remove(occ || { eventId: e.id, title: e.title, recurring: !!e.rrule }); }]);
    buttons.push([readOnly ? 'Close' : 'Cancel']);
    dialog(e ? (readOnly ? 'Event (read-only)' : 'Edit Event') : 'New Event', form, buttons, 'wide');
  }

  async function remove(o) {
    if (o.recurring) {
      dialog('Delete Repeating Event', el('div', { textContent: `"${o.title || '(No title)'}" repeats. What should be deleted?` }), [
        ['Only This One', async () => { await suite.call('calDeleteEvent', o.eventId, o.key); }], ['The Whole Series', async () => { await suite.call('calDeleteEvent', o.eventId); }], ['Cancel']]);
    } else if (await confirmBox('Delete Event', `Delete "${o.title || '(No title)'}"?`, 'Delete')) await suite.call('calDeleteEvent', o.eventId);
  }

  // ---- calendars ----
  function editCalendar(c) {
    const name = el('input', { type: 'text', value: c?.name || '' });
    let color = c?.color || PALETTE[cals.length % PALETTE.length];
    const sw = el('div', { style: 'display:flex;gap:4px' });
    const paint = () => sw.replaceChildren(...PALETTE.map((p) => { const b = el('button', { className: 'tool' + (p === color ? ' on' : ''), style: `width:22px;height:22px;background:${p}`, onclick: () => { color = p; paint(); } }); return b; }));
    paint();
    dialog(c ? 'Edit Calendar' : 'New Calendar', el('div', { className: 'form' }, ...row('Name', name), ...row('Colour', sw)), [['Save', async () => { fail(await suite.call('calSaveCalendar', { ...(c || {}), name: name.value, color })); }], ['Cancel']]);
  }
  async function removeCalendar(c) { if (await confirmBox('Delete Calendar', `Delete "${c.name}" and all its events?`, 'Delete')) fail(await suite.call('calRemoveCalendar', c.id)); }
  function subscribe() {
    const url = el('input', { type: 'text', placeholder: 'https://example.com/calendar.ics' }), name = el('input', { type: 'text', placeholder: 'Optional' });
    const err = el('div', { className: 'err' });
    dialog('Subscribe to Calendar', el('div', { className: 'form' }, ...row('Address', url), ...row('Name', name), el('div', { className: 'wide', style: 'opacity:.75;font-size:.9em', textContent: 'A subscribed calendar is read-only and refreshes every hour. Links that start with webcal:// work too.' }), el('div', { className: 'wide' }, err)),
      [['Subscribe', async () => { err.textContent = 'Fetching...'; const r = await suite.call('calSubscribe', url.value.trim(), name.value); if (!r.ok) { err.textContent = r.error; return false; } }], ['Cancel']], 'wide');
  }
  async function refreshCal(c) { setStatus('Refreshing ' + c.name + '...'); const r = await suite.call('calRefresh', c.id); if (!fail(r)) setStatus('Refreshed ' + c.name); }
  async function importICS() {
    await loadCals();
    const r = await suite.call('calImport', defaultCal);
    if (!fail(r) && r.value) setStatus(`Imported ${r.value.added} events (${r.value.updated} updated).`);
  }
  async function exportICS(id) { const r = await suite.call('calExport', id); if (!fail(r) && r.value) setStatus('Exported to ' + r.value); }

  suite.on('changed', async (what) => { if (what === 'calendar') { await loadCals(); refresh(); } });
  suite.on('reminder', () => refresh());
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dialog') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); editEvent(null, anchor); }
  });
  setInterval(() => { if (view === 'week' || view === 'day') refresh(); }, 60000);
  loadCals().then(refresh);
}
