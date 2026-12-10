/* Κατανόηση Καταστημάτων (2/12, Product Intelligence): τι έχει μάθει το πρόγραμμα για κάθε δικό μας site — η δομή, οι
   κατηγορίες σε δέντρο, οι μάρκες, πώς «διαβάζει» ένα προϊόν (με την πηγή κάθε πληροφορίας και τι μένει άγνωστο), τι έχει
   μάθει για τον τρόπο που είναι οργανωμένο το site, και τι άλλαξε από ανάλυση σε ανάλυση. Μόνο ανάγνωση: καμία αλλαγή
   στα sites. Κάθε εξήγηση βγαίνει από τα πραγματικά δεδομένα και τους κανόνες — όχι από AI. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, siteName, debounce, watchJob, modal, dlgHead } = App;
  const ST = { confirmed: ['Επιβεβαιωμένο', 'ok'], stated: ['Δηλωμένο', ''], inferred: ['Υπόθεση', 'warn'], conflict: ['Αντίφαση', 'crit'], unknown: ['Άγνωστο', ''] };
  const TABS = [['overview', 'Γενική εικόνα'], ['tree', 'Κατηγορίες'], ['brands', 'Μάρκες'], ['product', 'Πώς καταλαβαίνω ένα προϊόν'], ['learned', 'Γνώση του site'], ['history', 'Ιστορικό']];
  const kv = (label, value, cls) => h('div', { class: 'si-kv' + (cls ? ' ' + cls : '') }, h('span', { class: 'faint' }, label), h('b', null, value));

  /** One product, as the program understands it — the same pop-up from anywhere (App.explainProduct). */
  async function explainProduct(site, id) {
    const body = h('div', { class: 'stack s' }, h('span', { class: 'muted' }, 'Ανάλυση…'));
    modal.open(h('div', null, dlgHead('Πώς καταλαβαίνω αυτό το προϊόν', siteName(site)), body), { wide: true });
    let d; try { d = await GET('/api/identity/product', { site, id }); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
    clear(body);
    body.appendChild(h('div', null, h('div', { class: 'faint' }, 'Αρχικός τίτλος'), h('b', { style: { overflowWrap: 'anywhere' } }, d.title), d.normalized !== d.title ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, 'Κανονικοποιημένος: ' + d.normalized) : null));
    body.appendChild(h('div', { class: 'note' }, d.explain.map((x) => h('p', { style: { margin: '2px 0' } }, x))));
    body.appendChild(h('div', { class: 'si-facts' }, d.facts.map((f) => h('div', { class: 'si-fact' },
      h('div', { class: 'si-fact-h' }, h('span', { class: 'faint' }, f.label), h('span', { class: 'pill sm ' + ((ST[f.status] || [])[1] || '') }, (ST[f.status] || [f.status])[0])),
      h('b', { style: { overflowWrap: 'anywhere' } }, f.value || '—'),
      f.source || f.how ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, [f.source ? 'Πηγή: ' + f.source : '', f.how || ''].filter(Boolean).join(' · ')) : null))));
    if (d.unknown.length) body.appendChild(h('p', { class: 'faint' }, 'Δεν έχει καταλάβει: ' + d.unknown.join(', ') + '. (Δεν «συμπληρώνει» τίποτα από φαντασία.)'));
    if ((d.attrs || []).length) body.appendChild(h('div', null, h('b', null, 'Ιδιότητες του site'), h('ul', { class: 'hl-list' }, d.attrs.map((a) => h('li', null, `${a.name}${a.variation ? ' (παραλλαγές)' : ''}: ${a.terms.join(', ')}`)))));
    if ((d.variations || []).length) body.appendChild(h('div', null, h('b', null, `Παραλλαγές (${d.variations.length})`), h('ul', { class: 'hl-list' }, d.variations.slice(0, 20).map((v) => h('li', null, `${v.name}${v.sku ? ' · ' + v.sku : ''}${v.ean ? ' · EAN ' + v.ean : ''}`)))));
    body.appendChild(h('p', { class: 'faint', style: { fontSize: '12.5px' } }, 'Κανόνες: ' + d.rules.join(' ')));
    body.appendChild(h('div', { class: 'row tight' }, btn('Άνοιγμα του προϊόντος', { cls: 'sm ghost', icon: 'ext' }, () => { modal.close(); App.openProduct(site, id); })));
  }
  App.explainProduct = explainProduct;

  /** «Γιατί το αναγνώρισα»: our product ⇄ one offer (Τιμές αγοράς, Ακρίβεια) — App.explainMatch(k, url). */
  async function explainMatch(k, url) {
    const body = h('div', { class: 'stack s' }, h('span', { class: 'muted' }, 'Σύγκριση…'));
    modal.open(h('div', null, dlgHead('Γιατί το αναγνώρισα (ή όχι)', ''), body), { wide: true });
    let d; try { d = await GET('/api/identity/match', { k, url }); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
    clear(body);
    const VC = { exact: 'ok', family: 'warn', model: 'warn', similar: 'warn', conflicting: 'crit', unknown: '', none: 'crit' };
    body.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, h('span', { class: 'pill ' + (VC[d.verdict] || '') }, d.verdictLabel), d.offer ? h('span', { class: 'faint', style: { overflowWrap: 'anywhere' } }, `${d.offer.shop}: ${d.offer.name}`) : null));
    const SS = { agree: ['✓', 'ok'], differ: ['✗', 'crit'], partial: ['≈', 'warn'], unknown: ['?', ''] };
    body.appendChild(h('div', { class: 'si-dims' }, d.dims.map((x) => h('div', { class: 'si-dim ' + (SS[x.state] || [])[1] }, h('span', { class: 'si-mark' }, (SS[x.state] || ['?'])[0]), h('div', null, h('b', null, x.label), h('div', { class: 'faint', style: { fontSize: '13px', overflowWrap: 'anywhere' } }, x.text))))));
    if (d.reasons.length) body.appendChild(h('div', { class: 'note' }, h('b', null, 'Γιατί: '), d.reasons.join(' · ')));
    if (d.conflicts.length) body.appendChild(h('div', { class: 'note crit' }, h('b', null, 'Αντιφάσεις: '), d.conflicts.join(' · ')));
    // (8/12) η κεφαλίδα ΕΙΝΑΙ η τελική απόφαση της έρευνας· εδώ: οι κανόνες σήμερα ⇄ αυτή, το βήμα που αποφάσισε, η απόδειξη
    if (d.research) {
      const f = d.research.final, raw = d.research.raw;
      const L = { exact: 'ίδιο', family: 'οικογένεια', similar: 'παρόμοιο', none: 'κανένα' };
      body.appendChild(h('div', { class: 'note' + (d.sameAsResearch ? '' : ' warn') }, h('b', null, 'Έρευνα internet: '),
        d.sameAsResearch ? 'οι κανόνες ταυτότητας σήμερα δίνουν την ίδια απόφαση με την έρευνα, από τα ίδια στοιχεία της σελίδας.' : `οι κανόνες ταυτότητας σήμερα λένε «${(d.rules && d.rules.verdictLabel) || '—'}» — διαφέρει από την απόφαση της έρευνας (${(d.differs || []).join(', ')}).`,
        (d.engineVsFinal || []).length && raw ? h('div', null, `Οι κανόνες έλεγαν «${L[raw.match] || raw.match}»· την τελική απόφαση την έδωσε: ${f.sourceLabel || f.source}.`) : null,
        d.finalBy ? h('div', { class: 'faint' }, (d.finalBy.confirmed ? '✓ ' : '? ') + d.finalBy.text) : null,
        f.selected ? h('div', { class: 'faint' }, `Παραλλαγή που επιλέχθηκε: ${[f.selected.colour, f.selected.size].filter(Boolean).join(' ') || '—'}${f.selected.sku ? ' · κωδικός ' + f.selected.sku : ''}${f.selected.ean ? ' · EAN ' + f.selected.ean : ''}`)
          : f.candidates ? h('div', { class: 'faint' }, `Ο κωδικός / το EAN μας σε ${fmt.pl(f.candidates, 'παραλλαγές')} τους — καμία δεν επιλέχθηκε αυθαίρετα.`) : null));
    }
    body.appendChild(h('p', { class: 'faint', style: { fontSize: '12.5px' } }, d.research ? `Η απόφαση πάνω είναι της έρευνας internet· οι γραμμές την εξηγούν με τους κανόνες ταυτότητας (έκδοση ${d.matchVersion}). Κανένα ποσοστό χωρίς λόγο.` : `Η απόφαση είναι των κανόνων ταυτότητας (έκδοση ${d.matchVersion})· κανένα ποσοστό χωρίς λόγο.`));
  }
  App.explainMatch = explainMatch;

  App.views.sites = {
    async render(main, p) {
      const site = p.site === 'st' ? 'st' : 'sf';
      const tab = TABS.some(([k]) => k === p.tab) ? p.tab : 'overview';
      main.appendChild(pageHead('Κατανόηση Καταστημάτων', 'Τι έχει μάθει το πρόγραμμα για κάθε δικό μας site: δομή, κατηγορίες, μάρκες, πώς διαβάζει κάθε προϊόν και τι δεν ξέρει. Μόνο ανάγνωση — τίποτα δεν αλλάζει στα sites.'));
      main.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        App.seg([['sf', siteName('sf')], ['st', siteName('st')]], site, (x) => App.go('sites', { site: x, tab })),
        App.pulse ? App.pulse.busyButton(btn('Ανάλυση ιστοσελίδας', { cls: 'primary', icon: 'sync' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/sites/analyze', { site }).then((job) => { toast('Η ανάλυση ξεκίνησε (λίγα δευτερόλεπτα· δεν σταματά τίποτα άλλο).'); watchJob(job, { done: () => { b.disabled = false; App.go('sites', { site, tab }); } }); }).catch((err) => { b.disabled = false; fail(err); }); }), 'job-siteprofile-' + site) : null));
      main.appendChild(h('div', { class: 'tabs', style: { marginTop: '8px' } }, TABS.map(([k, label]) => h('button', { type: 'button', class: 'tab' + (k === tab ? ' on' : ''), onclick: () => App.go('sites', { site, tab: k }) }, label))));
      const box = h('div', { class: 'stack' });
      main.appendChild(box);
      const v = await GET('/api/sites/profile', { site });
      if (v.none) { box.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Δεν έχει γίνει ανάλυση ακόμα'), h('p', null, 'Πάτα «Ανάλυση ιστοσελίδας»: διαβάζει τον κατάλογο που έχει ήδη το πρόγραμμα (λίγα δευτερόλεπτα).'))); return; }
      if (v.stale) box.appendChild(h('div', { class: 'note warn' }, 'Υπάρχει νεότερη ανάγνωση του site από την τελευταία ανάλυση — πάτα «Ανάλυση ιστοσελίδας» για να ενημερωθεί η γνώση.'));
      const T = v.totals;
      if (tab === 'overview') {
        box.appendChild(h('div', { class: 'panel' }, h('div', { class: 'si-grid' },
          kv('Τελευταία ανάλυση', fmt.dateTime(v.at)), kv('Κατάλογος από', fmt.dateTime(v.catalogAt)), kv('Προϊόντα', fmt.num(T.products)), kv('Μεταβλητά / απλά', `${fmt.num(T.variable)} / ${fmt.num(T.simple)}`),
          kv('Κατηγορίες', fmt.num(T.categories)), kv('Μάρκες', fmt.num(T.brands)), kv('Ιδιότητες', fmt.num(T.attributes)), kv('Χωρίς κατηγορία', fmt.num(T.noCategory), T.noCategory ? 'warn' : ''),
          kv('Άγνωστη μάρκα', fmt.num(T.brandUnknown), T.brandUnknown ? 'warn' : ''), kv('Αντίφαση στη μάρκα', fmt.num(T.brandConflict), T.brandConflict ? 'crit' : ''), kv('Πιθανή λάθος μάρκα', fmt.num(T.wrongBrand), T.wrongBrand ? 'crit' : ''), kv('Ανεπαρκή στοιχεία', fmt.num(T.insufficient), T.insufficient ? 'warn' : ''))));
        if (v.issues.length) box.appendChild(App.summaryRow({ title: 'Αντιφάσεις που βρήκε', pill: String(v.issues.length), pillCls: 'crit', text: 'Το πεδίο λέει ένα, ο τίτλος άλλο — δεν διαλέγει μόνο του.', build: () => h('ul', { class: 'hl-list' }, v.issues.map((x) => h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); explainProduct(site, x.id); } }, x.name), ' — ', x.text))) }));
      } else if (tab === 'learned') {
        box.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, `Πώς είναι οργανωμένο το ${siteName(site)}`), h('p', { class: 'faint' }, 'Μετρημένο σε αυτό το site μόνο — ένας κανόνας του ενός site δεν εφαρμόζεται στο άλλο χωρίς να αποδειχθεί και εκεί.'),
          h('ul', { class: 'hl-list' }, v.learned.map((x) => h('li', null, x.text)))));
        box.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Ιδιότητες (attributes) και όροι'),
          h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ιδιότητα', 'Προϊόντα', 'Για παραλλαγές', 'Όροι', 'Χρήση', 'Συχνότεροι'].map((x) => h('th', null, x)))),
            h('tbody', null, v.attributes.map((a) => h('tr', null, h('td', null, a.name), h('td', null, fmt.num(a.products)), h('td', null, fmt.num(a.variation)), h('td', null, fmt.num(a.terms)), h('td', null, a.use || '—'), h('td', { class: 'faint', style: { fontSize: '12.5px' } }, a.top.slice(0, 6).map((x) => x.t).join(', ')))))))));
      } else if (tab === 'history') {
        box.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τι έμαθε και πότε'), !v.history.length ? h('p', { class: 'faint' }, 'Καμία ανάλυση ακόμα.') : h('ul', { class: 'hl-list' }, v.history.map((x) => h('li', null, h('b', null, fmt.dateTime(x.at)), ` — ${fmt.pl(fmt.num(x.totals.products), 'προϊόντα')}, ${fmt.pl(fmt.num(x.totals.categories), 'κατηγορίες')}, ${fmt.pl(fmt.num(x.totals.brands), 'μάρκες')}`,
          x.diff ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, [x.diff.products ? `προϊόντα ${x.diff.products > 0 ? '+' : ''}${x.diff.products}` : '', x.diff.newCategories.length ? 'νέες κατηγορίες: ' + x.diff.newCategories.slice(0, 5).join(', ') : '', x.diff.goneCategories.length ? 'έφυγαν: ' + x.diff.goneCategories.slice(0, 5).join(', ') : '', x.diff.newBrands.length ? 'νέες μάρκες: ' + x.diff.newBrands.slice(0, 5).join(', ') : '', x.diff.newAttributes.length ? 'νέες ιδιότητες: ' + x.diff.newAttributes.slice(0, 5).join(', ') : ''].filter(Boolean).join(' · ') || 'καμία αλλαγή στη δομή') : h('div', { class: 'faint' }, 'πρώτη ανάλυση'))))));
      } else if (tab === 'tree') {
        const tree = await GET('/api/sites/tree', { site });
        const detail = h('div', { class: 'panel si-detail' }, h('p', { class: 'faint', style: { margin: 0 } }, 'Διάλεξε κατηγορία από το δέντρο.'));
        const kids = new Map(); for (const c of tree) { const a = kids.get(c.parent) || kids.set(c.parent, []).get(c.parent); a.push(c); }
        const ids = new Set(tree.map((c) => c.id));
        const node = (c) => {
          const ch = (kids.get(c.id) || []).sort((a, b) => b.total - a.total);
          const label = h('a', { href: '#', class: 'si-node' + (c.total ? '' : ' empty'), onclick: (e) => { e.preventDefault(); openCat(c.id); } }, `${c.name} `, h('span', { class: 'faint' }, `(${fmt.num(c.total)})`));
          return ch.length ? h('details', { class: 'si-tree' }, h('summary', null, label), h('div', { style: { paddingLeft: '14px' } }, ch.map(node))) : h('div', { class: 'si-leaf' }, label);
        };
        const roots = tree.filter((c) => !c.parent || !ids.has(c.parent)).sort((a, b) => b.total - a.total);
        const openCat = async (id) => {
          clear(detail).appendChild(h('span', { class: 'muted' }, 'Φόρτωση…'));
          let c; try { c = await GET('/api/sites/category', { site, id }); } catch (e) { clear(detail).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
          clear(detail);
          detail.appendChild(h('h3', { style: { margin: '0 0 4px' } }, c.path));
          detail.appendChild(h('div', { class: 'si-grid' }, kv('Προϊόντα (μόνο εδώ / με υποκατηγορίες)', `${fmt.num(c.own)} / ${fmt.num(c.total)}`), kv('Μεταβλητά', fmt.num(c.variable)), kv('Χωρίς μάρκα', c.missing.brand + '%'), kv('Χωρίς κωδικό', c.missing.sku + '%'), kv('Χωρίς EAN', c.missing.ean + '%'), kv('Χωρίς φωτογραφία', c.missing.images + '%'), kv('Αντιφάσεις', fmt.num(c.conflicts), c.conflicts ? 'crit' : '')));
          if (c.brands.length) detail.appendChild(h('p', null, h('b', null, 'Μάρκες: '), c.brands.map((x) => `${x.k} (${x.n})`).join(', ')));
          if (c.kinds.length) detail.appendChild(h('p', null, h('b', null, 'Είδη (πρώτη λέξη τίτλου): '), c.kinds.map((x) => `${x.k} (${x.n})`).join(', ')));
          if (c.attrs.length) detail.appendChild(h('p', null, h('b', null, 'Ιδιότητες: '), c.attrs.map((x) => `${x.k} (${x.n})`).join(', ')));
          if (c.products.length) detail.appendChild(h('div', null, h('b', null, 'Προϊόντα (πάτα για «πώς το καταλαβαίνω»)'), h('ul', { class: 'hl-list' }, c.products.slice(0, 25).map((x) => h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); explainProduct(site, x.id); } }, x.name), h('span', { class: 'faint' }, ` · ${x.brand || 'χωρίς μάρκα'}${x.type === 'variable' ? ' · μεταβλητό' : ''}`))))));
        };
        box.appendChild(h('div', { class: 'si-split' }, h('div', { class: 'panel si-treebox' }, roots.map(node)), detail));
      } else if (tab === 'brands') {
        const list = await GET('/api/sites/brands', { site });
        box.appendChild(App.summaryRow({ title: 'Μάρκες προς διερεύνηση', pill: String(v.investigate.length), pillCls: v.investigate.length ? 'warn' : 'ok', text: 'Δεν είναι στο μητρώο ή γράφονται με πολλούς τρόπους.', build: () => h('ul', { class: 'hl-list' }, v.investigate.map((x) => h('li', null, h('b', null, x.canon), ` (${fmt.num(x.n)}) — ${x.why}`))) }));
        box.appendChild(App.summaryRow({ title: 'Πιθανές λανθασμένες μάρκες', pill: String(v.wrong.length), pillCls: v.wrong.length ? 'crit' : 'ok', text: 'Το πεδίο λέει άλλη μάρκα από τον τίτλο και τουλάχιστον ένα ακόμα στοιχείο.', build: () => h('ul', { class: 'hl-list' }, v.wrong.map((x) => h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); modal.close(); explainProduct(site, x.id); } }, x.name), ` — ${x.filed} → ${x.said} (${Math.round(x.conf * 100)}%) · ${x.why}`))) }));
        const REL = { canon: 'κανονική', alias: 'άλλη επίσημη γραφή', abbr: 'συντομογραφία', misspelling: 'λάθος γραφή', manufacturer: 'κατασκευαστής', distributor: 'διανομέας', line: 'σειρά' };
        box.appendChild(h('div', { class: 'panel' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Μάρκα', 'Προϊόντα', 'Γραφές', 'Μητρώο', 'Κατηγορίες', 'Αντιφάσεις'].map((x) => h('th', null, x)))),
          h('tbody', null, list.slice(0, 200).map((b) => h('tr', null, h('td', null, h('b', null, b.canon), b.house ? h('span', { class: 'faint' }, ' (όνομα καταστήματος)') : null), h('td', null, fmt.num(b.n)),
            h('td', { class: 'faint', style: { fontSize: '12.5px' } }, b.names.slice(0, 4).map((x) => `${x.name} (${x.n})`).join(', ')),
            h('td', { style: { fontSize: '12.5px' } }, b.registry ? `${REL[b.registry.rel] || b.registry.rel}${b.registry.maker ? ' · κατασκευαστής ' + b.registry.maker : ''}${(b.registry.sources || []).length ? ' · ' + fmt.pl(b.registry.sources.length, 'πηγές') : ' · χωρίς πηγή'}` : h('span', { class: 'faint' }, 'όχι στο μητρώο')),
            h('td', { class: 'faint', style: { fontSize: '12.5px' } }, [...new Set(b.cats.map((x) => x.name))].join(', ')), h('td', null, b.conflicts ? h('span', { class: 'pill sm crit' }, String(b.conflicts)) : '0'))))))));
      } else if (tab === 'product') {
        const inp = h('input', { type: 'search', placeholder: 'Τίτλος ή κωδικός προϊόντος', style: { width: '100%' } });
        const list = h('div', { class: 'stack s' });
        const search = debounce(async () => {
          const q = inp.value.trim();
          if (q.length < 2) { clear(list); return; }
          let r; try { r = await GET('/api/products', { site, search: q, per: 8 }); } catch (e) { clear(list).appendChild(h('div', { class: 'faint' }, e.message)); return; }
          clear(list);
          for (const x of (r.rows || []).slice(0, 8)) list.appendChild(h('button', { type: 'button', class: 'pick-row', style: { textAlign: 'left', width: '100%', padding: '8px', border: '1px solid var(--line-2)', borderRadius: '8px', background: 'transparent', overflowWrap: 'anywhere' }, onclick: () => explainProduct(site, x.id) }, x.name));
          if (!(r.rows || []).length) list.appendChild(h('p', { class: 'faint' }, 'Δεν βρέθηκε.'));
        }, 300);
        inp.addEventListener('input', search);
        box.appendChild(h('div', { class: 'panel stack s' }, h('p', { class: 'faint', style: { margin: 0 } }, 'Διάλεξε ένα προϊόν: θα δεις μάρκα, μοντέλο, κωδικούς, είδος, χρώμα, μέγεθος, από πού προήλθε κάθε πληροφορία, τι είναι επιβεβαιωμένο, τι υπόθεση, τι άγνωστο και πού υπάρχουν αντιφάσεις.'), inp, list));
      }
    },
  };
})();
