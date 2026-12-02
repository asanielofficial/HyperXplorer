// Bundles the toolbar preload so the extension buttons (<browser-action-list>) work inside the sandboxed UI window.
const path = require('node:path');
const esbuild = require('esbuild');

esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/main/preload.js')],
  outfile: path.join(__dirname, '../src/main/preload.bundle.js'),
  bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning',
});
