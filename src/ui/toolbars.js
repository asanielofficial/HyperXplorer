/* global $, el, settings, state, explorerMode, current, act, browser, ICONS, Layout, commands, showMenu,
   openOverlay, closeOverlay, dialog, setStatus, reportArea, overlayKind */
// Movable toolbars: arranging, dragging, customizing and the Links bar.
const Toolbars = (() => {
  const barNode = {};
  const grab = () => {
    if (!barNode.menu) for (const node of document.querySelectorAll('[data-bar]')) barNode[node.dataset.bar] = node;
  };
  const config = () => settings.toolbars;

  // Apply at once, then save, so quick successive changes build on each other.
  function change(patch) {
    settings.toolbars = Layout.normalize({ ...config(), ...patch });
    apply();
    return browser.save({ toolbars: settings.toolbars });
  }

  function apply() {
    grab();
    const t = config();
    document.body.classList.toggle('locked', t.locked);
    document.body.classList.toggle('small-icons', t.iconSize === 'small');
    document.body.classList.toggle('no-status', !t.statusBar);
    const focused = document.activeElement;
    for (const dock of Layout.DOCKS) {
      const rows = t.docks[dock].map((row) => row.filter((bar) => !t.hidden.includes(bar))).filter((row) => row.length);
      $('dock-' + dock).replaceChildren(...rows.map((row) => el('div', { className: 'barrow' }, ...row.map((bar) => barNode[bar]))));
    }
    for (const bar of t.hidden) $('parts').append(barNode[bar]);
    if (focused?.isConnected && focused !== document.body) focused.focus();
    drawButtons();
    drawLinks();
    requestAnimationFrame(reportArea);
  }

  const icon = (id) => ICONS[id] || ICONS.page;

  function drawButtons() {
    const t = config();
    $('toolbar').replaceChildren(...t.buttons.map((id) => {
      if (id === Layout.SEPARATOR) return el('div', { className: 'separator' });
      const spec = Layout.BUTTONS[id];
      const labelled = t.labels === 'all' || (t.labels === 'selective' && spec.key);
      const b = el('button', { className: 'tool', id: 'tool-' + id, title: spec.name, type: 'button' },
        el('img', { src: icon(id), alt: labelled ? '' : spec.name }));
      if (labelled) b.append(el('span', { textContent: spec.name }));
      b.onclick = () => commands[spec.command]();
      return b;
    }));
    updateState();
  }

  // Greys out and presses buttons to match the current tab.
  function updateState() {
    const t = current();
    const set = (id, key, value) => { const b = $('tool-' + id); if (b) b[key] = value; };
    set('back', 'disabled', !t?.canGoBack);
    set('forward', 'disabled', !t?.canGoForward);
    set('stop', 'disabled', !t?.loading);
    for (const mode of ['favorites', 'history']) $('tool-' + mode)?.classList.toggle('on', explorerMode === mode);
  }

  // ---- Links bar ----

  const saveLinks = (links) => { settings.links = links; drawLinks(); return browser.save({ links }); };

  function addLink() {
    const t = current();
    if (!t?.url) return setStatus('There is no page to add to Links.');
    if (settings.links.some((l) => l.url === t.url)) return setStatus('That page is already on the Links bar.');
    return saveLinks([...settings.links, { url: t.url, title: t.title }]);
  }

  async function rename(index) {
    if (!(await openOverlay('dialog'))) return;
    const input = el('input', { value: settings.links[index].title, spellcheck: false });
    const ok = () => {
      const links = settings.links.map((l, i) => (i === index ? { ...l, title: input.value.trim() || l.url } : l));
      saveLinks(links);
      closeOverlay();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
    dialog('Rename Link', el('div', { className: 'field' }, input), [['OK', ok], ['Cancel', closeOverlay]]);
    input.focus();
    input.select();
  }

  function shift(list, index, step) {
    const out = [...list];
    const to = index + step;
    if (to < 0 || to >= out.length) return out;
    [out[index], out[to]] = [out[to], out[index]];
    return out;
  }

  function linkMenu(e, index) {
    e.preventDefault();
    e.stopPropagation();
    const link = settings.links[index];
    showMenu(e.clientX, e.clientY, [
      { label: 'Open in New Tab', run: () => act('newTab', link.url) },
      { label: 'Rename...', run: () => rename(index) },
      { label: 'Move Earlier', disabled: index === 0, run: () => saveLinks(shift(settings.links, index, -1)) },
      { label: 'Move Later', disabled: index === settings.links.length - 1, run: () => saveLinks(shift(settings.links, index, 1)) },
      { label: 'Remove', run: () => saveLinks(settings.links.filter((_l, i) => i !== index)) },
    ]);
  }

  function drawLinks() {
    const links = settings.links.map((link, index) => {
      const b = el('button', { className: 'tool', type: 'button', title: `${link.title}\n${link.url}` },
        el('img', { src: ICONS.page, alt: '' }), el('span', { textContent: link.title }));
      b.onclick = () => act('navigate', link.url);
      b.onauxclick = (e) => { if (e.button === 1) act('newTab', link.url); };
      b.oncontextmenu = (e) => linkMenu(e, index);
      return b;
    });
    const add = el('button', { className: 'tool', id: 'addlink', type: 'button', title: 'Add this page to Links', textContent: '+' });
    add.onclick = addLink;
    $('linkslist').replaceChildren(...links, add);
  }

  // ---- menus ----

  function toggle(bar) {
    const hidden = config().hidden;
    change({ hidden: hidden.includes(bar) ? hidden.filter((b) => b !== bar) : [...hidden, bar] });
  }

  async function reveal(bar) {
    if (config().hidden.includes(bar)) await change({ hidden: config().hidden.filter((b) => b !== bar) });
  }

  function menuItems(bar) {
    const t = config();
    const items = Object.entries(Layout.BARS).map(([id, name]) => ({
      label: name, checked: !t.hidden.includes(id), disabled: id === 'menu', run: () => toggle(id),
    }));
    items.push('-',
      { label: 'Lock the Toolbars', checked: t.locked, run: () => change({ locked: !t.locked }) },
      { label: 'Customize Buttons...', run: customize },
      { label: 'Reset Toolbars', run: () => change(Layout.defaults()) });
    if (bar && !t.locked) {
      // Everything dragging can do, for use without a mouse drag.
      const at = Layout.find(t, bar);
      const to = (target) => () => change(Layout.move(config(), bar, target));
      items.push('-');
      for (const [dock, label] of [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']]) {
        if (Layout.canDock(bar, dock)) items.push({ label: `Move to ${label}`, disabled: at.dock === dock, run: to({ dock, row: t.docks[dock].length, newRow: true }) });
      }
      items.push({ label: 'Join the Row Above', disabled: at.row === 0, run: to({ dock: at.dock, row: at.row - 1 }) },
        { label: 'Put on Its Own Row', disabled: t.docks[at.dock][at.row].length < 2, run: to({ dock: at.dock, row: at.row + 1, newRow: true }) });
    }
    return items;
  }

  // ---- Customize Buttons ----

  async function customize() {
    if (!(await openOverlay('dialog'))) return;
    const draft = { buttons: [...config().buttons], iconSize: config().iconSize, labels: config().labels };
    let picked = 0;
    let dragged = null;

    const draw = () => {
      const name = (id) => (id === Layout.SEPARATOR ? '— Separator —' : Layout.BUTTONS[id].name);
      const available = el('select', { size: 10, id: 'available', ariaLabel: 'Available buttons' });
      for (const id of [Layout.SEPARATOR, ...Object.keys(Layout.BUTTONS).filter((b) => !draft.buttons.includes(b))]) {
        available.append(el('option', { value: id, textContent: name(id) }));
      }
      available.selectedIndex = 0;
      const chosen = el('select', { size: 10, id: 'chosen', ariaLabel: 'Toolbar buttons' });
      draft.buttons.forEach((id, i) => {
        const option = el('option', { textContent: name(id), draggable: true, selected: i === picked });
        option.ondragstart = (e) => { dragged = i; e.dataTransfer.setData('text/plain', name(id)); };
        option.ondragover = (e) => e.preventDefault();
        option.ondrop = (e) => {
          e.preventDefault();
          if (dragged === null) return;
          const [moved] = draft.buttons.splice(dragged, 1);
          draft.buttons.splice(i, 0, moved);
          picked = i;
          dragged = null;
          draw();
        };
        chosen.append(option);
      });
      chosen.onchange = () => { picked = chosen.selectedIndex; };

      const button = (textContent, onclick) => el('button', { className: 'push', type: 'button', textContent, onclick });
      const add = () => {
        const at = draft.buttons.length ? Math.min(picked + 1, draft.buttons.length) : 0;
        draft.buttons.splice(at, 0, available.value);
        picked = at;
        draw();
      };
      available.ondblclick = add;
      const remove = () => {
        draft.buttons.splice(picked, 1);
        picked = Math.max(0, Math.min(picked, draft.buttons.length - 1));
        draw();
      };
      const nudge = (step) => () => {
        const to = picked + step;
        if (to < 0 || to >= draft.buttons.length) return;
        draft.buttons = shift(draft.buttons, picked, step);
        picked = to;
        draw();
      };
      const choice = (label, key, options) => {
        const select = el('select', { id: key });
        for (const [value, textContent] of options) select.append(el('option', { value, textContent, selected: draft[key] === value }));
        select.onchange = () => { draft[key] = select.value; };
        return el('div', { className: 'setting' }, el('b', { textContent: label }), select);
      };
      const body = el('div', {},
        el('div', { className: 'lists' },
          el('div', {}, el('b', { textContent: 'Available' }), available, button('Add →', add)),
          el('div', {}, el('b', { textContent: 'On the toolbar' }), chosen, button('← Remove', remove), button('Move Up', nudge(-1)), button('Move Down', nudge(1)))),
        choice('Icons', 'iconSize', [['large', 'Large'], ['small', 'Small']]),
        choice('Labels', 'labels', [['all', 'Show text labels'], ['selective', 'Selective text on right'], ['none', 'No text labels']]));
      dialog('Customize Toolbar', body, [
        ['OK', () => { change(draft); closeOverlay(); }],
        ['Cancel', closeOverlay],
        ['Reset', () => { const d = Layout.defaults(); Object.assign(draft, { buttons: d.buttons, iconSize: d.iconSize, labels: d.labels }); picked = 0; draw(); }],
      ]);
      document.querySelector('.dialog').classList.add('wide');
    };
    draw();
  }

  // ---- dragging ----

  const inside = (r, x, y, pad = 0) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  const NEAR = 36;

  // Where a bar would go if dropped at (x, y): { target, mark } or null.
  function dropAt(bar, x, y) {
    const t = config();
    const middle = $('middle').getBoundingClientRect();
    for (const dock of Layout.DOCKS) {
      if (!Layout.canDock(bar, dock)) continue;
      const side = dock === 'left' || dock === 'right';
      const rows = [...$('dock-' + dock).children];
      for (let r = 0; r < rows.length; r++) {
        const box = rows[r].getBoundingClientRect();
        if (!inside(box, x, y)) continue;
        // Rows on screen leave out hidden bars, so find the real row through one of its bars.
        const first = rows[r].children[0].dataset.bar;
        const row = Layout.find(t, first).row;
        const across = side ? (x - box.left) / box.width : (y - box.top) / box.height;
        if (across < 0.25 || across > 0.75) {
          const after = across > 0.75;
          const at = after ? 1 : 0;
          const mark = side
            ? { left: (after ? box.right : box.left) - 2, top: box.top, width: 4, height: box.height }
            : { left: box.left, top: (after ? box.bottom : box.top) - 2, width: box.width, height: 4 };
          return { target: { dock, row: row + at, newRow: true }, mark };
        }
        const bars = [...rows[r].children];
        let n = bars.findIndex((node) => {
          const b = node.getBoundingClientRect();
          return side ? y < b.top + b.height / 2 : x < b.left + b.width / 2;
        });
        if (n < 0) n = bars.length;
        const edge = n < bars.length ? bars[n].getBoundingClientRect() : bars[n - 1].getBoundingClientRect();
        const index = n < bars.length ? t.docks[dock][row].indexOf(bars[n].dataset.bar) : t.docks[dock][row].length;
        const end = n === bars.length;
        const mark = side
          ? { left: box.left, top: (end ? edge.bottom : edge.top) - 2, width: box.width, height: 4 }
          : { left: (end ? edge.right : edge.left) - 2, top: box.top, width: 4, height: box.height };
        return { target: { dock, row, index }, mark };
      }
    }
    // Outside every row: the window edges start a new row or column.
    if (!inside(middle, x, y, NEAR)) return null;
    const edges = [
      ['left', x - middle.left, { left: middle.left, top: middle.top, width: 4, height: middle.height }],
      ['right', middle.right - x, { left: middle.right - 4, top: middle.top, width: 4, height: middle.height }],
      ['top', y - middle.top, { left: middle.left, top: middle.top, width: middle.width, height: 4 }],
      ['bottom', middle.bottom - y, { left: middle.left, top: middle.bottom - 4, width: middle.width, height: 4 }],
    ].filter(([dock, distance]) => distance < NEAR && Layout.canDock(bar, dock)).sort((a, b) => a[1] - b[1]);
    if (!edges.length) return null;
    const [dock, , mark] = edges[0];
    // "Next to the page" is the end of the top and left docks, and the start of the others.
    const row = dock === 'top' || dock === 'left' ? t.docks[dock].length : 0;
    return { target: { dock, row, newRow: true }, mark };
  }

  function startDrag(down) {
    const grip = down.target.closest('.grip');
    if (!grip || down.button !== 0 || config().locked || overlayKind) return;
    down.preventDefault();
    const bar = grip.closest('[data-bar]').dataset.bar;
    let moved = false;
    let drop = null;
    const show = () => {
      const mark = $('drop');
      mark.hidden = !drop;
      if (drop) for (const [k, v] of Object.entries(drop.mark)) mark.style[k] = v + 'px';
    };
    const finish = async (commit) => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onCancel);
      removeEventListener('keydown', onKey, true);
      $('drop').hidden = true;
      if (!moved) return;
      await closeOverlay();
      if (commit && drop) change(Layout.move(config(), bar, drop.target));
    };
    const onMove = (e) => {
      if (!moved) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
        moved = true;
        openOverlay('drag'); // swaps the page for a picture, so the pointer is not lost over it
      }
      drop = dropAt(bar, e.clientX, e.clientY);
      show();
    };
    const onUp = (e) => { if (moved) drop = dropAt(bar, e.clientX, e.clientY); finish(true); };
    const onCancel = () => finish(false);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onCancel);
    addEventListener('keydown', onKey, true);
  }

  addEventListener('pointerdown', startDrag);
  addEventListener('contextmenu', (e) => {
    const node = e.target.closest?.('[data-bar]');
    if (!node || e.target.tagName === 'INPUT') return;
    e.preventDefault();
    showMenu(e.clientX, e.clientY, menuItems(node.dataset.bar));
  });

  return { apply, change, state: updateState, menuItems, customize, reveal };
})();
