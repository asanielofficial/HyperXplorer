// Runs in every web page. Finds login forms, tells the browser about them, notes what is typed when a form is
// submitted, and fills a login only when the browser says so. Pages cannot see or call anything in here.
const { ipcRenderer } = require('electron');

if (window.top === window) {
  const CH = 'hx:pw';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

  const visible = (el) => {
    if (!el.isConnected || el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0.1;
  };

  // The password field, the user name field before it, and a "new password" field if this is a sign-up or change form.
  function findFields(scope = document) {
    const pws = [...scope.querySelectorAll('input[type=password]')].filter(visible);
    const texts = [...scope.querySelectorAll('input:not([type]), input[type=text], input[type=email], input[type=tel]')].filter(visible);
    const fresh = pws.find((p) => /new-password/i.test(p.autocomplete));
    const current = pws.find((p) => !/new-password/i.test(p.autocomplete)) || null;
    const signup = !!fresh || (pws.length >= 2 && !current);
    const pw = current || pws[0] || null;
    const before = (ref) => { let found = null; for (const t of texts) { if (!ref || (t.compareDocumentPosition(ref) & Node.DOCUMENT_POSITION_FOLLOWING)) found = t; } return found; };
    const user = texts.find((t) => /username|email/i.test(t.autocomplete)) || before(pw);
    return { pw: fresh || pw, current, user: user || null, signup, count: pws.length };
  }

  function put(el, value) {
    if (!el) return;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fill({ username, password }, onlyEmpty = false) {
    const f = findFields();
    if (f.user && username !== undefined && (!onlyEmpty || !f.user.value)) put(f.user, username);
    if (f.pw && password !== undefined && (!onlyEmpty || !f.pw.value)) put(f.pw, password);
  }

  let last = '';
  function report() {
    const f = findFields();
    const msg = JSON.stringify([!!f.pw, f.signup, !!f.user]);
    if (msg === last) return;
    last = msg;
    ipcRenderer.send(CH, { type: 'state', hasPassword: !!f.pw, signup: f.signup, hasUser: !!f.user });
  }
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(report, 300); };
  new MutationObserver(soon).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'] });
  addEventListener('DOMContentLoaded', report);
  addEventListener('load', report);
  addEventListener('pageshow', () => { last = ''; report(); });

  // What was typed when a login form is sent.
  let watching = null;
  function capture(scope) {
    const f = findFields(scope && scope.querySelectorAll ? scope : document);
    if (!f.pw || !f.pw.value) return;
    ipcRenderer.send(CH, { type: 'capture', username: f.user ? f.user.value : '', password: f.pw.value, isNew: f.signup });
    clearInterval(watching);
    let n = 0;
    watching = setInterval(() => {
      if (!findFields().pw) { clearInterval(watching); ipcRenderer.send(CH, { type: 'gone' }); } else if (++n > 20) clearInterval(watching);
    }, 500);
  }
  addEventListener('submit', (e) => capture(e.target), true);
  addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    const b = e.target.closest && e.target.closest('button, input[type=submit], input[type=button], [role=button], a');
    if (b) capture(b.form || b.closest('form') || document);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.isTrusted && e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') capture(e.target.form || document);
  }, true);

  // The first real click or key press on a page with a saved login fills it (a page cannot cause this itself).
  let asked = false;
  const first = async (e) => {
    if (asked || !e.isTrusted) return;
    asked = true;
    const f = findFields();
    if (!f.pw || f.signup || f.pw.value) return;
    const found = await ipcRenderer.invoke(CH, { type: 'auto' });
    if (found) fill(found, true);
  };
  addEventListener('pointerdown', first, true);
  addEventListener('keydown', first, true);

  ipcRenderer.on(CH, (_e, msg) => {
    if (msg && msg.type === 'fill') fill(msg);
    if (msg && msg.type === 'fill-new') { const f = findFields(); if (f.signup) for (const p of document.querySelectorAll('input[type=password]')) if (visible(p)) put(p, msg.password); }
  });
}
