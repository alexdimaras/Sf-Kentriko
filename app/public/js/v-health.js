/* Υγεία καταλόγου — the real state of the whole catalog: what the program understands, what is wrong, what is missing,
   compared with the measurement before (29/11 master §12). (9/12 «μου είναι πολύ δύσκολο να κάνω αλλαγές… θέλω να
   κάνω ενέργεια από εδώ και να μην φαίνεται κάτω-κάτω χάλια») now in tabs, every finding decided HERE: the products of
   a figure open over the page with their proposals (Ναι / Όχι), the panels of the categories and the brands have their
   buttons (public/js/panels.js, acts.js). What is approved waits in Διορθώσεις for the file — nothing reaches a site. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, sitePill, watchJob } = App;
  const TREND = { better: ['▼ βελτίωση', 'ok'], worse: ['▲ επιδείνωση', 'crit'], same: ['= ίδιο', ''], none: ['πρώτη μέτρηση', ''], unknown: ['δεν μετρήθηκε', 'warn'] };
  const when = (t) => (t ? new Date(t).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—');
  const TABS = [['first', 'Τι να κάνω πρώτα'], ['cats', 'Κατηγορίες'], ['brands', 'Μάρκες'], ['all', 'Όλα τα νούμερα'], ['trust', 'Αξιοπιστία']];
  const CATS = [['merge', 'Ίδιες / παρόμοιες'], ['desc', 'Περιγραφές'], ['newcats', 'Νέες υποκατηγορίες']];
  const PANEL_TAB = { brands: ['brands'], newcats: ['cats', 'newcats'], merge: ['cats', 'merge'], desc: ['cats', 'desc'] };

  App.views.health = {
    async render(main, p) {
      const head = h('div'), hero = h('div'), tabs = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', { class: 'stack' });
      main.append(head, hero, tabs, body);
      let tab = TABS.some(([k]) => k === p.t) ? p.t : 'first';
      let sub = CATS.some(([k]) => k === p.s) ? p.s : 'merge';
      let v = null;
      const measure = () => POST('/api/catalog-health/measure', {}).then((job) => {
        toast('Μετράω όλο τον κατάλογο (λίγα δευτερόλεπτα έως 1–2 λεπτά)…');
        watchJob(job, { done: () => { toast('Η μέτρηση έγινε.'); load(); } });
      }).catch(fail);
      const showItems = (id, label) => App.panels.items(id, label, () => load());
      const openPanel = (name) => { const t = PANEL_TAB[name]; if (!t) return; tab = t[0]; if (t[1]) sub = t[1]; drawTabs(); show(); };
      const drawTabs = () => {
        clear(tabs);
        const cnt = (ids) => ids.reduce((a, id) => a + (((v && v.metrics) || []).find((m) => m.id === id) || {}).n || 0, 0);
        const badge = { first: (v && v.priority || []).length, cats: cnt(['cat-dup', 'cat-new']), brands: cnt(['pi-brand-find']) };
        for (const [k, l] of TABS) tabs.appendChild(h('button', { role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; App.keep({ t: tab, s: tab === 'cats' ? sub : '' }); drawTabs(); show(); } }, l, badge[k] ? h('span', { class: 'badge' + (k === 'first' ? ' coy' : '') }, fmt.num(badge[k])) : null));
      };

      // ---- Τι να κάνω πρώτα: ό,τι είναι ΛΑΘΟΣ πρώτα, μετά ό,τι είναι άγνωστο, μετά ό,τι λείπει — με κουμπί επί τόπου ----
      const first = () => {
        if (!(v.priority || []).length) return h('div', { class: 'pn-empty' }, '✓ Τίποτα επείγον: δες τα «Όλα τα νούμερα».');
        return h('div', { class: 'pn-list' }, v.priority.slice(0, 10).map((x, i) => h('div', { class: 'pn-card prio' },
          h('div', { class: 'pn-head' }, h('span', { class: 'prio-n' }, String(i + 1)), h('b', null, x.label), h('span', { class: 'pill sm warn' }, fmt.num(x.n))),
          h('div', { class: 'faint' }, x.why),
          App.acts.bar(x.acts, { list: () => showItems(x.id, x.label), panel: openPanel, refresh: () => load() }))));
      };
      // ---- Όλα τα νούμερα: κάθε πλακίδιο ανοίγει τα προϊόντα του με τις προτάσεις τους ----
      const all = () => {
        const wrap = h('div', { class: 'stack' });
        const byArea = new Map();
        for (const m of v.metrics) { if (!byArea.has(m.area)) byArea.set(m.area, []); byArea.get(m.area).push(m); }
        for (const [area, ms] of byArea) {
          wrap.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, v.areas[area] || area),
            h('div', { class: 'hl-grid' }, ms.map((m) => {
              const t = TREND[m.trend] || TREND.none;
              return h('button', { type: 'button', class: 'hl-tile' + (m.n ? '' : ' zero'), onclick: () => (m.n ? showItems(m.id, m.label) : null), title: m.error ? 'Δεν μετρήθηκε: ' + m.error : 'Άνοιξε τα προϊόντα και αποφάσισε εδώ' },
                h('span', { class: 'hl-n' }, m.n == null ? '—' : fmt.num(m.n), m.n ? h('small', null, ` · ${String(m.pct).replace('.', ',')}%`) : null),
                h('span', { class: 'hl-l' }, m.label),
                h('span', { class: 'hl-t ' + t[1] }, t[0] + (m.before != null && m.trend !== 'same' && m.trend !== 'none' ? ` (ήταν ${fmt.num(m.before)})` : '')));
            }))));
        }
        return wrap;
      };
      // ---- Αξιοπιστία: ανά site, και ό,τι μένει για άνθρωπο ομαδοποιημένο ----
      const trust = () => {
        const wrap = h('div', { class: 'stack' }, h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Φόρτωση…'));
        GET('/api/catalog/trust').then((T) => {
          clear(wrap);
          if (!T || !T.measured) { wrap.appendChild(h('div', { class: 'pn-empty' }, 'Μετριέται με τη «Νέα μέτρηση».')); return; }
          const L = { brand: 'Μάρκα (χωρίς αντίφαση)', cats: 'Με κατηγορία', sku: 'Κωδικός διασταυρωμένος (≥2 πηγές)', ean: 'EAN διασταυρωμένο (≥2 πηγές)', photos: '≥3 φωτογραφίες', price: 'Τιμή από ≥2 καταστήματα', documented: 'Πλήρως τεκμηριωμένα' };
          const SL = { documented: 'Τεκμηριωμένα', nothing_new: 'Χωρίς νέα ευρήματα', incomplete: 'Ελλιπή (συνεχίζει)', limited: 'Περιορισμένη κάλυψη', contradictory: 'Αντιφατικά', needs_human: 'Θέλουν άνθρωπο', never: 'Δεν ερευνήθηκαν' };
          for (const [site, x] of Object.entries(T.sites)) wrap.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, sitePill(site), ` ${fmt.pl(fmt.num(x.total), 'προϊόντα')} · ερευνημένα ${fmt.num(x.researched)}`),
            h('div', { class: 'hl-grid' }, Object.entries(x.pct).map(([k, v2]) => h('div', { class: 'hl-tile' + (v2 >= 80 ? '' : ' zero') }, h('span', { class: 'hl-n' }, String(v2).replace('.', ',') + '%'), h('span', { class: 'hl-l' }, L[k] || k)))),
            h('p', { class: 'faint' }, 'Κατάσταση έρευνας: ' + Object.entries(x.states).map(([k, n]) => `${SL[k] || k} ${fmt.num(n)}`).join(' · '))));
          wrap.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, `Τι μένει για άνθρωπο (${fmt.num(T.inbox.length)} εργασίες, ομαδοποιημένες)`),
            T.inbox.length ? h('div', { class: 'pn-list' }, T.inbox.slice(0, 60).map((t) => {
              const names = t.kind === 'brand-group' ? t.title.replace(/^Μάρκα σε \d+ γραφές: /, '').split(' → ')[0].split(' / ') : null;
              const acts = names && t.status === 'candidate' ? [{ do: 'brand', body: { verdict: 'same', names, canon: t.title.split(' → ')[1], rel: 'misspelling' }, label: 'Ίδια μάρκα', done: 'Καταγράφηκε: ίδια μάρκα. Οι διορθώσεις εμφανίζονται στις Διορθώσεις.' }, { do: 'brand', body: { verdict: 'distinct', names }, label: 'Διαφορετικές', ghost: true, done: 'Καταγράφηκε: διαφορετικές μάρκες.' }] : [];
              return h('div', { class: 'pn-card' }, h('div', { class: 'pn-head' }, h('span', { class: 'pill sm' }, fmt.num(t.n)), h('b', null, t.title)), t.what ? h('div', { class: 'faint' }, t.what) : null,
                (t.products || []).filter((q) => q.id).length ? h('div', { class: 'faint' }, (t.products || []).filter((q) => q.id).slice(0, 4).map((q) => h('a', { href: '#', class: 'pn-prod', onclick: (e) => { e.preventDefault(); App.openProduct(q.site, q.id); } }, String(q.name).slice(0, 40)))) : null,
                App.acts.bar(acts, { refresh: () => show() }));
            })) : h('p', { class: 'faint' }, 'Τίποτα.')));
        }).catch((e) => { clear(wrap).appendChild(h('div', { class: 'note crit' }, e.message)); });
        return wrap;
      };
      // ---- Κατηγορίες: ίδιες / παρόμοιες, περιγραφές, νέες υποκατηγορίες (το SpecialForces πρώτα) ----
      const cats = () => {
        const box = h('div');
        const pick = App.seg(CATS, sub, (k) => { sub = k; App.keep({ t: 'cats', s: sub }); draw(); });
        const draw = () => clear(box).appendChild(sub === 'merge' ? App.panels.merge({ site: 'sf' }) : sub === 'desc' ? App.panels.desc({ site: 'sf' }) : App.panels.newcats({ sites: ['sf', 'st'] }));
        draw();
        return h('div', { class: 'stack' }, h('div', { class: 'row tight', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } }, pick, h('span', { class: 'faint' }, 'SpecialForces πρώτα· τα ίδια ονόματα και στα δύο sites έρχονται μετά.')), h('div', { class: 'panel' }, box));
      };
      const show = () => {
        clear(body);
        if (!v || !v.measured) {
          body.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Δεν έχει γίνει μέτρηση ακόμα'), h('p', null, 'Η μέτρηση κοιτά όλα τα προϊόντα από ό,τι ήδη ξέρει το πρόγραμμα (δεν ψάχνει στο internet, δεν αλλάζει τίποτα). Γίνεται και μόνη της μία φορά τη μέρα.'), btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure)));
          if (tab === 'cats') body.appendChild(cats());
          if (tab === 'brands') body.appendChild(h('div', { class: 'panel' }, App.panels.brands()));
          return;
        }
        if (tab === 'first') body.appendChild(first());
        else if (tab === 'cats') body.appendChild(cats());
        else if (tab === 'brands') body.appendChild(h('div', { class: 'panel' }, App.panels.brands()));
        else if (tab === 'all') body.appendChild(all());
        else body.appendChild(trust());
      };
      const load = async () => {
        try { v = await GET('/api/catalog-health'); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        clear(head).appendChild(pageHead('Υγεία καταλόγου', 'Τι καταλαβαίνει το πρόγραμμα για κάθε προϊόν, τι είναι λάθος και τι λείπει — και στα δύο sites. Κάθε εύρημα έχει το κουμπί του εδώ: ό,τι εγκρίνεις περιμένει στις Διορθώσεις το αρχείο για το site.', [
          btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure)]));
        clear(hero);
        if (v.measured) {
          hero.appendChild(h('div', { class: 'panel hl-hero' },
            App.levelsBar(v.levels, v.levelsBefore) || h('p', { class: 'faint' }, 'Η μπάρα κατανόησης φαίνεται από την επόμενη μέτρηση.'),
            h('div', { class: 'faint hl-when' }, `Μέτρηση ${when(v.at)} · ${fmt.pl(fmt.num(v.total), 'προϊόντα')}` + (v.prevAt ? ` · σύγκριση με ${when(v.prevAt)}` : ' · πρώτη μέτρηση') + ' · γίνεται και μόνη της κάθε μέρα' + (Object.values(v.read || {}).some((x) => !x) ? ' · ⚠ ένα site δεν έχει διαβαστεί' : ''))));
        }
        drawTabs();
        show();
      };
      load();
    },
  };
})();
