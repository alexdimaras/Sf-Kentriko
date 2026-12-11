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
      // (11/12 «πιο συγκεκριμένα, εύκολα και ευδιάκριτα») four plain groups instead of eight tiles: one bar, and the groups
      //  as buttons that filter the list (only the ones that have brands)
      const GROUPS = [
        ['look', 'Θέλουν τη ματιά σου', 'warn', ['conflict', 'partial'], 'Μία μόνο πηγή ή πηγές που διαφωνούν: διάλεξε εσύ.'],
        ['bad', 'Μάλλον δεν είναι μάρκες', 'crit', ['notbrand', 'notfound'], 'Λέξη του τίτλου, υλικό ή μοντέλο στο πεδίο μάρκας.'],
        ['todo', 'Δεν ελέγχθηκαν ακόμα', 'none', ['unchecked', 'error'], 'Στη σειρά ελέγχου: 5 κάθε ώρα, ή «Διασταύρωσε τώρα».'],
        ['sure', 'Με απόδειξη', 'ok', ['verified', 'person'], 'Δικό της site και ανεξάρτητα καταστήματα, το μητρώο ελεγμένο, ή δική σου απόφαση.'],
      ];
      const inLvl = (x) => !lvl || x.level === lvl || (GROUPS.find((g) => g[0] === lvl) || [, , , []])[3].includes(x.level);
      const lvlLabel = () => { const g = GROUPS.find((x) => x[0] === lvl); return g ? g[1] : ov && ov.levels[lvl] ? ov.levels[lvl].label : lvl; };
      const setLvl = (k) => { lvl = lvl === k ? '' : k; tab = 'all'; App.keep({ t: tab, l: lvl, q }); drawTabs(); show(); drawStats(); };
      const drawStats = () => {
        clear(stats);
        if (!ov) return;
        const c = ov.counts;
        const n = (g) => g[3].reduce((a, k) => a + (c[k] || 0), 0);
        const sure = n(GROUPS[3]), pct = ov.total ? Math.round((100 * sure) / ov.total) : 0;
        stats.appendChild(h('div', { class: 'panel sb-hero' },
          h('div', { class: 'sb-top' }, h('span', { class: 'sb-pct' }, pct + '%'),
            h('div', { class: 'sb-what' }, h('b', null, 'των μαρκών έχουν απόδειξη'), h('span', { class: 'faint' }, `${fmt.num(sure)} από ${fmt.pl(fmt.num(ov.total), 'μάρκες')} · ${fmt.pl(fmt.num(ov.products), 'προϊόντα')}` + (ov.due ? ` · ${fmt.num(ov.due)} στη σειρά ελέγχου` : '')))),
          h('div', { class: 'sb-bar', role: 'img', 'aria-label': GROUPS.map((g) => `${g[1]} ${n(g)}`).join(', ') },
            [GROUPS[3], GROUPS[0], GROUPS[2], GROUPS[1]].filter((g) => n(g)).map((g) => h('i', { class: 'sb-' + g[2], style: { flexGrow: String(n(g)) } }))),
          h('div', { class: 'sb-groups' }, GROUPS.filter((g) => n(g) || lvl === g[0]).map((g) => h('button', { type: 'button', class: 'sb-g sb-g-' + g[2] + (lvl === g[0] ? ' on' : ''), 'aria-pressed': String(lvl === g[0]), title: g[4], onclick: () => setLvl(g[0]) },
            h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sb-g-l' }, g[1]), h('b', null, fmt.num(n(g))))))));
      };

      // ---- Όλες οι μάρκες ----
      const all = () => {
        const wrap = h('div', { class: 'stack s' });
        const search = h('input', { type: 'search', class: 'bd-search', placeholder: 'Αναζήτηση μάρκας…', value: q, 'aria-label': 'Αναζήτηση μάρκας' });
        const list = h('div', { class: 'pn-list' });
        const draw = () => {
          clear(list);
          const k = q.trim().toUpperCase();
          const rows = ov.items.filter((x) => inLvl(x) && (!k || x.name.includes(k) || x.spellings.some((s) => s.name.includes(k))));
          if (!rows.length) { list.appendChild(h('div', { class: 'pn-empty' }, 'Καμία μάρκα με αυτά τα φίλτρα.')); return; }
          // the brands in their group, the group with what it means and how many; the most products first
          for (const g of GROUPS) {
            const gr = rows.filter((x) => g[3].includes(x.level));
            if (!gr.length) continue;
            const sec = h('section', { class: 'bd-sec' }, h('div', { class: 'fx-grp' }, h('b', null, g[1]), h('span', { class: 'fx-grp-n sb-n-' + g[2] }, fmt.num(gr.length)), h('span', { class: 'faint' }, g[4])));
            const box = h('div', { class: 'bd-list' });
            sec.appendChild(box);
            gr.slice(0, 60).forEach((x) => box.appendChild(card(x)));
            if (gr.length > 60) sec.appendChild(btn(`Δείξε και τις υπόλοιπες ${fmt.num(gr.length - 60)}`, { cls: 'sm ghost' }, (e) => { gr.slice(60).forEach((x) => box.appendChild(card(x))); e.currentTarget.remove(); }));
            list.appendChild(sec);
          }
        };
        search.addEventListener('input', App.debounce(() => { q = search.value; App.keep({ t: tab, l: lvl, q }); draw(); }, 250));
        wrap.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between' } }, search,
          lvl ? h('button', { type: 'button', class: 'fx-token', onclick: () => { lvl = ''; App.keep({ t: tab, l: '', q }); show(); drawStats(); } }, h('span', null, lvlLabel()), h('span', { class: 'fx-token-x', 'aria-hidden': 'true' }, '✕')) : null));
        wrap.appendChild(list);
        draw();
        return wrap;
      };
      const card = (x) => {
        const more = h('div', { class: 'bd-more', hidden: true });
        const acts = [];
        if (x.level !== 'verified' && x.level !== 'notbrand') acts.push({ do: 'brandcheck', name: x.name, label: x.check ? 'Έλεγξε ξανά' : 'Διασταύρωσε', primary: x.level === 'partial' || x.level === 'conflict' });
        if (x.check && x.check.verdict === 'verified' && x.level !== 'person' && !x.sources.some((s) => s.kind === 'registry')) acts.push({ do: 'brand', body: { verdict: 'same', known: true, names: [x.name], canon: x.name, rel: 'alias', source: x.check.official ? x.check.official.url : '', site: x.check.official ? x.check.official.url : '' }, label: 'Καταχώρησε στο μητρώο', done: `Καταχωρήθηκε: ${x.name}.` });
        if (x.issues.length) acts.push({ do: 'go', view: 'brands', params: { t: 'found' }, label: 'Δες τα ευρήματα', ghost: true });
        const ctx = { refresh: () => load() };
        const el = h('div', { class: 'pn-card bd-card' },
          h('div', { class: 'pn-head', role: 'button', tabindex: '0', style: { cursor: 'pointer' }, onclick: () => { more.hidden = !more.hidden; }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); more.hidden = !more.hidden; } } },
            // (the group heading already says «not checked yet» / «with proof»: the pill only where it adds something)
            h('b', null, x.name), x.level === 'unchecked' || x.level === 'verified' ? null : h('span', { class: 'pill sm ' + (x.cls || ''), title: x.why }, x.label),
            h('span', { class: 'faint' }, [x.sf ? `SF ${fmt.num(x.sf)}` : '', x.st ? `ST ${fmt.num(x.st)}` : ''].filter(Boolean).join(' · ')),
            x.official.length ? h('span', { class: 'pill sm', title: 'Επίσημο site' }, '🏷 ' + x.official[0]) : null,
            x.issues.length ? h('span', { class: 'pill sm warn', title: x.issues.map((i) => i.label).join(' · ') }, `${x.issues.length} ${x.issues.length === 1 ? 'εύρημα' : 'ευρήματα'}`) : null,
            h('span', { class: 'bd-chev', 'aria-hidden': 'true' }, '▾')),
          h('div', { class: 'faint bd-src' }, x.sources.length ? x.sources.map((s) => h('span', { class: 'bd-s' + (s.strong ? ' strong' : '') + (s.against ? ' against' : '') }, (SRC_IC[s.kind] || '•') + ' ', s.url ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(s.url); } }, s.text) : s.text)) : null),
          h('div', { class: 'bd-act' }, App.acts.bar(acts, ctx)),
          more);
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
