/* Τιμές αγοράς — every product compared with the whole catalog of every competitor, every day */
'use strict';
(function () {
  const { h, clear, btn, icon, fmt, GET, POST, toast, fail, modal, dlgHead, thumb, pageHead, siteName, fileReady, watchJob, confirmBox, debounce } = App;
  const ACT = {
    lower: ['Μείωσε', 'Πιο ακριβό από την αγορά: τουλάχιστον 2 καταστήματα με απόθεμα το πουλάνε φθηνότερα.'],
    raise: ['Μπορείς να ανεβάσεις', 'Πολύ φθηνότερο από την αγορά: χάνεις κέρδος.'],
    watch: ['Μόνο ενημέρωση', 'Κάτι φαίνεται φθηνότερο/ακριβότερο, αλλά από ένα μόνο κατάστημα ή με ύποπτη τιμή: δεν αλλάζεις.'],
    hold: ['Σωστή τιμή', 'Μέσα στην αγορά.'],
    nodata: ['Χωρίς στοιχεία', 'Δεν βρέθηκε το ίδιο προϊόν διαθέσιμο αλλού.'],
  };
  const FLAG = { variant: ['άλλο χρώμα: μετράει στην τιμή', 'ok'], doubt: ['θέλει το «ναι» σου (κατάστημα με λάθη)', 'warn'], used: ['μετράει', 'ok'], suspect: ['ύποπτη τιμή', 'crit'], out: ['εξαντλημένο', ''], unknown: ['άγνωστη διαθεσιμότητα', ''], stale: ['παλιά τιμή', ''], high: ['πολύ ακριβό', ''], foreign: ['εξωτερικό', ''], similar: ['παρόμοιο;', 'warn'], family: ['άλλη παραλλαγή', 'warn'], newshop: ['νέο κατάστημα', 'warn'], ignored: ['το απέρριψες', ''], official: ['επίσημο site μάρκας', ''], own: ['δικό μας site', ''], dup: ['ίδιο κατάστημα, ήδη μετρήθηκε', ''] };
  const flagOf = (c) => c.flag || (c.ignored ? 'ignored' : c.match === 'exact' ? (c.used === false ? 'out' : 'used') : c.match === 'family' ? 'family' : 'similar');
  const pct = (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%';
  /**
   * How sure it is the SAME product, in %: a person's yes 99, the same EAN 98, the same code 96, brand + model + the rest
   * of the words 86–93 (by how close the titles are), «similar» below 70 (not counted in the price).
   */
  const confOf = (c) => {
    if (c.confirmed) return 99;
    if (c.manual) return 95;
    const ev = (c.ev || []).join(' ');
    if (c.match === 'exact') {
      if (/EAN/.test(ev) || c.how === 'ean') return 98;
      if (/ίδιος κωδικός/.test(ev) || c.how === 'sku') return /μοντέλου/.test(ev) ? 92 : 96;
      return Math.round(86 + 7 * Math.max(0, Math.min(1, Number(c.score) || 0.8)));
    }
    return Math.round(Math.max(20, Math.min(69, (Number(c.score) || 0.5) * 70)));
  };
  const confPill = (c) => { const v = confOf(c); return h('span', { class: 'pill conf ' + (v >= 90 ? 'ok' : v >= 70 ? 'warn' : ''), title: 'Πόσο σίγουρο είναι ότι πρόκειται για το ίδιο ακριβώς προϊόν' + (c.web ? ' (βρέθηκε στο internet)' : '') }, v + '%'); };
  App.offerConfidence = confOf;
  // where the search on the internet stands for a product without a price
  const WEBSTATE = { coverage_limited: 'περιορισμένη κάλυψη (ξαναδοκιμάζει)', partial: 'ολοκληρώθηκε με ελλείψεις', complete: 'ολοκληρώθηκε', pages_failed: 'δεν διαβάστηκαν οι σελίδες', search_failed: 'απέτυχαν οι μηχανές', blocked: 'μπλοκαρίστηκε προσωρινά', cancelled: 'διακόπηκε', error: 'σφάλμα', due: 'χρειάζεται επανάληψη', stale: 'παλιά έρευνα' };
  const webPill = (w) => {
    w = w || { state: 'never' };
    if (w.state === 'queued') return h('div', { class: 'pill warn', title: 'Περιμένει σειρά στους υπολογιστές που βοηθούν' }, 'σε σειρά για internet');
    if (w.state === 'found') return h('div', { class: 'pill ok' }, `internet: ${w.prices} τιμές`);
    // found, but without a price (or not in euro): the product IS found
    if (w.state === 'noprice') return h('div', { class: 'pill', title: `Ελέγχθηκε ${fmt.ago(w.at)}: το ίδιο προϊόν σε ${w.hits} σελίδες, χωρίς τιμή σε ευρώ` }, `internet: βρέθηκε σε ${w.hits}, χωρίς τιμή`);
    if (w.state === 'notfound') return h('div', { class: 'pill', title: `Ελέγχθηκε ${fmt.ago(w.at)}: κανένα κατάστημα με το ίδιο ακριβώς προϊόν${w.family ? ` (άλλη παραλλαγή του μοντέλου σε ${w.family})` : ''}` }, 'internet: δεν βρέθηκε · ' + fmt.ago(w.at));
    if (WEBSTATE[w.state]) return h('div', { class: 'pill ' + (/failed|blocked|error/.test(w.state) ? 'crit' : 'warn'), title: `Τελευταία προσπάθεια ${fmt.ago(w.at)}` }, 'internet: ' + WEBSTATE[w.state]);
    return h('div', { class: 'pill', title: 'Δεν έχει αναζητηθεί ακόμα στο internet' }, 'internet: όχι ακόμα');
  };
  const actPill = (a) => h('span', { class: 'act ' + a, title: (ACT[a] || ACT.nodata)[1] }, (ACT[a] || ACT.nodata)[0]);

  /** Price ladder: every shop as a dot on one line, our price as the marker. Hollow red = suspect, grey = out of stock. */
  function ladder(m, ours, opts) {
    opts = opts || {};
    // (10/12) every offer that counts — our colour AND another colour of the same model that counts (D-2e) — and the
    // same product that does not (hollow); never an official site, our own, a page counted already, a similar one
    const offers = (m.competitors || []).filter((c) => !c.ignored && c.price > 0 && (c.used || (c.match === 'exact' && !['official', 'own', 'dup', 'newshop', 'doubt'].includes(flagOf(c)))));
    if (!offers.length) return h('span', { class: 'faint' }, '—');
    const vals = offers.map((c) => c.price).concat(ours ? [ours] : []);
    const lo = Math.min(...vals) * 0.96, hi = Math.max(...vals) * 1.04;
    const pos = (v) => ((v - lo) / (hi - lo || 1)) * 100;
    const box = h('div', { class: 'ladder' + (opts.big ? ' big' : ''), role: 'img', 'aria-label': `Η τιμή μας ${fmt.money(ours)} ανάμεσα σε ${fmt.pl(offers.length, 'καταστήματα')}` });
    box.appendChild(h('div', { class: 'rail' }));
    const st = m.stats || {};
    if (st.count) box.appendChild(h('div', { class: 'band', style: { left: pos(st.min) + '%', width: Math.max(0.5, pos(st.max) - pos(st.min)) + '%' }, title: `Αγορά (όσα μετράνε): ${fmt.money(st.min)} – ${fmt.money(st.max)} · μέση ${fmt.money(st.median)}` }));
    if (st.count) box.appendChild(h('div', { class: 'mid', style: { left: pos(st.median) + '%' }, title: 'Μέση τιμή αγοράς ' + fmt.money(st.median) }));
    for (const c of offers.slice().sort((a, b) => a.price - b.price)) {
      const f = flagOf(c);
      box.appendChild(h('div', { class: 'dot ' + f, style: { left: pos(c.price) + '%' }, title: `${c.shop}: ${fmt.money(c.price)} · ${FLAG[f][0]}${c.note ? ' — ' + c.note : ''}` }));
    }
    if (ours) box.appendChild(h('div', { class: 'us', style: { left: pos(ours) + '%' }, title: 'Η τιμή μας ' + fmt.money(ours) }, h('span', null, opts.big ? 'Εμείς ' + fmt.money(ours) : 'εμείς')));
    return box;
  }
  App.priceLadder = ladder;

  // the suggested shops, many at once: tick them and add them to the competitors in one go (their way of reading is
  // found in the background: WooCommerce / Shopify / site map)
  function bulkBar(shops) {
    const count = h('span', { class: 'faint' }, '');
    const picked = () => [...document.querySelectorAll('.shop-pick:checked')].map((b) => b.dataset.host);
    const upd = () => { const n = picked().length; count.textContent = n ? `${n} επιλεγμένα` : ''; add.disabled = !n; };
    const all = h('label', { class: 'row tight' }, h('input', { type: 'checkbox', 'aria-label': 'Επιλογή όλων', onchange: (e) => { document.querySelectorAll('.shop-pick').forEach((b) => { b.checked = e.target.checked; }); upd(); } }), ' Όλα');
    const add = btn('Στους ανταγωνιστές τα επιλεγμένα', { cls: 'sm primary', icon: 'new' }, () => POST('/api/competitors/bulk', { hosts: picked() }).then((r) => {
      toast(`Προστέθηκαν ${r.added}` + (r.skipped.length ? ` · δεν μπήκαν ${r.skipped.length} (${r.skipped[0].why})` : '') + (r.added ? ' · γίνεται έλεγχος ανάγνωσης' : ''));
      if (r.job) watchJob(r.job, { done: () => App.redrawSoon('market') }); else App.route();
    }).catch(fail));
    add.disabled = true;
    setTimeout(() => document.querySelectorAll('.shop-pick').forEach((b) => b.addEventListener('change', upd)), 0);
    return h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '10px', margin: '6px 0 10px' } }, all, add, count);
  }

  function decide(ctx, url, answer) {
    return POST('/api/market/decide', { site: ctx.site, id: ctx.id, url, answer }).then(() => { toast(answer === 'yes' ? 'Μετράει πλέον στην τιμή (το θυμάμαι και για τις επόμενες έρευνες).' : answer === 'no' ? 'Δεν μετράει (το θυμάμαι).' : 'Επαναφορά.'); if (ctx.refresh) ctx.refresh(); }).catch(fail);
  }

  // (10/12) how much the market price can be trusted: independent shops that count (each once)
  const CONF = { high: ['υψηλή', 'ok', '3 ή περισσότερα ανεξάρτητα καταστήματα: σίγουρη εικόνα της αγοράς'], medium: ['μέτρια', 'warn', '2 ανεξάρτητα καταστήματα: αρκεί για αλλαγή τιμής, όχι για μεγάλη πτώση'], low: ['ένδειξη', '', 'Ένα κατάστημα: μόνο ένδειξη, ποτέ αλλαγή τιμής'] };
  const basisText = (st) => `${fmt.pl(st.shops || st.count, 'καταστήματα')} · ${(CONF[st.confidence || 'low'] || CONF.low)[0]}`;
  const FLAG_ORDER = { similar: 0, doubt: 1, newshop: 2, family: 3, suspect: 4, high: 5, unknown: 6, out: 7, stale: 8, dup: 9, official: 10, foreign: 11, own: 12, ignored: 13 };
  // one shop under two addresses is one (the same rule as the server's shopKey: the name without its ending)
  const shopName = (c) => { let x = ''; try { x = new URL(c.url).hostname.replace(/^www\./, ''); } catch (_) { x = c.shop || ''; } return x.split('.')[0].replace(/[^a-z0-9α-ω]/gi, '').toLowerCase() || String(c.shop || ''); };
  const nShopsOf = (list) => new Set(list.map(shopName)).size;

  function usRow(m, ours, ctx) {
    return h('tr', { class: 'me' }, h('td', null, h('b', null, 'ΕΜΕΙΣ · ' + siteName(ctx && ctx.site ? ctx.site : 'sf'))),
      h('td', { class: 'num' }, h('b', null, fmt.money(ours))), h('td', null, ''), h('td', null, m.cost ? h('span', { class: 'faint' }, 'κόστος ' + fmt.money(m.cost) + ' + ΦΠΑ') : ''),
      h('td', null, m.floor ? h('span', { class: 'faint', title: 'Κόστος + ελάχιστο περιθώριο + ΦΠΑ' }, 'όριο ' + fmt.money(m.floor)) : ''), h('td', null, m.rrp ? h('span', { class: 'faint' }, 'λιανική αντιπρ. ' + fmt.money(m.rrp)) : ''));
  }
  function shopRow(c, ours, ctx) {
    const f = flagOf(c);
    const vs = ours ? (c.price - ours) / ours : 0;
    const until = () => new Date(c.expires || (new Date(c.at || 0).getTime() + 14 * 864e5)).toLocaleDateString('el-GR');
    return h('tr', { class: c.used ? '' : 'unused' },
      h('td', null, h('div', { class: 'row tight', style: { flexWrap: 'nowrap', minWidth: 0 } }, c.img ? thumb(c.img, 'sm') : null,
        h('div', { style: { minWidth: 0 } }, h('b', null, c.shop), c.web ? h('span', { class: 'pill', style: { marginLeft: '6px' }, title: 'Βρέθηκε από την έρευνα στο internet (όχι από τον κατάλογό τους)' }, 'internet') : null,
          c.manual ? h('span', { class: 'pill' + (c.flag === 'stale' ? ' warn' : ''), style: { marginLeft: '6px' }, title: c.expires === null ? 'Χωρίς λήξη' : 'Μετράει έως ' + until() }, c.flag === 'stale' ? 'χειροκίνητα · έληξε' : c.expires === null ? 'χειροκίνητα · χωρίς λήξη' : 'χειροκίνητα · ως ' + until()) : null,
          h('div', { class: 'faint ell', title: c.name }, c.name), c.why && (f === 'similar' || f === 'family') ? h('div', { class: 'hint', style: { margin: 0 } }, c.why) : null,
          // (their product in several colours: which of them was counted — ours, by EAN or by colour)
          c.variant ? h('div', { class: 'hint', style: { margin: 0 }, title: 'Η τιμή και η διαθεσιμότητα είναι αυτής της παραλλαγής τους' }, 'Παραλλαγή: ' + c.variant + (c.variantBy === 'ean' ? ' (ίδιο EAN)' : ' (ίδιο χρώμα)')) : null,
          // (the history of this offer: only changes are kept — lowest / highest of 30 days, a «discount» never asked before)
          c.hist && c.hist.points > 1 ? h('div', { class: 'hint', style: { margin: 0 }, title: 'Από τις αλλαγές που είδε το πρόγραμμα' }, `30 ημ.: ${fmt.money(c.hist.min30)} – ${fmt.money(c.hist.max30)}` + (c.hist.low30 ? ' · χαμηλότερη 30 ημερών' : '')) : null,
          c.hist && c.hist.artificial ? h('div', { class: 'hint warn', style: { margin: 0 } }, 'Πιθανή τεχνητή έκπτωση: η «αρχική» τιμή δεν ζητήθηκε τις τελευταίες 30 μέρες') : null,
          // why the program says it is the same product (code, EAN, brand, model words, photo)
          c.confirmed ? h('div', { class: 'ev' }, 'ίδιο: το επιβεβαίωσες εσύ') : (c.ev && c.ev.length && f !== 'similar' ? h('div', { class: 'ev', title: 'Με τι αναγνωρίστηκε ως το ίδιο προϊόν' }, c.ev.join(' · ')) : null)))),
      h('td', { class: 'num' }, h('b', null, fmt.money(c.price)), c.prevPrice ? h('div', { class: 'hint', style: { margin: 0 } }, 'πριν ' + fmt.money(c.prevPrice)) : null),
      h('td', { class: 'num' }, ours ? h('span', { class: 'price-diff ' + (vs < -0.005 ? 'down' : vs > 0.005 ? 'up' : '') }, pct(vs)) : ''),
      h('td', null, c.inStock === false ? h('span', { class: 'faint' }, 'εξαντλημένο') : c.inStock === true || c.manual ? 'διαθέσιμο' : h('span', { class: 'faint' }, 'άγνωστο')),
      // (14/12) ONE clear label: «Μετράει στην τιμή» / «Μόνο για στοιχεία (όχι τιμή)» + the reason in a few words
      h('td', null, c.role ? h('span', { class: 'pill ' + (c.role.counts ? 'ok' : ''), title: c.note || '' }, c.role.label, c.role.why ? h('span', { class: 'faint' }, ' · ' + c.role.why) : null)
        : f === 'used' ? null : c.note ? h('div', { class: 'why-txt ' + (FLAG[f] || FLAG.ignored)[1] }, c.note) : h('span', { class: 'pill ' + (FLAG[f] || FLAG.ignored)[1] }, (FLAG[f] || FLAG.ignored)[0]),
        ['used', 'variant', 'similar', 'doubt', 'family', 'newshop'].includes(f) ? confPill(c) : null),
      h('td', null, h('div', { class: 'row tight mk-acts' }, c.url ? h('button', { class: 'x', title: 'Άνοιγμα της σελίδας τους', 'aria-label': 'Άνοιγμα της σελίδας του ' + c.shop, onclick: () => App.openUrl(c.url) }, icon('ext')) : null,
        // (2/12) «Γιατί το αναγνώρισα»: μάρκα, μοντέλο, κωδικός, EAN, είδος, χρώμα, μέγεθος, ποσότητα — ένα-ένα
        ctx && ctx.id && c.url && !c.manual && App.explainMatch ? h('button', { class: 'btn sm ghost', title: 'Γιατί το αναγνώρισα (ή όχι): κάθε στοιχείο χωριστά', onclick: () => App.explainMatch(ctx.site + ':' + ctx.id, c.url) }, 'Γιατί;') : null,
        // (10/12) «Ίδιο» only where the question is open: a similar one, or a shop with mistakes — never on an official
        // site, our own, the same shop twice or an offer that already counts
        ctx && !c.manual && !c.ignored && (f === 'similar' || f === 'doubt' || f === 'family') ? h('button', { class: 'btn sm', title: 'Είναι το ίδιο προϊόν: να μετράει στην τιμή', onclick: () => decide(ctx, c.url, 'yes') }, icon('check'), 'Ίδιο') : null,
        ctx && f === 'newshop' ? h('button', { class: 'btn sm', title: 'Είναι πραγματικό κατάστημα: οι τιμές του να μετράνε (για όλα τα προϊόντα)', onclick: () => App.POST('/api/codes/shop', { host: c.shop, answer: 'approve' }).then(() => ctx.refresh && ctx.refresh()).catch(App.fail) }, icon('check'), 'Έγκριση καταστήματος') : null,
        ctx && !c.ignored && !['official', 'own'].includes(f) ? h('button', { class: 'btn sm ghost', title: 'Δεν είναι το ίδιο προϊόν / να μη μετράει', onclick: () => decide(ctx, c.url, 'no') }, icon('x'), 'Όχι') : null,
        ctx && (c.ignored || c.confirmed) ? h('button', { class: 'btn sm ghost', title: 'Να το κρίνει ξανά το πρόγραμμα', onclick: () => decide(ctx, c.url, '') }, 'Επαναφορά') : null)));
  }

  /** Market box for one product (also used in the product drawer): decision, numbers, ladder, and every shop next to us. */
  App.marketSummary = function (m, ours, ctx) {
    const st = m.stats || { count: 0 };
    const action = m.action || m.verdict || 'nodata';
    const box = h('div', { class: 'stack s' });
    if (m.master) box.appendChild(h('div', { class: 'note' }, 'Το προϊόν υπάρχει και στο ' + siteName('sf') + ': ισχύει η έρευνα και η τιμή του ' + siteName('sf') + '.'));
    const conf = st.count ? CONF[st.confidence || 'low'] : null;
    box.appendChild(h('div', { class: 'decision ' + action },
      h('div', { class: 'row tight' }, actPill(action), m.suggested ? h('b', { class: 'newprice' }, 'Νέα τιμή ' + fmt.money(m.suggested), h('span', { class: 'price-diff ' + (m.suggested < ours ? 'down' : 'up') }, ' (' + (m.suggested > ours ? '+' : '') + fmt.money(m.suggested - ours) + ')')) : null,
        conf ? h('span', { class: 'pill basis ' + conf[1], title: conf[2] }, basisText(st)) : null,
        m.careful ? h('span', { class: 'pill crit', title: 'Μεγάλη πτώση με λίγα καταστήματα' }, 'έλεγξε πριν αλλάξεις') : null),
      h('p', null, m.reason || (ACT[action] || ACT.nodata)[1]),
      // (10/12) how the new price came out: the reference, the strategy, the ending, the cost floor — in one line
      m.suggested && m.how ? h('div', { class: 'mk-how' }, h('span', null, 'Πώς βγήκε'), m.how) : null,
      m.at ? h('div', { class: 'hint' }, 'Έρευνα ' + fmt.dateTime(m.at)) : null));
    if (st.count || (m.competitors || []).length) {
      box.appendChild(h('div', { class: 'mk-nums' },
        h('div', { class: 'us' }, h('span', null, 'Η τιμή μας'), h('b', null, fmt.money(ours))),
        h('div', null, h('span', null, 'Φθηνότερο'), h('b', null, st.count ? fmt.money(st.min) : '—'), st.minShop ? h('small', null, st.minShop) : null),
        h('div', null, h('span', null, 'Μέση αγοράς'), h('b', null, st.count ? fmt.money(st.median) : '—'), m.vsMedian != null ? h('small', { class: m.vsMedian > 0.05 ? 'up' : m.vsMedian < -0.05 ? 'down' : '' }, 'εμείς ' + pct(m.vsMedian)) : null),
        h('div', null, h('span', null, 'Ακριβότερο'), h('b', null, st.count ? fmt.money(st.max) : '—'), st.maxShop ? h('small', null, st.maxShop) : null),
        h('div', null, h('span', null, 'Θέση μας'), h('b', null, m.rank ? m.rank + 'ος' : '—'), m.of ? h('small', null, 'από ' + m.of + ' (1 = φθηνότερος)') : null)));
      box.appendChild(ladder(m, ours, { big: true }));
      box.appendChild(h('div', { class: 'legend' }, h('span', null, h('i', { class: 'dot used' }), 'μετράει'), h('span', null, h('i', { class: 'dot variant' }), 'άλλο χρώμα, μετράει'), h('span', null, h('i', { class: 'dot suspect' }), 'ύποπτη τιμή'), h('span', null, h('i', { class: 'dot out' }), 'δεν μετράει'), h('span', null, h('i', { class: 'usk' }), 'εμείς')));
    }
    // (10/12) two lists: what the decision stands on (with us among them, cheapest first) and, apart, what is shown but
    // does not count — each with its reason. Before, one long list mixed them and only a faint grey told them apart.
    const rows = (m.competitors || []).filter((c) => !c.ignored || ctx).slice();
    if (rows.length) {
      const counted = rows.filter((c) => c.used);
      const other = rows.filter((c) => !c.used).sort((a, b) => (FLAG_ORDER[flagOf(a)] ?? 9) - (FLAG_ORDER[flagOf(b)] ?? 9) || a.price - b.price);
      const head = (col) => h('thead', null, h('tr', null, h('th', null, 'Κατάστημα'), h('th', { class: 'num' }, 'Τιμή'), h('th', { class: 'num' }, 'vs εμάς'), h('th', null, 'Απόθεμα'), h('th', null, col), h('th', null, '')));
      const tb = h('tbody');
      const all = counted.map((c) => ({ c })).concat(ours ? [{ us: true, price: ours }] : []);
      all.sort((a, b) => (a.us ? a.price : a.c.price) - (b.us ? b.price : b.c.price) || (a.us ? -1 : 1));
      for (const r of all) tb.appendChild(r.us ? usRow(m, ours, ctx) : shopRow(r.c, ours, ctx));
      box.appendChild(h('div', { class: 'mk-sect' }, h('h4', null, counted.length ? `Μετράνε στην τιμή · ${fmt.pl(nShopsOf(counted), 'καταστήματα')}` : 'Κανένα κατάστημα δεν μετράει ακόμα'),
        counted.length ? h('span', { class: 'faint' }, 'ίδιο προϊόν, διαθέσιμο, πρόσφατη τιμή · κάθε κατάστημα μία φορά') : null));
      if (counted.length) box.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl cmp-tbl' }, head('Τιμή · σιγουριά «ίδιο»'), tb)));
      if (other.length) {
        const tb2 = h('tbody');
        for (const c of other) tb2.appendChild(shopRow(c, ours, ctx));
        // why they are left out, counted by reason («3 άγνωστη διαθεσιμότητα · 1 επίσημο site»)
        const why = {};
        for (const c of other) { const f = flagOf(c); why[f] = (why[f] || 0) + 1; }
        const sumWhy = Object.entries(why).map(([f, n]) => `${n} ${(FLAG[f] || FLAG.ignored)[0]}`).join(' · ');
        const open = !counted.length || other.some((c) => ['similar', 'doubt', 'newshop'].includes(flagOf(c)));
        box.appendChild(h('details', { class: 'mk-other', open: open || null },
          h('summary', null, h('b', null, `Δεν μετράνε · ${other.length}`), h('span', { class: 'faint' }, ' — ' + sumWhy)),
          h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl cmp-tbl unused-tbl' }, head('Τιμή'), tb2))));
      }
    } else if (!st.count) box.appendChild(h('p', { class: 'muted' }, 'Πρόσθεσε τιμή με το χέρι αν την ξέρεις.'));
    return box;
  };

  App.manualPrice = function (site, id, after) {
    const shop = h('input', { type: 'text', placeholder: 'π.χ. Skroutz — κατάστημα Χ', autofocus: true });
    const price = h('input', { type: 'text', placeholder: '0,00' });
    const url = h('input', { type: 'url', placeholder: 'https://… (προαιρετικά)' });
    const forever = h('input', { type: 'checkbox' });
    modal.open(h('div', null, dlgHead('Τιμή ανταγωνιστή με το χέρι', 'Για καταστήματα που δεν διαβάζονται αυτόματα (π.χ. από Skroutz ή τηλεφωνικά).'),
      h('div', { class: 'grid3' }, h('label', { class: 'field' }, 'Κατάστημα', shop), h('label', { class: 'field' }, 'Τιμή με ΦΠΑ', price), h('label', { class: 'field' }, 'Σύνδεσμος', url)),
      h('label', { class: 'check', style: { marginTop: '8px' } }, forever, 'Χωρίς λήξη (αλλιώς μετράει 14 μέρες και μετά ζητά επιβεβαίωση)'),
      h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), btn('Προσθήκη', { cls: 'primary' }, () => POST('/api/market/manual', { site, id, shop: shop.value, price: price.value, url: url.value, noExpiry: forever.checked }).then(() => { modal.close(); toast('Προστέθηκε.'); if (after) after(); }).catch(fail)))));
  };

  function startRun(targets) {
    return POST('/api/market/run', { targets: targets || [] }).then((job) => {
      // (1/12) the day's research is done: the button went on with the catalogs read in part
      if (job && job.continued) { toast(job.queued ? `Η έρευνα τιμών έγινε σήμερα· συνεχίζουν οι κατάλογοι: ${job.shops.join(', ')} (μένουν ${fmt.num(job.left)} σελίδες).` : 'Η έρευνα τιμών έγινε σήμερα. ' + (job.why || '')); return; }
      toast(targets && targets.length ? 'Η έρευνα ξεκίνησε.' : 'Η έρευνα για όλα τα προϊόντα ξεκίνησε: πρώτα ενημερώνονται οι κατάλογοι των ανταγωνιστών, μετά η σύγκριση. Μπορείς να συνεχίσεις τη δουλειά σου.');
      watchJob(job, { done: (r) => { if (r) toast(`Έρευνα τιμών: ${fmt.num(r.withData)} από ${fmt.pl(fmt.num(r.done), 'προϊόντα')} έχουν σίγουρη τιμή αγοράς · ${fmt.num(r.similar)} θέλουν επιβεβαίωση · ${fmt.pl(fmt.num(r.changes), 'αλλαγές')} τιμών.`, { ms: 9000 }); App.redrawSoon('market'); App.refreshBadges(); } });
    }).catch(fail);
  }

  App.views.market = {
    async render(main, p) {
      const tab = ['competitors', 'confirm', 'changes'].includes(p.tab) ? p.tab : 'results';
      const site = p.site === 'st' ? 'st' : 'sf';
      const s = App.state.settings;
      const head = await GET('/api/market', { site, per: 1 });
      const meta = head.meta || {};
      const sub = meta.lastRun
        ? `Τελευταία έρευνα ${fmt.dateTime(meta.lastRun)}: ${fmt.pl(fmt.num(meta.compared), 'προϊόντα')} σε ${fmt.pl(meta.competitors, 'καταστήματα')}, σε ${meta.seconds} δευτ. ${s.marketAuto ? 'Τρέχει αυτόματα κάθε μέρα με το πρώτο άνοιγμα του προγράμματος.' : 'Η αυτόματη ημερήσια έρευνα είναι κλειστή (Ρυθμίσεις).'}`
        : 'Το πρόγραμμα κατεβάζει όλο τον κατάλογο κάθε ανταγωνιστή και συγκρίνει όλα τα προϊόντα σας: ίδια μάρκα, ίδιο μοντέλο, ίδια έκδοση.';
      // a whole run that was stopped (by a person, or by a restart of the machine) goes on from where it was: say how far it is
      const pr = meta.progress;
      const half = pr && !pr.complete && pr.of ? h('div', { class: 'note', style: { marginBottom: '12px' } }, h('b', null, `Η έρευνα είναι στη μέση: ${pr.done} από ${fmt.pl(pr.of, 'καταστήματα')} έχουν συγκριθεί και φυλαχτεί. `), pr.stopped ? 'Τη σταμάτησες εσύ· ' : '', 'Με «Έρευνα τώρα» συνεχίζει από εκεί που έμεινε (τίποτα δεν ξαναγίνεται).') : null;
      main.appendChild(pageHead('Τιμές αγοράς', sub, [
        App.reportButtons('market', { site }, 'Λήψη'),
        App.pulse.busyButton(btn('Έρευνα τώρα', { cls: 'primary', icon: 'market' }, () => { startRun(); App.pulse.now(); }), 'market'),
      ]));
      if (half) main.appendChild(half);
      // the comparison may be finished while a catalog was read only in part: said apart (never «the whole market»)
      const cov = pr && pr.catalogs;
      if (cov && (cov.partial || []).length) main.appendChild(h('div', { class: 'note', style: { marginBottom: '12px' } },
        h('b', null, `Κατάλογοι ανταγωνιστών: ${cov.whole} από ${cov.of} διαβάστηκαν ολόκληροι. `),
        'Μερικώς: ' + cov.partial.map((x) => x.name + (x.limit ? ' (πάνω από το όριο των 50.000 προϊόντων)' : x.left ? ` (μένουν ${fmt.num(x.left)} από ${fmt.num(x.wanted)} σελίδες — συνεχίζει στις επόμενες έρευνες)` : ' (διαβάζεται σταδιακά)')).join(' · ') + '. Η σύγκριση έγινε με όσα έχουν διαβαστεί ως τώρα.'));
      if (meta.errors && meta.errors.length) main.appendChild(h('div', { class: 'note warn', style: { marginBottom: '12px' } }, h('b', null, 'Δεν ενημερώθηκαν: '), meta.errors.map((e) => e.name + ' (' + e.error + ')').join(' · '), h('div', { class: 'hint' }, 'Για αυτά χρησιμοποιήθηκαν οι τιμές της προηγούμενης έρευνας.')));
      main.appendChild(h('div', { class: 'tabs' },
        h('button', { 'aria-selected': String(tab === 'results'), onclick: () => App.go('market', { site }) }, 'Αποτελέσματα'),
        h('button', { 'aria-selected': String(tab === 'confirm'), onclick: () => App.go('market', { site, tab: 'confirm' }) }, 'Θέλουν επιβεβαίωση', head.counts.similar ? h('span', { class: 'badge med' }, fmt.num(head.counts.similar)) : null),
        h('button', { 'aria-selected': String(tab === 'changes'), onclick: () => App.go('market', { site, tab: 'changes' }) }, 'Αλλαγές ανταγωνιστών', head.changes && head.changes.length ? h('span', { class: 'badge' }, head.changes.length) : null),
        h('button', { 'aria-selected': String(tab === 'competitors'), onclick: () => App.go('market', { tab: 'competitors' }) }, 'Ανταγωνιστές')));
      if (tab === 'competitors') return renderCompetitors(main);
      if (tab === 'changes') return renderChanges(main, site, head);
      if (tab === 'confirm') return renderConfirm(main, site);
      return renderResults(main, site, p, head);
    },
  };

  async function renderResults(main, site, p, head) {
    if (!head.counts.all) {
      main.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Δεν έχει γίνει έρευνα ακόμα'), h('p', null, 'Πάτα «Έρευνα τώρα»: κατεβαίνουν οι κατάλογοι των ανταγωνιστών (λίγα λεπτά την πρώτη φορά) και συγκρίνονται όλα τα προϊόντα σε δευτερόλεπτα. Μετά γίνεται μόνο του κάθε μέρα.'), btn('Έρευνα τώρα', { cls: 'primary', icon: 'market' }, () => startRun())));
      return;
    }
    let c0 = head.counts;
    let webF = p.web === 'notfound' || p.web === 'searching' ? p.web : '';
    let action = (ACT[p.f] || p.f === 'all') ? p.f : (c0.lower ? 'lower' : c0.raise ? 'raise' : c0.watch ? 'watch' : 'all');
    let q = p.q || '';
    let page = 1;
    let suspectOnly = false;
    let readyOnly = p.ready === '1'; // prices only for products whose code, facts and texts are done (Ροή εργασίας)
    const STEP = { 1: 'κωδικός', 2: 'στοιχεία', 3: 'περιγραφή/φωτό' };
    const selected = new Set();
    const tiles = h('div', { class: 'kpis' });
    const fbar = h('div', { class: 'toolbar' });
    const chips = h('div', { class: 'row tight' });
    const box = h('div');
    const bulk = h('div', { class: 'bulkbar hidden' });
    const search = h('input', { type: 'search', placeholder: 'Αναζήτηση: όνομα, κωδικός, μάρκα', value: q, oninput: debounce((e) => { q = e.target.value; page = 1; load(); }, 300) });
    const minShops = App.state.settings.minShops || 2;
    const sumBox = h('div', { class: 'mk-sum' });
    // (10/12) the whole page in one line: what the suggestions mean in money and how much of it stands on enough shops
    const drawSum = () => {
      clear(sumBox);
      const mo = c0.money || {}, lo = mo.lower || {}, ra = mo.raise || {};
      const part = (x, cls, word) => (x.n ? h('span', { title: 'Το σύνολο είναι η διαφορά αν πουληθεί ένα τεμάχιο από το καθένα' }, h('b', null, fmt.pl(fmt.num(x.n), word)), ' · κατά μέσο όρο ', h('b', { class: cls }, `${x.pct > 0 ? '+' : '−'}${String(Math.abs(Math.round(x.pct * 1000) / 10)).replace('.', ',')}%`), h('span', { class: 'faint' }, ` · σύνολο ${x.eur > 0 ? '+' : ''}${fmt.money(x.eur)}`)) : null);
      const items = [part(lo, 'down', 'μειώσεις'), part(ra, 'up', 'αυξήσεις')].filter(Boolean);
      if (!items.length) items.push(h('span', null, 'Καμία αλλαγή τιμής δεν προτείνεται τώρα.'));
      items.push(h('span', { class: 'sep' }));
      items.push(h('span', { title: `Η τιμή αγοράς στηρίζεται σε τουλάχιστον ${minShops} ανεξάρτητα καταστήματα (κάθε κατάστημα μία φορά, ακόμα κι αν έχει δύο διευθύνσεις)` }, h('b', null, fmt.num(c0.solid || 0)), ` με σίγουρη αγορά (≥${minShops} καταστήματα)`, c0.thin ? h('span', { class: 'faint' }, ` · ${fmt.num(c0.thin)} μόνο με ένδειξη (1 κατάστημα)`) : null));
      for (const x of items) sumBox.appendChild(x);
    };
    const drawF = () => {
      drawSum();
      clear(tiles);
      for (const k of ['lower', 'raise', 'watch', 'hold', 'nodata']) {
        tiles.appendChild(h('button', { type: 'button', class: 'kpi ' + k + (c0[k] ? '' : ' zero'), 'aria-pressed': String(action === k), title: ACT[k][1], onclick: () => { action = action === k ? 'all' : k; page = 1; selected.clear(); drawF(); load(); } },
          h('b', null, fmt.num(c0[k] || 0)), h('span', null, ACT[k][0])));
      }
      // the search box stays the same element (it keeps the focus while you type)
      if (!fbar.firstChild) { fbar.appendChild(App.seg([['sf', siteName('sf')], ['st', siteName('st')]], site, (v) => App.go('market', { site: v }))); fbar.appendChild(chips); fbar.appendChild(search); }
      clear(chips);
      chips.appendChild(h('button', { type: 'button', class: 'chip' + (action === 'all' ? ' on' : ''), onclick: () => { action = 'all'; page = 1; selected.clear(); drawF(); load(); } }, 'Όλα ', h('b', null, fmt.num(c0.all))));
      if (c0.notReady) chips.appendChild(h('button', { type: 'button', class: 'chip' + (readyOnly ? ' on' : ''), title: 'Κρύψε προϊόντα που έχουν ακόμα κάτι να διορθωθεί σε κωδικό, στοιχεία ή περιγραφή: πρώτα αυτά, μετά η τιμή', onclick: () => { readyOnly = !readyOnly; page = 1; selected.clear(); drawF(); load(); } }, 'Μόνο έτοιμα για τιμή ', h('b', null, fmt.num(c0.all - c0.notReady))));
      if (c0.suspect) chips.appendChild(h('button', { type: 'button', class: 'chip' + (suspectOnly ? ' on' : ''), title: 'Ανταγωνιστές με τιμή κάτω από το κόστος μας ή πολύ κάτω από τους άλλους', onclick: () => { suspectOnly = !suspectOnly; page = 1; drawF(); load(); } }, 'Με ύποπτες τιμές ', h('b', null, fmt.num(c0.suspect))));
    };
    const renderBulk = () => {
      clear(bulk); bulk.classList.toggle('hidden', !selected.size);
      if (!selected.size) return;
      bulk.appendChild(h('b', null, fmt.plural(selected.size, 'επιλεγμένο', 'επιλεγμένα')));
      const doExport = (extra) => POST('/api/market/export', Object.assign({ site, ids: [...selected] }, extra || {})).then(async (r) => {
        if (r.needConfirm) {
          const choice = await new Promise((resolve) => {
            let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); modal.close(); } };
            modal.open(h('div', null, dlgHead(`${fmt.plural(r.carefulCount, 'προϊόν έχει', 'προϊόντα έχουν')} μεγάλη πτώση τιμής (πάνω από 20%)`),
              h('p', { class: 'muted' }, 'Τη στηρίζουν λιγότερα από 3 καταστήματα. Προτείνεται να μπουν στο αρχείο μόνο τα υπόλοιπα και να ελεγχθούν αυτά ένα-ένα.'),
              h('ul', { class: 'why' }, r.careful.slice(0, 8).map((x) => h('li', null, `${x.name}: ${fmt.money(x.ourPrice)} → ${fmt.money(x.suggested)}`))),
              h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => fin(null)), btn('Μαζί κι αυτά', () => fin(true)), btn('Μόνο τα υπόλοιπα', { cls: 'primary' }, () => fin(false)))), { onClose: () => { if (!done) { done = true; resolve(null); } } });
          });
          if (choice === null) return null;
          return doExport({ includeCareful: choice });
        }
        if (!r) return;
        if (r.skipped) toast(`${fmt.plural(r.skipped, 'προϊόν', 'προϊόντα')} με μεγάλη πτώση δεν μπήκαν στο αρχείο· έλεγξέ τα πρώτα.`, { ms: 9000 });
        fileReady(Object.assign({ site }, r), { title: 'Αρχείο νέων τιμών έτοιμο' });
        if (r.extra) toast(`Έγινε και αρχείο για το ${siteName('st')} (${fmt.num(r.extra.count)} γραμμές, ίδιες τιμές για τα κοινά προϊόντα).`, { ms: 9000, action: { label: 'Άνοιγμα', fn: () => fileReady(Object.assign({ site: 'st' }, r.extra), { title: 'Αρχείο για το ' + siteName('st') }) } });
      }).catch(fail);
      bulk.appendChild(btn('Αρχείο με τις νέες τιμές', { cls: 'primary', icon: 'download' }, () => doExport()));
      bulk.appendChild(btn('Ξανά έρευνα για αυτά', { icon: 'sync' }, () => startRun([...selected].map((id) => ({ site, id })))));
      bulk.appendChild(btn('Καθαρισμός', { cls: 'ghost' }, () => { selected.clear(); load(); }));
    };
    const load = () => App.keepPlace(() => load0()); /* (14/12 «χάνομαι») the reader's place kept */ const load0 = async () => {
      const ov = await GET('/api/market', { site, action: action === 'all' ? '' : action, web: action === 'nodata' ? webF : '', suspect: suspectOnly ? '1' : '', ready: readyOnly ? '1' : '', q, page, per: 100 });
      c0 = ov.counts; drawF(); // the counts follow every decision
      clear(box);
      if (action !== 'all') box.appendChild(h('p', { class: 'muted', style: { margin: '0 0 10px' } }, h('b', null, ACT[action][0] + ': '), ACT[action][1].replace('2 καταστήματα', minShops + ' καταστήματα')));
      if (action === 'nodata') {
        // «Χωρίς στοιχεία» in two tabs: still to be searched on the internet / searched and not found anywhere
        const tabBtn = (k, label, n) => h('button', { type: 'button', class: 'chip' + (webF === k ? ' on' : ''), onclick: () => { webF = k; page = 1; load(); } }, label + ' ', h('b', null, fmt.num(n || 0)));
        const allKeys = async () => (await GET('/api/market', { site, action: 'nodata', web: webF, per: 400 })).rows.map((r) => r.key);
        box.appendChild(h('div', { class: 'panel', style: { marginBottom: '12px' } },
          h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between' } },
            h('div', { class: 'row tight', style: { flexWrap: 'wrap' } }, tabBtn('', 'Όλα', (c0.searching || 0) + (c0.notfound || 0)), tabBtn('searching', 'Ψάχνονται / για αναζήτηση', c0.searching), tabBtn('notfound', 'Δεν βρέθηκαν πουθενά', c0.notfound)),
            btn(webF === 'notfound' ? 'Ψάξε ξανά στο internet' : 'Ψάξε στο internet τώρα', { cls: 'sm primary', icon: 'search', title: 'Τα πρώτα 400 της λίστας: στους υπολογιστές που βοηθούν (πρώτα στη σειρά), αλλιώς λίγα εδώ' }, async () => {
              try {
                const r = await POST('/api/codes/find', { keys: await allKeys() });
                if (r && r.queued != null) toast(`${fmt.pl(fmt.num(r.queued), 'προϊόντα')} μπήκαν πρώτα στη σειρά των υπολογιστών (${fmt.num(r.computers)}). Η πρόοδος φαίνεται στις Ρυθμίσεις → Υπολογιστές.`, { ms: 9000 });
                else if (r && r.id) watchJob(r, { done: () => load() });
                load();
              } catch (e) { fail(e); }
            })),
          h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Αναζήτηση σε μηχανές αναζήτησης, ανάγνωση σελίδων καταστημάτων, και μόνο το ΙΔΙΟ προϊόν (ίδιος κωδικός ή μάρκα + μοντέλο + χρώμα + ποσότητα) φέρνει τιμή. Με ανοιχτό υπολογιστή που βοηθά γίνεται συνεχώς.')));
      }
      if (!ov.rows.length) { box.appendChild(h('div', { class: 'panel empty' }, h('p', null, 'Κανένα προϊόν εδώ.'))); renderBulk(); return; }
      const allBox = h('input', { type: 'checkbox', title: 'Όλα της σελίδας (όσα έχουν νέα τιμή)', onchange: (e) => { ov.rows.forEach((r) => (e.target.checked && r.suggested && !r.master ? selected.add(r.id) : selected.delete(r.id))); load(); } });
      const tb = h('tbody');
      for (const r of ov.rows) {
        const detail = h('tr', { class: 'hidden' }, h('td', { colspan: 7 }, h('div', { class: 'mk-detail' })));
        const refresh = async () => { await load(); };
        const st = r.stats || {};
        const tr = h('tr', { class: 'click mk-row' + (selected.has(r.id) ? ' sel' : ''), onclick: () => {
          const open = detail.classList.toggle('hidden');
          if (!open) {
            const c = clear(detail.querySelector('div'));
            c.appendChild(App.marketSummary(r, r.ourPrice, r.master ? null : { site, id: r.id, refresh }));
            c.appendChild(h('div', { class: 'row tight', style: { marginTop: '10px' } }, r.master ? null : btn('Χειροκίνητη τιμή', { cls: 'sm' }, () => App.manualPrice(site, r.id, refresh)), btn('Στοιχεία προϊόντος', { cls: 'sm' }, () => App.openProduct(site, r.id)),
              btn('Skroutz', { cls: 'sm', icon: 'ext' }, () => GET('/api/links/search', { q: r.name }).then((l) => App.openUrl(l.skroutz))),
              btn('BestPrice', { cls: 'sm', icon: 'ext' }, () => GET('/api/links/search', { q: r.name }).then((l) => App.openUrl(l.bestprice)))));
          }
        } },
          h('td', { class: 'w-check' }, h('input', { type: 'checkbox', disabled: !r.suggested || r.master, title: r.master ? 'Η τιμή αλλάζει από το ' + siteName('sf') : !r.suggested ? 'Δεν προτείνεται αλλαγή τιμής' : '', checked: selected.has(r.id), onclick: (e) => e.stopPropagation(), onchange: (e) => { if (e.target.checked) selected.add(r.id); else selected.delete(r.id); renderBulk(); } })),
          h('td', { style: { width: '52px' } }, thumb(r.img)),
          h('td', { class: 'title' }, App.productName(r.master ? 'sf' : site, r.master && r.key ? Number(String(r.key).split(':')[1]) : r.id, r.name), r.stage && r.stage < 4 ? h('a', { class: 'pill not-ready', href: '#/flow?stage=' + r.stage, title: 'Πρώτα να ολοκληρωθεί αυτό το βήμα· μετά αποφασίζεται η τιμή', onclick: (e) => e.stopPropagation() }, 'Πρώτα: ' + STEP[r.stage]) : null, h('div', { class: 'faint meta' }, [r.brand, r.sku].filter(Boolean).join(' · '), r.rank ? ` · ${r.rank}ος φθηνότερος από ${r.of}` : '', /* (10/12) how many shops count: the pill beside the decision says it */ st.suspect ? ` · ${st.suspect} ύποπτη τιμή` : '', st.similar ? ` · ${st.similar} παρόμοια` : '', r.master ? ' · τιμή από ' + siteName('sf') : '')),
          h('td', { class: 'num ours' }, h('b', null, fmt.money(r.ourPrice)), r.sitePrice ? h('div', { class: 'site-price', title: `Η έρευνα και η απόφαση είναι του ${siteName('sf')} (με την τιμή του)· στο ${siteName('st')} η τιμή είναι ${fmt.money(r.sitePrice)}` }, `στο ${App.SITE_SHORT.st}: ${fmt.money(r.sitePrice)}`) : null, r.vsMedian != null && st.count ? h('div', { class: 'price-diff ' + (r.vsMedian > 0.05 ? 'up' : r.vsMedian < -0.05 ? 'down' : ''), title: 'Σε σχέση με τη μέση τιμή αγοράς ' + fmt.money(st.median) }, pct(r.vsMedian) + ' vs μέση') : null),
          h('td', { class: 'ladder-cell' }, ladder(r, r.ourPrice), st.count ? h('div', { class: 'ladder-cap' }, h('span', null, fmt.money(st.min), st.minShop ? ' · ' + st.minShop : ''), h('span', null, st.maxShop ? st.maxShop + ' · ' : '', fmt.money(st.max))) : null),
          h('td', { class: 'decide' }, actPill(r.action), st.count ? h('span', { class: 'pill basis ' + (CONF[st.confidence || 'low'] || CONF.low)[1], title: (CONF[st.confidence || 'low'] || CONF.low)[2] }, basisText(st)) : null, r.action === 'nodata' ? null : h('div', { class: 'reason', title: r.reason }, r.reason), /* (10/12) «Χωρίς στοιχεία» + the internet pill already say it */ r.action === 'nodata' ? webPill(r.web) : null),
          h('td', { class: 'num' }, r.suggested ? h('b', { class: 'newprice' }, fmt.money(r.suggested)) : h('span', { class: 'faint' }, '—'),
            r.diff ? h('div', { class: 'price-diff ' + (r.diff < 0 ? 'down' : 'up') }, (r.diff > 0 ? '+' : '') + fmt.money(r.diff)) : null,
            r.raised ? h('div', { class: 'hint' }, 'όριο κόστους') : null,
            r.careful ? h('div', { class: 'hint', style: { color: 'var(--signal)' }, title: 'Πτώση πάνω από 20% με λιγότερα από 3 καταστήματα' }, 'έλεγξε πριν αλλάξεις') : null));
        tb.appendChild(tr); tb.appendChild(detail);
      }
      box.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl mk-tbl' }, h('thead', null, h('tr', null, h('th', { class: 'w-check' }, allBox), h('th', null, ''), h('th', null, 'Προϊόν'), h('th', { class: 'num' }, 'Η τιμή μας'), h('th', null, 'Εμείς και οι ανταγωνιστές'), h('th', null, 'Απόφαση'), h('th', { class: 'num' }, 'Νέα τιμή'))), tb)));
      const pages = Math.ceil(ov.total / 100);
      if (pages > 1) box.appendChild(h('div', { class: 'pager' }, btn('‹', { cls: 'sm', disabled: page <= 1 }, () => { page--; load(); }), h('span', null, `Σελίδα ${page} από ${pages} · ${fmt.pl(fmt.num(ov.total), 'προϊόντα')}`), btn('›', { cls: 'sm', disabled: page >= pages }, () => { page++; load(); })));
      box.appendChild(h('p', { class: 'hint' }, `Πάτα μια γραμμή για όλα τα καταστήματα δίπλα στη δική μας τιμή. Μετράνε μόνο τα «Ίδια» προϊόντα που είναι διαθέσιμα (και το ίδιο μοντέλο σε άλλο χρώμα με κοντινή τιμή), κάθε κατάστημα μία φορά ακόμα κι αν έχει δύο διευθύνσεις. Δεν μετράνε ποτέ: το επίσημο site της μάρκας (τιμή καταλόγου), τα δικά μας sites, τα εξαντλημένα, παλιές τιμές και ύποπτες τιμές (κάτω από το κόστος μας ή ${App.state.settings.suspectPct || 30}%+ κάτω από τους άλλους — π.χ. παλιό απόθεμα ή λάθος). Αλλαγή τιμής προτείνεται μόνο όταν συμφωνούν τουλάχιστον ${fmt.pl(minShops, 'καταστήματα')}.`));
      renderBulk();
    };
    main.appendChild(sumBox); main.appendChild(tiles); main.appendChild(fbar); main.appendChild(box); main.appendChild(bulk);
    drawF(); load();
  }

  /** One by one: is their product the same as ours? */
  async function renderConfirm(main, site) {
    const ov = await GET('/api/market', { site, similar: '1', per: 300 });
    const items = [];
    for (const r of ov.rows) for (const c of r.competitors) if (['similar', 'doubt'].includes(flagOf(c)) && !c.ignored && !c.manual) items.push({ r, c }); // (10/12) the same as the count on the tab: «same product?» questions only — another colour is not asked (it is never «the same»)
    if (!items.length) { main.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Τίποτα για επιβεβαίωση'), h('p', null, 'Όλα τα ταιριάσματα είναι σίγουρα ή έχουν ήδη κριθεί.'))); return; }
    main.appendChild(h('p', { class: 'muted' }, `${fmt.plural(ov.total, 'προϊόν σας έχει', 'προϊόντα σας έχουν')} παρόμοια στους ανταγωνιστές, όχι σίγουρα ίδια (έκδοση, χρώμα, μέγεθος). Ό,τι απαντήσεις το θυμάται για πάντα και ξαναυπολογίζει την τιμή. Πλήκτρα: Ν = ίδιο, Ο = όχι.${ov.total > 300 ? ' Εμφανίζονται τα πρώτα· όταν τελειώσουν, ανανέωσε τη σελίδα.' : ''}`));
    const list = h('div', { class: 'stack s' });
    const card = ({ r, c }) => {
      const el = h('div', { class: 'panel confirm-card' },
        h('div', { class: 'cmp' },
          h('div', { class: 'side-a' }, h('div', { class: 'faint' }, 'Δικό μας'), h('div', { class: 'row tight', style: { flexWrap: 'nowrap' } }, thumb(r.img), h('div', null, h('b', null, r.name), h('div', null, fmt.money(r.ourPrice))))),
          h('div', { class: 'vs' }, '≈'),
          h('div', { class: 'side-b' }, h('div', { class: 'faint' }, c.shop), h('div', { class: 'row tight', style: { flexWrap: 'nowrap' } }, c.img ? thumb(c.img) : null, h('div', null, h('b', null, c.name), h('div', null, fmt.money(c.price), c.inStock === false ? ' · εξαντλημένο' : ''))))),
        c.why ? h('div', { class: 'note', style: { marginTop: '8px' } }, 'Γιατί δεν είναι σίγουρο: ', c.why) : null,
        c.ev && c.ev.length ? h('div', { class: 'ev', style: { marginTop: '6px' } }, 'Τι ταιριάζει: ' + c.ev.join(' · ')) : null,
        h('div', { class: 'row tight', style: { marginTop: '10px' } },
          btn('Ίδιο προϊόν', { cls: 'primary', icon: 'check' }, () => answer('yes')),
          btn('Όχι, άλλο', { icon: 'x' }, () => answer('no')),
          c.url ? btn('Η σελίδα τους', { cls: 'ghost', icon: 'ext' }, () => App.openUrl(c.url)) : null,
          c.url && App.explainMatch ? btn('Γιατί;', { cls: 'ghost' }, () => App.explainMatch(site + ':' + r.id, c.url)) : null));
      function answer(a) { POST('/api/market/decide', { site, id: r.id, url: c.url, answer: a }).then(() => { el.classList.add('done'); setTimeout(() => el.remove(), 180); }).catch(fail); }
      el.answer = answer;
      return el;
    };
    for (const it of items.slice(0, 200)) list.appendChild(card(it));
    main.appendChild(list);
    const onKey = (e) => {
      if (!list.isConnected || App.parseHash().params.tab !== 'confirm') { document.removeEventListener('keydown', onKey); return; }
      if (e.target.matches('input, textarea, select')) return;
      const first = list.querySelector('.confirm-card:not(.done)');
      if (!first) return;
      if (/^[νnΝN]$/.test(e.key)) first.answer('yes');
      if (/^[οoΟO]$/.test(e.key)) first.answer('no');
    };
    document.addEventListener('keydown', onKey);
  }

  function renderChanges(main, site, head) {
    const ch = head.changes || [];
    main.appendChild(h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '10px' } }, h('p', { class: 'muted', style: { margin: 0 } }, 'Αλλαγές τιμών των ανταγωνιστών σε προϊόντα που πουλάτε, από τις τελευταίες έρευνες.'), App.reportButtons('changes', {}, 'Λήψη')));
    if (!ch.length) { main.appendChild(h('div', { class: 'panel empty' }, h('p', null, 'Δεν υπάρχουν αλλαγές ακόμα. Εμφανίζονται από τη δεύτερη έρευνα και μετά.'))); return; }
    const tb = h('tbody');
    for (const c of ch) {
      const pct = c.from ? Math.round(((c.to - c.from) / c.from) * 100) : 0;
      tb.appendChild(h('tr', { class: 'click', onclick: () => App.openProduct(c.site, c.id) },
        h('td', null, fmt.dateTime(c.at)), h('td', { class: 'title' }, c.name), h('td', null, c.shop),
        h('td', { class: 'num' }, fmt.money(c.from)), h('td', { class: 'num' }, h('b', null, fmt.money(c.to))),
        h('td', { class: 'num' }, h('span', { class: 'price-diff ' + (pct < 0 ? 'down' : 'up') }, (pct > 0 ? '+' : '') + pct + '%')),
        h('td', { class: 'num' }, fmt.money(c.ours))));
    }
    main.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Πότε'), h('th', null, 'Δικό μας προϊόν'), h('th', null, 'Κατάστημα'), h('th', { class: 'num' }, 'Από'), h('th', { class: 'num' }, 'Σε'), h('th', { class: 'num' }, ''), h('th', { class: 'num' }, 'Δική μας'))), tb)));
  }

  async function renderCompetitors(main) {
    const list = await GET('/api/competitors');
    const KIND = { woo: ['Αυτόματα · WooCommerce', 'ok'], shopify: ['Αυτόματα · Shopify', 'ok'], sitemap: ['Αυτόματα · σταδιακά', 'ok'], manual: ['Μόνο χειροκίνητα', 'med'], auto: ['Δεν ελέγχθηκε ακόμα', ''] };
    const tb = h('tbody');
    for (const c of list) {
      const k = KIND[c.kind || 'auto'] || KIND.auto;
      tb.appendChild(h('tr', { class: 'comp-row' },
        h('td', { class: 'w-check' }, h('input', { type: 'checkbox', checked: c.enabled !== false, title: 'Ενεργό', onchange: (e) => POST('/api/competitors', Object.assign({}, c, { enabled: e.target.checked })).catch(fail) })),
        h('td', { class: 'title' }, c.name, h('div', { class: 'faint', style: { fontWeight: 400 } }, c.url)),
        h('td', null, h('span', { class: 'badge ' + k[1] }, k[0]), c.status ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, c.status) : null),
        h('td', { class: 'num' }, c.catalog && c.catalog.count ? h('div', null, h('b', null, fmt.num(c.catalog.count)), h('div', { class: 'faint', style: { fontSize: '12.5px' } }, fmt.ago(c.catalog.at)), c.kind === 'sitemap' && c.catalog.wanted ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, c.catalog.left ? `σταδιακή ανάγνωση: μένουν ${fmt.num(c.catalog.left)} από ${fmt.num(c.catalog.wanted)} σελίδες` : `πλήρης: όλες οι ${fmt.num(c.catalog.wanted)} σελίδες που μας αφορούν`) : null, c.kind === 'sitemap' && c.catalog.mapWhole === false ? h('div', { class: 'faint', style: { fontSize: '12.5px', color: 'var(--signal)' }, title: 'Ο χάρτης του site δεν διαβάστηκε ως το τέλος: τίποτα δεν θεωρείται διαγραμμένο μέχρι μια πλήρη ανάγνωση' }, 'χάρτης site: μερική ανάγνωση') : null) : h('span', { class: 'faint' }, c.kind === 'sitemap' ? 'στην επόμενη έρευνα' : '—')),
        h('td', null, h('div', { class: 'row tight' }, btn('Άνοιγμα', { cls: 'sm', icon: 'ext' }, () => App.openUrl(c.url)), btn('Αφαίρεση', { cls: 'sm ghost' }, async () => { if (await confirmBox('Αφαίρεση ' + c.name + ';', null, 'Αφαίρεση', true)) POST('/api/competitors/delete', { id: c.id }).then(() => App.route()).catch(fail); })))));
    }
    const name = h('input', { type: 'text', placeholder: 'Όνομα' });
    const url = h('input', { type: 'url', placeholder: 'https://κατάστημα.gr' });
    const auto = list.filter((c) => c.enabled !== false && (c.kind === 'woo' || c.kind === 'shopify' || c.kind === 'sitemap')).length;
    main.appendChild(h('div', { class: 'panel', style: { marginBottom: '14px' } }, h('div', { class: 'row' }, url, name, btn('Προσθήκη', { cls: 'primary', icon: 'new' }, () => POST('/api/competitors', { url: url.value, name: name.value }).then(() => App.route()).catch(fail)), btn('Έλεγχος όλων', { icon: 'sync' }, () => POST('/api/competitors/detect').then((job) => watchJob(job, { done: () => { toast('Ο έλεγχος ολοκληρώθηκε.'); App.redrawSoon('market'); } })).catch(fail))),
      h('p', { class: 'hint', style: { margin: '8px 0 0' } }, `${auto} από ${list.length} διαβάζονται αυτόματα. WooCommerce / Shopify: κατεβαίνει όλος ο κατάλογός τους. Τα υπόλοιπα («σταδιακά»): διαβάζονται από τον χάρτη του site τους, λίγες σελίδες κάθε μέρα, μόνο όσες μοιάζουν με δικά σας προϊόντα — η πρώτη φορά θέλει μέρες, μετά ανοίγουν μόνο όσες αλλάζουν. Όσα δεν διαβάζονται καθόλου ανοίγουν για χειροκίνητο έλεγχο.`)));
    // shops found on the internet selling several of our products (from the search for codes): more competition
    const cs = await GET('/api/codes').catch(() => null);
    if (cs) main.appendChild(h('div', { class: 'panel', style: { marginBottom: '14px' } }, h('h2', null, 'Καταστήματα που βρέθηκαν στο internet'),
      h('p', { class: 'muted' }, `Η αναζήτηση κωδικών στο internet έχει δει ${fmt.pl(fmt.num(cs.looked), 'προϊόντα')} (μένουν ${fmt.num(cs.waiting)}). Όσα καταστήματα πουλάνε τουλάχιστον 3 ίδια προϊόντα με εσάς προτείνονται εδώ. Μέχρι να πεις «Να μετράει στην τιμή» δίνουν μόνο στοιχεία (κωδικούς, EAN, φωτογραφίες), όχι τιμή.`),
      cs.sites ? h('p', { class: 'faint' }, `Sites που συνάντησε η έρευνα: ${fmt.num(cs.sites)}.` + (cs.failed ? ` Έρευνες που απέτυχαν και θα ξαναγίνουν: ${fmt.num(cs.failed)}.` : '')) : null,
      cs.shops.length ? bulkBar(cs.shops) : null,
      cs.shops.length ? h('div', { class: 'stack s' }, cs.shops.map((x) => h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
        h('div', null, h('input', { type: 'checkbox', class: 'shop-pick', 'data-host': x.host, 'aria-label': 'Επιλογή ' + x.host, style: { marginRight: '8px' } }), h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, h('b', null, x.host)), h('span', { class: 'pill' }, x.label || 'κατάστημα'), h('span', { class: 'faint' }, ` · ${fmt.num(x.count)} ίδια προϊόντα · σε ${fmt.num(x.seen || 0)} έρευνες`), x.role ? h('span', { class: 'pill ' + (x.role.counts ? 'ok' : '') }, x.role.label, h('span', { class: 'faint' }, ' · ' + x.role.why)) : null),
        h('div', { class: 'row tight' },
          !x.approved ? btn('Να μετράει στην τιμή', { cls: 'sm', icon: 'check', title: 'Πραγματικό κατάστημα: οι τιμές του (για ίδια προϊόντα, διαθέσιμα) να μετράνε' }, () => POST('/api/codes/shop', { host: x.host, answer: 'approve' }).then(() => { toast('Εγκρίθηκε.'); App.route(); }).catch(fail)) : null,
          btn('Διάβασε όλο τον κατάλογό του', { cls: 'sm ghost', icon: 'new', title: 'Να διαβάζεται όλος ο κατάλογός του (WooCommerce / Shopify / χάρτης site)' }, () => POST('/api/competitors', { url: x.url, name: x.host.replace(/\.(gr|com|eu)$/, '') }).then(() => { toast('Προστέθηκε· διαβάζεται στην επόμενη έρευνα.'); App.route(); }).catch(fail)),
          btn('Όχι', { cls: 'sm ghost', title: 'Δεν είναι αξιόπιστο / σχετικό: να μην προτείνεται και οι τιμές του να μη φαίνονται' }, () => POST('/api/codes/shop', { host: x.host, answer: 'reject' }).then(() => App.route()).catch(fail))))))
        : h('p', { class: 'faint' }, 'Κανένα ακόμα.'),
      h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Ψάξε κωδικούς τώρα (25 προϊόντα)', { cls: 'sm', icon: 'search' }, () => POST('/api/codes/find', { max: 25 }).then((job) => watchJob(job, { done: () => App.redrawSoon('market') })).catch(fail)))));
    main.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl comps' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Κατάστημα'), h('th', null, 'Ανάγνωση'), h('th', { class: 'num' }, 'Προϊόντα'), h('th', null, ''))), tb)));
  }
})();
