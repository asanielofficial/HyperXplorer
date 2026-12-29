// The only bridge into the Mail, Calendar and Contacts windows.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const events = ['settings', 'maximized', 'window-focus', 'changed', 'reminder', 'mail-status', 'compose'];

contextBridge.exposeInMainWorld('suite', {
  call: (name, ...args) => ipcRenderer.invoke('suite:call', name, ...args),
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  on: (name, fn) => { if (events.includes(name)) ipcRenderer.on(name, (_e, payload) => fn(payload)); },
});
