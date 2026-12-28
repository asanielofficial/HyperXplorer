// A small JSON file that saves itself shortly after it changes. Used by the contacts, calendar and mail data.
const fs = require('node:fs');
const path = require('node:path');

class Doc {
  constructor(file, defaults) {
    this.file = file;
    this.data = structuredClone(defaults);
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { if (e.code !== 'ENOENT') try { fs.copyFileSync(file, file + '.bad'); } catch { /* nothing to keep */ } }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
    this.timer.unref?.();
  }

  flush() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) { console.error('Could not save', this.file, e.message); }
  }
}

module.exports = { Doc };
