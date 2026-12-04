// The only bridge into the toolbar UI. Web pages never get this file.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Draws the extension buttons. Only works in the bundled copy of this file (npm run bundle); without it the toolbars still run.
try { require('electron-chrome-extensions/browser-action').injectBrowserAction(); } catch { /* not bundled */ }

const events = ['tabs', 'settings', 'status', 'hover', 'found', 'command', 'context-menu', 'page-focus', 'maximized', 'window-focus', 'pw-prompt'];
const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('browser', {
  init: invoke('init'), act: invoke('act'), save: invoke('save'), area: invoke('area'),
  snapshot: invoke('snapshot'), freeze: invoke('freeze'), history: invoke('history'),
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  on: (name, fn) => { if (events.includes(name)) ipcRenderer.on(name, (_e, payload) => fn(payload)); },
});
