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
    zone: svg(disc('#1f5fa8') + '<path d="M16.500 7.500l-3 6-6 3 3-6z" fill="#fff"/><circle cx="12" cy="12" r="1.300" fill="#c4392f"/>'),
    app: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(Brand.svg(Brand.mark({ prefix: 'ti', detail: false }), { size: 16 })),
    newtab: svg('<path d="M4 4h13v16H4z" fill="#fff" stroke="#556"/><circle cx="17" cy="17" r="6" fill="#2f8f3a"/><path d="M17 14v6M14 17h6" stroke="#fff" stroke-width="2"/>'),
    open: svg('<path d="M2 6h7l2 3h10v11H2z" fill="#f2c94c" stroke="#7a5c10"/><path d="M5 12h18l-3 8H2z" fill="#ffe08a" stroke="#7a5c10"/>'),
    save: svg('<path d="M3 3h15l3 3v15H3z" fill="#3b6fb0" stroke="#16365c"/><rect x="7" y="3" width="9" height="6" fill="#dde6f0"/><rect x="6" y="13" width="12" height="8" fill="#fff"/>'),
    find: svg('<path d="M4 2h11l4 4v16H4z" fill="#fff" stroke="#556"/><circle cx="11" cy="12" r="4.500" fill="#bfe0f7" stroke="#345" stroke-width="1.800"/><path d="M14 15l5 5" stroke="#8a5a20" stroke-width="2.600"/>'),
    zoomin: svg('<circle cx="10" cy="10" r="7" fill="#fff" stroke="#345" stroke-width="2"/><path d="M6.500 10h7M10 6.500v7M15 15l6 6" stroke="#234" stroke-width="2.400"/>'),
    zoomout: svg('<circle cx="10" cy="10" r="7" fill="#fff" stroke="#345" stroke-width="2"/><path d="M6.500 10h7M15 15l6 6" stroke="#234" stroke-width="2.400"/>'),
    fullscreen: svg('<rect x="2" y="4" width="20" height="16" fill="#cfe2f7" stroke="#345"/><path d="M5 11V7h4M19 11V7h-4M5 13v4h4M19 13v4h-4" fill="none" stroke="#234" stroke-width="2"/>'),
    source: svg('<rect x="2" y="3" width="20" height="18" fill="#fff" stroke="#445"/><path d="M9 8l-4 4 4 4M15 8l4 4-4 4" fill="none" stroke="#2a62a8" stroke-width="2.200"/>'),
    addfavorite: svg('<path d="M10 3l2.400 5 5.400.7-4 3.800 1 5.500-4.800-2.600L5.200 18l1-5.500-4-3.800L7.600 8z" fill="#f6c21c" stroke="#8a6400"/><circle cx="18" cy="17" r="5" fill="#2f8f3a"/><path d="M18 14.500v5M15.500 17h5" stroke="#fff" stroke-width="1.800"/>'),
    options: svg('<circle cx="12" cy="12" r="7" fill="none" stroke="#667" stroke-width="4" stroke-dasharray="3.200 2.300"/><circle cx="12" cy="12" r="5" fill="#cdd3dc" stroke="#445"/><circle cx="12" cy="12" r="2" fill="#fff" stroke="#445"/>'),
    shield: svg('<path d="M12 2l8 3v6c0 5-3.500 9-8 11-4.500-2-8-6-8-11V5z" fill="#3b7dd8" stroke="#16365c"/><path d="M12 2v20c-4.500-2-8-6-8-11V5z" fill="#1f5fa8"/><path d="M8.500 12l2.500 2.500 4.500-5" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>'),
    privatetab: svg('<path d="M4 4h13v16H4z" fill="#555" stroke="#222"/><path d="M6 10h9M7 8l1.500-3h4L14 8z" fill="#ddd" stroke="#ddd"/><circle cx="8.500" cy="14" r="2" fill="none" stroke="#fff" stroke-width="1.400"/><circle cx="12.500" cy="14" r="2" fill="none" stroke="#fff" stroke-width="1.400"/><circle cx="17" cy="17" r="6" fill="#2f8f3a"/><path d="M17 14v6M14 17h6" stroke="#fff" stroke-width="2"/>'),
    key: svg('<circle cx="8" cy="12" r="5" fill="#f6c21c" stroke="#7a6320" stroke-width="1.800"/><circle cx="8" cy="12" r="1.800" fill="#fff" stroke="#7a6320"/><path d="M13 12h9M19 12v4M16 12v3" fill="none" stroke="#7a6320" stroke-width="2.200"/>'),
    mail: svg('<rect x="2.500" y="5" width="19" height="14" rx="1.500" fill="#fff" stroke="#44546a" stroke-width="1.500"/><path d="M3 6.500l9 7 9-7" fill="none" stroke="#2f74c0" stroke-width="2" stroke-linejoin="round"/>'),
    calendar: svg('<rect x="3" y="4.500" width="18" height="17" fill="#fff" stroke="#44546a" stroke-width="1.500"/><rect x="3" y="4.500" width="18" height="5" fill="#c4392f" stroke="#7a2018"/><path d="M8 2.500v4M16 2.500v4" stroke="#333" stroke-width="2" stroke-linecap="round"/><path d="M7 13h2M11 13h2M15 13h2M7 17h2M11 17h2" stroke="#44546a" stroke-width="2"/>'),
    contacts: svg('<rect x="3" y="3" width="18" height="18" rx="1.500" fill="#f2e3b3" stroke="#6b5424" stroke-width="1.500"/><circle cx="12" cy="10" r="3" fill="#2f74c0" stroke="#16365c"/><path d="M6 18c0-3.500 3-4.500 6-4.500s6 1 6 4.500z" fill="#2f74c0" stroke="#16365c"/>'),
    lock: svg('<path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="#7a6320" stroke-width="2.200"/><rect x="5" y="11" width="14" height="10" fill="#f6c21c" stroke="#7a6320"/>'),
  };
})();
