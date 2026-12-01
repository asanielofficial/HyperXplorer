// Privacy settings and the site lists they use. Pure functions, shared by the main process and tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Privacy = factory();
})(this, function () {
  const DEFAULT = {
    blockAds: true, blockTrackers: true, blockAnnoyances: false, // annoyances: cookie banners and similar, can break sites
    blockPopups: true, allowSites: [], popupSites: [],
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
    for (const k of ['blockAds', 'blockTrackers', 'blockAnnoyances', 'blockPopups']) if (typeof src[k] === 'boolean') out[k] = src[k];
    out.allowSites = hosts(src.allowSites);
    out.popupSites = hosts(src.popupSites);
    return out;
  }

  // Adds or removes one site from a list, returning the new list.
  const toggle = (list, host) => (list.includes(host) ? list.filter((h) => h !== host) : [...list, host]);

  return { DEFAULT, normalize, hostOf, matches, toggle };
});
