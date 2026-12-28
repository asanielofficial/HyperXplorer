// Where the toolbars are and what is on them. Pure functions, used by the UI and the main process.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Layout = factory();
})(this, function () {
  const BARS = { menu: 'Menu Bar', buttons: 'Standard Buttons', address: 'Address Bar', links: 'Links', extensions: 'Extensions', tabs: 'Tab Bar', find: 'Find Bar', suite: 'Suite Bar', status: 'Status Bar' };
  const PARTS = { status: 'Message', progress: 'Progress', blocked: 'Blocked Count', zoom: 'Zoom', zone: 'Security Zone' };
  // Where a bar goes when a saved layout does not mention it.
  const HOME = { tabs: 'top', find: 'bottom', suite: 'bottom', status: 'bottom' };
  const DOCKS = ['top', 'bottom', 'left', 'right'];
  const SIDES = ['left', 'right'];

  // text: label shown with "all labels"; key: also shown with "selective labels".
  const BUTTONS = {
    back: { name: 'Back', command: 'back', key: true },
    forward: { name: 'Forward', command: 'forward' },
    stop: { name: 'Stop', command: 'stop' },
    reload: { name: 'Refresh', command: 'reload' },
    home: { name: 'Home', command: 'home' },
    search: { name: 'Search', command: 'search', key: true },
    favorites: { name: 'Favorites', command: 'showFavorites', key: true },
    history: { name: 'History', command: 'showHistory', key: true },
    print: { name: 'Print', command: 'print' },
    newtab: { name: 'New Tab', command: 'newTab' },
    open: { name: 'Open', command: 'openFile' },
    save: { name: 'Save', command: 'savePage' },
    find: { name: 'Find', command: 'findBar' },
    zoomin: { name: 'Zoom In', command: 'zoomIn' },
    zoomout: { name: 'Zoom Out', command: 'zoomOut' },
    fullscreen: { name: 'Full Screen', command: 'fullscreen' },
    source: { name: 'Source', command: 'viewSource' },
    addfavorite: { name: 'Add Favorite', command: 'addFavorite' },
    options: { name: 'Options', command: 'preferences' },
    shield: { name: 'Blocking', command: 'toggleSiteBlocking' },
    privatetab: { name: 'Private Tab', command: 'newPrivateTab' },
  };
  const SEPARATOR = '|';

  const DEFAULT = {
    docks: { top: [['menu'], ['buttons'], ['address', 'extensions'], ['links'], ['tabs']], bottom: [['find'], ['suite', 'status']], left: [], right: [] },
    hidden: [],
    locked: false,
    iconSize: 'large',
    labels: 'selective',
    titleBar: true,
    panel: { side: 'left', width: 230 },
    widths: {},
    statusParts: ['status', 'progress', 'blocked', 'zoom', 'zone'],
    buttons: ['back', 'forward', 'stop', 'reload', 'home', SEPARATOR, 'search', 'favorites', 'history', SEPARATOR, 'shield', 'print'],
  };

  const copy = (value) => JSON.parse(JSON.stringify(value));
  const defaults = () => copy(DEFAULT);
  // The address and find bars need width, so they cannot stand on a side.
  const canDock = (bar, dock) => DOCKS.includes(dock) && !((bar === 'address' || bar === 'find') && SIDES.includes(dock));

  // Turns anything (an old or damaged settings file included) into a usable layout.
  function normalize(input) {
    const source = input && typeof input === 'object' ? input : {};
    const out = defaults();
    const seen = new Set();
    if (source.docks && typeof source.docks === 'object') {
      for (const dock of DOCKS) {
        out.docks[dock] = (Array.isArray(source.docks[dock]) ? source.docks[dock] : [])
          .map((row) => (Array.isArray(row) ? row : []).filter((bar) => {
            if (!Object.hasOwn(BARS, bar) || seen.has(bar) || !canDock(bar, dock)) return false;
            seen.add(bar);
            return true;
          }))
          .filter((row) => row.length);
      }
      for (const bar of Object.keys(BARS)) if (!seen.has(bar)) out.docks[HOME[bar] || 'top'].push([bar]);
    }
    // The menu bar cannot be hidden (it is the way back to everything else), and the find bar shows only when in use.
    if (Array.isArray(source.hidden)) out.hidden = Object.keys(BARS).filter((b) => b !== 'menu' && b !== 'find' && source.hidden.includes(b));
    if (source.statusBar === false && !out.hidden.includes('status')) out.hidden.push('status'); // 0.2.0 files
    if (typeof source.locked === 'boolean') out.locked = source.locked;
    if (typeof source.titleBar === 'boolean') out.titleBar = source.titleBar;
    if (source.panel && typeof source.panel === 'object') {
      if (SIDES.includes(source.panel.side)) out.panel.side = source.panel.side;
      const w = Number(source.panel.width);
      if (Number.isFinite(w)) out.panel.width = Math.max(120, Math.min(800, Math.round(w)));
    }
    if (source.widths && typeof source.widths === 'object') {
      for (const bar of Object.keys(BARS)) {
        const w = Number(source.widths[bar]);
        if (Number.isFinite(w)) out.widths[bar] = Math.max(40, Math.min(2400, Math.round(w)));
      }
    }
    if (Array.isArray(source.statusParts)) {
      const parts = source.statusParts.filter((p, i, all) => Object.hasOwn(PARTS, p) && all.indexOf(p) === i);
      out.statusParts = parts.length ? parts : ['status'];
    }
    if (['large', 'small'].includes(source.iconSize)) out.iconSize = source.iconSize;
    if (['all', 'selective', 'none'].includes(source.labels)) out.labels = source.labels;
    if (Array.isArray(source.buttons)) {
      const used = new Set();
      out.buttons = source.buttons.filter((id) => {
        if (id === SEPARATOR) return true;
        if (!Object.hasOwn(BUTTONS, id) || used.has(id)) return false;
        used.add(id);
        return true;
      }).slice(0, 60);
    }
    return out;
  }

  function find(layout, bar) {
    for (const dock of DOCKS) {
      for (let row = 0; row < layout.docks[dock].length; row++) {
        const index = layout.docks[dock][row].indexOf(bar);
        if (index >= 0) return { dock, row, index };
      }
    }
    return null;
  }

  // target: { dock, row, newRow, index }, counted in the layout as it is before the move.
  function move(layout, bar, target) {
    const from = find(layout, bar);
    if (!from || !canDock(bar, target.dock)) return layout;
    const out = copy(layout);
    out.docks[from.dock][from.row].splice(from.index, 1);
    const rows = out.docks[target.dock];
    const row = Math.max(0, Math.min(target.row ?? rows.length, rows.length));
    if (target.newRow || !rows[row]) rows.splice(row, 0, [bar]);
    else {
      let index = target.index ?? rows[row].length;
      if (from.dock === target.dock && from.row === row && from.index < index) index--;
      rows[row].splice(Math.max(0, index), 0, bar);
    }
    for (const dock of DOCKS) out.docks[dock] = out.docks[dock].filter((r) => r.length);
    return out;
  }

  // Ready-made arrangements, offered beside the ones people save.
  const PRESETS = () => {
    const compact = defaults();
    Object.assign(compact, { iconSize: 'small', labels: 'none', hidden: ['links'] });
    compact.docks.top = [['menu', 'tabs'], ['buttons', 'address', 'extensions'], ['links']];
    const vertical = defaults();
    vertical.docks.top = vertical.docks.top.filter((r) => r[0] !== 'tabs');
    vertical.docks.left = [['tabs']];
    return [
      { name: 'Default', toolbars: defaults() },
      { name: 'Compact', toolbars: normalize(compact) },
      { name: 'Vertical Tabs', toolbars: normalize(vertical) },
    ];
  };

  return { PARTS, PRESETS, BARS, DOCKS, BUTTONS, SEPARATOR, defaults, normalize, move, find, canDock };
});
