// Keyboard shortcuts: the built-in ones, the person's changes, and turning a key press into a name like "Ctrl+Shift+T".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Keys = factory();
})(this, function () {
  const COMMANDS = {
    newTab: ['New Tab', ['Ctrl+T']], closeTab: ['Close Tab', ['Ctrl+W']], reopenTab: ['Reopen Closed Tab', ['Ctrl+Shift+T']],
    nextTab: ['Next Tab', ['Ctrl+Tab']], prevTab: ['Previous Tab', ['Ctrl+Shift+Tab']], tabSearch: ['Search Tabs', ['Ctrl+Shift+A']],
    newPrivateTab: ['New Private Tab', ['Ctrl+Shift+P']], newPrivateWindow: ['New Private Window', ['Ctrl+Shift+N']],
    focusAddress: ['Go to Address Bar', ['Ctrl+L', 'Alt+D', 'F6']], back: ['Back', ['Alt+Left']], forward: ['Forward', ['Alt+Right']],
    reload: ['Refresh', ['Ctrl+R', 'F5']], hardReload: ['Refresh Without Cache', ['Ctrl+Shift+R']], home: ['Home Page', ['Alt+Home']],
    addFavorite: ['Add to Favorites', ['Ctrl+D']], showFavorites: ['Favorites Panel', ['Ctrl+I']], showHistory: ['History Panel', ['Ctrl+H']],
    showDownloadsPanel: ['Downloads Panel', ['Ctrl+Shift+J']], showNotes: ['Notes Panel', ['Ctrl+Alt+N']],
    downloads: ['Downloads', ['Ctrl+J']], findBar: ['Find on This Page', ['Ctrl+F']], reader: ['Reader View', ['Ctrl+Alt+R']],
    passwords: ['Passwords', ['Ctrl+Shift+K']], fillLogin: ['Fill Saved Login', ['Ctrl+Shift+L']],
    openFile: ['Open File', ['Ctrl+O']], savePage: ['Save Page As', ['Ctrl+S']], print: ['Print', ['Ctrl+P']], viewSource: ['View Source', ['Ctrl+U']],
    zoomIn: ['Zoom In', ['Ctrl+=', 'Ctrl++']], zoomOut: ['Zoom Out', ['Ctrl+-']], zoomReset: ['Actual Size', ['Ctrl+0']],
    fullscreen: ['Full Screen', ['F11']], devTools: ['Developer Tools', ['Ctrl+Shift+I', 'F12']],
    uiZoomIn: ['Larger Interface', ['Ctrl+Alt+=', 'Ctrl+Alt++']], uiZoomOut: ['Smaller Interface', ['Ctrl+Alt+-']], uiZoomReset: ['Normal Interface Size', ['Ctrl+Alt+0']],
    splitView: ['Split View', ['Ctrl+Alt+S']],
    screenshot: ['Screenshot', ['Ctrl+Shift+S']], pip: ['Picture in Picture', ['Ctrl+Alt+P']],
    clearData: ['Delete Browsing History', ['Ctrl+Shift+Delete']], preferences: ['Preferences', ['Ctrl+,']],
  };

  const NAMES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc', ' ': 'Space' };

  // A key press as { ctrl, alt, shift, key }; null for a press of a modifier on its own.
  function fromInput({ ctrl, alt, shift, key }) {
    if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(key)) return null;
    const name = NAMES[key] || (key.length === 1 ? key.toUpperCase() : key);
    const letter = /^[A-Z]$/.test(name);
    return [ctrl && 'Ctrl', alt && 'Alt', (shift && (name.length > 1 || letter)) && 'Shift', name].filter(Boolean).join('+');
  }

  // Plain letters must not be bound, or typing would trigger commands.
  const valid = (accel) => typeof accel === 'string' && accel.length < 40 && (/^(Ctrl|Alt)\+/.test(accel) || /^F\d{1,2}$/.test(accel));

  function normalize(source) {
    const out = {};
    if (!source || typeof source !== 'object') return out;
    for (const command of Object.keys(COMMANDS)) {
      if (!Array.isArray(source[command])) continue;
      out[command] = [...new Set(source[command].filter(valid))].slice(0, 4);
    }
    return out;
  }

  // command -> accelerators, defaults overridden by the person's changes.
  function bindings(custom) {
    const out = {};
    for (const [command, [, keys]] of Object.entries(COMMANDS)) out[command] = custom?.[command] ? [...custom[command]] : [...keys];
    return out;
  }

  // accelerator -> command, for looking a key press up.
  function lookup(custom) {
    const map = new Map();
    for (const [command, keys] of Object.entries(bindings(custom))) for (const k of keys) map.set(k, command);
    return map;
  }

  // Gives a key to a command, taking it away from any other command that had it.
  function assign(custom, command, accel) {
    const next = bindings(custom);
    for (const c of Object.keys(next)) next[c] = next[c].filter((k) => k !== accel);
    next[command] = [accel];
    return diff(next);
  }

  // Only what differs from the built-in keys is worth saving.
  function diff(all) {
    const out = {};
    for (const [command, [, keys]] of Object.entries(COMMANDS)) {
      if (JSON.stringify(all[command]) !== JSON.stringify(keys)) out[command] = all[command];
    }
    return out;
  }

  return { COMMANDS, fromInput, valid, normalize, bindings, lookup, assign, diff };
});
