/* SF Κέντρο — core: DOM helpers, API, router, dialogs, jobs. */
'use strict';
const App = window.App = { views: {}, state: null, badges: {} };
let TOKEN = document.querySelector('meta[name="sfk-token"]').content;
// server mode: one program for every PC, each person logs in (local mode: this PC only)
const MODE = (document.querySelector('meta[name="sfk-mode"]') || {}).content === 'server' ? 'server' : 'local';
// this browser tab, so it is not told about its own changes
const CLIENT = Math.random().toString(36).slice(2) + Date.now().toString(36);

// ---------- DOM ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'required' || k === 'readOnly') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false || k === '') continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
/**
 * (31/12 «σέρνω το μενού κάτω και πάει μόνο του πάνω») The children of `el` become `nodes` WITHOUT emptying it: a child that
 * is already the same stays as it is, a link to the same place gets the new numbers inside the same element, only the rest is
 * replaced. So a menu keeps its scroll, its focus and the press of the finger while its numbers change.
 */
function patch(el, nodes) {
  const want = nodes.flat(Infinity).filter(Boolean);
  want.forEach((n, i) => {
    const cur = el.children[i];
    if (!cur) { el.appendChild(n); return; }
    if (cur.isEqualNode(n)) return;
    const same = cur.tagName === 'A' && n.tagName === 'A' && cur.getAttribute('href') === n.getAttribute('href');
    if (!same) { cur.replaceWith(n); return; }
    for (const a of [...cur.attributes]) if (!n.hasAttribute(a.name)) cur.removeAttribute(a.name);
    for (const a of [...n.attributes]) if (cur.getAttribute(a.name) !== a.value) cur.setAttribute(a.name, a.value);
    cur.replaceChildren(...n.childNodes);
  });
  while (el.children.length > want.length) el.lastElementChild.remove();
  return el;
}
/**
 * (31/12 «θέλω να δουλεύουν όλα τα κουμπιά») A press is lost when its button is drawn again between the finger going down and
 * up (the browser sends no click to an element that left the page): numbers that refresh by themselves did that every 0,8″
 * while a job ran. What refreshes by itself waits for the finger (whenFree); and if a screen still replaced the button, the
 * press goes to the SAME button drawn in its place — same words, same row — never to another one.
 */
const press = { on: false, el: null, sig: '', x: 0, y: 0, later: new Map() };
const PRESSABLE = 'button, a, summary, [role=button]';
const pressSig = (el) => { const row = el.closest('[data-id], [data-sig], li, tr, .panel'); return [el.tagName, el.textContent, el.getAttribute('aria-label') || '', el.getAttribute('href') || '', row ? row.textContent : (el.closest('[id]') || {}).id || ''].join('|'); };
function whenFree(key, fn) { if (press.on) { press.later.set(key, fn); return false; } fn(); return true; }
function pressEnd() {
  if (!press.on) return;
  press.on = false;
  const { el, sig, x, y } = press;
  press.el = null;
  setTimeout(() => {
    if (el && !el.isConnected) {
      const at = document.elementFromPoint(x, y), now = at && at.closest(PRESSABLE);
      if (now && !now.disabled && pressSig(now) === sig) now.click();
    }
    const todo = [...press.later.values()]; press.later.clear();
    for (const f of todo) { try { f(); } catch (e) { console.error(e); } }
  }, 0);
}
document.addEventListener('pointerdown', (e) => { if (e.button) return; const el = e.target.closest ? e.target.closest(PRESSABLE) : null; Object.assign(press, { on: true, el, sig: el ? pressSig(el) : '', x: e.clientX, y: e.clientY }); }, true);
document.addEventListener('pointerup', (e) => { press.x = e.clientX; press.y = e.clientY; pressEnd(); }, true);
document.addEventListener('pointercancel', () => { press.el = null; pressEnd(); }, true);
window.addEventListener('blur', () => { press.el = null; pressEnd(); });
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

const ICONS = {
  today: 'M4 5h16M4 5v14h16V5M8 3v4M16 3v4M8 12h3M8 16h6',
  products: 'M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10',
  checks: 'M9 12l2 2 4-4M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  new: 'M12 5v14M5 12h14',
  suppliers: 'M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6M9 11h.01M15 11h.01',
  market: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-6',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  sync: 'M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0011.8 2.4L20 14M18.4 9A7 7 0 006.6 6.6L4 10',
  x: 'M6 6l12 12M18 6L6 18',
  file: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6',
  folder: 'M3 6h6l2 2h10v11H3z',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  edit: 'M4 20h4L20 8l-4-4L4 16zM14 6l4 4',
  search: 'M11 18a7 7 0 110-14 7 7 0 010 14zM20 20l-4-4',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  chev: 'M6 9l6 6 6-6',
  check: 'M5 12l5 5L20 7',
  power: 'M12 3v8M6.3 6.3a8 8 0 1011.4 0',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 110-18 9 9 0 010 18z',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3M12 15v2',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  fixes: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
  tree: 'M4 4h6v5H4zM14 15h6v5h-6zM14 7h6v5h-6zM7 9v8h7M7 10h7',
  phone: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
};
function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICONS[name] || ''); s.appendChild(p);
  return s;
}
function btn(label, opts, onClick) {
  if (typeof opts === 'function') { onClick = opts; opts = {}; }
  opts = opts || {};
  return h('button', { type: 'button', class: 'btn ' + (opts.cls || ''), onclick: onClick, disabled: opts.disabled, title: opts.title }, opts.icon ? icon(opts.icon) : null, label);
}

// ---------- format ----------
// singular of the words counted on the screens (10/12: «πριν 1 λεπτά», «1 προϊόντα» → «1 λεπτό», «1 προϊόν»)
const PL_ONE = { 'προϊόντα': 'προϊόν', 'αλλαγές': 'αλλαγή', 'λεπτά': 'λεπτό', 'καταστήματα': 'κατάστημα', 'πηγές': 'πηγή', 'φορές': 'φορά', 'μάρκες': 'μάρκα', 'κατηγορίες': 'κατηγορία', 'υπολογιστές': 'υπολογιστής', 'προτάσεις': 'πρόταση', 'διορθώσεις': 'διόρθωση', 'ευρήματα': 'εύρημα', 'παραλλαγές': 'παραλλαγή', 'ώρες': 'ώρα', 'μέρες': 'μέρα', 'κωδικοί': 'κωδικός' };
const fmt = {
  money(n) { n = Number(n) || 0; return n.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; },
  num(n) { return (Number(n) || 0).toLocaleString('el-GR'); },
  date(iso) { return iso ? new Date(iso).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; },
  dateTime(iso) { return iso ? new Date(iso).toLocaleString('el-GR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; },
  ago(iso) {
    if (!iso) return 'ποτέ';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'μόλις τώρα';
    if (m < 60) return `πριν ${fmt.pl(m, 'λεπτά')}`;
    const hrs = Math.round(m / 60);
    if (hrs < 24) return `πριν ${hrs} ${hrs === 1 ? 'ώρα' : 'ώρες'}`;
    const d = Math.round(hrs / 24);
    return `πριν ${d} ${d === 1 ? 'μέρα' : 'μέρες'}`;
  },
  plural(n, one, many) { return `${fmt.num(n)} ${n === 1 ? one : many}`; },
  /** A count with the right Greek form: «1 προϊόν», «2 προϊόντα». `v` may be already formatted («1.234»). */
  pl(v, many) {
    const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'));
    return `${v} ${n === 1 ? (PL_ONE[many] || many) : many}`;
  },
};
const SITE_SHORT = { sf: 'SF', st: 'ΣΤ' };
function siteName(site) { return (App.state && App.state.settings.sites[site].name) || site; }
function sitePill(site) { return h('span', { class: 'pill ' + site, title: siteName(site) }, siteName(site)); }

// ---------- activity (for the automatic lock) ----------
let lastInput = Date.now();
for (const ev of ['mousedown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
// (11/12 «τα loading που κάνει συνεχώς») a press (click, key, tap) — not the wheel: scrolling is reading, not asking
let lastPress = 0;
for (const ev of ['mousedown', 'keydown', 'touchstart']) document.addEventListener(ev, () => { lastPress = Date.now(); }, { passive: true, capture: true });
// (10/12 «όταν διαβάζεις κάτι να χάνεσαι») reading = scrolling the page: a screen that is being read is not drawn again
//  under the eyes; a small bar offers the fresh one (see live.busy)
let lastScroll = 0;
window.addEventListener('scroll', () => { lastScroll = Date.now(); }, { passive: true });

/**
 * Draw something again WITHOUT losing the reader's place (10/12): the line the eyes are on stays where it is on the
 * screen, and what was open (<details>, «Γιατί;») stays open — the new screen is matched to the old one by its words.
 * `fn` draws (sync or async). Never fails because of this: at worst the scroll is as before.
 */
let placing = 0;
async function keepPlace(fn, root) {
  if (placing) return fn(); // (already inside one: the outer one keeps the place)
  placing++;
  try { return await keepPlaceNow(fn, root); } finally { placing--; }
}
async function keepPlaceNow(fn, root) {
  const box = root || document.getElementById('main') || document.body;
  const sig = (el) => el.tagName + '|' + String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const y0 = window.scrollY;
  let anchor = null, top = 0, nth = 0;
  try {
    // the first block that starts on the screen (below a sticky header), else the one the top of the screen cuts
    const cands = box.querySelectorAll('h1,h2,h3,h4,p,li,tr,summary,.card,[data-k],.fx-card,.pick-row,label,b');
    const head = 70;
    for (const el of cands) {
      const r = el.getBoundingClientRect();
      if (!r.height || r.bottom < head) continue;
      if (String(el.textContent || '').trim().length < 3) continue;
      anchor = sig(el); top = r.top;
      // (the same words more than once on the screen: the same one of them)
      for (const o of box.querySelectorAll(el.tagName)) { if (o === el) break; if (sig(o) === anchor) nth++; }
      break;
    }
  } catch (_) { anchor = null; }
  const open = new Set();
  try {
    box.querySelectorAll('details[open] > summary').forEach((x) => open.add(sig(x)));
    box.querySelectorAll('.u-why:not([hidden])').forEach((x) => open.add('WHY|' + sig(x)));
  } catch (_) { /* nothing kept open */ }
  await fn();
  // (App.route puts a NEW <main> in place of the old one: look in the one on the screen now)
  const now = root && root.isConnected ? root : document.getElementById('main') || document.body;
  try {
    if (open.size) {
      now.querySelectorAll('details > summary').forEach((x) => { if (open.has(sig(x)) && x.parentNode && !x.parentNode.open) x.parentNode.open = true; });
      now.querySelectorAll('.u-why[hidden]').forEach((x) => { if (open.has('WHY|' + sig(x))) x.hidden = false; });
    }
    if (anchor && y0 > 0) {
      const tag = anchor.split('|')[0];
      let found = null;
      let k = 0;
      for (const el of now.querySelectorAll(tag)) if (sig(el) === anchor) { found = el; if (k++ >= nth) break; }
      if (found) window.scrollBy(0, found.getBoundingClientRect().top - top);
      else window.scrollTo(0, y0);
    } else if (y0 > 0) window.scrollTo(0, y0);
  } catch (_) { try { window.scrollTo(0, y0); } catch (__) { /* nothing */ } }
}

// ---------- API ----------
// The program in the cloud sleeps when nobody uses it (free plan) and needs some seconds to wake up; a request may
// also meet it while it restarts. Then the screen says so and tries again by itself instead of staying blank.
const waking = {
  n: 0, el: null, slow: 0,
  show(text) {
    if (!this.el) { this.el = h('div', { class: 'wakebar', role: 'status' }); document.body.appendChild(this.el); }
    this.el.textContent = text;
  },
  hide() { if (this.el && !this.n && !this.slow) { this.el.remove(); this.el = null; } },
};
// at start the screens may be drawn from what this device kept, before the program has answered: every request waits
// for the sign-in check (it brings the token the requests need)
let gate = Promise.resolve();
async function api(method, path, body) { return (await call(method, path, body)).data; }
// (3/12 «λέει συνέχεια Φορτώνει… — σπαστικό») the note of a slow answer only when a PERSON waits for it (just clicked,
// opened a screen, sent a change) — never for the refreshes behind a screen that is already shown — and first only a
// thin line at the top; words only if it takes long
const loadLine = {
  n: 0, el: null,
  on() { this.n++; if (!this.el) { this.el = h('div', { class: 'loadline', role: 'progressbar', 'aria-label': 'Φορτώνει' }); document.body.appendChild(this.el); } },
  off() { this.n = Math.max(0, this.n - 1); if (!this.n && this.el) { this.el.remove(); this.el = null; } },
};
const BEHIND = /^\/api\/(jobs\/|save-status|state\b|now\b|events\b|pulse\b|work\/now\b)/;
async function call(method, path, body, o) {
  await gate;
  if (lockShown && MODE === 'server') { const e = new Error('Περιμένει άδεια.'); e.locked = true; throw e; }
  const opt = { method, headers: { 'X-SFK': TOKEN, 'X-Client': CLIENT, 'X-Active': Date.now() - lastInput < 60000 ? '1' : '0' }, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let res;
  // a slow answer a person waits for: a thin line after 0,6″, a few words only after 12″
  // (11/12) the program's own looks behind the screen (a job's progress, the save sign, the menu's numbers, the sidebar)
  //  never show a loading line, whatever the person did a moment ago: only what the person asked for, or a screen opening
  const waited = !(o && o.quiet) && !BEHIND.test(path) && (method !== 'GET' || Date.now() - lastPress < 2500 || Date.now() - kept.routeAt < 2500);
  let slowShown = false, lineShown = false;
  const lineTimer = waited ? setTimeout(() => { lineShown = true; loadLine.on(); }, 600) : null;
  const slowTimer = waited ? setTimeout(() => { slowShown = true; waking.slow++; if (!waking.n) waking.show('Αργεί λίγο να απαντήσει — συνεχίζει μόνο του.'); }, 12000) : null;
  try {
    for (let tryNo = 0; ; tryNo++) {
      let netErr = false;
      // (30/11) never an endless wait for one answer: 45″ for a read, 120″ for a change (files, research)
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const to = ac ? setTimeout(() => ac.abort(), method === 'GET' ? 45000 : 120000) : null;
      try { res = await fetch(path, Object.assign({}, opt, ac ? { signal: ac.signal } : {})); } catch (_) { netErr = true; res = undefined; } finally { if (to) clearTimeout(to); }
      // An answer that is not the program (for example an expired tunnel link): not
      // «it is starting» — the connection is looked for again (public/js/conn.js) and this request says so at once
      if (MODE === 'server' && window.Conn && res && !res.ok && res.status !== 401 && res.status !== 423) {
        const peek = Conn.classify({ res: res.clone(), text: await res.clone().text().catch(() => ''), ms: 0 });
        if (['tunnel', 'not_app'].includes(peek.kind)) { Conn.lost(peek.kind); throw new Error('Χάθηκε η σύνδεση με το πρόγραμμα — ψάχνω τη σωστή διεύθυνση (δες την μπάρα κάτω).'); }
      }
      // 502/503/504 = the program is (re)starting: nothing was done yet, so trying again is safe
      const restarting = (netErr && method === 'GET') || (res && (res.status === 502 || res.status === 503 || (res.status === 504 && method === 'GET')));
      if (!restarting || MODE !== 'server') break;
      if (tryNo >= 40) break; // about 3 minutes
      waking.n++;
      waking.show(netErr && !navigator.onLine ? 'Δεν υπάρχει internet· ξαναδοκιμάζω…' : 'Το πρόγραμμα ξυπνάει ή ξεκινάει (μπορεί να θέλει 1-2 λεπτά)… ξαναδοκιμάζω μόνο του.');
      await new Promise((r) => setTimeout(r, Math.min(2000 + tryNo * 1000, 6000)));
      waking.n--;
    }
  } finally {
    clearTimeout(slowTimer); clearTimeout(lineTimer);
    if (lineShown) loadLine.off();
    if (slowShown) waking.slow--;
    waking.hide();
  }
  if (!res) throw new Error(MODE === 'server' ? 'Δεν υπάρχει σύνδεση με το πρόγραμμα. Έλεγξε το internet και ξαναδοκίμασε.' : 'Το πρόγραμμα δεν απαντά. Μήπως έκλεισε το μαύρο παράθυρο; Άνοιξέ το ξανά.');
  let data = null, text = '';
  try { text = await res.text(); data = JSON.parse(text); } catch (_) { data = null; }
  if (res.status === 423) { showLock(); const e = new Error('Το πρόγραμμα είναι κλειδωμένο.'); e.locked = true; throw e; }
  // (31/12) not known (any more), or another tab renewed the key: asked once more — this computer comes in by itself, nothing is typed
  if ((res.status === 401 || res.status === 403) && data && data.login) {
    if (!(o && o.again) && await renew()) return call(method, path, body, Object.assign({}, o, { again: true }));
    kept.wipe(); showAsk(); const e = new Error(data.error || 'Χρειάζεται άδεια.'); e.locked = true; throw e;
  }
  if (!res.ok) throw new Error((data && data.error) || ('Σφάλμα ' + res.status));
  if (method !== 'GET') kept.changed(); // something was changed: what is kept may be old now
  return { data, text };
}

// ---------- instant screens ----------
// The last answer of every list is kept (in memory; the main work lists also on this device) and shown at once when
// a screen opens; the fresh answer follows, and the screen is drawn again only if something changed. So a tab opens
// in no time even when the program in the cloud needs a second to answer — or is still waking up.
const KEEPABLE = /^\/api\/(dashboard|flow|fixes|checks|check|products|product|market|suppliers|brands|drafts|history|state)\b/;
const ON_DEVICE = /^\/api\/(dashboard|flow|fixes|state)\b/; // no costs or supplier terms in these
const kept = {
  mem: new Map(), // path → { text, at }
  used: new Set(), // what the open screen has read
  opening: 0, touched: 0, routeAt: 0, timer: null,
  pre: 'sfk:k:', days: 3, budget: 1500000,
  disk() { return MODE === 'server'; },
  /**
   * (31/12 «να δουλεύουν όλα τα κουμπιά») a press changed something: every answer asked for before it is old. Before, an answer read
   * less than 1,5″ before the press was given again right after it — the button looked as if it had done nothing.
   */
  changed() {
    this.touched = Date.now();
    if (!this.disk()) return;
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(this.pre) && k !== this.pre + '/api/state') localStorage.removeItem(k); } } catch (_) { /* no storage */ }
  },
  put(path, text, asked) {
    const was = this.mem.get(path);
    if (was && asked && was.asked > asked) return; // (a slow older answer never lands on a newer one)
    this.mem.set(path, { text, at: Date.now(), asked: asked || Date.now() });
    if ((asked || Date.now()) < this.touched) return; // asked before the change: not kept on the device
    if (!this.disk() || !ON_DEVICE.test(path) || text.length > 400000) return;
    try {
      localStorage.setItem(this.pre + path, JSON.stringify({ at: Date.now(), text }));
      // a small budget: the oldest answers leave first
      const all = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(this.pre)) all.push([k, localStorage.getItem(k).length]); }
      let total = all.reduce((n, x) => n + x[1], 0);
      if (total > this.budget) {
        const byAge = all.map(([k, n]) => { let at = 0; try { at = JSON.parse(localStorage.getItem(k)).at; } catch (_) { /* odd entry */ } return [k, n, at]; }).sort((a, b) => a[2] - b[2]);
        for (const [k, n] of byAge) { if (total <= this.budget * 0.7) break; if (k === this.pre + path) continue; localStorage.removeItem(k); total -= n; }
      }
    } catch (_) { /* storage full or switched off: memory only */ }
  },
  /** At start: what this device kept (only for the person who was signed in here, and not older than a few days). */
  load() {
    if (!this.disk()) return null;
    try {
      const old = Date.now() - this.days * 864e5;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k.startsWith(this.pre)) continue;
        let e = null; try { e = JSON.parse(localStorage.getItem(k)); } catch (_) { /* odd entry */ }
        if (!e || !e.text || e.at < old) { localStorage.removeItem(k); continue; }
        this.mem.set(k.slice(this.pre.length), { text: e.text, at: e.at });
      }
      const st = this.mem.get('/api/state');
      return st ? JSON.parse(st.text) : null;
    } catch (_) { return null; }
  },
  /** Sign-out, or the sign-in ended: nothing of the shop stays on this device. */
  wipe() {
    this.mem.clear(); this.used.clear();
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k.startsWith(this.pre)) localStorage.removeItem(k); } } catch (_) { /* no storage */ }
  },
  async fetch(path, o) { const t = Date.now(); const r = await call('GET', path, undefined, o); if (r.text) this.put(path, r.text, t); return r.data; },
  /** Ask again behind the screen; if the answer changed, the screen is drawn again (or a small bar offers it). */
  refresh(path, token) {
    const before = (this.mem.get(path) || {}).text, t = Date.now();
    return call('GET', path, undefined, { quiet: true }).then((r) => {
      if (!r.text) return false;
      this.put(path, r.text, t);
      if (r.text === before) return false;
      if (token === this.opening || token === this.routeToken) this.redraw(true);
      return true;
    }).catch(() => false);
  },
  /** opening: the fresh answer of a screen that has just opened — not if the person has already touched it. */
  redraw(opening) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const working = live.busy() || (opening && lastInput > this.routeAt + 120);
      if (working) { live.showBar(); return; } // never under the fingers: a small bar offers the fresh screen
      keepPlace(() => App.route({ quiet: true }));
    }, 80);
  },
  /** (14/12) a decision changed products: what other screens kept is forgotten, so they open with the change (no redraw now). */
  forget(re) { for (const k of [...this.mem.keys()]) if (re.test(k)) this.mem.delete(k); try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(this.pre) && re.test(k.slice(this.pre.length))) localStorage.removeItem(k); } } catch (_) { /* no storage */ } },
  /** Something changed elsewhere (another PC, a job): ask again what the open screen shows. */
  async recheck() {
    const token = this.routeToken;
    const paths = [...this.used].slice(-8);
    const changed = await Promise.all(paths.map((p) => this.refresh(p, -1)));
    if (token === this.routeToken && changed.some(Boolean)) this.redraw(false);
  },
};
function GETPATH(p, q) { return p + (q ? '?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)).toString() : ''); }
/** o.quiet: a look behind the screen (never a loading line). */
function GET(p, q, o) {
  const path = GETPATH(p, q).replace(/\?$/, '');
  if (!KEEPABLE.test(p)) return call('GET', path, undefined, o).then((r) => r.data);
  kept.used.add(path);
  const hit = kept.mem.get(path);
  if (hit && !(hit.asked < kept.touched)) {
    const age = Date.now() - hit.at;
    // just read (the redraw after a fresh answer), or a screen is opening: the kept answer now, the fresh one behind
    if (age < 1500) return Promise.resolve(JSON.parse(hit.text));
    if (kept.opening) { kept.refresh(path, kept.opening); return Promise.resolve(JSON.parse(hit.text)); }
  }
  return kept.fetch(path, o);
}

// ---------- lock screen (PIN) ----------
let lockShown = false;
let lockWaiters = [];
function showLock(msg) {
  if (lockShown) return;
  lockShown = true;
  try { drawer.close(); modal.close(); } catch (_) { /* not ready yet */ }
  const err = h('div', { class: 'lock-err', role: 'alert' }, msg || '');
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', placeholder: 'PIN', 'aria-label': 'PIN', autofocus: true });
  const go = async () => {
    err.textContent = '';
    const v = pin.value; pin.value = '';
    if (!v) { pin.focus(); return; }
    try {
      const r = await fetch('/api/unlock', { method: 'POST', headers: { 'X-SFK': TOKEN, 'Content-Type': 'application/json', 'X-Active': '1' }, body: JSON.stringify({ pin: v }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { err.textContent = d.error || 'Λάθος PIN.'; pin.focus(); return; }
      App.lockInfo = d;
      lastInput = Date.now();
      box.remove(); lockShown = false;
      const w = lockWaiters; lockWaiters = []; w.forEach((f) => f());
      if (App.state) { refreshState().then(() => App.route()).catch(() => {}); }
    } catch (e) { err.textContent = 'Το πρόγραμμα δεν απαντά.'; }
  };
  pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const box = h('div', { id: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Κλειδωμένο' },
    h('div', { class: 'lock-card' },
      h('div', { class: 'lock-icon' }, icon('lock')),
      h('h1', null, 'SF Κέντρο'),
      h('p', null, 'Το πρόγραμμα είναι κλειδωμένο. Βάλε το PIN για να συνεχίσεις.'),
      pin, err,
      btn('Ξεκλείδωμα', { cls: 'primary block' }, go),
      h('p', { class: 'hint' }, 'Οι αυτόματες εργασίες (ανάγνωση, έρευνα τιμών) συνεχίζουν κανονικά όσο είναι κλειδωμένο.')));
  document.body.appendChild(box);
  setTimeout(() => pin.focus(), 50);
}
function whenUnlocked() { return lockShown ? new Promise((r) => lockWaiters.push(r)) : Promise.resolve(); }

// ---------- a new device: one «Ναι» instead of a password (31/12, lib/devices.js) ----------
/** Ask the program again who we are (this computer comes in by itself) → true when we are in. One at a time. */
let renewing = null;
function renew() {
  if (!renewing) renewing = fetch('/api/session', { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Client': CLIENT } }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!d || !d.user) return false; TOKEN = d.csrf; App.me = d.user; return true; }).catch(() => false).finally(() => { renewing = null; });
  return renewing;
}
/** This device is not in: it asks, shows its number and waits. The page opens by itself after the «Ναι». */
function showAsk() {
  if (lockShown) return;
  lockShown = true;
  live.stop();
  try { drawer.close(); modal.close(); } catch (_) { /* not ready yet */ }
  const body = h('div', { class: 'ask-body' });
  const post = (p, b) => fetch(p, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Client': CLIENT }, body: JSON.stringify(b || {}) }).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Το πρόγραμμα δεν απαντά.'); return d; });
  let t = null;
  const start = (note) => { clearTimeout(t); body.replaceChildren(...[h('p', null, 'Αυτή η συσκευή μπαίνει πρώτη φορά. Δεν χρειάζεται κωδικός: πατάς «Ναι» μία φορά στον κύριο υπολογιστή.'), note ? h('div', { class: 'lock-err', role: 'alert' }, note) : null, btn('Ζήτα να μπεις', { cls: 'primary block' }, ask)].filter(Boolean)); };
  const ask = async () => {
    let q; try { q = await post('/api/device/ask'); } catch (e) { start(e.message); return; }
    body.replaceChildren(h('p', null, 'Στον κύριο υπολογιστή εμφανίστηκε ερώτηση με αυτόν τον αριθμό:'), h('div', { class: 'ask-n', 'aria-live': 'polite' }, q.number), h('p', null, 'Πάτα εκεί «Ναι». Εδώ ανοίγει μόνο του.'), h('p', { class: 'hint' }, h('span', { class: 'spin' }), ` Περιμένω (ισχύει ${q.minutes} λεπτά)`));
    const look = async () => {
      let r = null; try { r = await post('/api/device/look', { id: q.id, secret: q.secret }); } catch (_) { r = { state: 'wait' }; } // (the network came and went: ask again)
      if (r.state === 'yes') { location.reload(); return; }
      if (r.state === 'no') { start('Η απάντηση ήταν «Όχι».'); return; }
      if (r.state === 'gone') { start('Η αίτηση έληξε. Ζήτα το ξανά.'); return; }
      t = setTimeout(look, 2000);
    };
    t = setTimeout(look, 1500);
  };
  start('');
  document.body.appendChild(h('div', { id: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Νέα συσκευή' }, h('div', { class: 'lock-card' }, h('div', { class: 'lock-icon' }, icon('shield')), h('h1', null, 'SF Κέντρο'), body)));
}
/** A short name of a device, from what its browser says. */
function deviceOf(ua) {
  const s = String(ua || '');
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Κινητό Android' : /Windows/.test(s) ? 'Υπολογιστής Windows' : /Mac OS/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'Συσκευή';
  const br = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : '';
  return os + (br ? ' · ' + br : '');
}
/** On every screen of the people who are in: a device that waits for «Ναι». */
const askBar = {
  el: null, busy: false,
  async look() {
    if (MODE !== 'server' || !App.me || App.me.role !== 'admin' || this.busy) return;
    this.busy = true;
    let l = null; try { l = (await call('GET', '/api/devices', undefined, { quiet: true })).data.waiting; } catch (_) { l = null; } finally { this.busy = false; }
    if (!l) return;
    if (!l.length) { if (this.el) { this.el.remove(); this.el = null; } return; }
    const say = (id, yes, role) => POST('/api/devices/decide', { id, yes, role }).then((r) => { toast(!yes ? 'Δεν μπήκε.' : r.kind === 'pc' ? 'Ο υπολογιστής συνδέθηκε και δουλεύει.' : 'Η συσκευή μπήκε.'); this.look(); if (parseHash().view === 'settings') App.route({ quiet: true }); }).catch((e) => { fail(e); this.look(); });
    const el = h('div', { class: 'askbar', role: 'alertdialog', 'aria-label': 'Νέα συσκευή' }, l.slice(0, 3).map((x) => x.kind === 'pc' ? h('div', { class: 'ask-one' },
      h('div', { class: 'grow' }, h('b', null, 'Υπολογιστής θέλει να βοηθά στις έρευνες'), h('div', null, x.name || 'Υπολογιστής', ' · δείχνει τον αριθμό ', h('b', { class: 'ask-num' }, x.number)), h('div', { class: 'hint' }, 'Πες «Ναι» μόνο αν είναι δικός σου και δείχνει τον ίδιο αριθμό.')),
      h('div', { class: 'row tight' }, btn('Ναι, να δουλεύει', { cls: 'primary sm', icon: 'check' }, () => say(x.id, true)), btn('Όχι', { cls: 'sm ghost danger' }, () => say(x.id, false)))) : h('div', { class: 'ask-one' },
      h('div', { class: 'grow' }, h('b', null, 'Νέα συσκευή θέλει να μπει'), h('div', null, deviceOf(x.ua), ' · δείχνει τον αριθμό ', h('b', { class: 'ask-num' }, x.number)), h('div', { class: 'hint' }, 'Πες «Ναι» μόνο αν τη βλέπεις μπροστά σου με τον ίδιο αριθμό.')),
      h('div', { class: 'row tight' }, btn('Ναι, δική μου', { cls: 'primary sm', icon: 'check' }, () => say(x.id, true, 'admin')), btn('Ναι, υπαλλήλου', { cls: 'sm', title: 'Κάνει όλη τη δουλειά, χωρίς ρυθμίσεις' }, () => say(x.id, true, 'staff')), btn('Όχι', { cls: 'sm ghost danger' }, () => say(x.id, false))))));
    if (this.el) this.el.replaceWith(el); else document.body.appendChild(el);
    this.el = el;
  },
};

// ---------- live updates: what another PC (or the program itself) changes shows up here ----------
// Each view lists the data it shows; when it changes, the screen refreshes by itself — but never while
// you type, or while a window is open: then a small bar offers the refresh.
const VIEW_KEYS = {
  // (2/12 «μου κλείνει τη σελίδα») screens where a person types / pastes: never redrawn by a change elsewhere
  extai: /^$/, sites: /^site-profile-/,
  // (10/12) screens that refresh themselves (own timer) or show only their own data: they used to fall back to «today»
  //  = any change at all, and asked everything again every few seconds while research ran
  work: /^$/, ai: /^$/, health: /^(catalog-health$|catalog-trust$)/, learn: /^(match-checks$|accuracy)/,
  today: /./, products: /^(catalog-|links$|costs$|market$)/, checks: /^(catalog-|ignored$|links$|settings$)/, new: /^(drafts$|catalog-)/,
  suppliers: /^(suppliers$|orders$|pricelist-|supplier-)/, market: /^(market$|market-decisions$|competitors$|costs$|catalog-)/, settings: /^(settings$|users$)/, fixes: /^(fixes$|catalog-|enrich-cache$|pricelist-|links$|ignored$)/, flow: /^(fixes$|catalog-|market$|links$|ignored$|enrich-cache$)/,
};
const live = {
  es: null, pendingKeys: new Set(), bar: null, timer: null,
  start() {
    if (typeof EventSource === 'undefined') return;
    if (this.es && this.es.readyState !== 2) return; // 2 = closed (e.g. the session ended): open a new one
    this.es = null;
    const url = '/api/events?c=' + encodeURIComponent(CLIENT) + (MODE === 'server' ? '' : '&t=' + encodeURIComponent(TOKEN));
    this.es = new EventSource(url);
    // after a gap (phone asleep, Wi-Fi lost, server restarted) changes may have been missed: refresh once
    let opened = false;
    this.es.onopen = () => { if (opened) this.catchUp(); opened = true; if (window.Conn) Conn.ok(); };
    // (30/11) the live line dropped: the small dot says «reconnecting»; the browser reopens it by itself (retry 4″)
    this.es.onerror = () => { const d = document.getElementById('conndot'); if (d && this.es && this.es.readyState !== 1) d.dataset.state = 'retry'; };
    this.es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch (_) { return; }
      // (a hidden tab does not fetch: it fetches once when it is seen again — every byte the cloud sends counts)
      if (d.devices) askBar.look();
      if (d.ui) newVersion(d.ui);
      if (d.jobs) { if (document.hidden) { App.stale = true; return; } clearTimeout(this.jt); this.jt = setTimeout(() => refreshState().catch(() => {}), 300); }
      if (d.keys && d.keys.length) { d.keys.forEach((k) => this.pendingKeys.add(k)); clearTimeout(this.timer); this.timer = setTimeout(() => this.apply(), 600); }
    };
  },
  stop() { if (this.es) { this.es.close(); this.es = null; } },
  /** Bring the screen up to date after a gap: the open view, the menu numbers, the running jobs. */
  catchUp() {
    // once, even when the phone wakes up and the live connection reopens at the same moment
    if (Date.now() - (this.lastCatch || 0) < 5000) return;
    this.lastCatch = Date.now();
    refreshState().catch(() => {});
    this.pendingKeys.add('*');
    clearTimeout(this.timer); this.timer = setTimeout(() => this.apply(), 300);
  },
  busy() {
    const a = document.activeElement;
    return drawer.isOpen() || modal.isOpen() || lockShown || (a && a.matches && a.matches('input, textarea, select, [contenteditable]')) || Date.now() - lastInput < 2500 || !!document.querySelector('.bulkbar:not(.hidden)')
      // (10/12) someone is reading: scrolled in the last 20″, or reading further down the page
      || Date.now() - lastScroll < 20000 || window.scrollY > 300;
  },
  apply() {
    const keys = [...this.pendingKeys];
    if (!keys.length) return;
    const view = parseHash().view;
    const re = keys.includes('*') ? /./ : VIEW_KEYS[view] || VIEW_KEYS.today;
    // (10/12) the menu's numbers at most every 15″ (they were asked again every ~2″ while research ran), the open
    //  screen at most every 10″ — what changes in between is taken by the next one, never lost
    const now = Date.now(), wait = Math.max((this.badgesAt || 0) + 15000, (this.checkAt || 0) + 10000) - now;
    if (!keys.includes('*') && wait > 0) { clearTimeout(this.timer); this.timer = setTimeout(() => this.apply(), wait); return; }
    this.badgesAt = this.checkAt = now;
    refreshBadges();
    if (keys.some((k) => /^(settings|catalog-|sync-status)/.test(k))) refreshState().catch(() => {});
    if (!keys.some((k) => re.test(k))) { this.pendingKeys.clear(); return; }
    this.pendingKeys.clear();
    // (14/12 «μετά από κάθε Έγκριση η σελίδα ξαναφορτώνει όλη») a screen that keeps itself up to date card by card
    //  (Διορθώσεις) is told what changed instead of being drawn again from the top
    const hook = App.liveHooks && App.liveHooks[view];
    if (hook && !keys.includes('*')) { try { hook(keys); } catch (_) { /* never breaks the live line */ } return; }
    kept.recheck();
  },
  showBar() {
    if (this.bar) return;
    this.bar = h('div', { class: 'livebar', role: 'status' }, icon('sync'), h('span', null, 'Υπάρχουν νέα στοιχεία (από άλλον υπολογιστή ή αυτόματη εργασία).'),
      h('button', { type: 'button', class: 'btn sm', onclick: () => { this.pendingKeys.clear(); this.hideBar(); keepPlace(() => App.route({ quiet: true })); } }, 'Ανανέωση'));
    document.body.appendChild(this.bar);
  },
  hideBar() { if (this.bar) { this.bar.remove(); this.bar = null; } },
};

// (14/12 «όταν κλείνω το ταμπ δεν κλείνουν όλα») this tab says «here» every 20″ and «gone» when it closes: the program on
//  the PC closes 1′ after its last tab went away (D-14e) — a live connection alone may be kept open by the phone's link
const tabBeat = {
  t: null,
  send(gone) {
    try {
      fetch('/api/tab' + (gone ? '/bye' : '') + '?id=' + encodeURIComponent(CLIENT), { method: gone ? 'POST' : 'GET', keepalive: !!gone, cache: 'no-store', credentials: 'same-origin', headers: { 'X-SFK': TOKEN, 'X-Client': CLIENT } }).then((r) => r.text()).catch(() => {});
    } catch (_) { /* an old browser: the live connection still counts */ }
  },
  start() {
    if (this.t) return;
    this.send(false);
    this.t = setInterval(() => this.send(false), 20000);
    window.addEventListener('pagehide', () => this.send(true));
    window.addEventListener('pageshow', (e) => { if (e.persisted) this.send(false); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.send(false); });
  },
};

// back to the program (phone unlocked, tab shown again): catch up after a pause of 30 s or more, and make
// sure the live connection is there (phones close it while asleep)
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!App.state || lockShown) return;
  live.start();
  if (hiddenAt && Date.now() - hiddenAt > 30000) live.catchUp();
});

// Android/Chrome over https offers "install": kept for the button in Settings → Phone
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); App.installPrompt = e; });
window.addEventListener('appinstalled', () => { App.installPrompt = null; });
/** Opened from the home screen (installed), not in a browser tab. */
function installed() { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }

/** A QR code (rows of 0/1 from the program) as a crisp SVG, with the white border scanners need. */
function qrSvg(m, px) {
  const NS = 'http://www.w3.org/2000/svg', q = 4, n = m.size + q * 2;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('width', px || 200); svg.setAttribute('height', px || 200);
  svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('class', 'qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR');
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', n); bg.setAttribute('height', n); bg.setAttribute('fill', '#fff'); svg.appendChild(bg);
  let d = '';
  m.rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '1') d += `M${x + q} ${y + q}h1v1h-1z`; });
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#111'); svg.appendChild(path);
  return svg;
}

/** A web page (shop, supplier, report): in a new tab. Local mode: the program opens it in Chrome. */
function openUrl(url) {
  if (!url) return Promise.resolve();
  if (MODE === 'server') { window.open(url, '_blank', 'noopener,noreferrer'); return Promise.resolve(); }
  return POST('/api/open', { kind: 'url', url }).catch(fail);
}
/** A file the program made: local mode shows it in its folder, server mode downloads it. */
function openFile(r) {
  if (MODE === 'server' || !r.file) { const a = h('a', { href: r.url, download: r.name || '' }); document.body.appendChild(a); a.click(); a.remove(); return Promise.resolve(); }
  return POST('/api/open', { kind: 'file', path: r.file }).catch(fail);
}
// lock by itself after the chosen minutes without mouse/keyboard (the program enforces the same limit)
setInterval(() => {
  const li = App.lockInfo;
  if (MODE === 'server' || !li || !li.pin || lockShown) return;
  if (Date.now() - lastInput > (li.lockMinutes || 30) * 60000) { POST('/api/lock').catch(() => {}); showLock(); }
}, 20000);
const POST = (p, b) => api('POST', p, b || {});

// ---------- toasts ----------
function toast(msg, opts) {
  opts = opts || {};
  // a missing value never shows as «null» / «undefined»
  if (typeof msg === 'string') msg = msg.replace(/:\s*(null|undefined)\b/g, ': δεν δόθηκε λόγος').replace(/\b(null|undefined)\b/g, '—');
  if (msg == null || msg === '') msg = 'Κάτι δεν πήγε καλά.';
  const t = h('div', { class: 'toast' + (opts.err ? ' err' : '') }, h('div', { class: 't-body' }, msg), opts.action ? h('button', { onclick: () => { opts.action.fn(); t.remove(); }, style: { opacity: 1, fontWeight: 650, textDecoration: 'underline' } }, opts.action.label) : null, h('button', { onclick: () => t.remove(), 'aria-label': 'Κλείσιμο' }, '✕'));
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), opts.err ? 9000 : (opts.ms || 4500));
}
function fail(e) { if (e && e.locked) return; toast(e && e.message ? e.message : String(e), { err: true }); }

// ---------- drawer / modal ----------
function layer(id) {
  const root = $('#' + id);
  const panel = root.querySelector('section');
  return {
    open(content, o) {
      clear(panel); panel.className = (id === 'drawer' ? 'drawer-panel' : 'modal-panel') + (o && o.wide ? ' wide' : '');
      add(panel, [content]); root.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
      this.onClose = o && o.onClose;
      setTimeout(() => { const f = panel.querySelector('[autofocus], input, select, textarea, button'); if (f) f.focus(); }, 30);
    },
    close() { root.setAttribute('aria-hidden', 'true'); clear(panel); if (!$('#drawer[aria-hidden="false"]') && !$('#modal[aria-hidden="false"]')) document.body.style.overflow = ''; const cb = this.onClose; this.onClose = null; if (cb) cb(); },
    isOpen() { return root.getAttribute('aria-hidden') === 'false'; },
    panel,
  };
}
const drawer = layer('drawer');
const modal = layer('modal');
document.addEventListener('click', (e) => {
  if (e.target.matches('#drawer [data-close]')) drawer.close();
  if (e.target.matches('#modal [data-close]')) modal.close();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (modal.isOpen()) modal.close(); else if (drawer.isOpen()) drawer.close(); } });
function dlgHead(title, sub, which) {
  return h('div', { class: 'dlg-head' }, h('div', null, h('h2', null, title), sub ? h('p', { class: 'muted', style: { margin: '4px 0 0' } }, sub) : null), h('button', { class: 'x', 'aria-label': 'Κλείσιμο', onclick: () => (which || modal).close() }, icon('x')));
}
/**
 * (1/12 «όλα πιο μαζεμένα — οι λεπτομέρειες με pop-up») one line: a title, a short text, a pill and «Λεπτομέρειες»;
 * the whole of it opens in a pop-up (build() → the content, called when it opens — nothing is drawn before).
 */
function summaryRow(o) {
  const openIt = () => { const body = h('div', { class: 'stack s' }); modal.open(h('div', null, dlgHead(o.title, o.sub || null), body), { wide: !!o.wide }); Promise.resolve(o.build ? o.build() : null).then((x) => { if (x) add(body, [x]); }).catch((e) => add(body, [h('div', { class: 'note crit' }, e.message || String(e))])); };
  return h('div', { class: 'sum-row', style: { display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid var(--line-2)' } },
    h('div', { style: { flex: '1 1 220px', minWidth: 0 } }, h('b', null, o.title), o.pill != null ? [' ', h('span', { class: 'pill sm ' + (o.pillCls || '') }, o.pill)] : null, o.text ? h('div', { class: 'faint', style: { fontSize: '13px', overflowWrap: 'anywhere' } }, o.text) : null),
    (o.extra || o.build) ? h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } }, o.extra || null, o.build ? btn('Λεπτομέρειες', { cls: 'sm ghost', icon: 'chev' }, openIt) : null) : null);
}
function confirmBox(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modal.open(h('div', null, dlgHead(title), text ? h('p', { class: 'muted' }, text) : null,
      h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => { modal.close(); }), btn(okLabel || 'Εντάξει', { cls: danger ? 'primary danger' : 'primary' }, () => { finish(true); modal.close(); }))), { onClose: () => finish(false) });
  });
}

// ---------- the save sign ----------
// (11/12 «το Αποθηκεύεται που λέει συνέχεια — βάλ' το σε καλύτερη θέση») every change is on the program's disk at
// once; the copy in the cloud follows every few minutes, so «waiting for the cloud copy» is the normal state while
// anything works — it is NOT news. The sign lives at the foot of the menu (on phones also a dot in the top bar) and
// speaks only when something needs the person: the cloud copy is late (amber) or failed (red). A click saves now.
const SAVE_LATE = 15 * 60000;
let saveSt = null, saveEl = null, saveBusy = false;
function saveLook() {
  const st = saveSt;
  if (!st) return null;
  const hm = (t) => new Date(t).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (saveBusy) return { cls: 'wait', text: 'Αποθηκεύεται…', sub: '' };
  if (!st.enabled) return { cls: 'ok', text: 'Αποθηκευμένα', sub: 'σε αυτόν τον υπολογιστή' };
  // (25/12, B222) the database is away: the changes ARE kept, on the PC — «Δεν αποθηκεύτηκε» was frightening and not true
  if (st.away) return { cls: 'late', text: 'Μόνο στο PC', sub: '' };
  if (st.error || st.blocked) return { cls: 'bad', text: 'Δεν αποθηκεύτηκε', sub: '' };
  const since = st.savedAt ? Date.now() - new Date(st.savedAt).getTime() : Infinity;
  const ref = st.loadedAt ? Date.now() - new Date(st.loadedAt).getTime() : Infinity;
  if (st.pending && since > SAVE_LATE && ref > SAVE_LATE) return { cls: 'late', text: 'Η φύλαξη αργεί', sub: st.savedAt ? hm(st.savedAt) : '' };
  return { cls: 'ok', text: 'Αποθηκευμένα', sub: st.savedAt ? hm(st.savedAt) : '' };
}
function saveTitle() {
  const st = saveSt;
  if (!st || !st.enabled) return 'Τα δεδομένα είναι στον δίσκο του προγράμματος. Πάτα για αποθήκευση τώρα.';
  const where = st.where === 'βάση δεδομένων' ? 'στη βάση δεδομένων (Supabase) και κάθε μέρα αντίγραφο στο GitHub' : 'στο ιδιωτικό GitHub';
  return `Κάθε αλλαγή γράφεται αμέσως στο πρόγραμμα· αντίγραφο φυλάγεται ${where} κάθε λίγα λεπτά.` + (st.error ? ' Σφάλμα: ' + st.error : '') + ' Πάτα για αποθήκευση τώρα.';
}
function drawSave(flash) {
  const look = saveLook();
  const foot = document.querySelector('.side-foot');
  if (!saveEl && foot) { saveEl = h('button', { type: 'button', class: 'savepill', onclick: saveNow }); foot.insertBefore(saveEl, foot.firstChild); }
  const dot = document.querySelector('#mbar .msave');
  if (dot) { dot.className = 'msave ' + (look ? look.cls : 'none'); dot.title = look ? look.text + (look.sub ? ' · ' + look.sub : '') : ''; }
  if (!saveEl) return;
  saveEl.hidden = !look;
  if (!look) return;
  clear(saveEl);
  saveEl.className = 'savepill ' + look.cls + (flash ? ' flash' : '');
  saveEl.title = saveTitle();
  saveEl.appendChild(h('span', { class: 'sp-dot', 'aria-hidden': 'true' }));
  saveEl.appendChild(h('span', { class: 'sp-text' }, look.text));
  if (look.sub) saveEl.appendChild(h('span', { class: 'sp-sub' }, look.sub));
  if (look.cls === 'bad' || look.cls === 'late') saveEl.appendChild(h('span', { class: 'sp-btn' }, 'Ξανά'));
}
async function pollSave() {
  try {
    const prev = saveSt;
    saveSt = await GET('/api/save-status', null, { quiet: true });
    // a save just went through: the sign says so for a moment, wherever you are
    drawSave(!!(prev && prev.pending && !saveSt.pending && !saveSt.error && saveSt.savedAt !== prev.savedAt));
  } catch (_) { /* signed out or the program restarts: the sign stays as it was */ }
}
async function saveNow() {
  if (saveBusy) return;
  saveBusy = true; drawSave();
  try {
    const r = await POST('/api/save-now');
    saveSt = Object.assign({}, saveSt || {}, { savedAt: r.savedAt, pending: r.pending, error: r.error, blocked: r.blocked, away: r.away, enabled: r.enabled, where: r.where });
    if (!r.enabled) toast('✓ Αποθηκευμένα (σε αυτόν τον υπολογιστή).');
    else if (r.ok) toast(`✓ Αποθηκεύτηκαν όλα ${r.where === 'βάση δεδομένων' ? 'στη βάση δεδομένων' : 'στο GitHub'}` + (r.savedAt ? ' · ' + new Date(r.savedAt).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '') + '.');
    else if (r.away) toast(`${r.error} Οι αλλαγές σου είναι αποθηκευμένες στο PC και θα ανέβουν μόνες τους μόλις απαντήσει. Αν κρατάει ώρα: supabase.com → το project → «Restore», αν γράφει «Paused».`, { err: true, ms: 14000 });
    else toast('Δεν αποθηκεύτηκε: ' + String(r.error || 'άγνωστο σφάλμα').replace(/[.\s]+$/, '') + '. Τα δεδομένα μένουν στον διακομιστή· ξαναδοκιμάζει μόνο του.', { err: true, ms: 9000 });
  } catch (e) {
    saveSt = Object.assign({}, saveSt || {}, { error: e && e.message ? e.message : 'Η αποθήκευση δεν επιβεβαιώθηκε.', pending: true });
    fail(e);
  }
  saveBusy = false; drawSave(true);
}
function startSaveSign() {
  if (MODE !== 'server' || startSaveSign.on) return;
  startSaveSign.on = true;
  drawSave(); pollSave();
  setInterval(() => { if (!document.hidden) pollSave(); }, 20000);
}

/** The product's edit page in WordPress (the shop's back office): opens in a new tab. */
function wpEditUrl(site, id) {
  const s = App.state && App.state.settings.sites[site];
  const base = s && s.url ? s.url.replace(/\/+$/, '') : '';
  return base && id ? `${base}/wp-admin/post.php?post=${id}&action=edit` : '';
}
/** A small button next to a product's name: straight to its page in the WordPress back office. */
function backendBtn(site, id) {
  const u = wpEditUrl(site, id);
  if (!u) return null;
  return h('button', { type: 'button', class: 'wp-btn', title: 'Άνοιγμα για επεξεργασία στο WordPress (backend)', 'aria-label': 'Άνοιγμα στο WordPress', onclick: (e) => { e.preventDefault(); e.stopPropagation(); openUrl(u); } }, icon('edit'), h('span', null, 'WP'));
}
/** A product's name that opens it (its card in the program), with the WordPress button beside it. */
function productName(site, id, name, opts) {
  const o = opts || {};
  return h('span', { class: 'pname' }, h('a', { href: '#', class: 'plink' + (o.cls ? ' ' + o.cls : ''), title: 'Άνοιγμα του προϊόντος', onclick: (e) => { e.preventDefault(); e.stopPropagation(); App.openProduct(site, id); } }, name || '—'), ' ', backendBtn(site, id));
}

/** After a WooCommerce file is created: where it is and how to import it. */
function fileReady(r, opts) {
  opts = opts || {};
  const site = opts.site || r.site;
  const base = App.state.settings.sites[site] ? App.state.settings.sites[site].url.replace(/\/+$/, '') : '';
  const update = opts.kind !== 'new';
  const importUrl = base ? base + '/wp-admin/edit.php?post_type=product&page=product_importer' : '';
  modal.open(h('div', null,
    dlgHead(opts.title || 'Το αρχείο είναι έτοιμο', `${(r.files || []).length > 1 ? fmt.plural(r.count || 0, 'προϊόν', 'προϊόντα') : fmt.plural(r.count || 0, 'γραμμή', 'γραμμές')} · για το ${siteName(site)}`),
    // (23/12) each kind of change in its own file: a blank cell would erase the field of the products that do not change it
    (r.files || []).length > 1 ? h('div', null,
      h('div', { class: 'note ok' }, h('b', null, `${r.files.length} αρχεία, ένα για κάθε είδος αλλαγής.`), ' Ανέβασέ τα ένα-ένα, με όποια σειρά θέλεις. Είναι χωριστά γιατί το WooCommerce σβήνει ό,τι βρίσκει κενό σε αρχείο.'),
      h('div', { class: 'file-list' }, r.files.map((f, i) => { const a = h('a', { class: 'btn sm', href: f.url, download: f.name, 'aria-label': 'Λήψη: ' + f.label, onclick: () => row.classList.add('got') }, icon('download'), 'Λήψη'); const row = h('div', { class: 'file-row' }, h('span', { class: 'file-n' }, String(i + 1)), h('div', { class: 'file-t' }, h('b', null, f.label), h('span', { class: 'faint' }, ` · ${fmt.pl(fmt.num(f.count), 'προϊόντα')}`), h('div', { class: 'faint mono' }, f.name)), a); return row; })))
    : h('div', { class: 'note ok' }, MODE === 'server' ? ['Έτοιμο: ', h('b', null, r.name), ' — πάτα «Λήψη» για να το κατεβάσεις σε αυτόν τον υπολογιστή.'] : ['Αποθηκεύτηκε: ', h('span', { class: 'mono' }, r.file)]),
    opts.extra || null,
    opts.report ? null : h('div', { style: { marginTop: '14px' } },
      h('h3', { style: { fontSize: '15px', marginBottom: '8px' } }, 'Ανέβασμα στο WooCommerce'),
      h('ol', { class: 'steps' },
        h('li', null, 'Άνοιξε ', importUrl ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(importUrl); } }, 'Προϊόντα → Εισαγωγή') : 'Προϊόντα → Εισαγωγή', ' στο ' + siteName(site) + '.'),
        h('li', null, (r.files || []).length > 1 ? 'Επίλεξε το πρώτο αρχείο. Όταν τελειώσει η εισαγωγή, κάνε τα ίδια με το επόμενο.' : 'Επίλεξε το αρχείο από τον φάκελο που άνοιξε.'),
        update ? h('li', null, h('b', null, 'Τσέκαρε «Ενημέρωση υπαρχόντων προϊόντων»'), ' (αλλιώς θα φτιαχτούν διπλά).') : h('li', null, 'Μην τσεκάρεις «Ενημέρωση υπαρχόντων προϊόντων».'),
        h('li', null, 'Συνέχεια → Εκτέλεση. Μετά πάτα «Ανάγνωση» εδώ για να φανούν οι αλλαγές.'))),
    r.skipped && r.skipped.length ? h('div', { class: 'note warn', style: { marginTop: '14px' } }, h('b', null, `Παραλείφθηκαν ${r.skipped.length}:`), h('ul', { style: { margin: '6px 0 0', paddingLeft: '18px' } }, r.skipped.slice(0, 12).map((s) => h('li', null, s.name + ' — ' + s.why)))) : null,
    r.newCategories && r.newCategories.length ? h('div', { class: 'note', style: { marginTop: '10px' } }, h('b', null, 'Θα δημιουργηθούν νέες κατηγορίες: '), r.newCategories.slice(0, 10).join(', '), r.newCategories.length > 10 ? '…' : '', h('div', { class: 'hint' }, 'Αν υπάρχουν με άλλο όνομα, αντιστοίχισέ τες στις Ρυθμίσεις → Κατηγορίες και φτιάξε ξανά το αρχείο.')) : null,
    h('div', { class: 'dlg-foot' },
      MODE === 'server' ? null : btn('Άνοιγμα φακέλου', { icon: 'folder' }, () => openFile(r)),
      (r.files || []).length > 1 ? null : h('a', { class: 'btn', href: r.url, download: r.name }, icon('download'), 'Λήψη'),
      btn('Κλείσιμο', { cls: 'primary' }, () => modal.close()))), { wide: false });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Δεν διαβάστηκε το αρχείο.'));
    r.readAsDataURL(file);
  });
}
function dropZone(text, accept, onFile) {
  const input = h('input', { type: 'file', accept, class: 'sr', onchange: () => { if (input.files[0]) onFile(input.files[0]); } });
  const z = h('label', { class: 'drop' }, input, h('div', null, icon('upload')), h('div', null, text), h('div', { class: 'hint' }, 'Σύρε το αρχείο εδώ ή πάτα για επιλογή'));
  z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); });
  return z;
}
function thumb(src, cls) {
  if (!src) return h('div', { class: 'thumb none ' + (cls || '') }, '—');
  const i = h('img', { class: 'thumb ' + (cls || ''), src, loading: 'lazy', alt: '', referrerpolicy: 'no-referrer' });
  i.onerror = () => i.replaceWith(h('div', { class: 'thumb none ' + (cls || '') }, '—'));
  return i;
}
/**
 * A photo big, to look at well (asked 28/11: «μεγέθυνση να τις βλέπω καλά»): the whole screen; a tap / double-click
 * zooms ×2,5 where you tap, the wheel or two fingers zoom more, a drag moves it; ← → or a swipe for the next; Esc or
 * × closes. items: [url | { u, title, text, cls }], o: { index, actions(item, i, redraw) → nodes }
 */
function lightbox(items, o) {
  o = o || {};
  const list = items.map((x) => (typeof x === 'string' ? { u: x } : x)).filter((x) => x && x.u);
  if (!list.length) return;
  let i = Math.max(0, Math.min(list.length - 1, o.index || 0)), sc = 1, tx = 0, ty = 0;
  const img = h('img', { class: 'lb-img', alt: '', referrerpolicy: 'no-referrer', draggable: 'false' });
  const stage = h('div', { class: 'lb-stage' }, img);
  const count = h('span', { class: 'lb-count' });
  const cap = h('div', { class: 'lb-cap' });
  const acts = h('div', { class: 'lb-acts' });
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); document.documentElement.classList.remove('lb-open'); if (o.onClose) o.onClose(); };
  const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${sc})`; root.classList.toggle('zoomed', sc > 1.01); };
  const zoomAt = (to, cx, cy) => {
    const r = stage.getBoundingClientRect();
    const px = cx == null ? 0 : cx - (r.left + r.width / 2), py = cy == null ? 0 : cy - (r.top + r.height / 2);
    const k = to / sc;
    tx = px - (px - tx) * k; ty = py - (py - ty) * k; sc = to;
    if (sc <= 1.01) { sc = 1; tx = 0; ty = 0; }
    apply();
  };
  const show = () => {
    const it = list[i];
    sc = 1; tx = 0; ty = 0; apply();
    root.classList.remove('lb-err');
    img.src = it.u;
    count.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
    clear(cap);
    if (it.title) cap.appendChild(h('b', { class: it.cls ? 'lb-t ' + it.cls : 'lb-t' }, it.title));
    if (it.text) cap.appendChild(h('span', null, it.text));
    clear(acts);
    if (o.actions) add(acts, o.actions(it, i, show));
    acts.appendChild(h('button', { type: 'button', class: 'btn sm ghost lb-orig', onclick: () => App.openUrl(it.u) }, 'Πρωτότυπο'));
    prevB.hidden = nextB.hidden = list.length < 2;
  };
  const go = (d) => { if (list.length < 2) return; i = (i + d + list.length) % list.length; show(); };
  img.onerror = () => root.classList.add('lb-err');
  const prevB = h('button', { type: 'button', class: 'lb-nav lb-prev', 'aria-label': 'Προηγούμενη', onclick: (e) => { e.stopPropagation(); go(-1); } }, '‹');
  const nextB = h('button', { type: 'button', class: 'lb-nav lb-next', 'aria-label': 'Επόμενη', onclick: (e) => { e.stopPropagation(); go(1); } }, '›');
  const root = h('div', { class: 'lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Φωτογραφία' },
    h('div', { class: 'lb-top' }, count, h('span', { class: 'lb-hint' }, 'πάτα για μεγέθυνση · σύρε για την επόμενη'),
      h('button', { type: 'button', class: 'lb-x', 'aria-label': 'Κλείσιμο', onclick: close }, '×')),
    stage, prevB, nextB, h('div', { class: 'lb-err-msg' }, 'Η φωτογραφία δεν φορτώνει από το κατάστημα (μπορεί να έχει αφαιρεθεί).'),
    h('div', { class: 'lb-foot' }, cap, acts));
  // touch / mouse: a tap zooms, a drag moves (zoomed) or changes photo (not zoomed), two fingers pinch
  const pts = new Map();
  let start = null, pinch = null, moved = false;
  stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; start = { x: e.clientX, y: e.clientY, tx, ty }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), sc, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; } });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; const to = Math.max(1, Math.min(6, pinch.sc * Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1))); zoomAt(to, pinch.cx, pinch.cy); moved = true; return; }
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
    if (sc > 1) { tx = start.tx + dx; ty = start.ty + dy; apply(); } else img.style.transform = `translateX(${dx}px)`;
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pinch) { if (pts.size < 2) pinch = null; return; }
    const dx = e.clientX - start.x;
    if (sc <= 1 && moved) { if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); else apply(); return; }
    if (!moved) zoomAt(sc > 1 ? 1 : 2.5, e.clientX, e.clientY);
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.max(1, Math.min(6, sc * (e.deltaY < 0 ? 1.2 : 1 / 1.2))), e.clientX, e.clientY); }, { passive: false });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === '+' || e.key === '=') zoomAt(Math.min(6, sc * 1.5)); else if (e.key === '-') zoomAt(Math.max(1, sc / 1.5));
  };
  document.addEventListener('keydown', onKey, true);
  document.documentElement.classList.add('lb-open');
  document.body.appendChild(root);
  show();
  return { close, root };
}
/**
 * A person's own value for a field the program proposes (28/11: «θέλω πλήρως τροποποιήσεις παντού»): brand, code,
 * EAN, category (from the site's own list), price. → { node, value() } — value() is what POST …/decide «edited» or
 * …/fixes/manual «value» takes; the server checks it again (EAN check digit, the category exists, sale < regular).
 */
const EDIT_FIELDS = { brand: 'Μάρκα', sku: 'Κωδικός (SKU)', gtin: 'EAN / GTIN', cats: 'Κατηγορία', price: 'Τιμή' };
function fieldEditor(field, site, cur) {
  const c = cur || {};
  if (field === 'brand' || field === 'sku' || field === 'gtin') {
    const inp = h('input', { type: 'text', value: c.value || '', inputmode: field === 'gtin' ? 'numeric' : null, autocomplete: 'off', style: { width: '100%' } });
    const hint = field === 'gtin' ? '8, 12, 13 ή 14 ψηφία — ελέγχεται το ψηφίο ελέγχου.' : field === 'sku' ? 'Ο πραγματικός κωδικός (του κατασκευαστή ή του αντιπροσώπου), χωρίς κενά.' : 'Όπως τη γράφει ο κατασκευαστής.';
    setTimeout(() => inp.focus(), 50);
    return { node: h('div', { class: 'stack s' }, inp, h('div', { class: 'faint' }, hint)), value: () => inp.value };
  }
  if (field === 'price') {
    const reg = h('input', { type: 'text', inputmode: 'decimal', value: c.regular ? String(c.regular).replace('.', ',') : '', placeholder: 'π.χ. 49,90' });
    const sale = h('input', { type: 'text', inputmode: 'decimal', value: c.sale ? String(c.sale).replace('.', ',') : '', placeholder: 'κενό = χωρίς προσφορά' });
    return { node: h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap' } }, h('label', { class: 'field' }, 'Κανονική τιμή (€)', reg), h('label', { class: 'field' }, 'Τιμή προσφοράς (€)', sale)), value: () => ({ regular: reg.value, sale: sale.value }) };
  }
  if (field === 'cats') {
    // the site's own categories, with a search (a category that does not exist is never written)
    const q = h('input', { type: 'search', placeholder: 'Αναζήτηση κατηγορίας…', style: { width: '100%' } });
    const list = h('div', { class: 'cat-pick' }, h('div', { class: 'faint' }, 'Φόρτωση…'));
    let chosen = c.id || null, all = [];
    const draw = () => {
      clear(list);
      const f = q.value.trim().toLowerCase();
      const rows = all.filter((x) => !f || x.path.toLowerCase().includes(f)).slice(0, 80);
      if (!rows.length) list.appendChild(h('div', { class: 'faint' }, 'Καμία κατηγορία με αυτό.'));
      for (const x of rows) list.appendChild(h('button', { type: 'button', class: 'cat-opt' + (x.id === chosen ? ' on' : ''), onclick: () => { chosen = x.id; draw(); } }, x.path, h('span', { class: 'faint' }, ` · ${x.count || 0}`)));
    };
    q.addEventListener('input', draw);
    GET('/api/categories', { site }).then((r) => { all = r || []; draw(); }).catch((e) => { clear(list).appendChild(h('div', { class: 'note crit' }, e.message)); });
    setTimeout(() => q.focus(), 50);
    return { node: h('div', { class: 'stack s' }, q, list), value: () => (chosen ? { id: chosen } : null) };
  }
  return null;
}
function sandboxPreview(html) {
  const f = h('iframe', { class: 'preview', sandbox: '', title: 'Προεπισκόπηση' });
  f.srcdoc = '<!doctype html><meta charset="utf-8"><style>body{font:14px/1.6 "Segoe UI",system-ui,sans-serif;color:#222;margin:14px;}h2{font-size:18px}ul{padding-left:20px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px}</style>' + (html || '<p style="color:#999">Χωρίς περιγραφή</p>');
  return f;
}
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => toast('Αντιγράφηκε.'), () => toast('Δεν έγινε αντιγραφή.', { err: true }));
  // plain http inside the shop network: the browser has no clipboard API there, so the old way
  const ta = h('textarea', { readOnly: true, style: { position: 'fixed', top: '0', opacity: '0' } }, t);
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { /* not allowed */ }
  ta.remove();
  toast(ok ? 'Αντιγράφηκε.' : 'Δεν έγινε αντιγραφή.', ok ? null : { err: true });
  return Promise.resolve();
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function select(options, value, onchange, attrs) {
  const s = h('select', Object.assign({ onchange: (e) => onchange && onchange(e.target.value) }, attrs || {}), options.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o))));
  s.value = value == null ? '' : value;
  return s;
}
function seg(options, value, onchange) {
  const wrap = h('div', { class: 'seg', role: 'group' });
  for (const [v, label] of options) wrap.appendChild(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { $$('button', wrap).forEach((b) => b.setAttribute('aria-pressed', 'false')); wrap.querySelector(`[data-v="${v}"]`).setAttribute('aria-pressed', 'true'); onchange(v); }, dataset: { v } }, label));
  return wrap;
}
function pageHead(title, sub, actions) {
  return h('div', { class: 'page-head' }, h('div', null, h('h1', null, title), sub ? h('p', { class: 'intro', title: 'Πάτα για όλο το κείμενο', onclick: (e) => e.currentTarget.classList.toggle('full') }, sub) : null), actions ? h('div', { class: 'page-actions' }, actions) : null);
}

// ---------- jobs ----------
const watching = new Map();
function watchJob(job, handlers) {
  handlers = handlers || {};
  if (!job || !job.id) return;
  if (watching.has(job.id)) { Object.assign(watching.get(job.id).h, handlers); return; }
  watching.set(job.id, { job, h: handlers });
  renderJobs();
  const tick = async () => {
    let j;
    try { j = await GET('/api/jobs/' + job.id); } catch (e) { watching.delete(job.id); renderJobs(); return; }
    const w = watching.get(job.id);
    if (!w) return;
    w.job = j; renderJobs();
    if (w.h.progress) w.h.progress(j);
    if (j.status === 'running' || j.status === 'queued') { setTimeout(tick, j.status === 'queued' ? 1500 : 800); return; }
    watching.delete(job.id); renderJobs();
    // a job of the shops' computers ends as «completed» (the program's own as «done»): both are a success
    if (j.status === 'done' || j.status === 'completed') { w.h.done ? w.h.done(j.result, j) : (j.auto ? null : toast(j.label + ': ολοκληρώθηκε.' + resultNote(j.result))); }
    else if (j.status === 'cancelled') { if (!j.auto) toast(j.label + ': σταμάτησε.'); }
    else { const msg = j.error || 'δεν ολοκληρώθηκε'; if (w.h.error) w.h.error(msg); else toast(j.label + ': ' + msg, { err: true }); }
    if (w.h.always) w.h.always(j);
  };
  setTimeout(tick, 500);
}
/** A few words about what a finished job brought (the research on the internet, a shop of the price research). */
function resultNote(r) {
  if (!r || typeof r !== 'object') return '';
  if (r.products != null && r.withCode != null) return ` ${fmt.pl(fmt.num(r.products), 'προϊόντα')}, το ίδιο προϊόν βρέθηκε σε άλλα καταστήματα για ${fmt.num(r.withCode)}.`;
  if (r.offers != null) return ` ${fmt.num(r.offers)} τιμές.`;
  return '';
}
// One time estimate only: if the job's own message already carries one (the server measured it), the screen adds
// none — otherwise two estimates with different numbers appeared on the same card.
const MSG_HAS_ETA = /(ακόμα|λεπτ|ώρ\.|′)/;
function renderJobs() { whenFree('jobs', renderJobsNow); }
let jobsShown = -1;
function renderJobsNow() {
  const box = $('#jobs');
  clear(box);
  // (the menu shows only HOW MANY jobs run: it is touched when that changes, not at every step of a job)
  if (jobsShown !== watching.size) { jobsShown = watching.size; try { renderNav(parseHash().view); } catch (_) { /* before start */ } }
  for (const w of watching.values()) {
    const job = w.job;
    const pct = job.total ? Math.min(100, Math.round(job.done / job.total * 100)) : 0;
    const stopping = job.cancelling || w.stopping;
    const queued = job.status === 'queued';
    const ended = job.status === 'done' || job.status === 'completed';
    const failed = job.status === 'error' || job.status === 'failed';
    const cancelled = job.status === 'cancelled';
    // One picture for every job, from the job's own state: waiting in line · counting · working without a number ·
    // stopping · finished · failed — the same words on every screen (not a second progress system)
    const state = queued ? 'queued' : stopping ? 'cancelling' : ended ? 'done' : failed ? 'failed' : cancelled ? 'cancelled' : job.total ? 'measurable' : 'indeterminate';
    const stateLabel = { queued: 'στη σειρά', cancelling: 'σταματάει…', done: 'ολοκληρώθηκε', failed: 'απέτυχε', cancelled: 'σταμάτησε' }[state] || '';
    // (30/11 «πότε θα τελειώσει ένα task, έγκυρα») the time left from the job's OWN pace since it started — only while
    // there is a number (never in a phase), after a minute and 2% done, and never beside the server's own estimate
    const ran = job.startedAt ? Date.now() - Number(job.startedAt) : 0;
    const left = state === 'measurable' && job.total > job.done && job.done > 0 && ran > 60000 && job.done / job.total >= 0.02 ? (ran / job.done) * (job.total - job.done) : null;
    const etaTxt = left == null || MSG_HAS_ETA.test(job.msg || '') ? '' : ` · ~${left < 3600000 ? Math.max(1, Math.round(left / 60000)) + '′' : (Math.round(left / 360000) / 10).toString().replace('.', ',') + ' ώρ.'} ακόμα (${new Date(Date.now() + left).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })})`;
    const msgLine = stopping ? 'Σταματάει: ό,τι διαβάστηκε ως τώρα μένει.'
      : state === 'measurable' ? `${fmt.num(job.done || 0)}/${fmt.num(job.total)}` + etaTxt + (job.msg ? ' · ' + job.msg : '')
        : failed ? (job.error || job.msg || 'δεν ολοκληρώθηκε')
          : ended ? (job.msg || 'Ολοκληρώθηκε.')
            : cancelled ? (job.msg || 'Σταμάτησε.')
              : job.msg || (queued ? 'Περιμένει σειρά…' : 'Ξεκινάει…');
    // stopping shows at once, before the program answers: the button never looks dead
    const stop = () => { if (w.stopping) return; w.stopping = true; renderJobs(); POST('/api/jobs/cancel', { id: job.id }).then((j) => { if (j && watching.has(job.id)) { watching.get(job.id).job = j; renderJobs(); } }).catch(() => { w.stopping = false; renderJobs(); }); };
    box.appendChild(h('div', { class: 'jobcard' + (stopping ? ' stopping' : '') + (queued ? ' queued' : ''), dataset: { state } },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('b', null, job.label || 'Εργασία'),
        stateLabel ? h('span', { class: 'jobstate' }, stateLabel) : h('button', { class: 'x', style: { color: 'inherit', padding: '2px' }, title: queued ? 'Να μη γίνει' : 'Διακοπή', 'aria-label': 'Διακοπή: ' + job.label, onclick: stop }, icon('x'))),
      queued ? null : h('div', { class: 'progress' + (state === 'measurable' && !stopping ? '' : ' indet') }, h('i', { style: { width: pct + '%' } })),
      h('div', { class: 'msg', title: job.msg || '' }, msgLine)));
  }
}

/** Report buttons: the interactive page opens in a Chrome tab; Excel for exports. */
function reportButtons(kind, params, label) {
  const run = (format) => {
    // server mode: the tab opens now (on the click), the page goes into it when ready — no popup blocker
    const win = MODE === 'server' && format === 'html' ? window.open('about:blank', '_blank') : null;
    return POST('/api/report', Object.assign({ kind, format, open: MODE !== 'server' }, params || {})).then((r) => {
      if (MODE === 'server') {
        if (format === 'html') { if (win) { win.opener = null; win.location.href = r.view; } else window.open(r.view, '_blank', 'noopener'); toast(`Η σελίδα άνοιξε σε νέα καρτέλα (${fmt.plural(r.rows, 'γραμμή', 'γραμμές')}).`); }
        else { openFile(r); toast(`Το Excel κατεβαίνει (${fmt.plural(r.rows, 'γραμμή', 'γραμμές')}).`); }
        return;
      }
      if (format === 'html') toast(`Η σελίδα άνοιξε σε καρτέλα του browser (${fmt.plural(r.rows, 'γραμμή', 'γραμμές')}).`, { ms: 9000, action: { label: 'Δεν άνοιξε; Πάτα εδώ', fn: () => { const w = window.open(r.view, '_blank', 'noopener'); if (!w) App.openUrl(r.view); } } });
      else toast(`Το Excel άνοιξε (${fmt.plural(r.rows, 'γραμμή', 'γραμμές')}).`, { action: { label: 'Φάκελος', fn: () => openFile(r) } });
    }).catch((e) => { if (win) win.close(); fail(e); });
  };
  return h('div', { class: 'repbtns', role: 'group' },
    h('button', { type: 'button', class: 'main', title: (label && label !== 'Λήψη' && label !== 'Λίστα' ? label + ': ' : '') + 'ανοίγει σε καρτέλα του Chrome, με φωτογραφίες, φίλτρα, αναζήτηση και λεπτομέρειες', onclick: () => run('html') }, icon('ext'), 'Άνοιγμα σελίδας'),
    h('button', { type: 'button', title: 'Excel με μορφοποίηση, φίλτρα και συνδέσμους (για εξαγωγή)', onclick: () => run('xlsx') }, 'Excel'));
}
const AD = { banned: 'Όχι διαφήμιση', google: 'Όχι Google', caution: 'Προσοχή', meta18: 'Meta 18+', ok: 'Διαφήμιση ΟΚ' };
function adPill(level, why) { return level && level !== 'ok' ? h('span', { class: 'ad ' + level, title: why || '' }, AD[level] || level) : null; }

function startSync(sites, full) {
  return POST('/api/sync', { sites, full: !!full }).then((job) => {
    watchJob(job, {
      done: (res) => {
        const errs = Object.entries(res || {}).filter(([, v]) => v && v.error);
        const ok = Object.entries(res || {}).filter(([, v]) => v && !v.error);
        if (ok.length) toast('Διαβάστηκαν: ' + ok.map(([s, v]) => `${siteName(s)} ${fmt.pl(fmt.num(v.count), 'προϊόντα')}`).join(', '));
        for (const [s, v] of errs) toast(`${siteName(s)}: ${v.error}`, { err: true, action: { label: 'Εισαγωγή CSV', fn: () => App.csvImport(s) } });
        refreshState().then(() => redrawSoon());
      },
      error: (e) => { toast(e, { err: true, action: { label: 'Εισαγωγή CSV', fn: () => App.csvImport('sf') } }); refreshState(); },
    });
  }).catch(fail);
}

// ---------- router & shell ----------
const NAV = [
  ['today', 'Σήμερα', 'today'], ['work', 'Κέντρο AI', 'sync'], ['flow', 'Ροή εργασίας', 'bolt'], ['fixes', 'Διορθώσεις', 'fixes'], ['products', 'Προϊόντα', 'products'], ['checks', 'Έλεγχοι καταλόγου', 'checks'], ['health', 'Υγεία καταλόγου', 'checks'], ['brands', 'Μάρκες', 'tag'], ['categories', 'Κατηγορίες', 'tree'], ['new', 'Νέα προϊόντα', 'new'],
  ['suppliers', 'Αντιπρόσωποι', 'suppliers'], ['market', 'Τιμές αγοράς', 'market'], ['sites', 'Κατανόηση Καταστημάτων', 'search'], ['learn', 'Ακρίβεια & εκμάθηση', 'check'], ['ai', 'AI: μίλα, τι κάνει & βρίσκει', 'bolt'], ['extai', 'Εξωτερικό AI', 'copy'], ['settings', 'Ρυθμίσεις', 'settings'],
];
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [view, qs] = raw.split('?');
  return { view: view || 'today', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function go(view, params) {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString() : '';
  const target = '#/' + view + (qs ? '?' + qs : '');
  if (location.hash === target) App.route(); else location.hash = target;
}
// phone: the four screens used most, at the bottom; everything else in the menu sheet (the sidebar)
const TABS = ['today', 'work', 'fixes', 'products'];
const SHORT = { today: 'Σήμερα', work: 'Κέντρο AI', fixes: 'Διορθώσεις', products: 'Προϊόντα' };
// (10/12 «αφαίρεσε ό,τι δεν χρειάζεται, συγχώνευσε όπου χρειάζεται») the menu = 8 places of work. Screens that answer the
// same question live in ONE place, as tabs on top of it (HUBS): Εργασίες = τι τρέχει + ροή · Κατάλογος = έλεγχοι + υγεία ·
// Προϊόντα = όλα + νέα · Τιμές αγοράς = τιμές + καταστήματα · AI = βοηθός + εξωτερικό + ακρίβεια. Every address still works.
const HUBS = [
  { id: 'today', label: 'Σήμερα', icon: 'today', views: [['today', 'Σήμερα']] },
  { id: 'work', label: 'Κέντρο AI', icon: 'sync', views: [['work', 'Κέντρο AI'], ['flow', 'Ροή εργασίας']] },
  { id: 'fixes', label: 'Διορθώσεις', icon: 'fixes', views: [['fixes', 'Διορθώσεις']] },
  { id: 'products', label: 'Προϊόντα', icon: 'products', views: [['products', 'Όλα τα προϊόντα'], ['new', 'Νέα προϊόντα']] },
  { id: 'catalog', label: 'Κατάλογος', icon: 'checks', views: [['checks', 'Έλεγχοι'], ['health', 'Υγεία καταλόγου']] },
  // (10/12 «ΜΑΡΚΕΣ και κατηγορίες… σε ξεχωριστές κατηγορίες») each one a place of its own
  { id: 'brands', label: 'Μάρκες', icon: 'tag', views: [['brands', 'Μάρκες']] },
  { id: 'categories', label: 'Κατηγορίες', icon: 'tree', views: [['categories', 'Κατηγορίες']] },
  { id: 'market', label: 'Τιμές αγοράς', icon: 'market', views: [['market', 'Τιμές'], ['sites', 'Καταστήματα']] },
  { id: 'suppliers', label: 'Αντιπρόσωποι', icon: 'suppliers', views: [['suppliers', 'Αντιπρόσωποι']] },
  { id: 'ai', label: 'AI', icon: 'bolt', views: [['ai', 'Βοηθός & τι κάνει'], ['learn', 'Ακρίβεια'], ['extai', 'Εξωτερικό AI']] },
];
const hubOf = (view) => HUBS.find((x) => x.views.some(([v]) => v === view));
/** The badge of a place: the most urgent of its screens, numbers added up. */
function hubBadge(hub) {
  const bs = hub.views.map(([v]) => App.badges[v]).filter(Boolean);
  if (!bs.length) return null;
  return { n: bs.reduce((a, b) => a + (Number(b.n) || 0), 0), cls: (bs.find((b) => b.cls === 'crit') || bs.find((b) => b.cls) || {}).cls || '' };
}
/** The tabs of a place, on top of each of its screens. */
function hubBar(view) {
  const hub = hubOf(view);
  if (!hub || hub.views.length < 2) return null;
  return h('nav', { class: 'hubbar', 'aria-label': hub.label }, hub.views.map(([v, label]) => {
    const b = App.badges[v];
    return h('a', { href: '#/' + v, class: 'hub-tab', 'aria-current': v === view ? 'page' : null }, label, b ? h('span', { class: 'badge ' + (b.cls || '') }, b.n) : null);
  }));
}
function renderNav(active) {
  const nav = $('#nav'), items = [];
  const { params } = parseHash();
  // «Σύστημα» is the computers / AI / health / events page of the settings (server, administrator)
  const sysOn = MODE === 'server' && App.me && App.me.role === 'admin';
  const sys = active === 'settings' && params.tab === 'workers';
  const hereHub = hubOf(active);
  for (const hub of HUBS) {
    const b = hubBadge(hub);
    items.push(h('a', { class: 'nav-item', href: '#/' + hub.views[0][0], 'aria-current': hereHub === hub ? 'page' : null }, icon(hub.icon), h('span', { title: hub.label }, hub.label), b ? h('span', { class: 'badge ' + (b.cls || '') }, b.n) : null));
  }
  items.push(h('div', { class: 'nav-group' }, 'Σύστημα'));
  if (sysOn) items.push(h('a', { class: 'nav-item', href: '#/settings?tab=workers', 'aria-current': sys ? 'page' : null }, icon('shield'), h('span', null, 'Υπολογιστές & υγεία')));
  items.push(h('a', { class: 'nav-item', href: '#/settings', 'aria-current': active === 'settings' && !sys ? 'page' : null }, icon('settings'), h('span', null, 'Ρυθμίσεις')));
  patch(nav, items);
  const tb = $('#tabbar');
  if (tb) {
    const tabs = [];
    for (const id of TABS) {
      const hub = HUBS.find((x) => x.id === id);
      const b = hubBadge(hub);
      tabs.push(h('a', { href: '#/' + hub.views[0][0], 'aria-current': hereHub === hub ? 'page' : null }, h('span', { class: 'ic' }, icon(hub.icon), b ? h('span', { class: 'badge ' + (b.cls || '') }, b.n) : null), h('span', null, SHORT[id])));
    }
    const rest = HUBS.filter((x) => !TABS.includes(x.id));
    const other = rest.includes(hereHub) || active === 'settings';
    const moreBadge = rest.map(hubBadge).find(Boolean);
    tabs.push(h('button', { type: 'button', 'aria-current': other ? 'page' : null, 'aria-label': 'Όλο το μενού', onclick: () => menu.toggle() }, h('span', { class: 'ic' }, icon('menu'), moreBadge ? h('span', { class: 'badge dot ' + (moreBadge.cls || '') }) : null), h('span', null, 'Μενού')));
    patch(tb, tabs);
  }
  const mb = $('#mbar');
  if (mb) {
    const item = NAV.find((x) => x[0] === active) || NAV[0];
    const running = [...watching.values()].length;
    clear(mb).appendChild(h('div', { class: 'mbar-in' },
      h('button', { type: 'button', class: 'x', 'aria-label': 'Μενού', onclick: () => menu.toggle() }, icon('menu')),
      h('b', null, item[1]),
      running ? h('button', { type: 'button', class: 'mjob', title: 'Εργασίες σε εξέλιξη', onclick: () => menu.open() }, h('i', { class: 'spin' }), String(running)) : null,
      // the save sign on phones: a dot only when the cloud copy is late or failed (the whole sign is in the menu)
      MODE === 'server' ? h('button', { type: 'button', class: 'msave none', 'aria-label': 'Αποθήκευση', onclick: () => menu.open() }) : null,
      App.MODE === 'server' && App.state && App.state.user ? h('button', { type: 'button', class: 'mme', title: App.state.user.name, onclick: () => menu.open() }, (App.state.user.name || '?').trim().charAt(0).toUpperCase()) : null));
    drawSave();
  }
}
// the sidebar as a sheet on phones
const menu = {
  open() { document.body.classList.add('menu-open'); },
  close() { document.body.classList.remove('menu-open'); },
  toggle() { document.body.classList.toggle('menu-open'); },
};
document.addEventListener('click', (e) => { if (e.target.matches('[data-close-menu]') || e.target.closest('#nav a')) menu.close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.close(); });
/**
 * How the last reading of one site went, in words: { state: ok|old|running|failed|cancelled|never, title, text, since }.
 * Each site has its own record (a failed reading of one never hides behind the other).
 */
function readInfo(site) {
  const s = (App.state && App.state.summary && App.state.summary[site]) || {};
  const r = s.read;
  const counts = s.syncedAt ? `${fmt.plural(s.products || 0, 'προϊόν', 'προϊόντα')}${s.variations ? ' · ' + fmt.plural(s.variations, 'παραλλαγή', 'παραλλαγές') : ''}` : '';
  const dur = (sec) => (sec >= 90 ? `${fmt.pl(Math.round(sec / 60), 'λεπτά')}` : sec ? `${sec} δευτ.` : '');
  const kept = s.syncedAt ? ` Ισχύουν τα στοιχεία της ${fmt.dateTime(s.syncedAt)} (${counts}).` : ' Δεν υπάρχουν ακόμα στοιχεία.';
  if (r && r.state === 'running') return { state: 'running', title: 'Διαβάζεται τώρα', text: (r.full ? 'Πλήρης ανάγνωση' : 'Ανάγνωση αλλαγών') + ` — ξεκίνησε ${fmt.ago(r.startedAt)}.` + (s.syncedAt ? kept : ''), counts };
  if (r && r.state === 'failed') return { state: 'failed', title: 'Η ανάγνωση απέτυχε', text: `${fmt.ago(r.endedAt)}: ${r.error || 'άγνωστο σφάλμα'}` + kept, counts };
  if (r && r.state === 'cancelled') return { state: 'cancelled', title: 'Η ανάγνωση σταμάτησε', text: `${fmt.ago(r.endedAt)}, πριν τελειώσει.` + kept, counts };
  if (!s.syncedAt) return { state: 'never', title: 'Δεν έχει διαβαστεί', text: 'Πάτα «Ανάγνωση» για να διαβαστούν τα προϊόντα του.', counts: '' };
  const old = (Date.now() - new Date(s.syncedAt).getTime()) / 36e5 > 36;
  const how = r && r.state === 'ok' ? (r.mode === 'full' ? 'ολόκληρος ο κατάλογος' : 'μόνο ό,τι άλλαξε') + (dur(r.seconds) ? ', σε ' + dur(r.seconds) : '') : s.source === 'csv' ? 'από αρχείο CSV' : '';
  const whole = r && r.state === 'ok' && r.expected ? ` Το site έχει ${fmt.num(r.expected)}, διαβάστηκαν ${fmt.num(r.products)}.` : '';
  return { state: old ? 'old' : 'ok', title: old ? 'Παλιά ανάγνωση' : 'Ολοκληρώθηκε', text: `Διαβάστηκε ${fmt.ago(s.syncedAt)}${how ? ' (' + how + ')' : ''}.` + whole, counts };
}
/** The two sites side by side: when each was read, how many products, whether the reading finished or failed. */
function readsCard() {
  const busy = (App.state.jobs || []).some((j) => j.type === 'sync');
  return h('div', { class: 'reads', role: 'group', 'aria-label': 'Ανάγνωση των sites' }, ['sf', 'st'].map((site) => {
    const i = readInfo(site);
    return h('div', { class: 'read ' + i.state },
      h('div', { class: 'read-top' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', null, siteName(site)), h('span', { class: 'read-state' }, i.title)),
      i.counts ? h('div', { class: 'read-n' }, i.counts) : null,
      h('p', null, i.text),
      i.state === 'failed' || i.state === 'cancelled' || i.state === 'never' || i.state === 'old' ? btn(i.state === 'never' ? 'Ανάγνωση' : 'Διάβασε ξανά', { cls: 'sm', icon: 'sync', disabled: busy }, () => startSync([site])) : null);
  }));
}
// (1/12) a button whose work runs shows its progress (public/js/pulse.js, loaded after this file)
const pulseBtn = (b, id) => (App.pulse ? App.pulse.busyButton(b, id) : b);
function renderSyncBox() {
  const box = clear($('#syncbox'));
  if (!App.state) return;
  const s = App.state.summary;
  box.appendChild(h('div', { class: 'syncbox' },
    ['sf', 'st'].map((site) => { const i = readInfo(site); return h('div', { class: 'site ' + i.state, title: i.title + ' — ' + i.text }, h('b', null, h('span', { class: 'dot', 'aria-hidden': 'true' }), s[site].name), h('span', null, i.state === 'running' ? 'διαβάζεται…' : i.state === 'failed' ? 'απέτυχε' : i.state === 'cancelled' ? 'σταμάτησε' : s[site].syncedAt ? fmt.ago(s[site].syncedAt) : 'όχι ακόμα')); }),
    MODE !== 'server' && App.lockInfo && App.lockInfo.pin ? btn('Κλείδωμα τώρα', { cls: 'sm block', icon: 'lock', title: 'Κλειδώνει το πρόγραμμα· ξεκλειδώνει με το PIN' }, () => POST('/api/lock').then(() => showLock()).catch(() => showLock())) : null,
    pulseBtn(btn('Ανάγνωση από τα sites', { cls: 'sm block', icon: 'sync', title: 'Διαβάζει μόνο ό,τι άλλαξε (δευτερόλεπτα). Μία φορά την εβδομάδα γίνεται μόνη της πλήρης ανάγνωση.' }, () => startSync()), 'sync'),
    h('button', { type: 'button', class: 'linkish', title: 'Ξαναδιαβάζει όλα τα προϊόντα και τις παραλλαγές (λίγα λεπτά)', onclick: () => startSync(null, true) }, 'πλήρης ανάγνωση')));
}
async function refreshState() {
  App.state = await kept.fetch('/api/state');
  App.me = App.state.user || null;
  if (App.state.asks || askBar.el) askBar.look();
  preparing.show(App.state.engine);
  renderSyncBox();
  renderInstanceWarning();
  for (const j of App.state.jobs || []) watchJob(j, j.type === 'sync' ? { done: () => refreshState().then(() => redrawSoon()) } : {});
  return App.state;
}
// after a restart the program prepares the checks for some seconds (the very first time, minutes): say what it is doing
const preparing = {
  el: null, timer: null,
  show(e) {
    clearTimeout(this.timer);
    if (!e || e.ready) { if (this.el) { this.el.remove(); this.el = null; kept.recheck(); } return; }
    if (!this.el) { this.el = h('div', { class: 'wakebar prep', role: 'status' }); document.body.appendChild(this.el); }
    this.el.textContent = 'Ετοιμάζονται τα στοιχεία' + (e.step ? ': ' + e.step.replace(/…$/, '') : '') + '… οι οθόνες δείχνουν ό,τι ήταν πριν.';
    this.timer = setTimeout(() => refreshState().catch(() => {}), 3000);
  },
};
/** Local mode: the same data folder open on another PC right now (e.g. OneDrive) loses changes — say so. */
function renderInstanceWarning() {
  const old = $('#instwarn'); if (old) old.remove();
  const other = (App.state && App.state.instances) || [];
  if (!other.length) return;
  document.body.appendChild(h('div', { id: 'instwarn', class: 'livebar warn', role: 'alert' }, icon('alert'),
    h('span', null, `Ο ίδιος φάκελος δεδομένων είναι ανοιχτός και στον υπολογιστή «${other.map((x) => x.host).join(', ')}». Έτσι χάνονται αλλαγές. Κράτα το πρόγραμμα ανοιχτό σε έναν υπολογιστή ή χρησιμοποίησε τη λειτουργία διακομιστή (κοινή για όλους).`)));
}
async function refreshBadges() {
  try {
    const d = await GET('/api/dashboard', null, { quiet: true });
    App.badges = {};
    if (d.kpi.critical) App.badges.checks = { n: d.kpi.critical, cls: 'crit' };
    else if (d.kpi.high) App.badges.checks = { n: d.kpi.high };
    if (d.kpi.drafts) App.badges.new = { n: d.kpi.drafts };
    if (d.kpi.fixes) App.badges.fixes = { n: d.kpi.fixes, cls: 'coy' };
    if (d.kpi.flowOpen) App.badges.flow = { n: d.kpi.flowOpen };
    renderNav(parseHash().view);
    return d;
  } catch (_) { return null; }
}
let routeSeq = 0;
// (11/12 «ρεφρές ράντομ — αν είμαι κάπου, με πετάει πάνω πάνω») the SAME screen drawn again — after a button, a job
//  that ended, fresh data — never moves the reader: the line the eyes are on stays where it is. Only another screen
//  starts from its top.
App.route = function (opts) {
  const view = parseHash().view;
  if (kept.view === view && window.scrollY > 0) return keepPlace(() => routeNow(opts));
  return routeNow(opts);
};
/** A job that ended behind the screen, or data that changed: the screen is drawn again only if nobody is in the middle
 *  of something (a window open, typing, reading further down) — then a small bar offers it. Only the screen it was for. */
function redrawSoon(view) {
  if (view && parseHash().view !== view) return;
  if (live.busy()) { live.showBar(); return; }
  App.route({ quiet: true });
}
async function routeNow(opts) {
  const { view, params } = parseHash();
  const v = App.views[view] || App.views.today;
  const quiet = !!(opts && opts.quiet); // the same screen drawn again with fresh data: nothing is closed
  if (!quiet) menu.close();
  renderNav(view);
  live.hideBar();
  // a fresh <main> for every screen: a screen still loading (slow call) never draws over the one opened after it
  const same = kept.view === view;
  const main = h('main', { id: 'main', tabindex: '-1', class: 'view-' + view + (quiet || same ? '' : ' enter') });
  // the same screen: the new one holds the height of the old one while it is drawn (the page never shrinks under the
  //  reader and the browser never pulls the scroll up)
  const old = $('#main');
  if (same && old) main.style.minHeight = old.offsetHeight + 'px';
  const token = ++routeSeq;
  if (!quiet) { kept.used.clear(); kept.routeAt = Date.now(); }
  kept.routeToken = token;
  // while the screen opens, what was kept is shown at once and asked again behind it
  kept.opening = token;
  setTimeout(() => { if (kept.opening === token) kept.opening = 0; }, 400);
  document.body.dataset.view = view;
  const hb = hubBar(view); if (hb) main.appendChild(hb); // the tabs of the place (Εργασίες, Κατάλογος, …) on top
  $('#main').replaceWith(main);
  // another screen starts from its top (the same screen with other filters stays where it is)
  if (!quiet && kept.view !== view) window.scrollTo(0, 0);
  kept.view = view;
  if (!quiet) { if (drawer.isOpen()) drawer.close(); if (modal.isOpen()) modal.close(); } // a dialog of the previous screen never stays over the new one
  try { await v.render(main, params); } catch (e) { if (!(e && e.locked)) main.appendChild(h('div', { class: 'note crit' }, e.message)); console.error(e); }
  main.style.minHeight = '';
  if (kept.opening === token) kept.opening = 0;
  if (main.isConnected && !quiet) main.focus({ preventScroll: true });
}
/** The filters of a screen go into the address (without a new history step): the screen can be drawn again as it is. */
function keep(params) {
  const { view } = parseHash();
  const qs = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== '' && v != null && v !== false)).toString();
  const target = '#/' + view + (qs ? '?' + qs : '');
  if (location.hash !== target) history.replaceState(null, '', target);
}
function setToken(t) { if (t) TOKEN = t; }
function setGate(p) { gate = Promise.resolve(p).catch(() => {}); }

// ---------- the program's shell kept on the device (opens at once, also while the cloud program wakes up) ----------
function shell() {
  if (MODE !== 'server' || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
/** A new version of the program is running: fetch its files and open it (once), when nobody is in the middle of something. */
/** After a page refreshed itself for new screens: said once, briefly. */
function saidNew() {
  let was = null; try { was = JSON.parse(sessionStorage.getItem('sfk:new') || 'null'); sessionStorage.removeItem('sfk:new'); } catch (_) { /* no storage */ }
  if (!was) return;
  toast('Μπήκε η νέα έκδοση του προγράμματος.');
  // (the same place as before: never thrown to the top)
  const t0 = Date.now();
  const back = () => {
    if (location.hash !== was.at || Date.now() - t0 > 8000 || lastInput > t0) return;
    const nav = document.getElementById('nav');
    if (nav && was.n) nav.scrollTop = was.n;
    if (was.y && document.documentElement.scrollHeight - window.innerHeight < was.y) return void setTimeout(back, 200);
    if (was.y) window.scrollTo(0, was.y);
  };
  setTimeout(back, 200);
}
/** Is something being typed, or picked for a bulk action? */
function writing() { const a = document.activeElement; return !!(a && a.matches && a.matches('input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable]') && (a.value || a.textContent)) || !!document.querySelector('.bulkbar:not(.hidden)'); }
function newVersion(v) {
  const mine = (document.querySelector('meta[name="sfk-version"]') || {}).content || '';
  if (!v || !mine || v === mine || mine.startsWith('__')) return;
  let tried = ''; try { tried = sessionStorage.getItem('sfk:upd') || ''; } catch (_) { /* no storage */ }
  if (tried === v) return;
  try { sessionStorage.setItem('sfk:upd', v); } catch (_) { /* no storage */ }
  // (never while something is being written or read in a window: it waits for that to end)
  const reload = () => { const go = () => { if (drawer.isOpen() || modal.isOpen() || lockShown || writing() || Date.now() - lastInput < 2500) return setTimeout(go, 1500); try { sessionStorage.setItem('sfk:new', JSON.stringify({ at: location.hash, y: window.scrollY, n: (document.getElementById('nav') || {}).scrollTop || 0 })); } catch (_) { /* no storage */ } location.reload(); }; go(); };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) {
    const ch = new MessageChannel();
    ch.port1.onmessage = reload;
    navigator.serviceWorker.controller.postMessage({ type: 'refresh' }, [ch.port2]);
    setTimeout(reload, 20000);
  } else reload();
}

Object.assign(App, { liveHooks: {}, tabBeat, keepPlace, redrawSoon, summaryRow, startSaveSign, saveNow, wpEditUrl, backendBtn, productName, readInfo, readsCard, renderNav, renderSyncBox, kept, keep, setToken, setGate, shell, saidNew, newVersion, preparing, waking, qrSvg, installed, menu, MODE, live, showAsk, renew, deviceOf, openUrl, openFile, showLock, whenUnlocked, reportButtons, adPill, AD, h, add, clear, patch, whenFree, $, $$, icon, btn, fmt, api, GET, POST, toast, fail, drawer, modal, dlgHead, confirmBox, fileReady, fileToBase64, dropZone, thumb, lightbox, fieldEditor, EDIT_FIELDS, sandboxPreview, copyText, debounce, select, seg, pageHead, watchJob, startSync, go, refreshState, refreshBadges, siteName, sitePill, SITE_SHORT, parseHash });
// a tab seen again after it was hidden: what changed meanwhile, once
document.addEventListener('visibilitychange', () => { if (!document.hidden && App.stale) { App.stale = false; refreshState().catch(() => {}); } });
