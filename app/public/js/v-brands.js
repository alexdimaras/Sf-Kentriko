/* Μάρκες — a screen of its own (10/12 «ΜΑΡΚΕΣ… σε ξεχωριστή κατηγορία που θα φαίνεται τι βρίσκει το πρόγραμμα· να
   βρίσκει ποιες μάρκες είναι, να μην γίνεται να μην τις διασταυρώνει»). Three tabs:
     Όλες οι μάρκες        every brand of both catalogs with HOW SURE the program is it is a brand and FROM WHERE
                           (registry checked with sources, official site, internet: own site + ≥2 independent shops,
                           supplier) — lib/brandview.js. Nothing is «Διασταυρωμένη» without outside proof.
     Τι βρήκε το πρόγραμμα per brand, what OUR catalogs and registry say (field, spellings, kinds, registry, findings),
                           next to the internet; the findings' decisions (App.panels.brands) in a fold on top
     Τι βρήκε το internet  per brand, what the searches showed (own site, shops per kind, what was asked) next to the
                           program, grouped by Διαφωνούν / Μισά στοιχεία / Συμφωνούν (lib/brandview.compare)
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
        POST('/api/brands/check-next', { all: true }).then((r) => {
          if (!r.job) { toast(r.text); if (b) b.disabled = false; return; }
          toast(r.text, { ms: 9000 });
          watchJob(r.job, { done: () => { toast('Η διασταύρωση τελείωσε.'); if (b) b.disabled = false; reloadQuiet(); } });
        }).catch((e) => { if (b) b.disabled = false; fail(e); });
      };
      clear(head).appendChild(pageHead('Μάρκες', 'Ποιες είναι πραγματικά μάρκες, ποιο είναι το επίσημο site τους και ποια καταστήματα τις πουλάνε. «Με απόδειξη» μόνο με εξωτερικές πηγές· τίποτα δεν αλλάζει στα sites χωρίς το κλικ σου.',
        [btn('Διασταύρωσε όλες τώρα', { cls: 'primary', icon: 'search', title: 'Ψάχνει στο internet ΟΛΕΣ τις μάρκες χωρίς απόδειξη ή χωρίς επίσημο site, μία-μία· η πρόοδος στη μπάρα, «Σταμάτα» το σταματά' }, crossNow)]));

      const drawTabs = () => {
        clear(tabs);
        const badge = { all: ov ? (ov.counts.conflict + ov.counts.notbrand + ov.counts.notfound + ov.counts.partial) : 0,
          found: ov ? ov.items.filter((x) => x.issues.length).length : 0, web: ov ? ov.items.filter((x) => x.cmp && x.cmp.state === 'disagree').length : 0 };
        for (const [k, l] of TABS) tabs.appendChild(h('button', { role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; App.keep({ t: tab, l: lvl, q }); drawTabs(); show(); } }, l, badge[k] ? h('span', { class: 'badge' }, fmt.num(badge[k])) : null));
      };
      // (11/12 «πιο συγκεκριμένα, εύκολα και ευδιάκριτα») four plain groups instead of eight tiles: one bar, and the groups
      //  as buttons that filter the list (only the ones that have brands)
      const GROUPS = [
        ['look', 'Θέλουν τη ματιά σου', 'warn', ['conflict', 'partial'], 'Μία μόνο πηγή ή πηγές που διαφωνούν: διάλεξε εσύ.'],
        ['bad', 'Μάλλον δεν είναι μάρκες', 'crit', ['notbrand', 'notfound'], 'Λέξη του τίτλου, υλικό ή μοντέλο στο πεδίο μάρκας.'],
        ['todo', 'Δεν ελέγχθηκαν ακόμα', 'none', ['unchecked', 'error'], 'Στη σειρά ελέγχου: 5 κάθε ώρα, ή όλες με «Διασταύρωσε όλες τώρα».'],
        ['sure', 'Με απόδειξη', 'ok', ['verified', 'person'], 'Δικό της site και ανεξάρτητα καταστήματα, το μητρώο ελεγμένο, ή δική σου απόφαση.'],
      ];
      // (14/12) the brand's official site, from the registry (a person / the seed) or found by the check (to confirm)
      const siteOf = (x) => {
        if (x.level === 'notbrand') return null;
        if ((x.official || []).length) return { host: x.official[0], url: 'https://' + x.official[0], reg: true };
        const o = x.cmp && x.cmp.web && x.cmp.web.official; // (a site the person said «no» to is left out there)
        return o ? { host: o.host, url: o.url || 'https://' + o.host, cand: true, probed: !!o.probed } : null;
      };
      const SITE_F = { 'site-cand': 'Επίσημο site προς επιβεβαίωση', 'site-none': 'Χωρίς επίσημο site' };
      const inLvl = (x) => {
        if (!lvl) return true;
        if (lvl === 'site-cand') { const s = siteOf(x); return !!s && !!s.cand; }
        if (lvl === 'site-none') return x.level !== 'notbrand' && !siteOf(x);
        return x.level === lvl || (GROUPS.find((g) => g[0] === lvl) || [, , , []])[3].includes(x.level);
      };
      const lvlLabel = () => { const g = GROUPS.find((x) => x[0] === lvl); return SITE_F[lvl] || (g ? g[1] : ov && ov.levels[lvl] ? ov.levels[lvl].label : lvl); };
      const setLvl = (k) => { lvl = lvl === k ? '' : k; tab = 'all'; App.keep({ t: tab, l: lvl, q }); drawTabs(); show(); drawStats(); };
      const drawStats = () => {
        clear(stats);
        if (!ov) return;
        const c = ov.counts;
        const n = (g) => g[3].reduce((a, k) => a + (c[k] || 0), 0);
        const sure = n(GROUPS[3]), pct = ov.total ? Math.round((100 * sure) / ov.total) : 0;
        const real = ov.items.filter((x) => x.level !== 'notbrand');
        const sites = real.map(siteOf);
        const reg = sites.filter((s) => s && s.reg).length, cand = sites.filter((s) => s && s.cand).length, none = sites.filter((s) => !s).length;
        const sitePct = real.length ? Math.round((100 * (reg + cand)) / real.length) : 0;
        const ring = (v, tone) => { const r = h('span', { class: 'bk-ring bk-ring-' + tone, 'aria-hidden': 'true' }, h('b', null, v + '%')); r.style.setProperty('--v', String(v)); return r; };
        const fbtn = (k, label, num, tone) => h('button', { type: 'button', class: 'sb-g sb-g-' + tone + (lvl === k ? ' on' : ''), 'aria-pressed': String(lvl === k), onclick: () => setLvl(k) }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sb-g-l' }, label), h('b', null, fmt.num(num)));
        stats.appendChild(h('section', { class: 'bk-hero' },
          h('div', { class: 'panel bk-kpi' },
            h('div', { class: 'bk-kpi-top' }, ring(pct, 'ok'),
              h('div', { class: 'bk-kpi-what' }, h('span', { class: 'bk-eyebrow' }, 'Διασταύρωση'), h('b', null, `${fmt.num(sure)} από ${fmt.pl(fmt.num(ov.total), 'μάρκες')} με απόδειξη`),
                h('span', { class: 'faint' }, fmt.pl(fmt.num(ov.products), 'προϊόντα') + (ov.due ? ` · ${fmt.num(ov.due)} στη σειρά ελέγχου` : '')))),
            h('div', { class: 'sb-bar', role: 'img', 'aria-label': GROUPS.map((g) => `${g[1]} ${n(g)}`).join(', ') },
              [GROUPS[3], GROUPS[0], GROUPS[2], GROUPS[1]].filter((g) => n(g)).map((g) => h('i', { class: 'sb-' + g[2], style: { flexGrow: String(n(g)) } }))),
            h('div', { class: 'sb-groups' }, GROUPS.filter((g) => n(g) || lvl === g[0]).map((g) => h('button', { type: 'button', class: 'sb-g sb-g-' + g[2] + (lvl === g[0] ? ' on' : ''), 'aria-pressed': String(lvl === g[0]), title: g[4], onclick: () => setLvl(g[0]) },
              h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sb-g-l' }, g[1]), h('b', null, fmt.num(n(g))))))),
          real.length ? h('div', { class: 'panel bk-kpi bk-kpi-site' },
            h('div', { class: 'bk-kpi-top' }, ring(sitePct, 'info'),
              h('div', { class: 'bk-kpi-what' }, h('span', { class: 'bk-eyebrow' }, 'Επίσημο site'), h('b', null, `${fmt.num(reg + cand)} από ${fmt.pl(fmt.num(real.length), 'μάρκες')}`),
                h('span', { class: 'faint' }, 'Από αναζήτηση και ανοίγοντας τις πιθανές διευθύνσεις (μάρκα.com, .de, .eu…).'))),
            h('div', { class: 'sb-groups' }, cand ? fbtn('site-cand', 'Θέλουν το «ναι» σου', cand, 'warn') : null, none ? fbtn('site-none', 'Δεν βρέθηκε ακόμα', none, 'none') : null, reg ? h('span', { class: 'bk-kpi-note' }, `✓ ${fmt.num(reg)} στο μητρώο`) : null)) : null));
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
            const sec = h('section', { class: 'bd-sec' }, h('div', { class: 'fx-grp bk-grp' }, h('i', { class: 'bk-dot bk-dot-' + g[2], 'aria-hidden': 'true' }), h('b', null, g[1]), h('span', { class: 'fx-grp-n sb-n-' + g[2] }, fmt.num(gr.length)), h('span', { class: 'faint' }, g[4])));
            const box = h('div', { class: 'bk-grid' });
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
      // ---- (11/12 «αυτά ήθελα: Τι βρήκε το πρόγραμμα / Τι βρήκε το internet») one brand, the two sides together ----
      const link = (url, text) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(url); } }, text);
      const OK_IC = { yes: '✓', no: '✗', maybe: '?' };
      const STATE = { disagree: ['Διαφωνούν', 'crit'], partial: ['Μισά στοιχεία', 'warn'], agree: ['Συμφωνούν', 'ok'], none: ['Δεν ψάχτηκε ακόμα', ''] };
      const progList = (c) => h('ul', { class: 'bc-ul bc-prog' }, c.prog.map((l) => h('li', { class: 'bc-p bc-p-' + l.kind }, (SRC_IC[l.kind] || (l.kind === 'issue' ? '⚠' : '•')) + ' ', l.url ? link(l.url, l.text) : l.text)));
      const webList = (c) => {
        const w = c.web;
        if (!w) return h('p', { class: 'faint' }, 'Δεν έχει ψαχτεί ακόμα στο internet. Μπαίνει στη σειρά ελέγχου (5 κάθε ώρα) ή πάτα «Ψάξε στο internet».');
        return h('div', { class: 'bc-web' },
          h('div', null, h('span', { class: 'pill sm ' + (VCLS[w.verdict] || '') }, w.label), ' ', h('span', { class: 'faint' }, when(w.at) + (w.checks > 1 ? ` · ${w.checks} έλεγχοι` : ''))),
          w.official ? h('div', null, '🏷 Δικό της site: ', link(w.official.url, w.official.host)) : h('div', { class: 'faint' }, '🏷 Δικό της site: δεν βρέθηκε'),
          w.shops.length ? h('div', null, `🛒 ${w.nShops} ${w.nShops === 1 ? 'κατάστημα την πουλάει' : 'καταστήματα την πουλούν'}:`,
            h('ul', { class: 'bc-ul' }, w.shops.slice(0, 8).map((sh) => h('li', null, link(sh.url, sh.host), sh.kinds.length ? h('span', { class: 'faint' }, ' · ' + sh.kinds.join(', ')) : null, sh.model ? h('span', { class: 'pill sm ok' }, 'δικό μας μοντέλο') : null, sh.earlier ? h('span', { class: 'faint' }, ' (παλιότερος έλεγχος)') : null))),
            w.nShops > 8 ? h('div', { class: 'faint' }, `και ${w.nShops - 8} ακόμα`) : null) : h('div', { class: 'faint' }, '🛒 Κανένα ανεξάρτητο κατάστημα'),
          w.mentions ? h('div', { class: 'faint' }, `📰 ${w.mentions} αναφορές (ειδήσεις / άρθρα — δεν μετράνε ως καταστήματα)`) : null,
          w.asked.length ? h('details', { class: 'bc-asked' }, h('summary', { class: 'faint' }, `Τι ρωτήθηκε (${w.asked.length} αναζητήσεις)`),
            h('ul', { class: 'bc-ul faint' }, w.asked.map((a) => h('li', null, a.q, ' → ', a.error ? 'καμία απάντηση' : `${a.n} αποτελέσματα`)))) : null);
      };
      const cmpBlock = (x, ctx, one) => {
        const c = x.cmp;
        // (14/12 «ένα κουμπί έρευνας») inside a brand card the card's own «Ψάξε στο internet» is the only one
        const cacts = one ? c.acts.filter((a) => a.do !== 'brandcheck' && !(a.do === 'brand' && a.body && a.body.verdict === 'official')) : c.acts;
        return h('div', { class: 'bc' },
          h('div', { class: 'bc-cols' },
            h('div', { class: 'bc-col' }, h('div', { class: 'bc-h' }, '🧮 Τι βρήκε το πρόγραμμα'), progList(c)),
            h('div', { class: 'bc-col' }, h('div', { class: 'bc-h' }, '🌐 Τι βρήκε το internet'), webList(c))),
          c.lines.length ? h('div', { class: 'bc-lines' }, h('div', { class: 'bc-h' }, 'Σύγκριση'), c.lines.map((l) => h('div', { class: 'bc-line ' + l.ok }, h('b', { 'aria-hidden': 'true' }, OK_IC[l.ok]), ' ', l.text))) : null,
          cacts.length ? h('div', { class: 'bd-act' }, App.acts.bar(cacts, ctx)) : null);
      };
      const cmpCard = (x, open, mode) => {
        const ctx = { refresh: () => refreshCard(x.key) };
        const st = STATE[x.cmp.state];
        const more = h('div', { class: 'bd-more', hidden: !open }, cmpBlock(x, ctx));
        const tog = () => { more.hidden = !more.hidden; };
        return h('div', { class: 'pn-card bd-card bc-card bc-' + x.cmp.state, 'data-k': x.key, 'data-mk': mode === 'prog' ? 'prog' : 'web' },
          h('div', { class: 'pn-head', role: 'button', tabindex: '0', style: { cursor: 'pointer' }, onclick: tog, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } } },
            h('b', null, x.name), mode === 'prog' ? h('span', { class: 'pill sm ' + (x.cls || ''), title: x.why }, x.label) : h('span', { class: 'pill sm ' + st[1] }, st[0]),
            h('span', { class: 'faint' }, [x.sf ? `SF ${fmt.num(x.sf)}` : '', x.st ? `ST ${fmt.num(x.st)}` : ''].filter(Boolean).join(' · ')),
            // the first line that matters, readable without opening
            mode === 'prog' ? h('span', { class: 'faint bc-first' }, [x.issues.length ? '⚠ ' + x.issues.map((i) => i.label).join(' · ') : '', (x.kinds || []).length ? 'Είδη: ' + x.kinds.map((k) => `${k.gr} ${k.n}`).join(', ') : '', x.spellings.length > 1 ? `${x.spellings.length} γραφές` : ''].filter(Boolean).join(' · '))
            : x.cmp.lines.length ? h('span', { class: 'faint bc-first' }, (x.cmp.lines.find((l) => l.ok === 'no') || x.cmp.lines.find((l) => l.ok === 'maybe') || x.cmp.lines[0]).text) : null,
            h('span', { class: 'bd-chev', 'aria-hidden': 'true' }, '▾')),
          more);
      };
      const searchBox = (redraw) => {
        const el = h('input', { type: 'search', class: 'bd-search', placeholder: 'Αναζήτηση μάρκας…', value: q, 'aria-label': 'Αναζήτηση μάρκας' });
        el.addEventListener('input', App.debounce(() => { q = el.value; App.keep({ t: tab, l: lvl, q }); redraw(); }, 250));
        return el;
      };
      const byQ = (x) => { const k = q.trim().toUpperCase(); return !k || x.name.includes(k) || x.spellings.some((s) => s.name.includes(k)); };
      const groupList = (list, groups, mk) => {
        clear(list);
        let any = false;
        for (const [label, why, rows, open] of groups) {
          if (!rows.length) continue;
          any = true;
          const sec = h('section', { class: 'bd-sec' }, h('div', { class: 'fx-grp' }, h('b', null, label), h('span', { class: 'fx-grp-n' }, fmt.num(rows.length)), h('span', { class: 'faint' }, why)));
          const box = h('div', { class: 'bd-list' });
          sec.appendChild(box);
          rows.slice(0, 40).forEach((x, i) => box.appendChild(mk(x, open && i < 3)));
          if (rows.length > 40) sec.appendChild(btn(`Δείξε και τις υπόλοιπες ${fmt.num(rows.length - 40)}`, { cls: 'sm ghost' }, (e) => { rows.slice(40).forEach((x) => box.appendChild(mk(x, false))); e.currentTarget.remove(); }));
          list.appendChild(sec);
        }
        if (!any) list.appendChild(h('div', { class: 'pn-empty' }, 'Καμία μάρκα με αυτά τα φίλτρα.'));
      };

      // ---- Τι βρήκε το πρόγραμμα: what OUR catalogs and registry say of each brand, and the findings that need a decision ----
      const found = () => {
        const wrap = h('div', { class: 'stack s' });
        const list = h('div', { class: 'pn-list' });
        const draw = () => {
          const rows = ov.items.filter(byQ);
          const issues = rows.filter((x) => x.issues.length);
          const spell = rows.filter((x) => !x.issues.length && x.spellings.length > 1);
          const rest = rows.filter((x) => !x.issues.length && x.spellings.length <= 1);
          groupList(list, [
            ['Με ευρήματα', 'Λάθος πεδίο, άγνωστη μάρκα στους τίτλους, ίδια μάρκα με άλλη γραφή…', issues, true],
            ['Γράφεται με πολλούς τρόπους', 'Η ίδια μάρκα με διαφορετική γραφή στο πεδίο μάρκας.', spell, false],
            ['Οι υπόλοιπες', 'Τι ξέρει το πρόγραμμα από τους καταλόγους και το μητρώο.', rest, false]], (x, o) => cmpCard(x, o, 'prog'));
        };
        wrap.append(h('p', { class: 'faint' }, 'Ό,τι ξέρει το πρόγραμμα από τους ΔΙΚΟΥΣ μας καταλόγους (πεδίο μάρκας, τίτλοι, είδη) και το μητρώο, δίπλα σε ό,τι βρήκε το internet. Άνοιξε μια μάρκα για να δεις τις δύο πλευρές και τη σύγκριση.'),
          searchBox(draw),
          h('details', { class: 'panel bc-tool' }, h('summary', null, h('b', null, 'Ευρήματα που θέλουν απόφαση'), h('span', { class: 'faint' }, ' — ένα κουμπί ανά απόφαση')), App.panels.brands()),
          list);
        draw();
        return wrap;
      };

      // ---- Τι βρήκε το internet: per brand, what the searches showed next to the program, where they (dis)agree ----
      const web = () => {
        const wrap = h('div', { class: 'stack s' });
        const list = h('div', { class: 'pn-list' });
        const draw = () => {
          const rows = ov.items.filter(byQ);
          const of = (k) => rows.filter((x) => x.cmp.state === k);
          groupList(list, [
            ['Διαφωνούν', 'Το πρόγραμμα και το internet λένε άλλα: θέλει τη ματιά σου.', of('disagree'), true],
            ['Μισά στοιχεία', 'Λίγες πηγές, ή κάποιο είδος μας δεν βρέθηκε ακόμα σε κατάστημα.', of('partial'), false],
            ['Συμφωνούν', 'Δικό της site και ανεξάρτητα καταστήματα, όπως λέει και το πρόγραμμα.', of('agree'), false]], cmpCard);
          const none = of('none').length;
          if (none) list.appendChild(h('div', { class: 'note' }, `${fmt.pl(fmt.num(none), 'μάρκες')} δεν έχουν ψαχτεί ακόμα στο internet (5 κάθε ώρα). `, btn('Διασταύρωσε όλες τώρα', { cls: 'sm primary', icon: 'search' }, crossNow)));
        };
        wrap.append(h('p', { class: 'faint' }, 'Για κάθε μάρκα: τι βρήκαν οι αναζητήσεις (δικό της site, καταστήματα που την πουλάνε ανά είδος, τι ρωτήθηκε) δίπλα σε ό,τι ξέρει το πρόγραμμα. Μετράνε μόνο ανεξάρτητα καταστήματα· marketplaces, σύγκριση τιμών, ειδήσεις και τα δικά μας sites όχι.'), searchBox(draw), list);
        draw();
        // names checked from the titles (not in any brand field yet)
        GET('/api/brands/checks').then((checks) => {
          const sqk = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9\u0370-\u03ff]/g, '');
          const known = new Set(ov.items.flatMap((x) => [x.key, sqk(x.name)].concat(x.spellings.map((sp) => sqk(sp.name)))));
          const extra = checks.filter((r) => !known.has(r.key) && !known.has(sqk(r.name)));
          if (!extra.length) return;
          wrap.appendChild(h('section', { class: 'bd-sec' }, h('div', { class: 'fx-grp' }, h('b', null, 'Ελέγχθηκαν από τους τίτλους'), h('span', { class: 'fx-grp-n' }, fmt.num(extra.length)), h('span', { class: 'faint' }, 'Ονόματα που βρήκε το πρόγραμμα στους τίτλους, όχι ακόμα στο πεδίο μάρκας.')),
            h('div', { class: 'pn-list' }, extra.slice(0, 60).map((r) => h('div', { class: 'pn-card' },
              h('div', { class: 'pn-head' }, h('b', null, r.name), h('span', { class: 'pill sm ' + (VCLS[r.verdict] || '') }, r.label), h('span', { class: 'faint' }, when(r.at)), r.official ? link(r.official.url, '🏷 ' + r.official.host) : null),
              h('div', { class: 'faint' }, (r.why || []).join(' · ')),
              (r.shops || []).length ? h('div', { class: 'faint' }, 'Καταστήματα: ', r.shops.slice(0, 6).map((sh, i) => [i ? ', ' : '', link(sh.url, sh.host)])) : null)))));
        }).catch(() => {});
        return wrap;
      };

      // ---- (14/12 «οπτικά καλύτερο όλη τη σελίδα») one card per brand: who it is, its official site up front, the proof ----
      const toneOf = (x) => (GROUPS.find((g) => g[3].includes(x.level)) || [, , 'none'])[2];
      const initials = (name) => { const w = String(name).split(/[\s\-&./]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : String(name).replace(/[^A-Z0-9Α-Ω]/gi, '').slice(0, 2)).toUpperCase(); };
      const ext = (url, text, cls) => h('a', { href: url, class: cls || '', target: '_blank', rel: 'noopener', onclick: (e) => { e.preventDefault(); App.openUrl(url); } }, text, App.icon('ext', 'bk-ext'));
      const card = (x, open) => {
        const ctx = { refresh: () => refreshCard(x.key) };
        const tone = toneOf(x), site = siteOf(x), w = x.cmp && x.cmp.web;
        const more = h('div', { class: 'bk-more', hidden: !open });
        const el = h('article', { class: 'bk-card bk-t-' + tone + (open ? ' open' : ''), 'data-k': x.key, 'data-mk': 'all' });
        const toggle = () => { more.hidden = !more.hidden; el.classList.toggle('open', !more.hidden); if (!more.hidden && !more.firstChild) fill(); };
        // the pill only where the group heading does not already say it
        const pill = ['conflict', 'notbrand', 'notfound', 'error'].includes(x.level) ? h('span', { class: 'pill sm ' + (x.cls || ''), title: x.why }, x.label) : null;
        const where = [x.sf ? `SF ${fmt.num(x.sf)}` : '', x.st ? `ST ${fmt.num(x.st)}` : ''].filter(Boolean).join(' · ');
        // its official site: the registry's / found and waiting for the person's yes / not found yet
        // a brand the internet proved and the registry does not know yet: ONE yes registers it with its site
        const newBrand = !!(x.check && x.check.verdict === 'verified' && x.level !== 'person' && !x.sources.some((s2) => s2.kind === 'registry' || s2.kind === 'person'));
        let siteRow = null;
        // (14/12 «κουμπί ότι δεν είναι αυτό το site αυτής της μάρκας») every site, the registry's too, can be refused (undoable)
        const notSite = { do: 'brand', body: { verdict: 'official-no', names: [x.name], site: site ? site.host : '' }, label: 'Όχι, δεν είναι', ghost: true, done: `Καταγράφηκε: το ${site ? site.host : ''} ΔΕΝ είναι το site της ${x.name} — δεν θα ξαναπροταθεί.` };
        if (site && site.reg) siteRow = h('div', { class: 'bk-site is-reg' }, App.icon('tag', 'bk-site-ic'), h('span', { class: 'bk-site-l' }, 'Επίσημο site'), ext(site.url, site.host, 'bk-site-a'), h('span', { class: 'bk-tag ok' }, '✓ μητρώο'),
          h('button', { type: 'button', class: 'bk-no', title: 'Δεν είναι αυτό το site της μάρκας', onclick: (e) => App.acts.run(notSite, ctx, e) }, 'Δεν είναι αυτό'));
        else if (site) siteRow = h('div', { class: 'bk-site is-cand' }, App.icon('tag', 'bk-site-ic'), h('span', { class: 'bk-site-l' }, site.probed ? 'Βρέθηκε (το άνοιξε το πρόγραμμα)' : 'Βρέθηκε στο internet'), ext(site.url, site.host, 'bk-site-a'),
          App.acts.bar([newBrand ? { do: 'brand', body: { verdict: 'same', known: true, names: [x.name], canon: x.name, rel: 'alias', source: site.url, site: site.url }, label: 'Ναι, είναι το επίσημο', primary: true, title: 'Καταχωρεί τη μάρκα στο μητρώο με αυτό το επίσημο site', done: `Καταχωρήθηκε: ${x.name} με επίσημο site ${site.host}.` }
            : { do: 'brand', body: { verdict: 'official', names: [x.name], site: site.host }, label: 'Ναι, είναι το επίσημο', primary: true, done: `Καταγράφηκε: ${site.host} = επίσημο site της ${x.name}.` }, notSite], ctx));
        else if (!['notbrand', 'notfound'].includes(x.level)) siteRow = h('div', { class: 'bk-site is-none' }, App.icon('tag', 'bk-site-ic'), h('span', { class: 'bk-site-l' }, 'Επίσημο site'), h('span', { class: 'faint' }, x.check && x.check.verdict !== 'error' ? 'δεν βρέθηκε ακόμα — το ξαναψάχνει μόνο του' : 'δεν ψάχτηκε ακόμα'));
        // the proof in short (each said once): shops, our kinds, the supplier, spellings, findings
        const facts = [];
        if (w && w.nShops) facts.push(h('span', { class: 'bk-fact' }, '🛒 ', h('b', null, fmt.num(w.nShops)), w.nShops === 1 ? ' κατάστημα' : ' καταστήματα'));
        if (w && w.withModel) facts.push(h('span', { class: 'bk-fact ok' }, `✓ ${w.withModel} με δικό μας μοντέλο`));
        const sup = x.sources.find((s2) => s2.kind === 'supplier');
        if (sup) facts.push(h('span', { class: 'bk-fact', title: sup.text }, '🚚 αντιπρόσωπος'));
        if (x.spellings.length > 1) facts.push(h('span', { class: 'bk-fact warn', title: x.spellings.map((sp) => `${sp.name} (${sp.n})`).join(' · ') }, `${x.spellings.length} γραφές`));
        if (x.issues.length) facts.push(h('span', { class: 'bk-fact warn', title: x.issues.map((i) => i.label).join(' · ') }, '⚠ ', fmt.pl(String(x.issues.length), 'ευρήματα')));
        const kinds = (x.kinds || []).slice(0, 3).map((k) => h('span', { class: 'bk-kind' }, k.gr, h('i', null, fmt.num(k.n))));
        // ONE research button per brand (14/12); «Καταχώρησε» only when the internet proved it and the registry does not know it
        const acts = [];
        if (!['notbrand', 'verified', 'person'].includes(x.level) || (x.cmp && x.cmp.state === 'disagree') || (x.level !== 'notbrand' && !site)) acts.push({ do: 'brandcheck', name: x.name, label: x.check ? 'Ψάξε ξανά' : 'Ψάξε στο internet', primary: ['partial', 'conflict'].includes(x.level) || (x.cmp && x.cmp.state === 'disagree') });
        // (14/12 «κουμπί ότι δεν είναι αυτή η μάρκα») the person's word, undoable: no more searches, shown with the not-brands
        if (x.personNot) acts.push({ do: 'brand', body: { verdict: 'undo', id: x.personNot, names: [x.name] }, label: 'Είναι μάρκα (αναίρεση)', ghost: true, done: `«${x.name}» ξανά στις μάρκες.` });
        else if (x.level !== 'notbrand') acts.push({ do: 'brand', body: { verdict: 'ignore', names: [x.name], sec: 'notBrand' }, label: 'Δεν είναι μάρκα', ghost: true, done: `Καταγράφηκε: «${x.name}» δεν είναι μάρκα — δεν ψάχνεται πια.` });
        if (newBrand && !(site && site.cand)) acts.push({ do: 'brand', body: { verdict: 'same', known: true, names: [x.name], canon: x.name, rel: 'alias', source: x.check.official ? x.check.official.url : '', site: x.check.official ? x.check.official.url : '' }, label: 'Καταχώρησε στο μητρώο', done: `Καταχωρήθηκε: ${x.name}.` });
        el.append(...[
          h('header', { class: 'bk-head' }, h('span', { class: 'bk-mono', 'aria-hidden': 'true' }, initials(x.name)),
            h('div', { class: 'bk-id' }, h('h3', null, x.name), h('span', { class: 'bk-meta' }, fmt.pl(fmt.num(x.n), 'προϊόντα') + (where ? ' · ' + where : ''))), pill),
          siteRow,
          facts.length || kinds.length ? h('div', { class: 'bk-facts' }, ...facts, ...kinds) : null,
          h('footer', { class: 'bk-foot' }, App.acts.bar(acts, ctx),
            h('button', { type: 'button', class: 'bk-more-b', 'aria-expanded': String(!!open), onclick: (e) => { toggle(); e.currentTarget.setAttribute('aria-expanded', String(!more.hidden)); } }, 'Λεπτομέρειες', App.icon('chev', 'bk-chev'))),
          more].filter(Boolean));
        // the detail, built when opened: how it is written, the two sides, the products
        const fill = () => more.append(...[
          x.spellings.length > 1 ? h('p', null, h('b', null, 'Γραφές στο πεδίο μάρκας: '), x.spellings.map((sp) => `${sp.name} (${sp.n})`).join(' · ')) : null,
          x.titleOnly ? h('p', { class: 'faint' }, `${fmt.pl(fmt.num(x.titleOnly), 'προϊόντα')} την έχουν μόνο από τον τίτλο (κενό πεδίο μάρκας).`) : null,
          cmpBlock(x, ctx, true),
          x.issues.length ? h('p', null, h('b', null, 'Ευρήματα: '), x.issues.map((i) => i.label).join(' · ')) : null,
          h('div', { class: 'faint' }, 'Προϊόντα: ', x.examples.map((e, i) => [i ? ' · ' : '', h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); App.openProduct(e.site, e.id); } }, String(e.name).slice(0, 50))]),
            ' ', h('a', { href: '#/products?site=' + (x.sf ? 'sf' : 'st') + '&brand=' + encodeURIComponent(x.spellings[0] ? x.spellings[0].name : x.name) }, 'όλα →'))].filter(Boolean));
        if (open) fill();
        return el;
      };

      // (14/12 «κάνει ρεφρές σε μερικά σημεία όταν κάνω αλλαγές και χάνομαι») after a click only THAT card is drawn again,
      // in its place, open if it was open; the counts on top follow quietly — the list and the scroll stay where they are
      const MK = { all: (x, o) => card(x, o), prog: (x, o) => cmpCard(x, o, 'prog'), web: (x, o) => cmpCard(x, o) };
      const fetchOv = async () => { ov = await GET('/api/brands/overview', null, { quiet: true }); drawStats(); drawTabs(); };
      const refreshCard = async (key) => {
        try { await fetchOv(); } catch (e) { fail(e); return; }
        const x = ov.items.find((i) => i.key === key);
        for (const old of body.querySelectorAll('[data-k]')) {
          if (old.getAttribute('data-k') !== key) continue;
          if (!x) { old.classList.add('bk-gone'); continue; }
          const nw = MK[old.getAttribute('data-mk')] ? MK[old.getAttribute('data-mk')](x, old.classList.contains('open') || (old.querySelector('.bd-more') && !old.querySelector('.bd-more').hidden)) : null;
          if (!nw) continue;
          old.replaceWith(nw);
          nw.classList.add('bk-flash');
        }
      };
      const reloadQuiet = async () => {
        try { await fetchOv(); } catch (e) { fail(e); return; }
        App.keepPlace(() => show());
      };

      const show = () => {
        clear(body);
        if (!ov) { body.appendChild(h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Διαβάζω όλες τις μάρκες…')); return; }
        body.appendChild(tab === 'found' ? found() : tab === 'web' ? web() : all());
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
