// Bundles the toolbar preload so the extension buttons (<browser-action-list>) work inside the sandboxed UI window,
// and Classic Look (an ES module) for the UI window as the global ClassicTheme.
const path = require('node:path');
const esbuild = require('esbuild');

esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/main/preload.js')],
  outfile: path.join(__dirname, '../src/main/preload.bundle.js'),
  bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning',
});

esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/shared/theme.js')],
  outfile: path.join(__dirname, '../src/shared/theme.bundle.js'),
  bundle: true, platform: 'browser', format: 'iife', globalName: 'ClassicTheme', target: 'chrome120', logLevel: 'warning',
});
