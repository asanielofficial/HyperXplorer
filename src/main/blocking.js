// Ad, tracker and annoyance blocking. Filter lists are downloaded, kept in the profile folder and refreshed every few days.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ipcMain } = require('electron');
const { ElectronBlocker, adsLists, adsAndTrackingLists, fullLists } = require('@ghostery/adblocker-electron');
const Privacy = require('../shared/privacy');

const PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
const MAX_AGE = 3 * 24 * 3600 * 1000;
const without = (a, b) => a.filter((u) => !b.includes(u));
const LISTS = { ads: adsLists, trackers: without(adsAndTrackingLists, adsLists), annoyances: without(fullLists, adsAndTrackingLists) };

class Blocking {
  // options: dir (profile folder), fetchText(url), privacy() -> current settings, onBlocked(webContentsId), onStatus()
  constructor(options) {
    Object.assign(this, options);
    this.engine = null;
    this.generation = 0;
    this.status = { state: 'off', updated: 0, rules: 0, error: '' };
    this.cache = path.join(this.dir, 'filters');
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
      if (!this.engine || this.skipPage(url)) return undefined;
      return this.engine.onInjectCosmeticFilters(event, url, msg);
    });
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => !!this.engine?.config.enableMutationObserver);
  }

  skipPage(url) { return Privacy.matches(Privacy.hostOf(url), this.privacy().allowSites); }
  siteAllowed(url) { return this.skipPage(url); }

  wanted() {
    const p = this.privacy();
    return [...(p.blockAds ? LISTS.ads : []), ...(p.blockTrackers ? LISTS.trackers : []), ...(p.blockAnnoyances ? LISTS.annoyances : [])];
  }

  async load(url, force) {
    const file = path.join(this.cache, crypto.createHash('sha1').update(url).digest('hex') + '.txt');
    let age = Infinity;
    try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { /* not downloaded yet */ }
    if (force || age > MAX_AGE) {
      try {
        const text = await this.fetchText(url);
        if (text.length < 100) throw new Error('empty list');
        fs.mkdirSync(this.cache, { recursive: true });
        fs.writeFileSync(file, text);
        return { text, fresh: true };
      } catch (e) {
        if (age === Infinity) return { text: '', error: `${new URL(url).pathname.split('/').pop()}: ${e.message}` };
      }
    }
    return { text: fs.readFileSync(file, 'utf8') };
  }

  // Rebuilds the filter engine for the categories now switched on. Newer calls win over older ones.
  async rebuild(force = false) {
    const generation = ++this.generation;
    const urls = this.wanted();
    if (!urls.length) {
      this.engine = null;
      this.status = { state: 'off', updated: 0, rules: 0, error: '' };
      return this.onStatus();
    }
    this.status = { ...this.status, state: 'loading', error: '' };
    this.onStatus();
    const parts = await Promise.all(urls.map((u) => this.load(u, force)));
    if (generation !== this.generation) return;
    const errors = parts.filter((p) => p.error).map((p) => p.error);
    const text = parts.map((p) => p.text).join('\n');
    if (!text.trim()) {
      this.engine = null;
      this.status = { state: 'error', updated: 0, rules: 0, error: errors[0] || 'No filter lists available' };
      return this.onStatus();
    }
    await new Promise((done) => setImmediate(done)); // let the window paint before the heavy part
    const engine = ElectronBlocker.parse(text);
    if (generation !== this.generation) return;
    this.engine = engine;
    const { networkFilters, cosmeticFilters } = engine.getFilters();
    this.status = { state: 'ready', updated: Date.now(), rules: networkFilters.length + cosmeticFilters.length, error: errors.join('; ') };
    this.onStatus();
  }

  // Blocking for one session: web requests and the page-hiding preload script.
  attach(ses) {
    ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD });
    const pageOf = (d) => d.webContents?.getURL() || d.referrer || '';
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!this.engine || this.skipPage(pageOf(details))) return callback({});
      this.engine.onBeforeRequest(details, (response) => {
        if (response.cancel || response.redirectURL) this.onBlocked(details.webContentsId);
        callback(response);
      });
    });
    ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!this.engine || this.skipPage(pageOf(details))) return callback({});
      this.engine.onHeadersReceived(details, callback);
    });
  }
}

module.exports = { Blocking, LISTS };
