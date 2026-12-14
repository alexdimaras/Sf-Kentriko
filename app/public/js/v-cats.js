/* Κατηγορίες — a screen of its own (10/12 «ΜΑΡΚΕΣ και κατηγορίες… σε ξεχωριστές κατηγορίες που θα φαίνεται τι βρίσκει
   το πρόγραμμα… και τις κατηγορίες τις περιγραφές να τις φτιάχνει καλά»). Tabs:
     Όλες οι κατηγορίες   the whole tree of a site with what the program found for each one (lib/catview.js): a brand's
                          category (which brand, cross-checked or not) or a kind's, products, description, same twice,
                          subcategories waiting
     Περιγραφές           the ready texts (lib/catdesc.js, only our own words and facts, each with its source)
     Ίδιες / παρόμοιες    lib/catmerge.js
     Νέες υποκατηγορίες   lib/catstructure.js
   The decisions go through the same panels and approvals as before (App.panels); nothing is written to a site. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, pageHead, sitePill, seg, siteName } = App;
  const TABS = [['tree', 'Όλες οι κατηγορίες'], ['desc', 'Περιγραφές'], ['merge', 'Ίδιες / παρόμοιες'], ['newcats', 'Νέες υποκατηγορίες']];
  const DESC = { has: ['έχει περιγραφή', 'ok'], done: ['περιγραφή περασμένη', 'ok'], approved: ['εγκρίθηκε — μένει η επικόλληση', 'warn'], none: ['χωρίς περιγραφή', 'warn'], empty: ['—', ''] };
  const FILTERS = [['', 'Όλες'], ['nodesc', 'Χωρίς περιγραφή'], ['brand', 'Κατηγορίες μάρκας'], ['issues', 'Με ευρήματα']];

  App.views.categories = {
    async render(main, p) {
      let tab = TABS.some(([k]) => k === p.t) ? p.t : 'tree';
      let site = p.site === 'st' ? 'st' : 'sf';
      let filter = FILTERS.some(([k]) => k === p.f) ? p.f : '';
      let q = p.q || '';
      const keepIt = () => App.keep({ t: tab, site, f: filter, q });
      const head = h('div'), stats = h('div'), tabs = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', { class: 'stack' });
      main.append(head, stats, tabs, body);
      clear(head).appendChild(pageHead('Κατηγορίες', 'Όλο το δέντρο κατηγοριών κάθε site και τι βρήκε το πρόγραμμα για καθεμία: αν είναι κατηγορία μάρκας (και αν η μάρκα έχει διασταυρωθεί) ή είδους, πόσα προϊόντα έχει, αν έχει περιγραφή, αν υπάρχει δεύτερη ίδια, αν περιμένουν νέες υποκατηγορίες. Οι περιγραφές γράφονται ΜΟΝΟ από δικά σας κείμενα και στοιχεία, με πηγή ανά πρόταση.',
        [seg([['sf', siteName('sf')], ['st', siteName('st')]], site, (v) => { site = v; keepIt(); ov = null; load(); })]));
      let ov = null;
      const go = (t, f) => { tab = t; if (f != null) filter = f; keepIt(); drawTabs(); show(); };
      // (11/12 «πιο εύκολα και ευδιάκριτα») the tabs say only where you are; HOW MANY wait is said once, on the buttons
      //  of what to do in the summary above
      const drawTabs = () => {
        clear(tabs);
        for (const [k, l] of TABS) tabs.appendChild(h('button', { role: 'tab', 'aria-selected': String(tab === k), onclick: () => go(k) }, l));
      };
      const drawStats = () => {
        clear(stats);
        if (!ov) return;
        const c = ov.counts;
        const pct = c.total ? Math.round((100 * c.hasDesc) / c.total) : 0;
        const todo = [
          [c.noDesc, 'Χωρίς περιγραφή', 'warn', () => go('desc')],
          [c.approved, 'Εγκρίθηκαν — για επικόλληση', 'ok', () => go('desc')],
          [c.dup, 'Ίδιες / παρόμοιες', 'crit', () => go('merge')],
          [c.newSubs, 'Νέες υποκατηγορίες', 'warn', () => go('newcats')],
          [c.empty, 'Άδειες', 'none', () => go('tree', 'issues')],
        ].filter(([n]) => n);
        stats.appendChild(h('div', { class: 'panel sb-hero' },
          h('div', { class: 'sb-top' }, h('span', { class: 'sb-pct' }, pct + '%'),
            h('div', { class: 'sb-what' }, h('b', null, 'των κατηγοριών έχουν περιγραφή'),
              h('span', { class: 'faint' }, `${fmt.num(c.hasDesc)} από ${fmt.num(c.total)} · ${fmt.num(c.kind)} είδους · ${fmt.num(c.brand)} μάρκας (${fmt.num(c.brandSure)} με διασταυρωμένη μάρκα)`))),
          h('div', { class: 'sb-bar', role: 'img', 'aria-label': `Με περιγραφή ${c.hasDesc}, εγκρίθηκαν ${c.approved}, χωρίς ${c.noDesc}` },
            [[c.hasDesc, 'ok'], [c.approved, 'warn'], [c.noDesc, 'none']].filter(([n]) => n).map(([n, k]) => h('i', { class: 'sb-' + k, style: { flexGrow: String(n) } }))),
          todo.length ? h('div', { class: 'sb-groups' }, h('span', { class: 'sb-lead faint' }, 'Τι περιμένει:'), todo.map(([n, l, k, fn]) => h('button', { type: 'button', class: 'sb-g sb-g-' + k, onclick: fn }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sb-g-l' }, l), h('b', null, fmt.num(n)), h('span', { class: 'sb-go', 'aria-hidden': 'true' }, '→'))))
            : h('div', { class: 'faint' }, '✓ Τίποτα δεν περιμένει στις κατηγορίες αυτού του site.')));
      };

      // ---- the tree ----
      const tree = () => {
        const wrap = h('div', { class: 'stack s' });
        const search = h('input', { type: 'search', placeholder: 'Αναζήτηση κατηγορίας…', value: q, 'aria-label': 'Αναζήτηση κατηγορίας' });
        const list = h('div', { class: 'ct-tree', role: 'list' });
        const draw = () => {
          clear(list);
          const k = q.trim().toUpperCase();
          const keep = (x) => (!k || x.path.toUpperCase().includes(k))
            && (filter !== 'nodesc' || x.desc === 'none') && (filter !== 'brand' || x.type === 'brand') && (filter !== 'issues' || x.flags.length);
          const rows = ov.items.filter(keep);
          const flat = !!(k || filter);
          if (!rows.length) { list.appendChild(h('div', { class: 'pn-empty' }, 'Καμία κατηγορία με αυτά τα φίλτρα.')); return; }
          for (const x of rows.slice(0, 600)) list.appendChild(row(x, flat));
          if (rows.length > 600) list.appendChild(h('p', { class: 'faint' }, `Φαίνονται 600 από ${fmt.num(rows.length)} — γράψε στην αναζήτηση.`));
        };
        search.addEventListener('input', App.debounce(() => { q = search.value; keepIt(); draw(); }, 250));
        wrap.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between' } }, search, seg(FILTERS, filter, (v) => { filter = v; keepIt(); draw(); })));
        wrap.appendChild(list);
        draw();
        return h('div', { class: 'panel' }, wrap);
      };
      const row = (x, flat) => {
        const d = DESC[x.desc] || DESC.empty;
        const detail = h('div', { class: 'ct-more', hidden: true });
        const open = () => {
          if (!detail.hidden) { detail.hidden = true; return; }
          clear(detail).append(...[
            h('div', { class: 'faint' }, x.path),
            h('p', null, x.type === 'brand' ? ['Κατηγορία μάρκας: ', h('b', null, x.brand), ' — ', h('span', { class: 'pill sm ' + (x.brandCls || '') }, x.brandLabel || 'δεν διασταυρώθηκε'), ' ', h('a', { href: '#/brands?q=' + encodeURIComponent(x.brand) }, 'δες τη μάρκα →')]
              : x.type === 'default' ? 'Η προεπιλεγμένη κατηγορία του WooCommerce (προϊόντα χωρίς κατηγορία).' : 'Κατηγορία είδους (δεν ανήκει σε μία μάρκα).'),
            h('p', null, `${fmt.pl(fmt.num(x.n), 'προϊόντα')} απευθείας · ${fmt.num(x.nAll)} μαζί με τις υποκατηγορίες` + (x.wc && x.wc !== x.nAll ? ` · το WooCommerce μετρά ${fmt.num(x.wc)}` : '')),
            x.flags.length ? h('div', { class: 'row tight' }, x.flags.map((f) => h('span', { class: 'pill sm ' + (f.cls || '') }, f.label))) : null,
            h('div', { class: 'row tight' },
              x.nAll ? btn('Τα προϊόντα της', { cls: 'sm', icon: 'arrow' }, () => App.go('products', { site, cat: x.id })) : null,
              x.desc === 'none' || x.desc === 'approved' ? btn(x.desc === 'approved' ? 'Το εγκεκριμένο κείμενο' : 'Έτοιμη περιγραφή', { cls: 'sm primary', icon: 'edit' }, () => { tab = 'desc'; keepIt(); drawTabs(); show(); }) : null,
              x.flags.some((f) => f.id === 'dup') ? btn('Ίδιες / παρόμοιες', { cls: 'sm' }, () => { tab = 'merge'; keepIt(); drawTabs(); show(); }) : null,
              x.flags.some((f) => f.id === 'new') ? btn('Νέες υποκατηγορίες', { cls: 'sm' }, () => { tab = 'newcats'; keepIt(); drawTabs(); show(); }) : null,
              x.edit ? btn('Άνοιξε στο WooCommerce', { cls: 'sm ghost', icon: 'ext' }, () => App.openUrl(x.edit)) : null)].filter(Boolean));
          detail.hidden = false;
        };
        return h('div', { class: 'ct-row' + (x.type === 'brand' ? ' ct-brand' : ''), role: 'listitem', style: { paddingLeft: (flat ? 0 : x.depth * 18) + 'px' } },
          h('div', { class: 'ct-line', role: 'button', tabindex: '0', onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } },
            h('span', { class: 'ct-name' }, flat ? x.path : x.name),
            x.type === 'brand' ? h('span', { class: 'pill sm ' + (x.brandCls || ''), title: 'Μάρκα: ' + (x.brandLabel || '') }, '🏷 ' + x.brand) : null,
            h('span', { class: 'faint ct-n' }, fmt.num(x.nAll)),
            x.desc !== 'empty' && !(x.desc === 'none' && ov && !ov.counts.hasDesc) ? h('span', { class: 'pill sm ' + d[1] }, d[0]) : null,
            x.flags.filter((f) => f.id !== 'empty' && f.id !== 'default').map((f) => h('span', { class: 'pill sm ' + (f.cls || '') }, f.label))),
          detail);
      };

      const show = () => {
        clear(body);
        if (tab === 'desc') body.appendChild(h('div', { class: 'panel' }, App.panels.desc({ site })));
        else if (tab === 'merge') body.appendChild(h('div', { class: 'panel' }, App.panels.merge({ site })));
        else if (tab === 'newcats') body.appendChild(h('div', { class: 'panel' }, App.panels.newcats({ sites: [site] })));
        else if (!ov) body.appendChild(h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Διαβάζω το δέντρο κατηγοριών…'));
        else body.appendChild(tree());
      };
      const load = () => App.keepPlace(() => load0()); /* (14/12 «χάνομαι») the reader's place kept */ const load0 = async () => {
        drawTabs(); show();
        try { ov = await GET('/api/categories/overview', { site }); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        drawStats(); drawTabs(); if (tab === 'tree') show();
      };
      load();
    },
  };
})();
