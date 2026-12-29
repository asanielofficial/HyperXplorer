// Settings, favorites and history, kept as JSON in the profile folder.
const fs = require('fs');
const path = require('path');
const Theme = require('../shared/theme');

const DEFAULTS = {
  theme: 'bevel', darkMode: false, colour: 'default',
  home: 'classic://home/', search: 'duckduckgo',
  favorites: [], history: [], privacy: {}, bounds: { width: 1100, height: 760 },
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.data = { ...DEFAULTS };
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      // Keep a damaged file for the user instead of overwriting it.
      if (e.code !== 'ENOENT') try { fs.copyFileSync(this.file, this.file + '.bad'); } catch {}
    }
    this.data.theme = Theme.canonicalId(this.data.theme); // classic, luna and aero became bevel, gel and glass
    if (!Array.isArray(this.data.favorites)) this.data.favorites = [];
    if (!Array.isArray(this.data.history)) this.data.history = [];
  }

  set(patch) {
    Object.assign(this.data, patch);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    clearTimeout(this.timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    fs.renameSync(this.file + '.tmp', this.file);
  }
}

module.exports = { Store };
