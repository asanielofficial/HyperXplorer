// Browser extensions for normal tabs (private tabs never get them).
// Chrome Web Store installs and the extension buttons come from electron-chrome-web-store and electron-chrome-extensions;
// folders and .zip files the person picks are copied into the profile and loaded at every start.
const fs = require('node:fs');
const path = require('node:path');
const { ElectronChromeExtensions } = require('electron-chrome-extensions');
const store = require('electron-chrome-web-store');

const STORE_ID = /\b([a-p]{32})\b/;

class Extensions {
  // dir: the profile folder; session: the normal (non-private) session;
  // tabs: the browser's own tab hooks (createTab, selectTab, removeTab); approve(details): asks before a store install.
  constructor({ dir, session, tabs, approve, onChange }) {
    this.session = session;
    this.storeDir = path.join(dir, 'Extensions');
    this.localDir = path.join(dir, 'LocalExtensions');
    this.onChange = onChange || (() => {});
    this.approve = approve;
    ElectronChromeExtensions.handleCRXProtocol(require('electron').session.defaultSession);
    this.chrome = new ElectronChromeExtensions({ session, ...tabs });
  }

  get all() { return this.session.extensions.getAllExtensions(); }

  async start() {
    fs.mkdirSync(this.localDir, { recursive: true });
    try {
      await store.installChromeWebStore({
        session: this.session, extensionsPath: this.storeDir, autoUpdate: true,
        beforeInstall: async (details) => ({ action: (await this.approve?.(details)) === false ? 'deny' : 'allow' }),
      });
    } catch (e) { console.error('Chrome Web Store support failed:', e.message); }
    for (const name of fs.readdirSync(this.localDir)) {
      try { await this.session.extensions.loadExtension(path.join(this.localDir, name)); }
      catch (e) { console.error('Could not load extension', name, e.message); }
    }
    this.onChange();
  }

  list() {
    return this.all.map((x) => ({
      id: x.id, name: x.name, version: x.version, description: x.manifest.description && !x.manifest.description.startsWith('__MSG_') ? x.manifest.description : '',
      source: x.path.startsWith(this.localDir) ? 'local' : 'store',
    })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // The folder that holds manifest.json, which may be one level down inside a .zip.
  static root(dir) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
    const inner = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory());
    if (inner.length === 1 && fs.existsSync(path.join(dir, inner[0], 'manifest.json'))) return path.join(dir, inner[0]);
    throw new Error('There is no manifest.json there, so it is not an unpacked extension.');
  }

  async addLocal(source) {
    const target = path.join(this.localDir, `${path.basename(source).replace(/[^\w.-]+/g, '_').slice(0, 40)}-${Date.now().toString(36)}`);
    try {
      if (/\.zip$/i.test(source)) {
        const Zip = require('adm-zip');
        new Zip(source).extractAllTo(target, true);
      } else if (fs.statSync(source).isDirectory()) fs.cpSync(source, target, { recursive: true });
      else throw new Error('Pick an unpacked extension folder or a .zip file.');
      const root = Extensions.root(target);
      const ext = await this.session.extensions.loadExtension(root);
      this.onChange();
      return ext.name;
    } catch (e) {
      fs.rmSync(target, { recursive: true, force: true });
      throw e;
    }
  }

  async addStore(text) {
    const id = STORE_ID.exec(String(text))?.[1];
    if (!id) throw new Error('Paste the Chrome Web Store address of the extension (or its 32-letter ID).');
    const ext = await store.installExtension(id, { session: this.session, extensionsPath: this.storeDir });
    this.onChange();
    return ext.name;
  }

  async remove(id) {
    const ext = this.session.extensions.getExtension(id);
    if (!ext) return;
    if (ext.path.startsWith(this.localDir)) {
      this.session.extensions.removeExtension(id);
      let dir = ext.path;
      while (path.dirname(dir) !== this.localDir && dir.startsWith(this.localDir)) dir = path.dirname(dir);
      fs.rmSync(dir, { recursive: true, force: true });
    } else await store.uninstallExtension(id, { session: this.session, extensionsPath: this.storeDir });
    this.onChange();
  }
}

module.exports = { Extensions, STORE_ID };
