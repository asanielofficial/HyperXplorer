// Keeping HyperXplorer itself up to date and set as the default browser.
const { app, shell } = require('electron');
const { execFile } = require('node:child_process');

class Updates {
  constructor(onChange) {
    this.onChange = onChange;
    this.info = { state: this.supported ? 'idle' : 'unsupported' };
    this.updater = null;
  }

  // Installed Windows builds and the Linux AppImage can update themselves. The portable build, a source checkout and macOS (unsigned) cannot.
  get supported() {
    if (!app.isPackaged || process.platform === 'darwin') return false;
    if (process.env.PORTABLE_EXECUTABLE_DIR) return false;
    return process.platform !== 'linux' || !!process.env.APPIMAGE;
  }

  set(info) { this.info = info; this.onChange(); }

  start() {
    if (!this.supported) return;
    const { autoUpdater } = require('electron-updater');
    this.updater = autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }));
    autoUpdater.on('update-available', (i) => this.set({ state: 'downloading', version: i.version, percent: 0 }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'current', checked: Date.now() }));
    autoUpdater.on('download-progress', (p) => this.set({ ...this.info, state: 'downloading', percent: Math.round(p.percent) }));
    autoUpdater.on('update-downloaded', (i) => this.set({ state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => this.set({ state: 'error', error: String(e.message || e).split('\n')[0].slice(0, 200) }));
  }

  check() {
    if (!this.updater || ['checking', 'downloading', 'ready'].includes(this.info.state)) return;
    this.updater.checkForUpdates().catch(() => {});
  }

  install() { if (this.info.state === 'ready') this.updater.quitAndInstall(); }
}

const isDefault = () => app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https');

// Windows 10 only lets the person choose, so this registers the browser and opens that settings page.
async function makeDefault() {
  app.setAsDefaultProtocolClient('http');
  app.setAsDefaultProtocolClient('https');
  if (process.platform === 'win32') {
    await shell.openExternal('ms-settings:defaultapps');
    return { ok: true, message: 'Windows opened Default apps. Choose HyperXplorer under Web browser.' };
  }
  if (process.platform === 'linux') {
    const desktop = process.env.APPIMAGE ? 'appimagekit-hyperxplorer.desktop' : 'hyperxplorer.desktop';
    return new Promise((resolve) => execFile('xdg-settings', ['set', 'default-web-browser', desktop], (e) => resolve(e
      ? { ok: false, message: 'Could not set it. Open Settings > Preferred Applications (or Default Applications) and choose HyperXplorer. An AppImage may first need to be integrated (for example with AppImageLauncher).' }
      : { ok: true, message: 'HyperXplorer is now the default browser.' })));
  }
  return { ok: isDefault(), message: isDefault() ? 'HyperXplorer is now the default browser.' : 'Could not set the default browser.' };
}

module.exports = { Updates, isDefault, makeDefault };
