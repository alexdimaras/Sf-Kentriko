/* Υγεία καταλόγου — the real state of the whole catalog: counts with their totals, compared with the measurement
   before, and the products behind every figure (29/11 master §12). (8/12) Every finding has its button (public/js/acts.js):
   what is approved here waits in Διορθώσεις for the file — nothing is written to a site from here. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, sitePill, watchJob } = App;
  const TREND = { better: ['▼ βελτίωση', 'ok'], worse: ['▲ επιδείνωση', 'crit'], same: ['= ίδιο', ''], none: ['πρώτη μέτρηση', ''], unknown: ['δεν μετρήθηκε', 'warn'] };
  const when = (t) => (t ? new Date(t).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—');

  const prodLinks = (list) => (list || []).filter((q) => q.id).slice(0, 5).map((q) => h('a', { href: '#', style: { marginRight: '10px' }, onclick: (e) => { e.preventDefault(); App.openProduct(q.site, q.id); } }, String(q.name).slice(0, 48)));
  let afterDecide = null;
  const decide = (body, msg) => POST('/api/brands/decide', body).then((rec) => {
    // (a decision of the registry: the brand proposals of the Διορθώσεις follow it — one click away; undoable here)
    toast(msg, { ms: 9000, action: body.verdict === 'same' ? { label: 'Δες τις προτάσεις', fn: () => App.go('fixes', { field: 'brand' }) } : rec && rec.id ? { label: 'Αναίρεση', fn: () => POST('/api/brands/decide', { verdict: 'undo', id: rec.id, names: body.names }).then(() => { toast('Αναιρέθηκε.'); if (afterDecide) afterDecide(); }).catch(fail) } : undefined });
    if (afterDecide) afterDecide();
  }).catch(fail);
  const STC = { candidate: 'warn', provisional: '' };
  // (8/12 §3) brand discovery: every finding with its relation and its proof; a decision is one click (undoable in the registry)
  function brandsPanel() {
    const box = h('div');
    const panel = h('details', { class: 'panel hl-disc', dataset: { panel: 'brands' } }, h('summary', null, h('b', null, 'Ανακάλυψη μαρκών'), h('span', { class: 'faint' }, ' · άγνωστες μάρκες, άλλες γραφές, σειρές, κατασκευαστές — με απόδειξη και κουμπί')), box);
    let loaded = false;
    // (8/12) after an action the list is read again: what was decided leaves it
    const ctx = { refresh: () => { loaded = false; load(); } };
    afterDecide = ctx.refresh;
    panel.addEventListener('toggle', () => load());
    async function load() {
      if (!panel.open || loaded) return;
      loaded = true; box.replaceChildren(h('span', { class: 'muted' }, 'Ψάχνω σε όλο τον κατάλογο…'));
      let r;
      try { r = await GET('/api/brands/discover'); } catch (e) { loaded = false; box.replaceChildren(h('div', { class: 'faint' }, e.message)); return; }
      box.replaceChildren(h('p', { class: 'faint' }, 'Η ομοιότητα ενός ονόματος δεν είναι απόδειξη: «Υποψήφιο» = ≥2 ανεξάρτητα προϊόντα, «Προσωρινό» = μία ένδειξη. Τα κουμπιά δείχνουν πρώτα προεπισκόπηση (βγάζεις ό,τι δεν θες)· ό,τι εγκρίνεις περιμένει στις Διορθώσεις το αρχείο για το site — τίποτα δεν γράφεται στα sites από εδώ.'));
      for (const sec of r.sections) {
        if (!sec.items.length) continue;
        const item = (x) => {
          const acts = [];
          if (sec.id === 'spelling' && x.names.length >= 2) acts.push(btn('Ίδια μάρκα', { cls: 'sm' }, () => decide({ verdict: 'same', names: x.names, canon: x.canon || x.names[0], rel: x.rel === 'alias?' ? 'alias' : 'misspelling' }, `Καταγράφηκε: ίδια μάρκα (${x.canon || x.names[0]}). Οι διορθώσεις εμφανίζονται στις Διορθώσεις.`)),
            btn('Διαφορετικές', { cls: 'sm ghost' }, () => decide({ verdict: 'distinct', names: x.names }, 'Καταγράφηκε: διαφορετικές μάρκες (δεν ξαναπροτείνεται).')));
          if (sec.id === 'lines' && x.names.length === 2) acts.push(btn(`Σειρά της ${x.canon || x.names[1]}`, { cls: 'sm' }, () => decide({ verdict: 'same', names: x.names, canon: x.canon || x.names[1], rel: 'line' }, 'Καταγράφηκε: σειρά της μάρκας.')),
            btn('Διαφορετικές', { cls: 'sm ghost' }, () => decide({ verdict: 'distinct', names: x.names }, 'Καταγράφηκε: διαφορετικές μάρκες.')));
          if (sec.id === 'homonym' && x.names.length >= 2) acts.push(btn('Διαφορετικές εταιρείες', { cls: 'sm' }, () => decide({ verdict: 'distinct', names: x.names.slice(0, 2) }, 'Καταγράφηκε: διαφορετικές εταιρείες.')),
            btn('Ίδια μάρκα', { cls: 'sm ghost' }, () => decide({ verdict: 'same', names: x.names, canon: x.names[0], rel: 'alias' }, 'Καταγράφηκε: ίδια μάρκα.')));
          if (sec.id === 'maker' && x.from && x.to) acts.push(btn(`${x.from} = κατασκευαστής / διανομέας της ${x.to}`, { cls: 'sm' }, () => decide({ verdict: 'same', names: [x.to, x.from], canon: x.to, rel: x.rel === 'manufacturer' ? 'manufacturer' : 'distributor' }, 'Καταγράφηκε στο μητρώο μαρκών.')));
          // (8/12) the change itself, for the products of the finding (a preview first) — App.acts
          const bar = App.acts.bar(x.acts, ctx);
          return h('li', null, h('b', null, x.name), ' ', h('span', { class: 'pill sm ' + (STC[x.status] || '') }, x.statusLabel), x.n ? h('span', { class: 'faint' }, ` · ${fmt.num(x.n)} προϊόντα`) : null,
            x.done ? h('span', { class: 'pill sm ok' }, `${fmt.num(x.done)} εγκρίθηκαν ήδη`) : null,
            h('div', { class: 'faint' }, x.proof.join(' · ')),
            x.examples.length ? h('div', { class: 'faint' }, prodLinks(x.examples)) : null,
            acts.length || bar ? h('div', { class: 'row', style: { gap: '6px', marginTop: '4px', flexWrap: 'wrap' } }, bar, acts) : null);
        };
        // (15 first; the rest one click away — a long list nobody reads is no help)
        const ul = h('ul', { class: 'hl-list' }, sec.items.slice(0, 15).map(item));
        const more = sec.items.length > 15 ? btn(`Δείξε και τα υπόλοιπα (${fmt.num(sec.items.length - 15)})`, { cls: 'sm ghost' }, () => { for (const x of sec.items.slice(15)) ul.appendChild(item(x)); more.remove(); }) : null;
        box.appendChild(h('details', { open: ['wrong', 'maker', 'notBrand'].includes(sec.id) }, h('summary', null, h('b', null, `${sec.label} (${fmt.num(sec.n)})`), h('span', { class: 'faint' }, ' — ' + sec.why)),
          h('p', { class: 'faint' }, 'Τι κάνεις: ' + sec.action), ul, more, sec.n > sec.items.length ? h('p', { class: 'faint' }, `Φαίνονται ${fmt.num(sec.items.length)} από ${fmt.num(sec.n)}.`) : null));
      }
    }
    return panel;
  }
  // (8/12 §4) the subcategories the products wait for: name, parent, path, products, why, candidates, certainty
  function newCatsPanel() {
    const box = h('div');
    const panel = h('details', { class: 'panel hl-disc', dataset: { panel: 'newcats' } }, h('summary', null, h('b', null, 'Νέες υποκατηγορίες'), h('span', { class: 'faint' }, ' · ανά site, με τα προϊόντα που τις περιμένουν και κουμπί')), box);
    let loaded = false;
    const ctx = { refresh: () => { loaded = false; load(); } };
    panel.addEventListener('toggle', () => load());
    async function load() {
      if (!panel.open || loaded) return;
      loaded = true;
      box.replaceChildren(h('p', { class: 'faint' }, 'Με το κουμπί «Βάλε τα N στη νέα…» διαλέγεις όνομα και προϊόντα (προεπισκόπηση)· εγκρίνεται στις Διορθώσεις και η κατηγορία φτιάχνεται ΜΟΝΟ όταν κάνεις εισαγωγή του αρχείου στο WooCommerce — το πρόγραμμα δεν φτιάχνει τίποτα μόνο του. Με 1 προϊόν = προσωρινή ιδέα (χωρίς κουμπί).'));
      for (const site of ['sf', 'st']) {
        const part = h('div', { class: 'stack s' }, h('h3', { class: 'hl-area' }, sitePill(site), ' ', h('span', { class: 'muted' }, 'φόρτωση…')));
        box.appendChild(part);
        let r;
        try { r = await GET('/api/categories/new', { site }); } catch (e) { part.lastChild.lastChild.replaceWith(h('span', { class: 'faint' }, e.message)); continue; }
        const real = r.items.filter((x) => !(x.certainty && x.certainty.provisional)), prov = r.items.length - real.length;
        part.firstChild.lastChild.replaceWith(h('span', { class: 'faint' }, `${fmt.num(real.length)} προτάσεις · ${fmt.num(prov)} προσωρινές ιδέες`));
        const row = (x) => h('li', null, h('b', null, x.path), ' ', h('span', { class: 'pill sm ' + (x.certainty && x.certainty.provisional ? '' : 'warn') }, x.certainty ? x.certainty.label : ''), h('span', { class: 'faint' }, ` · ${fmt.num(x.n)} προϊόντα · ${x.type === 'brand' ? 'μάρκα' : x.type === 'facet' ? 'διάσταση' : 'είδος'}`),
          x.done ? h('span', { class: 'pill sm ok' }, `${fmt.num(x.done)} εγκρίθηκαν ήδη`) : null,
          h('div', { class: 'faint' }, x.why),
          (x.candidates || []).length ? h('div', { class: 'faint' }, 'Υποψήφια από αλλού: ' + x.candidates.slice(0, 5).map((q) => q.name).join(' · ')) : null,
          h('div', { class: 'faint' }, prodLinks((x.products || []).map((q) => Object.assign({ site }, q)))),
          App.acts.bar(x.acts, ctx));
        const ul = h('ul', { class: 'hl-list' }, real.slice(0, 15).map(row));
        part.appendChild(ul);
        if (real.length > 15) { const more = btn(`Δείξε και τις υπόλοιπες (${fmt.num(real.length - 15)})`, { cls: 'sm ghost' }, () => { for (const x of real.slice(15)) ul.appendChild(row(x)); more.remove(); }); part.appendChild(more); }
        if (prov) part.appendChild(h('details', null, h('summary', { class: 'faint' }, `Προσωρινές ιδέες (1 προϊόν): ${fmt.num(prov)}`), h('ul', { class: 'hl-list' }, r.items.filter((x) => x.certainty && x.certainty.provisional).slice(0, 60).map(row))));
      }
    }
    return panel;
  }

  App.views.health = {
    async render(main, p) {
      const head = h('div'), body = h('div', { class: 'stack' }), detail = h('div');
      main.appendChild(head); main.appendChild(body); main.appendChild(detail);
      let open = p.m || '';
      const measure = () => POST('/api/catalog-health/measure', {}).then((job) => {
        toast('Μετράω όλο τον κατάλογο (λίγα δευτερόλεπτα)…');
        watchJob(job, { done: () => { toast('Η μέτρηση έγινε.'); load(); } });
      }).catch(fail);
      const showItems = async (id, label) => {
        open = id; App.keep({ m: id });
        clear(detail);
        let r;
        try { r = await GET('/api/catalog-health/items', { id }); } catch (e) { return fail(e); }
        const list = h('ul', { class: 'hl-list' });
        for (const x of r.items) {
          list.appendChild(h('li', null, sitePill(x.site), ' ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openProduct(x.site, x.id); } }, x.name), x.text ? h('div', { class: 'faint' }, x.text) : null));
        }
        detail.appendChild(h('div', { class: 'panel' }, h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } }, h('h2', { style: { margin: 0 } }, `${label} · ${fmt.num(r.n)}`), btn('Κλείσιμο', { cls: 'sm ghost' }, () => { open = ''; App.keep({ m: '' }); clear(detail); })),
          r.n > r.items.length ? h('p', { class: 'faint' }, `Φαίνονται τα πρώτα ${fmt.num(r.items.length)}.`) : null,
          r.items.length ? list : h('p', { class: 'faint' }, 'Κανένα.')));
        detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      const load = async () => {
        let v;
        try { v = await GET('/api/catalog-health'); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        clear(head).appendChild(pageHead('Υγεία καταλόγου', 'Η πραγματική εικόνα όλου του καταλόγου και των δύο sites: πόσα προϊόντα έχουν κάθε πρόβλημα, σε σύγκριση με την προηγούμενη μέτρηση. Πάτα ένα νούμερο για να δεις τα προϊόντα, ή το κουμπί για να γίνει η δουλειά. Ό,τι εγκρίνεις περιμένει στις Διορθώσεις το αρχείο για το site.', [
          btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure)]));
        clear(body);
        if (!v.measured) { body.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Δεν έχει γίνει μέτρηση ακόμα'), h('p', null, 'Η μέτρηση κοιτά όλα τα προϊόντα από ό,τι ήδη ξέρει το πρόγραμμα (δεν ψάχνει στο internet, δεν αλλάζει τίποτα).'), btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure))); return; }
        body.appendChild(h('div', { class: 'note' }, `Μέτρηση ${when(v.at)} · ${fmt.num(v.total)} προϊόντα (και τα δύο sites)` + (v.prevAt ? ` · σύγκριση με ${when(v.prevAt)}` : ' · πρώτη μέτρηση: η σύγκριση φαίνεται από την επόμενη') + (Object.values(v.read || {}).some((x) => !x) ? ' · ⚠ ένα site δεν έχει διαβαστεί: τα νούμερά του λείπουν' : '')));
        // (8/12) «Τι να κάνω πρώτα»: ό,τι είναι ΛΑΘΟΣ πρώτα, μετά ό,τι είναι άγνωστο, μετά ό,τι λείπει
        // (8/12 «να πράττει») each line with its button: the proposals already filtered, the research started, the panel opened
        const openPanel = (name) => { const d = body.querySelector(`details[data-panel="${name}"]`); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
        if ((v.priority || []).length) body.appendChild(h('div', { class: 'panel hl-prio' }, h('h3', { class: 'hl-area' }, 'Τι να κάνω πρώτα'),
          h('ol', { class: 'hl-plist' }, v.priority.slice(0, 8).map((x) => h('li', null,
            h('button', { type: 'button', class: 'linkish', onclick: () => showItems(x.id, x.label) }, `${x.label} · ${fmt.num(x.n)}`),
            h('div', { class: 'faint' }, x.why, ' ', h('b', null, '→ ' + x.where)),
            App.acts.bar(x.acts, { list: () => showItems(x.id, x.label), panel: openPanel, refresh: () => load() }))))));
        const byArea = new Map();
        for (const m of v.metrics) { if (!byArea.has(m.area)) byArea.set(m.area, []); byArea.get(m.area).push(m); }
        for (const [area, ms] of byArea) {
          body.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, v.areas[area] || area),
            h('div', { class: 'hl-grid' }, ms.map((m) => {
              const t = TREND[m.trend] || TREND.none;
              return h('button', { type: 'button', class: 'hl-tile' + (m.n ? '' : ' zero') + (open === m.id ? ' on' : ''), onclick: () => showItems(m.id, m.label), title: m.error ? 'Δεν μετρήθηκε: ' + m.error : '' },
                h('span', { class: 'hl-n' }, m.n == null ? '—' : fmt.num(m.n), m.n ? h('small', null, ` · ${String(m.pct).replace('.', ',')}%`) : null),
                h('span', { class: 'hl-l' }, m.label),
                h('span', { class: 'hl-t ' + t[1] }, t[0] + (m.before != null && m.trend !== 'same' && m.trend !== 'none' ? ` (ήταν ${fmt.num(m.before)})` : '')));
            }))));
        }
        // (30/11 §6) how trustworthy the catalog is, per site, and what remains — as tasks grouped by their common cause
        try {
          const T = await GET('/api/catalog/trust');
          if (T && T.measured) {
            const L = { brand: 'Μάρκα (χωρίς αντίφαση)', cats: 'Με κατηγορία', sku: 'Κωδικός διασταυρωμένος (≥2 πηγές)', ean: 'EAN διασταυρωμένο (≥2 πηγές)', photos: '≥3 φωτογραφίες', price: 'Τιμή από ≥2 καταστήματα', documented: 'Πλήρως τεκμηριωμένα' };
            const SL = { documented: 'Τεκμηριωμένα', nothing_new: 'Χωρίς νέα ευρήματα', incomplete: 'Ελλιπή (συνεχίζει)', limited: 'Περιορισμένη κάλυψη', contradictory: 'Αντιφατικά', needs_human: 'Θέλουν άνθρωπο', never: 'Δεν ερευνήθηκαν' };
            body.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, 'Αξιοπιστία καταλόγου'),
              Object.entries(T.sites).map(([site, x]) => h('div', { class: 'stack s' }, h('p', null, sitePill(site), ` ${fmt.num(x.total)} προϊόντα · ερευνημένα ${fmt.num(x.researched)}`),
                h('div', { class: 'hl-grid' }, Object.entries(x.pct).map(([k, v2]) => h('div', { class: 'hl-tile' + (v2 >= 80 ? '' : ' zero') }, h('span', { class: 'hl-n' }, String(v2).replace('.', ',') + '%'), h('span', { class: 'hl-l' }, L[k] || k)))),
                h('p', { class: 'faint' }, 'Κατάσταση έρευνας: ' + Object.entries(x.states).map(([k, n]) => `${SL[k] || k} ${fmt.num(n)}`).join(' · ')))),
              h('h3', { class: 'hl-area' }, `Τι μένει για άνθρωπο (${fmt.num(T.inbox.length)} εργασίες, ομαδοποιημένες)`),
              T.inbox.length ? h('ul', { class: 'hl-list' }, T.inbox.slice(0, 60).map((t) => h('li', null, h('b', null, fmt.num(t.n) + ' · '), t.title, h('div', { class: 'faint' }, t.what || ''),
                t.kind === 'brand-group' && t.status === 'candidate' ? h('div', { class: 'row', style: { gap: '6px', marginTop: '4px', flexWrap: 'wrap' } },
                  btn('Ίδια μάρκα', { cls: 'sm' }, () => { const names = t.title.replace(/^Μάρκα σε \d+ γραφές: /, '').split(' → ')[0].split(' / '); const canon = t.title.split(' → ')[1]; POST('/api/brands/decide', { verdict: 'same', names, canon, rel: 'misspelling' }).then(() => toast('Καταγράφηκε: ίδια μάρκα. Οι διορθώσεις εμφανίζονται στις Διορθώσεις.')).catch(fail); }),
                  btn('Διαφορετικές', { cls: 'sm ghost' }, () => { const names = t.title.replace(/^Μάρκα σε \d+ γραφές: /, '').split(' → ')[0].split(' / '); POST('/api/brands/decide', { verdict: 'distinct', names }).then(() => toast('Καταγράφηκε: διαφορετικές μάρκες (δεν ξαναπροτείνεται).')).catch(fail); })) : null,
                (t.products || []).filter((q) => q.id).length ? h('div', { class: 'faint' }, (t.products || []).filter((q) => q.id).slice(0, 4).map((q) => h('a', { href: '#', style: { marginRight: '8px' }, onclick: (e) => { e.preventDefault(); App.openProduct(q.site, q.id); } }, String(q.name).slice(0, 40)))) : null))) : h('p', { class: 'faint' }, 'Τίποτα.')));
          }
        } catch (_) { /* the trust is measured with «Νέα μέτρηση» */ }
        body.appendChild(brandsPanel());
        body.appendChild(newCatsPanel());
        if (open) { const m = v.metrics.find((x) => x.id === open); if (m) showItems(m.id, m.label); }
      };
      load();
    },
  };
})();
