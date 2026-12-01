// Turns what was typed in the address bar into a URL to load.
const ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
};

function toURL(input, engine = 'duckduckgo') {
  const text = String(input).trim();
  if (!text) return null;
  if (text === 'about:blank') return text;
  if (text === 'about:home') return 'classic://home/';
  if (/^(https?|file):\/\//i.test(text) || /^classic:\/\/home\/?$/.test(text)) return text;
  const search = (ENGINES[engine] || ENGINES.duckduckgo).url + encodeURIComponent(text);
  if (/\s/.test(text)) return search;
  const local = /^(localhost|127(\.\d+){3}|\[::1\]|192\.168(\.\d+){2}|10(\.\d+){3})(:\d+)?([/?#].*)?$/i;
  if (local.test(text)) return 'http://' + text;
  const host = /^[^/?#:@]+\.[^/?#:@.\d][^/?#:@.]+(:\d+)?([/?#].*)?$/;
  const ip = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#].*)?$/;
  return host.test(text) || ip.test(text) ? 'https://' + text : search;
}

module.exports = { toURL, ENGINES };
