// Where downloads go, and the list shown in the Downloads window. Private downloads are saved but never listed.
const fs = require('node:fs');
const path = require('node:path');
const { app, shell } = require('electron');

// name (2).ext when name.ext is taken.
function freeName(dir, name) {
  const { name: base, ext } = path.parse(name);
  let file = path.join(dir, name), n = 1;
  while (fs.existsSync(file)) file = path.join(dir, `${base} (${++n})${ext}`);
  return file;
}

class Downloads {
  constructor(store, onChange) {
    this.store = store;
    this.onChange = onChange;
    this.items = [];
    this.live = new Map();
    this.next = 1;
  }

  get settings() { return { dir: '', ask: false, ...this.store.data.downloads }; }
  get dir() { const d = this.settings.dir; return d && fs.existsSync(d) ? d : app.getPath('downloads'); }

  // Called for every download; returns the list entry (or null for private ones).
  track(item, { private: isPrivate = false } = {}) {
    const name = item.getFilename();
    const { ask } = this.settings;
    if (ask) item.setSaveDialogOptions({ defaultPath: path.join(this.dir, name) });
    else { try { fs.mkdirSync(this.dir, { recursive: true }); } catch {} item.setSavePath(freeName(this.dir, name)); }
    if (isPrivate) return null;
    const rec = { id: this.next++, name, url: item.getURL().slice(0, 300), path: item.getSavePath() || '', state: 'progressing', received: 0, total: item.getTotalBytes(), started: Date.now() };
    this.items.unshift(rec);
    this.items.length = Math.min(this.items.length, 60);
    this.live.set(rec.id, item);
    let last = 0;
    item.on('updated', () => {
      rec.received = item.getReceivedBytes(); rec.total = item.getTotalBytes(); rec.path = item.getSavePath() || rec.path;
      rec.state = item.isPaused() ? 'paused' : 'progressing';
      if (Date.now() - last > 300) { last = Date.now(); this.onChange(); }
    });
    item.once('done', (_e, state) => {
      rec.state = state; rec.path = item.getSavePath() || rec.path; rec.received = item.getReceivedBytes();
      this.live.delete(rec.id);
      this.onChange();
    });
    return rec;
  }

  list() { return this.items.map((x) => ({ ...x, exists: x.state !== 'completed' || !x.path || fs.existsSync(x.path) })); }
  find(id) { return this.items.find((x) => x.id === id); }
  open(id) { const x = this.find(id); if (x?.path && x.state === 'completed') return shell.openPath(x.path); }
  show(id) { const x = this.find(id); if (x?.path) shell.showItemInFolder(x.path); }
  cancel(id) { this.live.get(id)?.cancel(); }
  clear() { this.items = this.items.filter((x) => this.live.has(x.id)); this.onChange(); }
}

module.exports = { Downloads, freeName };
