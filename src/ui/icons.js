// Original toolbar artwork, drawn as small SVGs.
const ICONS = (() => {
  const svg = (body) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${body}</svg>`);
  const disc = (fill) => `<circle cx="12" cy="12" r="10.5" fill="${fill}" stroke="#0006"/>`;
  const line = 'fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"';
  return {
    back: svg(disc('#2f8f3a') + `<path d="M18 12H7M11.500 7L6.500 12l5 5" ${line}/>`),
    forward: svg(disc('#2f8f3a') + `<path d="M6 12h11M12.500 7l5 5-5 5" ${line}/>`),
    stop: svg(disc('#c4392f') + `<path d="M8 8l8 8M16 8l-8 8" ${line}/>`),
    reload: svg(disc('#2f74c0') + `<path d="M17 13a5 5 0 1 1-1.500-4.700M17 5.500v3.700h-3.700" ${line}/>`),
    home: svg('<path d="M5 11v10h14V11" fill="#f2e3b3" stroke="#6b5424"/><path d="M2 12L12 3l10 9z" fill="#c4553f" stroke="#6b2a1c"/><rect x="10" y="14" width="4" height="7" fill="#7a5a30"/>'),
    search: svg('<circle cx="10" cy="10" r="6.500" fill="#bfe0f7" stroke="#345" stroke-width="2"/><path d="M15 15l6 6" stroke="#8a5a20" stroke-width="3.500" stroke-linecap="round"/>'),
    favorites: svg('<path d="M12 2.500l2.900 6.200 6.600.8-4.900 4.600 1.300 6.600L12 17.400l-5.900 3.300 1.300-6.600L2.500 9.500l6.600-.8z" fill="#f6c21c" stroke="#8a6400"/>'),
    history: svg('<circle cx="12" cy="12" r="10" fill="#fff" stroke="#356" stroke-width="2"/><path d="M12 6v6l4.500 3" fill="none" stroke="#222" stroke-width="2" stroke-linecap="round"/>'),
    print: svg('<rect x="6" y="3" width="12" height="6" fill="#fff" stroke="#555"/><rect x="3" y="9" width="18" height="8" fill="#b9bec6" stroke="#444"/><rect x="6" y="14" width="12" height="7" fill="#fff" stroke="#555"/>'),
    page: svg('<path d="M6 2h9l4 4v16H6z" fill="#fff" stroke="#556"/><path d="M15 2v4h4M9 10h7M9 13h7M9 16h5" fill="none" stroke="#578"/>'),
    app: svg(disc('#1f5fa8') + '<path d="M16.500 7.500l-3 6-6 3 3-6z" fill="#fff"/><circle cx="12" cy="12" r="1.300" fill="#c4392f"/>'),
    lock: svg('<path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="#7a6320" stroke-width="2.200"/><rect x="5" y="11" width="14" height="10" fill="#f6c21c" stroke="#7a6320"/>'),
  };
})();
