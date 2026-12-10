/* «Τώρα, ζωντανά» (9/12 «θα ήθελα με ένα πολύ ωραίο UI να βλέπω τι κάνει όντως τώρα σε όλα τα πράγματα και τι
   ρεαλιστικά απομένει, να το βλέπω έξυπνα και να ξέρω τι κάνει»).
   Τέσσερις κάρτες — Έρευνα internet · Υπολογιστές · Έρευνα τιμών · AI — με την ίδια μορφή: κατάσταση (οι λέξεις της
   γραμμής πάνω), ένα μεγάλο «τι μένει» (στρογγυλό), πότε τελειώνει, οι πραγματικές κινήσεις ΤΩΡΑ (το προϊόν, η αναζήτηση,
   η σελίδα, το κατάστημα), και ο ρυθμός των τελευταίων 12 ωρών. Ίδιος πίνακας στο Κέντρο εργασιών και στο pop-up της
   γραμμής (App.nowBoard). Ρωτά /api/now κάθε 4″ μόνο όσο φαίνεται. */
'use strict';
(function () {
  const { h, clear, GET, fmt } = App;
  const CLS = { working: 'working', waiting: 'waiting', idle: 'idle', off: 'off', none: 'off', stopped: 'waiting', paused: 'paused' };
  const PCW = { working: 'Δουλεύει', idle: 'Ανοιχτός · χωρίς δουλειά', stopped: 'Σταματημένος', off: 'Κλειστός', paused: 'Σε παύση' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => fmt.num(Math.round(Number(n) || 0));
  const pct = (a, b) => (b ? Math.max(0, Math.min(100, Math.round((100 * a) / b))) : 0);

  // «πριν 3″» from the server's clock (the answer says its time): never wrong when the two clocks differ
  function ago(d, at) {
    if (!at) return '';
    const s = Math.max(0, Math.round((d.at - at + (Date.now() - d._got)) / 1000));
    return s < 60 ? `πριν ${s}″` : s < 3600 ? `πριν ${Math.round(s / 60)}′` : `πριν ${Math.round(s / 3600)} ώρ.`;
  }
  // «γύρω στις 01:30» (rounded to 10′) · «αύριο γύρω στις 09:30» · a date further away
  function clock(ms) {
    if (!ms) return '';
    const t = new Date(Math.round(ms / 6e5) * 6e5);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = Math.floor((t - today) / 864e5);
    const hm = t.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
    return day <= 0 ? `γύρω στις ${hm}` : day === 1 ? `αύριο γύρω στις ${hm}` : `γύρω στις ${t.toLocaleDateString('el-GR', { weekday: 'long' })} ${hm}`;
  }
  const agoSpan = (d, who, at) => h('span', { class: 'nb-ago', dataset: { who: who || '', at: String(at || ''), srv: String(d.at), got: String(d._got) } }, [who, ago(d, at)].filter(Boolean).join(' · '));
  const meter = (p, sev) => h('div', { class: 'nb-meter' + (sev ? ' ' + sev : ''), role: 'img', 'aria-label': p + '%' }, h('i', { style: { width: p + '%' } }));
  const pill = (st, word) => h('span', { class: 'nb-pill s-' + (CLS[st] || 'idle') }, h('i'), word || '');

  // the last 12 hours, products per hour: one hue, the hour that runs now in the accent (dataviz: thin bars, 2px gaps,
  // rounded data-ends on the baseline, a tooltip per bar, no legend for one series)
  function spark(hist, perHour) {
    const H = 44, n = hist.length;
    if (!n || !hist.some((x) => x > 0)) return null;
    const max = Math.max(...hist, 1), bw = 100 / n;
    const now = new Date();
    const label = (i) => { const a = new Date(now - (n - i) * 36e5), b = new Date(now - (n - 1 - i) * 36e5); const f = (x) => x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); return `${f(a)}–${i === n - 1 ? 'τώρα' : f(b)}`; };
    let bars = '';
    hist.forEach((v, i) => {
      const bh = v ? Math.max(3, Math.round((v / max) * (H - 4))) : 0;
      const x = (i * bw + 0.6).toFixed(2), w = (bw - 1.2).toFixed(2);
      bars += `<g><title>${esc(label(i))}: ${fmt.pl(esc(num(v)), 'προϊόντα')}</title><rect x="${x}" y="0" width="${w}" height="${H}" fill="transparent"/>` +
        (bh ? `<path class="${i === n - 1 ? 'cur' : ''}" d="M${x},${H} v-${Math.max(0, bh - 2)} q0,-2 2,-2 h${(bw - 1.2 - 4).toFixed(2)} q2,0 2,2 v${Math.max(0, bh - 2)} z"/>` : '') + '</g>';
    });
    const box = h('div', { class: 'nb-spark' });
    box.appendChild(h('div', { class: 'nb-spark-h' }, h('span', null, 'Ρυθμός, τελευταίες 12 ώρες'), perHour ? h('b', null, `~${num(perHour)}/ώρα`) : null));
    const svg = h('div', { class: 'nb-spark-svg', html: `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="none" role="img" aria-label="Προϊόντα ανά ώρα τις τελευταίες 12 ώρες, μέγιστο ${esc(num(max))}">${bars}</svg>` });
    box.appendChild(svg);
    box.appendChild(h('div', { class: 'nb-spark-x' }, h('span', null, 'πριν 12 ώρες'), h('span', null, 'τώρα')));
    return box;
  }
  // (10/12 «δεν ξέρω πόσα είναι πραγματικά») the next 14 days: how many products enter the work each day (today = the work
  // now + what enters later today, in the accent) — the same marks as the 12 hours (one hue, a tooltip per bar)
  function aheadChart(days) {
    const H = 40, n = days.length;
    if (!n || !days.some((x) => x.n > 0)) return null;
    const max = Math.max(...days.map((x) => x.n), 1), bw = 100 / n;
    const dname = (ms, i) => i === 0 ? 'σήμερα' : i === 1 ? 'αύριο' : new Date(ms).toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'numeric' });
    let bars = '';
    days.forEach((x, i) => {
      const bh = x.n ? Math.max(3, Math.round((x.n / max) * (H - 4))) : 0;
      const bx = (i * bw + 0.6).toFixed(2), w = (bw - 1.2).toFixed(2);
      bars += `<g><title>${esc(dname(x.at, i))}: ${x.n ? '~' + esc(num(x.n)) + (i === 0 ? ' (η δουλειά τώρα + όσα μπαίνουν αργότερα σήμερα)' : ' μπαίνουν στη δουλειά') : 'τίποτα'}</title><rect x="${bx}" y="0" width="${w}" height="${H}" fill="transparent"/>` +
        (bh ? `<path class="${i === 0 ? 'cur' : ''}" d="M${bx},${H} v-${Math.max(0, bh - 2)} q0,-2 2,-2 h${(bw - 1.2 - 4).toFixed(2)} q2,0 2,2 v${Math.max(0, bh - 2)} z"/>` : '') + '</g>';
    });
    const box = h('div', { class: 'nb-spark nb-ahead' });
    const nextBig = days.slice(1).reduce((a, x, i) => (x.n > (a ? a.n : 0) ? Object.assign({ i: i + 1 }, x) : a), null);
    box.appendChild(h('div', { class: 'nb-spark-h' }, h('span', null, 'Τι μπαίνει στη δουλειά τις επόμενες 14 μέρες'), nextBig && nextBig.n ? h('b', null, `μεγαλύτερο: ${dname(nextBig.at, nextBig.i)} ~${num(nextBig.n)}`) : null));
    box.appendChild(h('div', { class: 'nb-spark-svg', html: `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="none" role="img" aria-label="Προϊόντα που μπαίνουν στη δουλειά ανά μέρα, 14 μέρες, μέγιστο ${esc(num(max))}">${bars}</svg>` }));
    box.appendChild(h('div', { class: 'nb-spark-x' }, h('span', null, 'σήμερα'), h('span', null, dname(days[n - 1].at, n - 1))));
    return box;
  }
  // (10/12 «γιατί να είναι μέχρι το 12, γιατί τόσο αργές») what holds it back, from the computers' own measures
  const ENG_W = { ok: 'απαντά', partly: 'απαντά μερικές φορές', blocked: 'αρνείται (μπλοκάρει / ζητά cookies)', failing: 'δεν απαντά', paused: 'σε παύση τώρα', idle: '' };
  function speedBox(sp) {
    if (!sp) return null;
    const box = h('details', { class: 'nb-speed' });
    box.appendChild(h('summary', null, h('span', null, 'Γιατί δεν πάει πιο γρήγορα;'), sp.perProduct ? h('b', null, `~${num(sp.perProduct.sec)}″ ανά προϊόν`) : null));
    if (sp.perProduct) box.appendChild(h('div', { class: 'nb-meta' }, `Κάθε προϊόν, μέσος όρος 24 ωρών: ~${fmt.num(sp.perProduct.searches)} αναζητήσεις${sp.perProduct.requests ? ` (~${fmt.num(sp.perProduct.requests)} αιτήματα σε μηχανές)` : ''} · ~${num(sp.perProduct.pages)} σελίδες καταστημάτων · ~${num(sp.perProduct.sec)}″ (${fmt.pl(num(sp.perProduct.n), 'προϊόντα')} μετρημένα).`));
    if (sp.parts.length) box.appendChild(h('div', { class: 'nb-areas' }, ...sp.parts.map((x) => h('div', null,
      h('div', { class: 'nb-area-t' }, h('span', null, x.label[0].toUpperCase() + x.label.slice(1)), h('b', null, `${x.pct}% · ~${num(x.sec)}″`)), meter(x.pct)))));
    for (const t of sp.lines) box.appendChild(h('p', { class: 'nb-speed-p' }, t));
    if (sp.engines.length) box.appendChild(h('div', { class: 'nb-engs' }, ...sp.engines.map((x) => h('span', { class: 'nb-eng s-' + x.state, title: `${x.label}: ${ENG_W[x.state] || ''}${x.all ? ` · 24 ώρες: ${num(x.ok)} από ${num(x.all)} απαντήσεις` : ''}` },
      h('i', { 'aria-hidden': 'true' }, x.state === 'ok' ? '✓' : x.state === 'partly' ? '◐' : x.state === 'paused' ? '❚❚' : '✕'), x.label, x.share && (x.state === 'ok' || x.state === 'partly') ? h('em', null, x.share + '%') : null))));
    return box;
  }
  function nowList(rows, empty) {
    const box = h('div', { class: 'nb-now' }, h('div', { class: 'nb-now-h' }, h('span', { class: 'nb-live sm', 'aria-hidden': 'true' }), 'Τώρα'));
    if (!rows.length) { box.appendChild(h('div', { class: 'nb-empty' }, empty)); return box; }
    for (const r of rows) box.appendChild(r);
    return box;
  }
  const card = (cls, st, title, word, ...kids) => h('article', { class: 'nb-card ' + cls + ' s-' + (CLS[st] || 'idle') },
    h('header', null, h('h3', null, title), pill(st, word)), ...kids.filter(Boolean));
  const big = (value, unit, sub) => h('div', { class: 'nb-big' }, h('b', null, value), unit ? h('span', null, unit) : null, sub ? h('em', null, sub) : null);

  function webCard(d) {
    const w = d.web;
    const rows = w.now.map((r) => h('div', { class: 'nb-row' + (r.person ? ' me' : '') },
      h('div', { class: 'nb-row-t' }, h('b', { title: r.product }, r.product || 'προϊόν'), r.person ? h('span', { class: 'nb-tag' }, 'το ζήτησες') : null),
      h('div', { class: 'nb-row-s' }, h('span', null, r.step || 'ξεκινά…'), agoSpan(d, r.worker, r.at))));
    const ends = !w.left ? 'Τίποτα δεν περιμένει έρευνα τώρα.' : w.state === 'paused' ? 'Σταματημένο όσο είναι σε παύση.' : w.never ? 'δεν τελειώνει με αυτόν τον ρυθμό — δουλεύει συνεχώς' : w.ends ? `τελειώνει σε ${w.ends}${w.endsAt ? ' · ' + clock(w.endsAt) : ''}` : w.state === 'working' ? 'ο ρυθμός μετριέται ακόμα — σε λίγα λεπτά λέει πότε τελειώνει' : 'ξεκινά μόλις δουλέψει ο υπολογιστής';
    return card('nb-web', w.state, 'Έρευνα internet', w.word,
      h('div', { class: 'nb-hero' },
        big(w.left ? '~' + num(w.left) : '✓', w.left ? (w.left === 1 ? 'προϊόν μένει' : 'προϊόντα μένουν') : 'όλα έτοιμα', ends),
        h('div', { class: 'nb-side' }, h('div', null, h('b', null, num(w.today)), h('span', null, w.today === 1 ? 'έγινε σήμερα' : 'έγιναν σήμερα')), h('div', null, h('b', null, w.pct + '%'), h('span', { title: 'Προϊόντα που η έρευνα internet ολοκλήρωσε: δεν λείπει τίποτα από όσα ψάχνει' }, `με όλα τα στοιχεία · ${num(w.complete)} από ${num(w.total)}`)))),
      // (10/12) what the number is made of — so it never «finds more» as the hours pass — and what comes after it
      w.left ? h('div', null, meter(w.share), h('div', { class: 'nb-meta' }, [`${w.share}% της σημερινής δουλειάς έγινε`,
        w.early ? `${num(w.onTime)} ${w.onTime === 1 ? 'ήρθε η ώρα του' : 'ήρθε η ώρα τους'} + ${num(w.early)} ${w.early === 1 ? 'ξαναέλεγχος' : 'ξαναέλεγχοι'} νωρίτερα, όσο ο υπολογιστής είναι ελεύθερος` : '',
        w.comes ? `+ ~${num(w.comes)} που έρχεται η σειρά τους στο μεταξύ` : ''].filter(Boolean).join(' · '))) : null,
      w.next && w.state !== 'paused' && !w.never ? h('div', { class: 'nb-meta nb-next' }, `Μετά: ${clock(w.next.at)} ${w.next.n === 1 ? 'ξεκινά ~1 ακόμα ξαναέλεγχος' : `ξεκινούν ~${num(w.next.n)} ακόμα ξαναέλεγχοι`} — μπαίνουν μόνοι τους.`) : null,
      w.left && w.keepsUp === false && w.state !== 'paused' ? h('div', { class: 'nb-note warn' }, w.never ? `Έρχονται ~${num(w.arrivePerHour)}/ώρα για ξαναέλεγχο και ψάχνει ~${num(w.perHour)}/ώρα: δεν προλαβαίνει. Ένας ακόμα υπολογιστής ή «Ενίσχυση» στην κάρτα του υπολογιστή βοηθούν.` : `Παίρνει πάνω από μία μέρα: έρχονται και ~${num(w.arrivePerHour)}/ώρα για ξαναέλεγχο όσο ψάχνει (~${num(w.perHour)}/ώρα).`) : null,
      nowList(rows, w.state === 'paused' ? 'Σε παύση — κανένα προϊόν δεν ψάχνεται.' : w.groups ? 'Ξεκινά η επόμενη ομάδα…' : 'Κανένα προϊόν δεν ψάχνεται αυτή τη στιγμή.'),
      spark(w.hist || [], w.perHour),
      aheadChart(w.days || []),
      w.total ? h('div', { class: 'nb-meta nb-cat' }, `Όλος ο κατάλογος (${num(w.total)}): ${num(w.complete)} με όλα όσα ψάχνει · ${num(w.needing)} λείπει κάτι — ξαναψάχνονται σε κύκλους, όσο υπάρχει πιθανότητα να βρεθεί κάτι νέο` + (w.beyond ? ` (${num(w.beyond)} μετά τις 14 μέρες)` : '') + '.') : null,
      speedBox(w.speed));
  }
  function pcCard(d) {
    const rows = d.pcs.map((p) => {
      const sev = p.cpu == null ? '' : p.cpu >= 90 ? 'crit' : p.cpu >= 70 ? 'warn' : '';
      return h('div', { class: 'nb-pc s-' + (CLS[p.state] || 'idle') },
        h('div', { class: 'nb-pc-t' }, h('b', null, p.name), pill(p.state, PCW[p.state] || '')),
        p.cpu != null ? h('div', { class: 'nb-pc-cpu' }, h('span', null, 'Επεξεργαστής'), meter(p.cpu, sev), h('b', null, p.cpu + '%')) : null,
        h('div', { class: 'nb-row-s' }, h('span', null, [p.slots ? `${p.busy}/${p.slots} εργάτες δουλεύουν` : '', p.doing, p.ai ? (p.ai.busy ? `AI απαντά (${p.ai.model || 'μοντέλο'})` : '') : ''].filter(Boolean).join(' · ') || (p.state === 'off' ? 'δεν είναι συνδεδεμένος τώρα' : 'περιμένει δουλειά')), p.perHour ? h('span', { class: 'nb-ago' }, `~${fmt.pl(num(p.perHour), 'προϊόντα')}/ώρα`) : null));
    });
    const on = d.pcs.filter((p) => p.state !== 'off').length;
    return card('nb-pcs', d.paused ? 'paused' : d.pc.state === 'none' ? 'off' : d.pc.state, 'Υπολογιστές', d.paused ? 'Σε παύση' : on ? `${on} ανοιχτ${on === 1 ? 'ός' : 'οί'}` : 'Κανένας',
      d.pcs.length ? h('div', { class: 'nb-pcs-list' }, ...rows) : h('div', { class: 'nb-empty' }, d.pc.text || 'Κανένας υπολογιστής συνδεδεμένος.'));
  }
  function marketCard(d) {
    const m = d.market;
    const rows = m.now.map((r) => h('div', { class: 'nb-row' },
      h('div', { class: 'nb-row-t' }, h('b', null, r.shop), r.total ? h('span', { class: 'nb-tag mute' }, `${num(r.done)}/${num(r.total)}`) : null),
      r.total ? meter(pct(r.done, r.total)) : null,
      h('div', { class: 'nb-row-s' }, h('span', null, r.step || 'διαβάζει τον κατάλογο'), agoSpan(d, r.worker, r.at))));
    return card('nb-market', m.state, 'Έρευνα τιμών', m.word,
      // (no shop in the list yet: said so — never «0 από 0»)
      !m.of ? h('div', { class: 'nb-empty' }, m.text || 'Καμία λίστα καταστημάτων ακόμα (Τιμές αγοράς).')
        : big(m.left ? num(m.left) : '✓', m.left ? (m.left === 1 ? 'κατάστημα μένει σήμερα' : 'καταστήματα μένουν σήμερα') : 'η σημερινή έγινε', `${num(m.done)} από ${fmt.pl(num(m.of), 'καταστήματα')} σήμερα`),
      m.of ? meter(m.share) : null,
      m.pagesLeft || m.resting.length ? h('div', { class: 'nb-meta' }, [m.pagesLeft ? `κατάλογοι ανταγωνιστών: ${num(m.whole)}/${num(m.catalogs)} ολόκληροι, μένουν ~${num(m.pagesLeft)} σελίδες` : '', m.resting.length ? `σε αναμονή (μπλοκάρουν): ${m.resting.join(', ')}` : ''].filter(Boolean).join(' · ')) : null,
      nowList(rows, m.state === 'paused' ? 'Σε παύση.' : 'Κανένα κατάστημα δεν διαβάζεται αυτή τη στιγμή.'));
  }
  function aiCard(d) {
    const a = d.ai;
    const cur = a.now ? h('div', { class: 'nb-row' },
      h('div', { class: 'nb-row-t' }, h('b', null, a.now.label), a.now.total ? h('span', { class: 'nb-tag mute' }, `${num(a.now.done)}/${num(a.now.total)}`) : null),
      a.now.total ? meter(pct(a.now.done, a.now.total)) : null,
      a.now.item ? h('div', { class: 'nb-row-s' }, h('span', { title: a.now.item }, '«' + a.now.item + '»')) : null) : null;
    const rows = [cur, a.questions ? h('div', { class: 'nb-row' }, h('div', { class: 'nb-row-s' }, h('span', null, `Απαντά σε ${a.questions === 1 ? 'μία ερώτηση' : num(a.questions) + ' ερωτήσεις'} της έρευνας internet`))) : null].filter(Boolean);
    return card('nb-ai', a.state, 'AI', a.word,
      !a.on ? h('div', { class: 'nb-empty' }, 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).') : big(a.left ? '~' + num(a.left) : '✓', a.left ? 'περιμένουν έλεγχο' : 'όλα ελεγμένα', a.left && a.ends ? `με τη βάρδια AI ${a.ends}` : ''),
      a.on && a.areas.length ? h('div', { class: 'nb-areas' }, ...a.areas.map((x) => h('div', null,
        h('div', { class: 'nb-area-t' }, h('span', null, x.label), h('b', null, x.total ? (x.left ? `μένουν ${num(x.left)}` : '✓') : '—')),
        meter(x.total ? x.pct : 100)))) : null,
      a.on ? nowList(rows, a.state === 'paused' ? 'Σε παύση.' : 'Το AI δεν απαντά σε τίποτα αυτή τη στιγμή.') : null);
  }

  /**
   * Puts the board in `box` and keeps it fresh (every 4″ while it is on the screen and the tab is seen).
   * → { stop } · opts: { compact } (the pop-up: the same cards, smaller)
   */
  App.nowBoard = function (box, opts) {
    const o = opts || {};
    let timer = null, stopped = false, last = null, lastKey = '';
    const root = h('section', { class: 'nb' + (o.compact ? ' compact' : ''), 'aria-label': 'Τώρα, ζωντανά' });
    box.appendChild(root);
    const draw = () => {
      const d = last;
      if (!d) return;
      clear(root);
      root.classList.toggle('is-paused', !!d.paused);
      root.appendChild(h('div', { class: 'nb-head' },
        h('span', { class: 'nb-live', 'aria-hidden': 'true' }), h('h2', null, 'Τώρα, ζωντανά'), h('span', { class: 'nb-headline' }, d.head),
        h('span', { class: 'nb-upd' }, 'ενημερώνεται μόνο του')));
      root.appendChild(h('div', { class: 'nb-grid' }, webCard(d), pcCard(d), marketCard(d), aiCard(d)));
    };
    const tick = async () => {
      clearTimeout(timer);
      if (stopped || !root.isConnected && last) return;
      if (!document.hidden) {
        // (10/12 «όταν διαβάζεις κάτι να χάνεσαι») the same answer: nothing drawn again; a new one: drawn with the reader's
        //  place kept (the cards above the line being read may grow or shrink)
        try { const d = await GET('/api/now'); const k = JSON.stringify(d); d._got = Date.now(); const same = k === lastKey; lastKey = k; last = d; if (!same) { if (root.isConnected && App.keepPlace) await App.keepPlace(draw); else draw(); } } catch (e) { if (!last) { clear(root); root.appendChild(h('div', { class: 'note crit' }, e.message)); } }
      }
      if (!stopped && (root.isConnected || !last)) timer = setTimeout(tick, 4000);
    };
    tick();
    // «πριν 3″» keeps counting between two answers (only those words change: what the mouse is on stays as it is)
    const clockT = setInterval(() => {
      if (!root.isConnected && last) { clearInterval(clockT); return; }
      root.querySelectorAll('.nb-ago[data-at]').forEach((el) => { const at = Number(el.dataset.at); if (!at) return; el.textContent = [el.dataset.who, ago({ at: Number(el.dataset.srv), _got: Number(el.dataset.got) }, at)].filter(Boolean).join(' · '); });
    }, 1000);
    return { stop() { stopped = true; clearTimeout(timer); clearInterval(clockT); } };
  };
})();
