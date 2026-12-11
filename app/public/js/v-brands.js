/* Μάρκες — a screen of its own (10/12 «ΜΑΡΚΕΣ… σε ξεχωριστή κατηγορία που θα φαίνεται τι βρίσκει το πρόγραμμα· να
   βρίσκει ποιες μάρκες είναι, να μην γίνεται να μην τις διασταυρώνει»). Three tabs:
     Όλες οι μάρκες        every brand of both catalogs with HOW SURE the program is it is a brand and FROM WHERE
                           (registry checked with sources, official site, internet: own site + ≥2 independent shops,
                           supplier) — lib/brandview.js. Nothing is «Διασταυρωμένη» without outside proof.
     Τι βρήκε το πρόγραμμα the findings of the discovery (unknown brands in titles, wrong field, spellings…) with their
                           buttons (App.panels.brands — the same approvals as everywhere)
     Τι βρήκε το internet  every check that was made, what each search showed (sites, shops), when
   Nothing is registered or written to a site by itself: the person's click, the file of the Διορθώσεις. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, sitePill, watchJob } = App;
  const TABS = [['all', 'Όλες οι μάρκες'], ['found', 'Τι βρήκε το πρόγραμμα'], ['web', 'Τι βρήκε το internet']];
  const when = (t) => (t ? new Date(t).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—');
  const SRC_IC = { registry: '📘', official: '🏷', internet: '🌐', supplier: '🚚', person: '👤', rule: '📏' };
  const VCLS = { verified: 'ok', small: 'warn', notfound: 'crit', error: '' };

  App.views.brands = {
    async render(main, p) {
      let tab = TABS.some(([k]) => k === p.t) ? p.t : 'all';
      let lvl = p.l || '', q = p.q || '';
      const head = h('div'), stats = h('div'), tabs = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', { class: 'stack' });
      main.append(head, stats, tabs, body);
      let ov = null;
      const crossNow = (ev) => {
        const b = ev && ev.currentTarget;
        if (b) b.disabled = true;
        POST('/api/brands/check-next', { n: 10 }).then((r) => {
          if (!r.job) { toast(r.text); if (b) b.disabled = false; return; }
          toast(r.text, { ms: 9000 });
          watchJob(r.job, { done: () => { toast('Η διασταύρωση τελείωσε.'); if (b) b.disabled = false; load(); } });
        }).catch((e) => { if (b) b.disabled = false; fail(e); });
      };
      clear(head).appendChild(pageHead('Μάρκες', 'Κάθε μάρκα των δύο καταλόγων: αν είναι πραγματικά μάρκα και ΑΠΟ ΠΟΥ το ξέρει το πρόγραμμα. «Διασταυρωμένη» μόνο με εξωτερική απόδειξη (δικό της site + ≥2 ανεξάρτητα καταστήματα, ή το μητρώο ελεγμένο με πηγές). Οι υπόλοιπες ελέγχονται στο internet μόνες τους (5 κάθε ώρα) ή με «Διασταύρωσε τώρα». Τίποτα δεν αλλάζει στα sites χωρίς το κλικ σου.',
        [btn('Διασταύρωσε τώρα (10)', { cls: 'primary', icon: 'search', title: 'Ψάχνει στο internet τις επόμενες 10 μάρκες χωρίς απόδειξη (οι άγνωστες πρώτα, μετά όσες έχουν τα περισσότερα προϊόντα)' }, crossNow)]));

      const drawTabs = () => {
        clear(tabs);
        const badge = { all: ov ? (ov.counts.conflict + ov.counts.notbrand + ov.counts.notfound + ov.counts.partial) : 0 };
        for (const [k, l] of TABS) tabs.appendChild(h('button', { role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; App.keep({ t: tab, l: lvl, q }); drawTabs(); show(); } }, l, badge[k] ? h('span', { class: 'badge' }, fmt.num(badge[k])) : null));
      };
      const drawStats = () => {
        clear(stats);
        if (!ov) return;
        const c = ov.counts, L = ov.levels;
        const tile = (k, extra) => h('button', { type: 'button', class: 'hl-tile' + (c[k] ? '' : ' zero') + (lvl === k ? ' on' : ''), onclick: () => { lvl = lvl === k ? '' : k; tab = 'all'; App.keep({ t: tab, l: lvl, q }); drawTabs(); show(); drawStats(); }, title: L[k].why },
          h('span', { class: 'hl-n' }, fmt.num(c[k])), h('span', { class: 'hl-l' }, h('span', { class: 'pill sm ' + (L[k].cls || '') }, L[k].label)), extra ? h('span', { class: 'hl-t' }, extra) : null);
        const sure = c.verified + c.person, pct = ov.total ? Math.round((100 * sure) / ov.total) : 0;
        stats.appendChild(h('div', { class: 'panel hl-hero' },
          h('div', { class: 'lv-box' },
            h('div', { class: 'lv-top' }, h('span', { class: 'lv-pct' }, pct + '%'), h('span', null, h('b', null, 'μάρκες με απόδειξη'), h('span', { class: 'faint' }, ` · ${fmt.num(sure)} από ${fmt.num(ov.total)} · ${fmt.pl(fmt.num(ov.products), 'προϊόντα')}`),
              ov.due ? h('span', { class: 'pill sm' }, `${fmt.num(ov.due)} στη σειρά ελέγχου`) : null)),
            h('div', { class: 'lv-bar', role: 'img', 'aria-label': `Με απόδειξη ${sure}, θέλουν ματιά ${c.partial + c.conflict}, χωρίς έλεγχο ${c.unchecked + c.error}, όχι μάρκα / δεν βρέθηκε ${c.notbrand + c.notfound}` },
              [[sure, 'ok'], [c.partial + c.conflict, 'warn'], [c.unchecked + c.error, 'none'], [c.notbrand + c.notfound, 'crit']].filter(([n]) => n).map(([n, k]) => h('i', { class: 'lv-' + k, style: { flexGrow: String(n) } })))),
          h('div', { class: 'hl-grid' }, ['verified', 'person', 'partial', 'conflict', 'unchecked', 'error', 'notfound', 'notbrand'].map((k) => tile(k)))));
      };

      // ---- Όλες οι μάρκες ----
      const all = () => {
        const wrap = h('div', { class: 'stack s' });
        const search = h('input', { type: 'search', placeholder: 'Αναζήτηση μάρκας…', value: q, 'aria-label': 'Αναζήτηση μάρκας' });
        const list = h('div', { class: 'pn-list' });
        const draw = () => {
          clear(list);
          const k = q.trim().toUpperCase();
          const rows = ov.items.filter((x) => (!lvl || x.level === lvl) && (!k || x.name.includes(k) || x.spellings.some((s) => s.name.includes(k))));
          if (!rows.length) { list.appendChild(h('div', { class: 'pn-empty' }, 'Καμία μάρκα με αυτά τα φίλτρα.')); return; }
          const shown = rows.slice(0, 80);
          for (const x of shown) list.appendChild(card(x));
          if (rows.length > shown.length) list.appendChild(btn(`Δείξε και τις υπόλοιπες (${fmt.num(rows.length - shown.length)})`, { cls: 'sm ghost' }, (e) => { for (const x of rows.slice(80)) list.insertBefore(card(x), e.currentTarget); e.currentTarget.remove(); }));
        };
        search.addEventListener('input', App.debounce(() => { q = search.value; App.keep({ t: tab, l: lvl, q }); draw(); }, 250));
        wrap.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between' } }, search,
          lvl ? h('span', null, 'Φίλτρο: ', h('span', { class: 'pill sm ' + (ov.levels[lvl].cls || '') }, ov.levels[lvl].label), ' ', btn('Όλες', { cls: 'sm ghost' }, () => { lvl = ''; App.keep({ t: tab, l: '', q }); show(); drawStats(); })) : h('span', { class: 'faint' }, 'Πρώτα όσες θέλουν ματιά· πάτα ένα πλακίδιο για φίλτρο.')));
        wrap.appendChild(list);
        draw();
        return wrap;
      };
      const card = (x) => {
        const more = h('div', { class: 'bd-more', hidden: true });
        const acts = [];
        if (x.level !== 'verified' && x.level !== 'notbrand') acts.push({ do: 'brandcheck', name: x.name, label: x.check ? 'Έλεγξε ξανά στο internet' : 'Διασταύρωσε στο internet', primary: !x.check || x.check.verdict === 'error' });
        if (x.check && x.check.verdict === 'verified' && x.level !== 'person' && !x.sources.some((s) => s.kind === 'registry')) acts.push({ do: 'brand', body: { verdict: 'same', known: true, names: [x.name], canon: x.name, rel: 'alias', source: x.check.official ? x.check.official.url : '', site: x.check.official ? x.check.official.url : '' }, label: 'Καταχώρησε στο μητρώο', done: `Καταχωρήθηκε: ${x.name}.` });
        if (x.issues.length) acts.push({ do: 'go', view: 'brands', params: { t: 'found' }, label: 'Δες τα ευρήματα', ghost: true });
        const ctx = { refresh: () => load() };
        const el = h('div', { class: 'pn-card bd-card' },
          h('div', { class: 'pn-head', role: 'button', tabindex: '0', style: { cursor: 'pointer' }, onclick: () => { more.hidden = !more.hidden; }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); more.hidden = !more.hidden; } } },
            h('b', null, x.name), h('span', { class: 'pill sm ' + (x.cls || ''), title: x.why }, x.label),
            h('span', { class: 'faint' }, [x.sf ? `SF ${fmt.num(x.sf)}` : '', x.st ? `ST ${fmt.num(x.st)}` : ''].filter(Boolean).join(' · ')),
            x.official.length ? h('span', { class: 'pill sm', title: 'Επίσημο site' }, '🏷 ' + x.official[0]) : null,
            x.issues.length ? h('span', { class: 'pill sm warn', title: x.issues.map((i) => i.label).join(' · ') }, `${x.issues.length} ${x.issues.length === 1 ? 'εύρημα' : 'ευρήματα'}`) : null),
          h('div', { class: 'faint bd-src' }, x.sources.length ? x.sources.map((s) => h('span', { class: 'bd-s' + (s.strong ? ' strong' : '') + (s.against ? ' against' : '') }, (SRC_IC[s.kind] || '•') + ' ', s.url ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(s.url); } }, s.text) : s.text)) : 'Καμία πηγή ακόμα — μόνο το πεδίο μάρκας των προϊόντων. ' + x.why),
          more,
          App.acts.bar(acts, ctx));
        // (11/12 «να παίρνει γνώση») what all checks proved so far, and per kind of ours: which kinds still have no shop
        const knowLine = (k) => k && (k.shops || k.kinds.length) ? h('p', { class: 'bd-know' }, h('b', null, 'Γνώση: '),
          `${fmt.num(k.shops)} καταστήματα από ${fmt.num(k.checks)} ${k.checks === 1 ? 'έλεγχο' : 'ελέγχους'}`,
          k.kinds.length ? [' · Ανά είδος: ', k.kinds.map((x, i) => [i ? ', ' : '', h('span', { class: x.shops ? '' : 'warn-t', title: `${x.n} δικά μας προϊόντα` }, `${x.gr} ${x.shops}`)])] : '') : null;
        // the detail: how it is written, what the internet showed, the products
        more.append(...[
          x.spellings.length > 1 ? h('p', null, h('b', null, 'Γραφές στο πεδίο μάρκας: '), x.spellings.map((s) => `${s.name} (${s.n})`).join(' · ')) : null,
          x.titleOnly ? h('p', { class: 'faint' }, `${fmt.num(x.titleOnly)} προϊόντα την έχουν μόνο από τον τίτλο (κενό πεδίο μάρκας).`) : null,
          x.check ? h('div', { class: 'pn-check' }, h('b', null, `Internet ${when(x.check.at)}: `), h('span', { class: 'pill sm ' + (VCLS[x.check.verdict] || '') }, x.check.label), ' ', (x.check.why || []).join(' · '),
            (x.check.shops || []).length ? h('div', { class: 'faint' }, 'Καταστήματα: ', (x.check.shops || []).map((s, i) => [i ? ', ' : '', h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(s.url); } }, s.host)])) : null) : null,
          knowLine(x.know),
          x.issues.length ? h('p', null, h('b', null, 'Ευρήματα: '), x.issues.map((i) => i.label).join(' · ')) : null,
          h('div', { class: 'faint' }, 'Προϊόντα: ', x.examples.map((e, i) => [i ? ' · ' : '', h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); App.openProduct(e.site, e.id); } }, String(e.name).slice(0, 50))]),
            ' ', h('a', { href: '#/products?site=' + (x.sf ? 'sf' : 'st') + '&brand=' + encodeURIComponent(x.spellings[0] ? x.spellings[0].name : x.name) }, 'όλα →'))].filter(Boolean));
        return el;
      };

      // ---- Τι βρήκε το internet: every check, newest first ----
      const web = () => {
        const wrap = h('div', { class: 'stack s' }, h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Φόρτωση…'));
        GET('/api/brands/checks').then((rows) => {
          clear(wrap);
          wrap.appendChild(h('p', { class: 'faint' }, 'Κάθε έλεγχος στο internet: τι ρωτήθηκε, τι βρέθηκε. «Επαληθευμένη» = δικό της site ΚΑΙ ≥2 ανεξάρτητα καταστήματα· marketplaces, σύγκριση τιμών, τα δικά μας sites και δύο σελίδες του ίδιου καταστήματος δεν μετράνε.'));
          if (!rows.length) { wrap.appendChild(h('div', { class: 'pn-empty' }, 'Κανένας έλεγχος ακόμα. Πάτα «Διασταύρωσε τώρα».')); return; }
          wrap.appendChild(h('div', { class: 'pn-list' }, rows.slice(0, 120).map((r) => h('div', { class: 'pn-card' },
            h('div', { class: 'pn-head' }, h('b', null, r.name), h('span', { class: 'pill sm ' + (VCLS[r.verdict] || '') }, r.label), h('span', { class: 'faint' }, when(r.at)),
              r.official ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(r.official.url); } }, '🏷 ' + r.official.host) : null),
            h('div', { class: 'faint' }, (r.why || []).join(' · ')),
            (r.shops || []).length ? h('div', { class: 'faint' }, 'Καταστήματα: ', r.shops.slice(0, 6).map((s, i) => [i ? ', ' : '', h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(s.url); } }, s.host)])) : null,
            (r.asked || []).length ? h('div', { class: 'faint' }, 'Αναζητήσεις: ', r.asked.map((a) => `${a.q} → ${a.error ? 'σφάλμα' : fmt.num(a.n)}`).join(' · ')) : null))));
        }).catch((e) => { clear(wrap).appendChild(h('div', { class: 'note crit' }, e.message)); });
        return wrap;
      };

      const show = () => {
        clear(body);
        if (tab === 'found') { body.appendChild(h('div', { class: 'panel' }, App.panels.brands())); return; }
        if (tab === 'web') { body.appendChild(web()); return; }
        if (!ov) { body.appendChild(h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Διαβάζω όλες τις μάρκες…')); return; }
        body.appendChild(all());
      };
      const load = async () => {
        try { ov = await GET('/api/brands/overview'); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        drawStats(); drawTabs(); show();
      };
      drawTabs(); show();
      load();
    },
  };
})();
