// Privacy settings and the site lists they use. Pure functions, shared by the main process and tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Privacy = factory();
})(this, function () {
  const DEFAULT = {
    blockAds: true, blockTrackers: true, blockAnnoyances: false, // annoyances: cookie banners and similar, can break sites
    blockPopups: true, allowSites: [], popupSites: [],
    httpsOnly: false, clearOnExit: false, // HTTPS-only: plain http pages are opened as https first; clearOnExit: history, cookies and cache are deleted when the browser closes
  };

  // The part of an address that decides which site it belongs to; '' for anything that is not a web page.
  function hostOf(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/^www\./, '') : '';
    } catch { return ''; }
  }
  const matches = (host, list) => !!host && list.some((s) => host === s || host.endsWith('.' + s));
  const hosts = (list) => [...new Set((Array.isArray(list) ? list : []).map((s) => String(s).toLowerCase().trim()).filter((s) => /^[a-z0-9.-]{1,253}$/.test(s)))].slice(0, 500);

  function normalize(input) {
    const src = input && typeof input === 'object' ? input : {};
    const out = { ...DEFAULT, allowSites: [], popupSites: [] };
    for (const k of ['blockAds', 'blockTrackers', 'blockAnnoyances', 'blockPopups', 'httpsOnly', 'clearOnExit']) if (typeof src[k] === 'boolean') out[k] = src[k];
    out.allowSites = hosts(src.allowSites);
    out.popupSites = hosts(src.popupSites);
    return out;
  }

  // The https address to try instead of a plain http one, or '' when the page should be left alone:
  // not http at all, a local or private address, an IP number or a one-word name (none of them can have a normal certificate).
  function upgrade(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:') return '';
      const h = u.hostname.toLowerCase();
      if (!h.includes('.') || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')
        || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return '';
      u.protocol = 'https:';
      if (u.port === '80') u.port = '';
      return u.href;
    } catch { return ''; }
  }

  // Adds or removes one site from a list, returning the new list.
  const toggle = (list, host) => (list.includes(host) ? list.filter((h) => h !== host) : [...list, host]);

  return { DEFAULT, normalize, hostOf, matches, toggle, upgrade };
});
