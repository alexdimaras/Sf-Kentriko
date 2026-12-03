/* SF Κέντρο — η σύνδεση με το πρόγραμμα (30/11, «ξυπνάει… → δεν απαντά»).
 *
 * Τι έφταιγε (με απόδειξη 30/11): η διεύθυνση του cloud απαντούσε σε ΚΑΘΕ αίτημα 503 «Service Suspended» (το Render σε
 * αναστολή)· η σελίδα ερχόταν από τη μνήμη της συσκευής, έβλεπε 503 και έλεγε «ξυπνάει» για 3 λεπτά, μετά «δεν απαντά».
 * Το ίδιο με παλιό σύνδεσμο Cloudflare του υπολογιστή (αλλάζει σε κάθε εκκίνηση) ή με την «πόρτα» του cloud που
 * απαντούσε με σελίδα HTML αντί για δεδομένα. Τίποτα δεν ξεχώριζε «ξεκινάει» από «δεν είναι πια εδώ».
 *
 * Τώρα κάθε απάντηση διαβάζεται για αυτό που είναι:
 *   ok · starting (ζωντανό, φέρνει δεδομένα: λέει το στάδιο) · waking (το cloud ξυπνάει) · gateway (η πόρτα του cloud:
 *   πάει στον σύνδεσμο του υπολογιστή) · suspended (το cloud σε αναστολή) · tunnel (ο σύνδεσμος του υπολογιστή δεν
 *   υπάρχει πια) · not_app (άλλη σελίδα) · offline (χωρίς internet) · timeout / unreachable.
 * Όταν η διεύθυνση δεν είναι πια το πρόγραμμα, δοκιμάζονται οι άλλες γνωστές (σταθερή, πόρτα του cloud, τελευταίοι
 * σύνδεσμοι του υπολογιστή) με ένα μικρό /healthz· η πρώτη που ζει ανοίγει. Ποτέ «τα παράτησα»: ξαναδοκιμάζει μόνο
 * του (όλο και αραιότερα) και υπάρχει «Σύνδεση τώρα». Κάθε αποτυχία κρατιέται με την αιτία και τον χρόνο και
 * στέλνεται στα Συμβάντα μόλις συνδεθεί. Μία προσπάθεια τη φορά (καμία διπλή).
 */
'use strict';
(function () {
  const KEY = 'sfk:addrs', LOG = 'sfk:connlog';
  const SAFE = /^https:\/\/([a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.onrender\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.(specialforces\.gr|stratiotikaeidi\.gr))$/i;
  const now = () => Date.now();
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode */ } };

  async function fetchT(url, ms, opt) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ac ? setTimeout(() => ac.abort(), ms) : null;
    const t0 = now();
    try {
      const res = await fetch(url, Object.assign({ cache: 'no-store', credentials: 'same-origin', signal: ac ? ac.signal : undefined }, opt || {}));
      const text = await res.text();
      return { res, text, ms: now() - t0 };
    } catch (e) {
      return { err: e && e.name === 'AbortError' ? 'timeout' : 'network', ms: now() - t0 };
    } finally { if (t) clearTimeout(t); }
  }
  /** What an answer means → { kind, status, data, ms, why } */
  function classify(r) {
    if (r.err) return { kind: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : r.err === 'timeout' ? 'timeout' : 'unreachable', ms: r.ms, why: r.err };
    const st = r.res.status, ct = String(r.res.headers.get('content-type') || ''), text = r.text || '';
    let data = null;
    if (/json/.test(ct)) { try { data = JSON.parse(text); } catch (_) { data = null; } }
    if (data && data.gateway) return { kind: 'gateway', status: st, data, ms: r.ms };
    if (data && data.starting) return { kind: 'starting', status: st, data, ms: r.ms };
    if (data && (st < 400 || st === 401 || st === 423)) return { kind: 'ok', status: st, data, ms: r.ms };
    if (/Service Suspended|suspended by its owner/i.test(text)) return { kind: 'suspended', status: st, ms: r.ms, why: 'Render: Service Suspended' };
    if (st === 530 || /error code: 10(16|33)|Cloudflare Tunnel error|Argo Tunnel/i.test(text)) return { kind: 'tunnel', status: st, ms: r.ms, why: 'Cloudflare ' + st };
    if (st === 502 || st === 503 || st === 504) return { kind: 'waking', status: st, ms: r.ms, why: 'HTTP ' + st };
    if (data) return { kind: 'ok', status: st, data, ms: r.ms };
    return { kind: 'not_app', status: st, ms: r.ms, why: 'HTTP ' + st + ' χωρίς δεδομένα του προγράμματος' };
  }

  /** The addresses this device knows: { fixed, door, pcs: [{ url, at }] } */
  function addrs() { const a = read(KEY, {}); a.pcs = Array.isArray(a.pcs) ? a.pcs : []; return a; }
  function learn(o) {
    if (!o) return;
    const a = addrs();
    const ok = (u) => typeof u === 'string' && SAFE.test(u.replace(/\/+$/, ''));
    if (ok(o.fixed)) a.fixed = o.fixed.replace(/\/+$/, '');
    if (ok(o.door)) a.door = o.door.replace(/\/+$/, '');
    if (ok(o.pc)) { const u = o.pc.replace(/\/+$/, ''); a.pcs = [{ url: u, at: o.pcAt || new Date().toISOString() }].concat(a.pcs.filter((x) => x.url !== u)).slice(0, 4); }
    write(KEY, a);
  }
  function candidates() {
    const a = addrs(), here = location.origin;
    return [a.fixed, ...a.pcs.map((x) => x.url), a.door].filter((u) => u && u !== here && SAFE.test(u)).filter((u, i, l) => l.indexOf(u) === i);
  }
  /** Is another address the program, alive? → { url } (the PC's link when it is the cloud's door) · null */
  async function tryOthers(say) {
    for (const u of candidates()) {
      if (say) say(`Δοκιμάζω άλλη διεύθυνση: ${u.replace(/^https:\/\//, '')}…`);
      const r = classify(await fetchT(u + '/healthz', 9000, { mode: 'cors', credentials: 'omit' }));
      if (r.kind === 'ok' || r.kind === 'starting') return { url: u };
      if (r.kind === 'gateway' && r.data && r.data.phone && r.data.fresh && SAFE.test(r.data.phone.replace(/\/+$/, ''))) { learn({ pc: r.data.phone, pcAt: r.data.at }); return { url: r.data.phone.replace(/\/+$/, '') }; }
    }
    return null;
  }
  function note(e) { const l = read(LOG, []); l.push(Object.assign({ at: new Date().toISOString(), origin: location.origin }, e)); write(LOG, l.slice(-40)); }
  function go(url) { note({ kind: 'moved', to: url }); location.replace(url.replace(/\/+$/, '') + '/' + (location.hash || '')); }

  const TEXT = {
    starting: (d, s) => `Το πρόγραμμα ξεκινάει${d && d.stage ? ': ' + d.stage : ''} (${s}″)… ανοίγει μόνο του.`,
    waking: (d, s) => `Το cloud ξυπνάει (δωρεάν πρόγραμμα, έως ~1 λεπτό· ${s}″)…`,
    gateway: (d) => `Ο υπολογιστής του μαγαζιού δεν στέλνει σήμα${d && d.at ? ' από ' + new Date(d.at).toLocaleString('el-GR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''} (κλειστός ή χωρίς internet). Ξαναδοκιμάζω μόνο μου.`,
    suspended: () => 'Η διεύθυνση του cloud (Render) είναι σε αναστολή. Ψάχνω τον υπολογιστή απευθείας…',
    tunnel: () => 'Ο σύνδεσμος αυτός του υπολογιστή δεν ισχύει πια (αλλάζει σε κάθε εκκίνηση). Ψάχνω τον νέο…',
    not_app: () => 'Αυτή η διεύθυνση δεν είναι πια το πρόγραμμα. Ψάχνω την τρέχουσα…',
    offline: () => 'Δεν υπάρχει internet σε αυτή τη συσκευή· συνεχίζω μόλις επανέλθει.',
    timeout: () => 'Το πρόγραμμα αργεί να απαντήσει· ξαναδοκιμάζω…',
    unreachable: () => 'Δεν φτάνω στο πρόγραμμα· ξαναδοκιμάζω…',
  };
  // a bar with what happens and the buttons «Σύνδεση τώρα» / «Νέος σύνδεσμος»
  const bar = {
    el: null,
    show(text, opts) {
      if (!this.el) { this.el = document.createElement('div'); this.el.className = 'connbar'; this.el.setAttribute('role', 'status'); document.body.appendChild(this.el); }
      this.el.textContent = '';
      const t = document.createElement('span'); t.textContent = text; this.el.appendChild(t);
      if (opts && opts.buttons) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Σύνδεση τώρα'; b.onclick = () => Conn.kick(); this.el.appendChild(b);
        const p = document.createElement('button'); p.type = 'button'; p.textContent = 'Νέος σύνδεσμος…'; p.onclick = () => Conn.paste(); this.el.appendChild(p);
      }
      dot('retry');
    },
    hide() { if (this.el) { this.el.remove(); this.el = null; } },
  };
  function dot(state) { const d = document.getElementById('conndot'); if (d) { d.dataset.state = state; d.title = { ok: 'Συνδεδεμένο', retry: 'Επανασύνδεση…', lost: 'Χωρίς σύνδεση — πάτα για σύνδεση' }[state] || ''; } Conn.state = state; }

  let kickWait = null;
  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); kickWait = () => { clearTimeout(t); r(); }; });
  let inflight = null;

  const Conn = {
    state: 'retry', last: null, classify, learn, addrs, candidates, SAFE,
    /** One sign-in check (with timeout) → the classified answer. */
    async session() { return classify(await fetchT('/api/session', 15000, { headers: { 'X-Client': 'boot' } })); },
    /**
     * Until the program answers here (→ the session), or another address is it (→ the page moves there). Never gives
     * up; one at a time (a second call waits for the first).
     */
    connect() {
      if (inflight) return inflight;
      inflight = (async () => {
        const t0 = now();
        let n = 0, wakingSince = 0;
        for (;;) {
          const r = await Conn.session();
          Conn.last = r;
          if (r.kind === 'ok') { bar.hide(); dot('ok'); if (n) note({ kind: 'connected', ms: now() - t0, tries: n }); return r.data; }
          n++;
          note({ kind: r.kind, status: r.status || 0, ms: r.ms, why: r.why || '' });
          const s = Math.round((now() - t0) / 1000);
          if (r.kind === 'starting') { bar.show(TEXT.starting(r.data, s)); await sleep(2000); continue; }
          if (r.kind === 'offline') { bar.show(TEXT.offline(), { buttons: true }); await Promise.race([new Promise((x) => window.addEventListener('online', x, { once: true })), sleep(15000)]); continue; }
          if (r.kind === 'gateway') {
            const d = r.data || {};
            if (d.phone && d.fresh && SAFE.test(String(d.phone).replace(/\/+$/, ''))) { learn({ pc: d.phone, pcAt: d.at }); go(d.phone); return new Promise(() => {}); }
            bar.show(TEXT.gateway(d), { buttons: true });
            const o = await tryOthers(); if (o) { go(o.url); return new Promise(() => {}); }
            bar.show(TEXT.gateway(d), { buttons: true });
            await sleep(15000); continue;
          }
          if (r.kind === 'waking' || r.kind === 'timeout') {
            wakingSince = wakingSince || now();
            bar.show(TEXT[r.kind](null, s), { buttons: now() - wakingSince > 60000 });
            // (a free cloud wakes in under a minute; longer = something else: look for the PC directly too)
            if (now() - wakingSince > 90000) { const o = await tryOthers((x) => bar.show(x)); if (o) { go(o.url); return new Promise(() => {}); } }
            await sleep(3000); continue;
          }
          // suspended · tunnel · not_app · unreachable: this address is not the program now — the others
          bar.show(TEXT[r.kind] ? TEXT[r.kind]() : 'Δεν απαντά.', { buttons: true });
          const o = await tryOthers((x) => bar.show(x, { buttons: true }));
          if (o) { go(o.url); return new Promise(() => {}); }
          const waitS = Math.min(60, 5 * n);
          bar.show((TEXT[r.kind] ? TEXT[r.kind]() : 'Δεν απαντά.') + ` Καμία άλλη γνωστή διεύθυνση δεν απαντά· ξανά σε ${waitS}″.` + (r.kind === 'suspended' || r.kind === 'tunnel' ? ' Αν ο υπολογιστής είναι ανοιχτός: «Νέος σύνδεσμος…» με τη διεύθυνση από το Σύστημα του υπολογιστή.' : ''), { buttons: true });
          dot('lost');
          await sleep(waitS * 1000);
        }
      })().finally(() => { inflight = null; });
      return inflight;
    },
    /** A request found the program gone (not «starting»): one reconnection for the whole page. */
    lost(kind) { dot('retry'); if (!inflight) Conn.connect().then(() => { if (window.App && App.live) { App.live.stop(); App.live.start(); } }).catch(() => {}); return kind; },
    kick() { note({ kind: 'manual' }); if (kickWait) kickWait(); if (!inflight) Conn.lost('manual'); },
    paste() {
      const u = (window.prompt('Η διεύθυνση του υπολογιστή (Σύστημα → Κινητό στον υπολογιστή), π.χ. https://….trycloudflare.com') || '').trim().replace(/\/+$/, '');
      if (!u) return;
      if (!SAFE.test(u)) { window.alert('Δεν είναι διεύθυνση του προγράμματος (πρέπει να είναι https://….trycloudflare.com ή του καταστήματος).'); return; }
      learn({ pc: u }); go(u);
    },
    /** After a good connection: the failures kept on this device go to Συμβάντα (one report), then are cleared. */
    report(post) {
      const l = read(LOG, []);
      if (!l.length) return;
      write(LOG, []);
      Promise.resolve(post(l)).catch(() => write(LOG, l.concat(read(LOG, [])).slice(-40)));
    },
    ok() { bar.hide(); dot('ok'); },
  };
  window.Conn = Conn;
  // (the page's rules allow no inline handlers: the dot is wired here)
  const d0 = document.getElementById('conndot'); if (d0) d0.addEventListener('click', () => Conn.kick());
})();
