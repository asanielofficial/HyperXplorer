// The only bridge into the toolbar UI. Web pages never get this file.
const { contextBridge, ipcRenderer } = require('electron');

const events = ['tabs', 'settings', 'status', 'hover', 'found', 'command', 'context-menu', 'page-focus', 'maximized', 'window-focus'];
const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('browser', {
  init: invoke('init'), act: invoke('act'), save: invoke('save'), area: invoke('area'),
  snapshot: invoke('snapshot'), freeze: invoke('freeze'), history: invoke('history'),
  on: (name, fn) => { if (events.includes(name)) ipcRenderer.on(name, (_e, payload) => fn(payload)); },
});
