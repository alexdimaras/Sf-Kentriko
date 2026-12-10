/* Σύστημα → «Υπολογιστές και εργασίες»: ONE card per computer (what it is, how it is set, what it runs now, why),
   the queue, and the outside services — from real signs. Asked 28/11: «όχι δύο φορές το τι κάνει ο υπολογιστής». */
'use strict';
(function () {
  const { h, fmt, GET, POST, toast, fail } = App;
  const btn = (...a) => App.btn(...a);
  const STATE = {
    moving: ['Εκτελείται · προχωρά', 'ok'], running: ['Εκτελείται', 'ok'], waiting: ['Περιμένει', 'warn'], starting: ['Ξεκινά', ''],
    stalled: ['Χωρίς «ζω»', 'warn'], orphan: ['Χωρίς ενεργό εργάτη', 'crit'], unknown: ['Άγνωστο', ''], queued: ['Στη σειρά', ''],
  };
  const VERDICT = { working: 'ok', idle: '', stopped: 'warn', off: '', unknown: 'warn', crit: 'crit' };
  // the outside services in the four levels of «Κατάσταση συστήματος»
  const SVC_LEVEL = { ok: 'ok', warn: 'warn', paused: 'warn', crit: 'crit', error: 'crit', unknown: 'unknown' };
  const dur = (ms) => (ms == null ? '—' : ms < 60000 ? Math.max(1, Math.round(ms / 1000)) + '″' : ms < 3600000 ? Math.round(ms / 60000) + '′' : (ms / 3600000).toFixed(1).replace('.', ',') + ' ώρες');
  const time = (t) => new Date(t).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const nz = (v) => fmt.num(Number(v) || 0);
  const ENGINE = { ddg: 'DuckDuckGo', bing: 'Bing', yahoo: 'Yahoo', searxng: 'SearXNG', brave: 'Brave', google: 'Google', skroutz: 'Skroutz', bestprice: 'BestPrice', shop: 'μέσα στο κατάστημα', catalog: 'κατάλογοι', cache: 'μνήμη' };

  // ---------- «what it does right now» (asked 29/11): the searches, the pages it opens and what each said, the AI ----------
  const OUT = { same: ['✓ ίδιο προϊόν', 'ok'], family: ['ίδιο μοντέλο, άλλη παραλλαγή', 'warn'], similar: ['παρόμοιο, όχι ίδιο', ''], other: ['άλλο προϊόν', ''], duplicate: ['ίδιο site, ξανά', ''], error: ['δεν άνοιξε', 'crit'], no_data: ['χωρίς στοιχεία προϊόντος', ''], not_product: ['όχι σελίδα προϊόντος', ''] };
  const shortUrl = (u) => { try { const x = new URL(u); const p = decodeURIComponent(x.pathname).replace(/\/+$/, ''); return x.hostname.replace(/^www\./, '') + (p.length > 38 ? p.slice(0, 18) + '…' + p.slice(-16) : p); } catch (_) { return String(u || '').slice(0, 60); } };
  /** The steps the computer sent, newest first: a search with its answer, a page with what it said. */
  function stepsOf(act) {
    const rows = [], byQ = new Map(), byU = new Map();
    for (const e of act || []) {
      if (e.k === 'q') { const r = { k: 'q', at: e.at, t: e.t, p: e.p }; byQ.set(e.t, r); rows.push(r); }
      else if (e.k === 'r') { const r = byQ.get(e.t); if (r) Object.assign(r, { n: e.n, o: e.o, s: e.s, e: e.e, x: e.x, done: true }); else rows.push({ k: 'q', at: e.at, t: e.t, n: e.n, o: e.o, s: e.s, e: e.e, x: e.x, done: true }); }
      else if (e.k === 'open') { const r = { k: 'page', at: e.at, u: e.u }; byU.set(e.u, r); rows.push(r); }
      else if (e.k === 'page') { const r = byU.get(e.u); if (r) Object.assign(r, { o: e.o, w: e.w }); else rows.push({ k: 'page', at: e.at, u: e.u, o: e.o, w: e.w }); }
      else if (e.k === 'ai') { const r = byU.get(e.u); if (r) r.ai = true; rows.push({ k: 'ai', at: e.at, u: e.u, t: e.t }); }
    }
    return rows.reverse();
  }
  function nowFeed(j) {
    const rows = stepsOf(j.act);
    if (!rows.length) return null;
    const prod = (rows.find((r) => r.p) || {}).p;
    const line = (r) => {
      if (r.k === 'q') {
        return h('li', { class: 'lv-st q' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '🔎'),
          h('span', { class: 'lv-st-t' }, '«', h('b', null, r.t), '»', ' ',
            r.done ? h('span', { class: 'faint' }, `→ ${fmt.plural(r.n || 0, 'αποτέλεσμα', 'αποτελέσματα')}${(r.e || []).length ? ' · ' + r.e.map((x) => ENGINE[x] || x).join(', ') : ''}${r.o != null ? ` · ανοίγει ${r.o}` : ''}${r.s ? ` · ${r.s} άσχετα δεν ανοίγουν` : ''}`) : h('span', { class: 'lv-st-live' }, 'ψάχνει…'),
            (r.x || []).length ? h('span', { class: 'crit' }, ' · δεν απάντησε: ' + r.x.map((x) => ENGINE[x] || x).join(', ')) : null),
          h('span', { class: 'lv-st-at faint' }, time(r.at)));
      }
      if (r.k === 'ai') return h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '🤖'), h('span', { class: 'lv-st-t' }, 'Το AI κρίνει αν είναι το ίδιο: ', h('b', null, r.t || shortUrl(r.u)), h('span', { class: 'faint' }, ' (σελίδα αμφίβολη: ούτε ίδιος κωδικός ούτε ίδιο EAN)')), h('span', { class: 'lv-st-at faint' }, time(r.at)));
      const o = OUT[r.o];
      return h('li', { class: 'lv-st page' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '📄'),
        h('span', { class: 'lv-st-t' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(r.u); }, title: r.u }, shortUrl(r.u)), ' ',
          o ? h('span', { class: 'pill sm ' + o[1] }, o[0]) : h('span', { class: 'lv-st-live' }, 'ανοίγει…'),
          r.w && r.o !== 'same' ? h('span', { class: 'faint' }, ' ' + r.w.replace(/^ίδιο μοντέλο, άλλη παραλλαγή:\s*/, '').replace(/^παρόμοιο, όχι ίδιο:\s*/, '')) : r.w ? h('span', { class: 'faint' }, ' · ' + r.w.replace(/^ίδιο (EAN|προϊόν)|^ίδιος κωδικός/, '').replace(/^ · /, '')) : null),
        h('span', { class: 'lv-st-at faint' }, time(r.at)));
    };
    // (30/11 «δεν χρειάζεται να βλέπω τόση πληροφορία· μόνο αν το πατήσω — αλλά ΤΙ ΚΑΝΕΙ ΤΟ AI ναι») one line: searches ·
    // pages · found the same; the AI's steps always; every search / page only when opened
    const qs = rows.filter((r) => r.k === 'q'), pg = rows.filter((r) => r.k === 'page'), same = pg.filter((r) => r.o === 'same').length, ais = rows.filter((r) => r.k === 'ai');
    // (1/12 «πιο μαζεμένα — οι λεπτομέρειες με pop-up») ONE line: the product, the counts, the AI's last step in a few
    // words; every search / page / AI step in a pop-up
    const lastAi = ais[0];
    const judged = rows.filter((r) => r.k === 'page' && /^AI/.test(r.w || '')).length;
    const open = () => App.modal.open(h('div', null, App.dlgHead(prod || 'Έρευνα', `${fmt.plural(qs.length, 'αναζήτηση', 'αναζητήσεις')} · ${fmt.plural(pg.length, 'σελίδα', 'σελίδες')}` + (same ? ` · ίδιο προϊόν σε ${same}` : '')),
      ais.length ? h('div', null, h('h4', { class: 'needs-h' }, 'Τι κάνει το AI'), h('ul', { class: 'lv-steps' }, ais.map(line))) : null,
      h('h4', { class: 'needs-h' }, 'Αναζητήσεις και σελίδες'), h('ul', { class: 'lv-steps' }, rows.filter((r) => r.k !== 'ai').map(line))), { wide: true });
    return h('div', { class: 'lv-now' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
        h('div', { style: { flex: '1 1 200px', minWidth: 0 } },
          h('div', { class: 'lv-now-h' }, h('span', { class: 'lv-dot', 'aria-hidden': 'true' }), h('b', null, 'Τώρα'), prod ? h('span', { style: { overflowWrap: 'anywhere' } }, '· ' + prod) : null),
          h('div', { class: 'faint', style: { fontSize: '13px' } }, `🔎 ${qs.length} · 📄 ${pg.length}` + (same ? ` · ✓ ίδιο σε ${same}` : '') + (lastAi ? ` · 🤖 κρίνει «${String(lastAi.t || shortUrl(lastAi.u)).slice(0, 40)}»` : judged ? ` · 🤖 έκρινε ${judged}` : ''))),
        btn('Λεπτομέρειες', { cls: 'sm ghost', icon: 'chev' }, open)));
  }

  function jobRow(j) {
    const st = STATE[j.state] || STATE.unknown;
    const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : null;
    const feed = nowFeed(j);
    const box = h('details', { class: 'lv-job ' + st[1], 'data-k': 'job-' + j.id },
      h('summary', null,
        h('span', { class: 'pill ' + st[1] }, st[0]),
        h('span', { class: 'lv-job-what' }, h('b', null, j.kindLabel.split(' (')[0]), j.what ? ' · ' + j.what : ''),
        h('span', { class: 'lv-job-prog' }, j.total ? `${fmt.num(j.done)}/${fmt.num(j.total)}` : '', j.via ? ' · ' + j.via : '')),
      pct != null ? h('div', { class: 'lv-bar' }, h('i', { style: { width: pct + '%' } })) : null,
      h('ul', { class: 'lv-facts' },
        h('li', null, h('b', null, 'Τι κάνει: '), j.msg || j.label),
        h('li', null, h('b', null, 'Κατάσταση: '), j.text),
        h('li', null, h('b', null, 'Εργάτης: '), j.runner != null ? `#${j.runner}${j.lane ? ' (γρήγορη λωρίδα ' + (j.lane === 'ai.call' ? 'AI' : 'ενός προϊόντος') + ')' : ''}` : 'κανένας'),
        h('li', null, h('b', null, 'Ξεκίνησε: '), j.startedAt ? `${time(j.startedAt)} · διαρκεί ${dur(j.ms)}` : '—'),
        h('li', null, h('b', null, 'Τελευταίο «ζω»: '), j.beatAgoMs != null ? `πριν από ${dur(j.beatAgoMs)}` : '—', ' · ', h('b', null, 'πρόοδος: '), j.progressAgoMs != null ? `πριν από ${dur(j.progressAgoMs)}` : '—'),
        h('li', null, h('b', null, 'Προσπάθεια: '), `${j.attempts || 1} από ${j.maxAttempts || '?'}`),
        j.error ? h('li', { class: 'crit' }, h('b', null, 'Σφάλμα: '), j.error) : null));
    return feed ? h('div', { class: 'lv-jobw' }, box, feed) : box;
  }

  const spark = (vals) => {
    const W = 160, H = 26, n = vals.length;
    if (n < 2) return null;
    const pts = vals.map((v, k) => `${Math.round((k / (n - 1)) * W)},${Math.round(H - (Math.max(0, Math.min(100, v)) / 100) * (H - 2) - 1)}`).join(' ');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'spark'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = `<polyline points="0,${H} ${pts} ${W},${H}" class="fill"/><polyline points="${pts}" class="line"/>`;
    return svg;
  };

  /**
   * One computer, everything in one card. c: the live view of it (/api/workers/live), w: its record and settings
   * (/api/workers), o: { hist, confirmBox }
   */
  // ---------- the search engines of this computer (asked 29/11: «να φαίνονται όλες οι μηχανές») ----------
  // each one: now (✓ / σε παύση) and what it gave (results today+yesterday); SearXNG with the engines inside it
  const INNER = { 'google cse': 'Google', google: 'Google', brave: 'Brave', qwant: 'Qwant', duckduckgo: 'DuckDuckGo', 'duckduckgo web': 'DuckDuckGo', bing: 'Bing', startpage: 'Startpage', mojeek: 'Mojeek', wikipedia: 'Wikipedia' };
  const ORDER_ENG = ['bing', 'searxng', 'skroutz', 'bestprice', 'shop', 'ddg', 'yahoo', 'brave', 'google', 'cache'];
  function engineBlock(L, S) {
    const stats = new Map((S.engines || []).map((e) => [e.id, e]));
    const ids = [...new Set(ORDER_ENG.filter((k) => k in (L.engines || {}) || stats.has(k)).concat(Object.keys(L.engines || {})))];
    if (!ids.length) return null;
    const pill = (k) => {
      const e = stats.get(k) || {};
      const cnt = e.counts || {};
      const now = (L.engines || {})[k];
      const paused = now === 'paused' || e.state === 'paused';
      const dead = !paused && (cnt.ok || 0) === 0 && (cnt.failed || cnt.blocked) > 0;
      const cls = paused ? 'warn' : dead ? 'crit' : (cnt.results || 0) > 0 || now === 'ok' ? 'ok' : '';
      const name = k === 'cache' ? 'Μνήμη' : k === 'shop' ? 'Μέσα στα καταστήματα' : ENGINE[k] || e.name || k;
      return h('span', { class: 'lv-eng ' + cls, title: e.text || '' },
        h('b', null, name), ' ', paused ? 'σε παύση' : dead ? 'δεν απαντά' : '✓',
        (cnt.results || 0) > 0 ? h('small', null, ' ' + nz(cnt.results) + ' αποτ.') : null);
    };
    const sx = stats.get('searxng');
    const inner = sx ? Object.entries(sx.inner || {}).sort((a, b) => b[1] - a[1]) : [];
    // (an engine inside it that failed almost every time it was asked)
    const downRaw = sx ? Object.entries(sx.innerDown || {}).map(([k, v]) => [INNER[k] || k, v]) : [];
    const searchedN = sx && sx.counts ? sx.counts.ok || 0 : 0;
    return h('div', { class: 'lv-engs' },
      h('div', { class: 'lv-engs-h' }, 'Μηχανές αναζήτησης', h('span', { class: 'faint' }, ' · σήμερα και χθες')),
      h('div', { class: 'lv-engs-row' }, ids.map(pill)),
      sx && (inner.length || downRaw.length) ? h('div', { class: 'lv-engs-row inner' }, h('span', { class: 'faint' }, 'Μέσα στο SearXNG:'),
        inner.map(([k, v]) => { const flaky = downRaw.some(([n, d]) => n === (INNER[k] || k) && searchedN && d >= searchedN * 0.9); return h('span', { class: 'lv-eng sm ' + (flaky ? 'warn' : 'ok'), title: flaky ? 'Έφερε αποτελέσματα, αλλά τις περισσότερες φορές δεν απαντά: η έρευνα τη ρωτά λιγότερο (ξαναδοκιμάζει κάθε ώρα)' : '' }, h('b', null, INNER[k] || k), h('small', null, ' ' + nz(v) + ' αποτ.'), flaky ? ' · συχνά δεν απαντά' : ''); }),
        downRaw.filter(([n, v]) => searchedN && v >= searchedN * 0.9 && !inner.some(([k]) => (INNER[k] || k) === n)).map(([n]) => h('span', { class: 'lv-eng sm crit', title: 'Δεν απαντά σχεδόν ποτέ: η έρευνα δεν τη ρωτά πια μέσα από το SearXNG (ξαναδοκιμάζει κάθε ώρα)' }, h('b', null, n), ' δεν απαντά'))) : null);
  }
  function computerCard(c, w, o) {
    w = w || {};
    const caps = w.caps || {};
    const L = w.load || null;
    const vcls = VERDICT[c.verdict.state] || '';
    const slots = L ? L.slots || caps.slots || 1 : caps.slots || 1;
    const busy = L ? L.busy || 0 : c.jobs.length;
    const tile = (label, v, text, extra) => h('div', { class: 'lv-gauge ' + (v == null ? '' : v >= 90 ? 'hot' : v >= 65 ? 'warm' : '') }, h('span', null, label), h('b', null, text != null ? text : v == null ? '—' : v + '%'), v == null ? null : h('div', { class: 'lv-bar' }, h('i', { style: { width: Math.max(0, Math.min(100, v)) + '%' } })), extra || null);
    // (30/11) when it works fully — three switches: night · idle · always (even while someone works on it)
    const whenRow = (c, w, L) => {
      const cur = Object.assign({ night: true, idle: true, full: false }, w.when || c.when || {});
      const P = L && L.presence;
      const set = (k) => {
        const next = Object.assign({}, cur, { [k]: !cur[k] });
        POST('/api/workers/when', Object.assign({ id: c.id }, next)).then(() => {
          Object.assign(cur, next); w.when = next;
          for (const b of row.querySelectorAll('.chip')) b.classList.toggle('on', !!cur[b.dataset.k]);
          toast(k === 'full' ? (next.full ? 'Πάντα στο φουλ: όλοι οι πυρήνες και το AI, ακόμα κι όταν δουλεύεις στο PC (μπορεί να το νιώσεις πιο αργό). Σε 15″.' : 'Τέλος το «πάντα στο φουλ»: ξανά ήπια όταν δουλεύεις στο PC. Σε 15″.')
            : k === 'night' ? (next.night ? 'Τη νύχτα (01:00–08:00) δουλεύουν όλα στο φουλ, και το AI.' : 'Τη νύχτα δεν κάνει τίποτα παραπάνω.')
            : (next.idle ? 'Όταν δεν αγγίζεις το PC για 5 λεπτά, δουλεύει και το AI.' : 'Όταν το PC μένει αδρανές, το AI δεν ξεκινά μόνο του.'));
        }).catch(fail);
      };
      const chip = (k, label, title) => h('button', { type: 'button', class: 'chip' + (cur[k] ? ' on' : ''), 'data-k': k, title, onclick: () => set(k) }, label);
      const now = P && P.known ? (P.when && P.when.full ? 'τώρα: όλα στο φουλ' : P.aiAllowed ? (P.night ? 'τώρα: νύχτα — δουλεύουν όλα' : 'τώρα: αδρανές — δουλεύει και το AI') : 'τώρα: δουλεύεις στο PC — το AI περιμένει') : '';
      const row = h('div', { class: 'row tight lv-when', style: { flexWrap: 'wrap', gap: '6px', alignItems: 'center' } }, h('span', { class: 'faint', style: { fontSize: '12.5px' } }, 'Πότε στο φουλ:'),
        chip('night', '🌙 Νύχτα', 'Από 01:00 έως 08:00: όλοι οι πυρήνες και το AI (έλεγχοι, φωτογραφίες, κρίσεις)'),
        chip('idle', '💤 Όταν είναι αδρανές', 'Όταν δεν αγγίζεις πληκτρολόγιο / ποντίκι για 5 λεπτά: και το AI'),
        chip('full', '⚡ Πάντα στο φουλ', 'Όλα στο φουλ ακόμα κι όταν δουλεύεις στο PC (το πρόγραμμα δεν κάνει πια χώρο για σένα)'),
        now ? h('span', { class: 'faint', style: { fontSize: '12px' } }, '· ' + now) : null);
      return row;
    };
    const aiCls = c.ai.state === 'busy' ? 'ok' : c.ai.state === 'idle' ? '' : 'warn';
    const bad = c.layers.filter((x) => !x.ok);
    const sp = spark((o.hist && o.hist.get(c.id)) || []);
    const facts = [c.online ? 'online' : 'offline' + (c.lastSeen ? ' · ' + fmt.ago(c.lastSeen) : ''), caps.cpus ? `${nz(caps.cpus)} πυρήνες · ${nz(Math.round((caps.ramMB || 0) / 1024))} GB` : '', c.rev ? 'έκδοση ' + c.rev + (c.revOk ? '' : ' (παλιά)') : '', L && L.battery ? 'σε μπαταρία' : ''].filter(Boolean).join(' · ');
    return h('div', { class: 'panel lv-card ' + vcls },
      h('div', { class: 'lv-head' },
        h('div', { style: { minWidth: 0 } }, h('h3', null, h('span', { class: 'dot ' + (c.online ? '' : 'off'), 'aria-hidden': 'true' }), ' ', c.name || 'Υπολογιστής'), h('div', { class: 'faint' }, facts)),
        h('span', { class: 'pill ' + vcls }, c.verdict.text)),
      !c.revOk ? h('div', { class: 'note', style: { fontSize: '13px' } }, 'Παλιά έκδοση σε αυτόν τον υπολογιστή: ενημερώνεται μόνος του σε λίγο. Αν μείνει έτσι, «Εγκατάσταση PC» (πάνω) και διπλό κλικ στο αρχείο στο PC.') : null,
      // how it works: mode and profile (said once, here — not in a second card further down)
      h('div', { class: 'lv-ctl' },
        App.seg([['always', 'Πάντα'], ['app', 'Με ανοιχτό πρόγραμμα'], ['off', 'Σταματημένο']], w.mode || c.mode || 'always', (v) => POST('/api/workers/mode', { id: c.id, mode: v }).then(() => toast(v === 'off' ? 'Ο υπολογιστής σταματά: κανένας πόρος (σε 15″).' : v === 'app' ? 'Θα δουλεύει μόνο όσο είναι ανοιχτό το πρόγραμμα σε κάποια οθόνη.' : 'Θα δουλεύει συνέχεια, στο παρασκήνιο.')).catch(fail)),
        App.seg([['gentle', 'Ήπια'], ['normal', 'Κανονική'], ['boost', 'Ενίσχυση']], w.perf || 'normal', (v) => POST('/api/workers/perf', { id: c.id, profile: v }).then(() => toast(v === 'gentle' ? 'Ήπια: έως 2 εργασίες — ο υπολογιστής μένει ελεύθερος για σένα (σε 15″).' : v === 'boost' ? 'Ενίσχυση: όλοι οι πυρήνες· αν γεμίσει η μνήμη κατεβαίνει μόνο του (σε 15″).' : 'Κανονική: οι μισοί πυρήνες (σε 15″).')).catch(fail))),
      whenRow(c, w, L),
      h('div', { class: 'lv-gauges four' },
        tile('Επεξεργαστής', c.cpu, null, sp),
        tile('Μνήμη', c.ram, null, L && L.procMB ? h('small', null, `πρόγραμμα ${nz(L.procMB)} MB`) : null),
        h('div', { class: 'lv-gauge' }, h('span', null, 'Εργάτες'), h('b', null, `${nz(busy)} / ${nz(slots)}`), h('div', { class: 'slots' }, Array.from({ length: Math.min(slots, 16) }, (_, k) => h('i', { class: k < busy ? 'on' : '' })))),
        h('div', { class: 'lv-ai ' + aiCls }, h('span', null, 'AI'), h('b', null, c.ai.state === 'busy' ? 'δουλεύει' : c.ai.state === 'idle' ? 'συνδεδεμένο' : c.ai.state === 'nomodel' ? 'χωρίς μοντέλο' : 'κλειστό'), h('small', { title: c.ai.text }, c.ai.models.slice(0, 2).join(', ') || c.ai.text))),
      L ? h('div', { class: 'wk-rates' },
        L.perf ? h('span', { class: 'pill ' + (L.perf.down ? 'warn' : ''), title: 'Οι μηχανές αναζήτησης ρωτιούνται πάντα με τον ίδιο ασφαλή ρυθμό· το προφίλ αλλάζει μόνο πόσα προϊόντα δουλεύονται μαζί.' }, `${L.perf.label}: ${nz(L.perf.slots)}/${nz(L.perf.max)} εργασίες` + (L.perf.down ? ' · κατέβηκε μόνο του (' + L.perf.reason + ')' : '')) : null,
        L.perHour ? h('span', null, h('b', null, nz(L.perHour.products)), ' προϊόντα/ώρα') : null, L.perHour ? h('span', null, h('b', null, nz(L.perHour.searches)), ' αναζητήσεις/ώρα') : null) : null,
      // (30/11 §10.2) the hardware measured on the computer: the GPU / VRAM / temperature, the disks, Ollama's answer time
      c.hw ? h('div', { class: 'wk-rates' },
        c.research ? h('span', { class: 'pill ok', title: 'Το PC κάνει την πλήρη έρευνα (περισσότερες αναζητήσεις, σελίδες, καταστήματα)· το cloud μόνο συντονισμό.' }, c.research === 'local-full' ? 'LOCAL FULL' : c.research) : null,
        c.cpus ? h('span', null, h('b', null, nz(c.cpus)), ' threads') : null,
        c.hw.gpu ? h('span', { title: c.hw.gpu.name }, 'GPU ', h('b', null, nz(c.hw.gpu.util) + '%'), ` · VRAM ${nz(Math.round(c.hw.gpu.vramUsedMB / 102.4) / 10)}/${nz(Math.round(c.hw.gpu.vramTotalMB / 102.4) / 10)} GB · ${nz(c.hw.gpu.tempC)}°C`) : h('span', { class: 'faint' }, 'GPU: δεν μετρήθηκε'),
        (c.hw.disks || []).map((d) => h('span', null, `${d.disk} ${nz(d.freeGB)}/${nz(d.totalGB)} GB ελεύθερα`)),
        h('span', null, 'Ollama ', h('b', null, c.hw.ollamaMs == null ? '—' : nz(c.hw.ollamaMs) + ' ms'))) : null,
      L ? engineBlock(L, (o && o.services) || {}) : null,
      h('h4', { class: 'needs-h' }, c.jobs.length ? `Τι εκτελεί τώρα (${c.jobs.length})` : 'Τι εκτελεί τώρα'),
      c.jobs.length ? h('div', { class: 'stack s' }, c.jobs.map(jobRow)) : h('p', { class: 'faint', style: { margin: '2px 0' } }, c.online ? 'Καμία εργασία αυτή τη στιγμή.' : '—'),
      // why the verdict: the seven checks — open only when one of them fails
      h('details', { class: 'lv-more', 'data-k': 'layers-' + c.id, open: bad.length > 0 && c.online }, h('summary', null, bad.length ? `Έλεγχος σε ${c.layers.length} σημεία · ${bad.length} θέλουν προσοχή` : `Έλεγχος σε ${c.layers.length} σημεία · όλα εντάξει`),
        h('ol', { class: 'lv-layers' }, c.layers.map((x) => h('li', { class: x.ok ? 'ok' : 'bad' }, h('span', { class: 'lv-dot' }), h('span', null, x.label), h('b', null, x.text))))),
      c.recent.length ? h('details', { class: 'lv-more', 'data-k': 'recent-' + c.id }, h('summary', null, `Πρόσφατες εργασίες (${c.recent.length})`),
        h('ul', { class: 'todo-list' }, c.recent.map((r) => h('li', { class: r.status === 'failed' ? 'crit' : '' }, h('b', null, (r.status === 'completed' ? '✓ ' : r.status === 'failed' ? '✗ ' : '· ') + r.kindLabel.split(' (')[0]), r.what ? ' · ' + r.what : '', h('div', { class: 'faint' }, [r.endedAt ? time(r.endedAt) : '', r.ms ? 'σε ' + dur(r.ms) : '', r.error ? r.error.slice(0, 140) : ''].filter(Boolean).join(' · ')))))) : null,
      h('details', { class: 'lv-more', 'data-k': 'runners-' + c.id }, h('summary', null, c.runners.length ? `Εργάτες (${c.runners.length}) · αφαίρεση` : 'Αφαίρεση υπολογιστή'),
        c.runners.length ? h('ul', { class: 'todo-list' }, c.runners.map((r) => h('li', null, h('b', null, `#${r.i}${r.lane ? (r.lane === 'ai.call' ? ' · λωρίδα AI' : ' · λωρίδα ενός προϊόντος') : ''}: `), r.busy ? r.job : r.paused ? 'σε αναμονή (προφίλ / μπαταρία)' : 'ελεύθερος', r.rssMB ? h('span', { class: 'faint' }, ` · ${r.rssMB} MB`) : null))) : null,
        h('div', { style: { marginTop: '6px' } }, App.btn('Αφαίρεση του υπολογιστή', { cls: 'sm ghost' }, async () => { if (await o.confirmBox(`Αφαίρεση του «${c.name}»;`, 'Ο υπολογιστής δεν θα μπορεί πια να συνδεθεί. Οι εργασίες του γυρίζουν στη σειρά. Για να ξαναμπεί θέλει νέο αρχείο εγκατάστασης.', 'Αφαίρεση', true)) POST('/api/workers/revoke', { id: c.id }).then(() => App.route()).catch(fail); }))));
  }

  /** The queue: one line of numbers, what has no runner, by kind (closed), what the cloud runs. */
  function queueBlock(d) {
    const q = d.queue;
    const box = h('div', { class: 'panel' }, h('h2', null, 'Ουρά εργασιών'));
    box.appendChild(h('div', { class: 'lv-q' },
      [['Στη σειρά', q.queued, ''], ['Εκτελούνται', q.withRunner, 'ok'], ['Προχωρούν', q.moving, 'ok'], ['Χωρίς εργάτη', q.orphan, q.orphan ? 'crit' : ''], ['Έληξε ο χρόνος', q.expired, q.expired ? 'warn' : ''], ['Απέτυχαν (24ω)', q.failed24, q.failed24 ? 'warn' : ''], ['Έγιναν (24ω)', q.done24, ''], ['Δόθηκαν', q.assigned, '']]
        .map(([l, v, c]) => h('div', { class: 'lv-q-i ' + c }, h('b', null, fmt.num(v || 0)), h('span', null, l)))));
    if (q.orphan) box.appendChild(h('div', { class: 'note crit' }, `${q.orphan === 1 ? 'Μία εργασία φαίνεται' : q.orphan + ' εργασίες φαίνονται'} σε εκτέλεση, αλλά κανένας εργάτης δεν την έχει: επιστρέφει μόνη της στη σειρά.`));
    if (d.byKind.length) box.appendChild(h('details', { class: 'lv-more', 'data-k': 'kinds' }, h('summary', null, 'Ανά είδος εργασίας'),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl lv-tbl' }, h('thead', null, h('tr', null, ['Εργασία', 'Τώρα', 'Σειρά', 'Ξανά', 'Απέτυχαν', 'Έγιναν'].map((x, i) => h('th', i ? { class: 'num' } : null, x)))),
        h('tbody', null, d.byKind.map((k) => h('tr', null, h('td', { title: k.label }, k.label.split(' (')[0].replace(' / συλλογή τιμών', '')), h('td', { class: 'num' }, fmt.num(k.running)), h('td', { class: 'num' }, fmt.num(k.queued)), h('td', { class: 'num' }, fmt.num(k.retry)), h('td', { class: 'num' + (k.failed ? ' crit' : '') }, fmt.num(k.failed)), h('td', { class: 'num' }, fmt.num(k.done)))))))));
    if (d.cloud && d.cloud.length) box.appendChild(h('div', null, h('h4', { class: 'needs-h' }, `Στο cloud (${d.cloud.length})`), h('div', { class: 'stack s' }, d.cloud.map(jobRow))));
    return box;
  }

  /** The services that «Κατάσταση συστήματος» does not already say: each search engine, each of our sites. */
  function serviceLines(d) {
    const S = (d && d.services) || {};
    return [].concat(
      (S.engines || []).map((e) => ({ id: 'engine-' + e.id, label: e.id === 'cache' ? e.name : 'Μηχανή ' + e.name, level: SVC_LEVEL[e.state] || 'unknown', state: e.state, text: e.text })),
      (S.sites || []).map((x) => ({ id: 'site-' + x.name, label: x.name, level: SVC_LEVEL[x.state] || 'unknown', state: x.state, text: x.text })));
  }

  /** Redraw a box without closing what the person opened (and without opening what they closed). */
  function keepOpen(box, draw) {
    const was = new Map([...box.querySelectorAll('details[data-k]')].map((d) => [d.getAttribute('data-k'), d.open]));
    draw();
    for (const d of box.querySelectorAll('details[data-k]')) { const k = d.getAttribute('data-k'); if (was.has(k)) d.open = was.get(k); }
  }

  // ---------- (30/11) «τι κάνει / τι βρίσκει το AI» ----------
  const VCAT = { right: 'σωστή', other_colour: 'άλλο χρώμα', other_version: 'άλλη έκδοση', accessory: 'αξεσουάρ', packaging: 'συσκευασία', generic: 'γενική', duplicate: 'διπλή', bad: 'κακή', maybe: 'αβέβαιη' };
  function aiBlock(a) {
    const box = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τι κάνει / τι βρίσκει το AI'));
    if (!a) { box.appendChild(h('p', { class: 'faint' }, 'Φόρτωση…')); return box; }
    const c = a.counts || {};
    box.appendChild(h('div', { class: 'kpis wk-kpis four' },
      h('div', { class: 'kpi' }, h('b', null, nz(c.judged)), h('span', null, 'σελίδες που έκρινε (24 ώρες)')),
      h('div', { class: 'kpi' }, h('b', null, nz(c.same)), h('span', null, `ίδιο προϊόν · ${nz(c.other)} άλλο · ${nz(c.unsure)} αβέβαιο`)),
      h('div', { class: 'kpi' }, h('b', null, nz(c.vision)), h('span', null, `φωτογραφίες που κοίταξε${c.visionFailed ? ` · ${nz(c.visionFailed)} δεν διαβάστηκαν` : ''}`)),
      h('div', { class: 'kpi' }, h('b', null, nz(a.hardOpen)), h('span', null, 'δύσκολες περιπτώσεις για σένα'))));
    // now
    const nowL = h('ul', { class: 'lv-steps' });
    for (const pc of a.now.computers) nowL.appendChild(h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '🤖'), h('span', { class: 'lv-st-t' }, h('b', null, pc.name + ': '), pc.busy ? `σκέφτεται (${pc.model || 'μοντέλο'})` : 'ελεύθερο', pc.waiting ? ` · ${pc.waiting} ερωτήσεις περιμένουν` : '', pc.gpu ? ` · GPU ${pc.gpu.util}% · VRAM ${Math.round(pc.gpu.vramUsedMB / 102.4) / 10} GB` : '', pc.away ? ` · ${fmt.pl(nz(pc.away), 'φορές')} σε αναμονή (δούλευες στο PC)` : '')));
    for (const x of a.now.judging) nowL.appendChild(h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '⚖'), h('span', { class: 'lv-st-t' }, 'Κρίνει αν ', h('b', null, x.title || shortUrl(x.url)), ' είναι το ', h('b', null, x.product || 'προϊόν'), h('span', { class: 'faint' }, ' · ' + time(x.at)))));
    for (const x of a.now.calls) nowL.appendChild(h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-i', 'aria-hidden': 'true' }, '💬'), h('span', { class: 'lv-st-t' }, h('b', null, x.label), x.msg ? ' · ' + x.msg : '', ' · ', x.status === 'queued' ? 'περιμένει' : 'τρέχει')));
    if (!nowL.childNodes.length) nowL.appendChild(h('li', { class: 'faint' }, 'Αυτή τη στιγμή κανένα AI δεν δουλεύει.'));
    box.appendChild(h('h4', { class: 'needs-h' }, 'Τώρα')); box.appendChild(nowL);
    // found
    const rec = h('ul', { class: 'lv-steps' });
    for (const x of a.recent.slice(0, 12)) rec.appendChild(h('li', { class: 'lv-st ai' }, h('span', { class: 'pill sm ' + (/^(same|yes)$/.test(x.verdict) ? 'ok' : /unsure|maybe/.test(x.verdict) ? 'warn' : '') }, x.verdictLabel || x.verdict), ' ',
      h('span', { class: 'lv-st-t' }, h('b', null, String(x.product).slice(0, 60)), ' ↔ ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(x.url); } }, x.host || shortUrl(x.url)), x.why ? h('span', { class: 'faint' }, ' · ' + x.why) : null, x.hard ? h('span', { class: 'pill sm warn' }, 'διαφώνησαν τα μοντέλα') : null, h('span', { class: 'faint' }, ` · ${x.model || ''} · ${time(new Date(x.at).getTime())}`))));
    for (const x of a.vision.slice(0, 6)) rec.appendChild(h('li', { class: 'lv-st ai' }, h('span', { class: 'pill sm ' + (x.error ? 'warn' : x.category === 'right' ? 'ok' : '') }, x.error ? 'δεν διαβάστηκε' : '👁 ' + (VCAT[x.category] || x.category || 'φωτογραφία')), ' ',
      h('span', { class: 'lv-st-t' }, h('b', null, String(x.product).slice(0, 60)), x.why ? h('span', { class: 'faint' }, ' · ' + x.why) : null, h('span', { class: 'faint' }, ` · ${x.model || ''}`))));
    if (!rec.childNodes.length) rec.appendChild(h('li', { class: 'faint' }, 'Δεν έχει καταγραφεί ακόμα εύρημα του AI.'));
    box.appendChild(h('details', { class: 'lv-more', 'data-k': 'ai-found', open: true }, h('summary', null, 'Τι βρήκε πρόσφατα'), rec));
    if (a.images) box.appendChild(h('p', { class: 'faint', style: { margin: '6px 0 0' } }, `Εικόνες για το AI: ${nz(a.images.prepared)} έτοιμες (${nz(a.images.converted)} μετατράπηκαν σε JPEG, ${nz(a.images.passed)} όπως ήταν, ${nz(a.images.cached)} από τη μνήμη) · ${nz(a.images.failed)} δεν διαβάστηκαν`));
    return box;
  }
  App.sysLive = { aiBlock, keepOpen, jobRow, stepsOf, nowFeed, computerCard, queueBlock, serviceLines, time, load: () => GET('/api/workers/live') };
})();
