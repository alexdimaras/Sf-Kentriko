/* (9/12 «θέλω να είναι συγκεντρωμένα όλα στο εργασίες… η υγεία καταλόγου: να κάνω ενέργεια από εδώ, όχι να με πετάει
   μπαμ στις διορθώσεις») the panels of the catalog's own work, ONE copy for every screen that shows them (Κέντρο εργασιών,
   Υγεία καταλόγου): the brands found, the same category twice, the descriptions of categories, the new subcategories,
   and the products behind a figure with their proposals (Ναι / Όχι right there). Every button goes through
   public/js/acts.js — the approvals of the Διορθώσεις; nothing reaches a site without the file / the person's paste. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, sitePill, modal, dlgHead } = App;
  const when = (t) => (t ? new Date(t).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '');
  const prodLinks = (list) => (list || []).filter((q) => q.id).slice(0, 5).map((q) => h('a', { href: '#', class: 'pn-prod', onclick: (e) => { e.preventDefault(); App.openProduct(q.site, q.id); } }, String(q.name).slice(0, 48)));
  const loading = (t) => h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), t || 'Φόρτωση…');
  const empty = (t) => h('div', { class: 'pn-empty' }, '✓ ', t);
  const VERDICT = { verified: 'ok', small: 'warn', notfound: 'crit', error: '' };

  // a list that shows its first 12 and the rest one click away (a long list nobody reads is no help)
  function shortList(items, row, n) {
    const box = h('div', { class: 'pn-list' }, items.slice(0, n || 12).map(row));
    if (items.length > (n || 12)) {
      const more = btn(`Δείξε και τα υπόλοιπα (${fmt.num(items.length - (n || 12))})`, { cls: 'sm ghost' }, () => { for (const x of items.slice(n || 12)) box.insertBefore(row(x), more); more.remove(); });
      box.appendChild(more);
    }
    return box;
  }

  // ---------- the same category twice / names that look alike (lib/catmerge.js) ----------
  const MERGE_STATE = { todo: ['για απόφαση', 'warn'], waiting: ['εγκρίθηκε — περιμένει το αρχείο', 'ok'], empty: ['άδεια: σβήνεται στο WooCommerce', ''], hidden: ['κρυφά προϊόντα στο WooCommerce', ''], tree: ['έχει υποκατηγορίες', ''], no: ['«διαφορετικές» (δική σου απόφαση)', ''] };
  function merge(o) {
    const site = (o && o.site) || 'sf';
    const box = h('div', { class: 'stack s' });
    const ctx = { refresh: () => load() };
    async function load() {
      clear(box).appendChild(loading('Συγκρίνω τις κατηγορίες…'));
      let r;
      try { r = await GET('/api/categories/merge', { site }); } catch (e) { clear(box).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      clear(box).appendChild(h('p', { class: 'faint' }, 'Μόνο από τα δικά σας δεδομένα: δύο κατηγορίες στο ίδιο σημείο με το ίδιο όνομα (ή ενικό / πληθυντικό, ή την ίδια μάρκα), και ονόματα που απλώς μοιάζουν — αυτά μόνο για ματιά. «Μετακίνησε» = τα προϊόντα φεύγουν από τη μία και μπαίνουν στην άλλη με το αρχείο των Διορθώσεων· η άδεια κατηγορία σβήνεται με το χέρι στο WooCommerce (κουμπί).'));
      const live = r.items.filter((g) => g.status !== 'no'), no = r.items.filter((g) => g.status === 'no');
      if (!live.length) box.appendChild(empty('Καμία διπλή ή παρόμοια κατηγορία.'));
      const card = (g) => {
        const st = MERGE_STATE[g.status] || ['', ''];
        const acts = g.others.flatMap((x) => x.acts);
        if (g.status === 'no') acts.push({ do: 'catmerge', key: g.key, verdict: 'undo', label: 'Αναίρεση («είναι ίδιες»)', ghost: true });
        else if (!g.sure) acts.push({ do: 'catmerge', key: g.key, verdict: 'different', label: 'Όχι, είναι διαφορετικές', ghost: true });
        return h('div', { class: 'pn-card' + (g.sure ? ' sure' : '') },
          h('div', { class: 'pn-head' }, h('b', null, [g.keep].concat(g.others).map((m) => `«${m.label || m.name}»`).join(' + ')),
            h('span', { class: 'pill sm ' + (g.sure ? 'ok' : 'warn') }, g.sure ? 'Σίγουρα ίδια' : g.kind === 'parent' ? 'Ίδιο όνομα με τη γονική' : 'Πιθανώς ίδια'), h('span', { class: 'pill sm ' + st[1] }, st[0])),
          h('div', { class: 'pn-meta' }, 'Στην «', g.parent, '» · ', [g.keep].concat(g.others).map((m) => `${m.label || m.name}: ${fmt.num(m.n)} προϊόντα${m.desc ? ' (με περιγραφή)' : ''}`).join(' · ')),
          h('div', { class: 'faint' }, g.why.join(' · ')),
          App.acts.bar(acts, ctx));
      };
      box.appendChild(shortList(live, card));
      if (no.length) box.appendChild(h('details', null, h('summary', { class: 'faint' }, `Είπες «διαφορετικές»: ${fmt.num(no.length)}`), h('div', { class: 'pn-list' }, no.map(card))));
    }
    load();
    return box;
  }

  // ---------- the descriptions of the categories (lib/catdesc.js) ----------
  function desc(o) {
    const site = (o && o.site) || 'sf';
    const box = h('div', { class: 'stack s' });
    const ctx = { refresh: () => load() };
    async function load() {
      clear(box).appendChild(loading('Γράφω τα κείμενα από τις δικές σας περιγραφές…'));
      let r;
      try { r = await GET('/api/catdesc', { site }); } catch (e) { clear(box).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      const st = r.style || {};
      clear(box).appendChild(h('div', { class: 'note' }, h('b', null, 'Το ύφος σας '), `(από ${fmt.num(st.n)} περιγραφές κατηγοριών): ${st.logo}% με λογότυπο μάρκας, ${st.heading}% με τίτλο «Είδος ΜΑΡΚΑ», ${st.center}% στο κέντρο, ~${fmt.num(st.medianLen)} χαρακτήρες. `,
        'Τα κείμενα γράφονται ΜΟΝΟ από ό,τι έχετε ήδη γράψει (για τη μάρκα σε άλλη κατηγορία της, για το είδος στη γονική) και από τα προϊόντα — κάθε πρόταση με την πηγή της. Το αρχείο προϊόντων δεν περνά περιγραφές κατηγοριών: εγκρίνεις, αντιγράφεις, επικολλάς (κουμπιά).'));
      if (!r.items.length) { box.appendChild(empty('Όλες οι κατηγορίες με προϊόντα έχουν περιγραφή.')); return; }
      const card = (x) => {
        const frame = h('iframe', { class: 'cd-preview sm', sandbox: '', title: 'Προεπισκόπηση', srcdoc: '<!doctype html><meta charset="utf-8"><style>body{font:13px/1.45 system-ui,sans-serif;margin:6px;color:#222}img{max-width:180px;height:auto}h2{font-size:15px;margin:4px 0}</style>' + x.html });
        return h('div', { class: 'pn-card' + (x.state === 'approved' ? ' sure' : '') },
          h('div', { class: 'pn-head' }, h('b', null, x.path), x.isNew ? h('span', { class: 'pill sm' }, 'νέα κατηγορία') : null,
            h('span', { class: 'pill sm ' + (x.state === 'approved' ? 'ok' : x.thin ? '' : 'warn') }, x.state === 'approved' ? `εγκρίθηκε${x.by ? ' (' + x.by + ')' : ''} — μένει η επικόλληση` : x.thin ? 'λίγα στοιχεία: γράψε κάτι δικό σου' : 'έτοιμο κείμενο'),
            h('span', { class: 'faint' }, `${fmt.num(x.n)} προϊόντα`)),
          frame,
          x.sources.length ? h('div', { class: 'faint pn-src' }, 'Πηγές: ', x.sources.map((s) => `${s.what} ← ${s.from}`).join(' · ')) : null,
          App.acts.bar(x.acts, ctx));
      };
      const approved = r.items.filter((x) => x.state === 'approved'), rest = r.items.filter((x) => x.state !== 'approved');
      if (approved.length) box.appendChild(h('h4', { class: 'pn-sub' }, `Εγκεκριμένες — αντέγραψε και επικόλλησε (${fmt.num(approved.length)})`), shortList(approved, card, 6));
      const fresh = rest.filter((x) => x.isNew).length;
      box.appendChild(h('h4', { class: 'pn-sub' }, `Για έγκριση: ${fmt.num(rest.length - fresh)} υπάρχουσες χωρίς περιγραφή${fresh ? ` + ${fmt.num(fresh)} νέες υποκατηγορίες (για όταν φτιαχτούν)` : ''}`));
      box.appendChild(shortList(rest, card, 8));
    }
    load();
    return box;
  }

  // ---------- the brands found (lib/brands.discoverView) + «Έλεγξε τη μάρκα» (lib/brandcheck.js) ----------
  const STC = { candidate: 'warn', provisional: '' };
  function brands() {
    const box = h('div', { class: 'stack s' });
    const ctx = { refresh: () => load() };
    async function load() {
      clear(box).appendChild(loading('Ψάχνω σε όλο τον κατάλογο…'));
      let r;
      try { r = await GET('/api/brands/discover'); } catch (e) { clear(box).appendChild(h('div', { class: 'faint' }, e.message)); return; }
      clear(box).appendChild(h('p', { class: 'faint' }, 'Η ομοιότητα ενός ονόματος δεν είναι απόδειξη: «Υποψήφιο» = ≥2 ανεξάρτητα προϊόντα, «Προσωρινό» = μία ένδειξη. «Έλεγξε τη μάρκα» ψάχνει στο internet το δικό της site και ≥2 ανεξάρτητα καταστήματα (γίνεται και μόνο του). Τίποτα δεν μπαίνει στο μητρώο ή στα sites χωρίς το κλικ σου.'));
      let any = false;
      for (const sec of r.sections) {
        if (!sec.items.length) continue;
        any = true;
        const item = (x) => {
          const extra = [];
          if (sec.id === 'spelling' && x.names.length >= 2) extra.push({ do: 'brand', body: { verdict: 'same', names: x.names, canon: x.canon || x.names[0], rel: x.rel === 'alias?' ? 'alias' : 'misspelling' }, label: 'Ίδια μάρκα', done: `Καταγράφηκε: ίδια μάρκα (${x.canon || x.names[0]}).` }, { do: 'brand', body: { verdict: 'distinct', names: x.names }, label: 'Διαφορετικές', ghost: true, done: 'Καταγράφηκε: διαφορετικές μάρκες.' });
          if (sec.id === 'lines' && x.names.length === 2) extra.push({ do: 'brand', body: { verdict: 'same', names: x.names, canon: x.canon || x.names[1], rel: 'line' }, label: `Σειρά της ${x.canon || x.names[1]}`, done: 'Καταγράφηκε: σειρά της μάρκας.' }, { do: 'brand', body: { verdict: 'distinct', names: x.names }, label: 'Διαφορετικές', ghost: true });
          if (sec.id === 'homonym' && x.names.length >= 2) extra.push({ do: 'brand', body: { verdict: 'distinct', names: x.names.slice(0, 2) }, label: 'Διαφορετικές εταιρείες' }, { do: 'brand', body: { verdict: 'same', names: x.names, canon: x.names[0], rel: 'alias' }, label: 'Ίδια μάρκα', ghost: true });
          if (sec.id === 'maker' && x.from && x.to) extra.push({ do: 'brand', body: { verdict: 'same', names: [x.to, x.from], canon: x.to, rel: x.rel === 'manufacturer' ? 'manufacturer' : 'distributor' }, label: `${x.from} = κατασκευαστής / διανομέας της ${x.to}` });
          const ck = x.check;
          return h('div', { class: 'pn-card' },
            h('div', { class: 'pn-head' }, h('b', null, x.name), h('span', { class: 'pill sm ' + (STC[x.status] || '') }, x.statusLabel), x.n ? h('span', { class: 'faint' }, `${fmt.num(x.n)} προϊόντα`) : null,
              x.done ? h('span', { class: 'pill sm ok' }, `${fmt.num(x.done)} εγκρίθηκαν ήδη`) : null,
              ck ? h('span', { class: 'pill sm ' + (VERDICT[ck.verdict] || ''), title: (ck.why || []).join(' · ') }, '🌐 ' + ck.label) : null),
            h('div', { class: 'faint' }, x.proof.join(' · ')),
            ck ? h('div', { class: 'pn-check' }, (ck.why || []).join(' · '), ck.at ? h('span', { class: 'faint' }, ` (έλεγχος ${when(ck.at)})`) : null) : null,
            x.examples.length ? h('div', { class: 'faint' }, prodLinks(x.examples)) : null,
            App.acts.bar((x.acts || []).concat(extra), ctx));
        };
        box.appendChild(h('details', { class: 'pn-sec', open: ['unknown', 'wrong', 'maker', 'notBrand'].includes(sec.id) }, h('summary', null, h('b', null, `${sec.label} (${fmt.num(sec.n)})`), h('span', { class: 'faint' }, ' — ' + sec.why)),
          h('p', { class: 'faint' }, 'Τι κάνεις: ' + sec.action), shortList(sec.items, item, 10), sec.n > sec.items.length ? h('p', { class: 'faint' }, `Φαίνονται ${fmt.num(sec.items.length)} από ${fmt.num(sec.n)}.`) : null));
      }
      if (!any) box.appendChild(empty('Κανένα εύρημα μαρκών για απόφαση.'));
    }
    load();
    return box;
  }

  // ---------- the subcategories the products wait for (catstructure.newCategoriesView) ----------
  function newcats(o) {
    const sites = (o && o.sites) || ['sf', 'st'];
    const box = h('div', { class: 'stack s' });
    const ctx = { refresh: () => load() };
    async function load() {
      clear(box).appendChild(h('p', { class: 'faint' }, 'Με το κουμπί διαλέγεις όνομα και προϊόντα (προεπισκόπηση)· η κατηγορία φτιάχνεται ΜΟΝΟ όταν κάνεις εισαγωγή του αρχείου στο WooCommerce. Με 1 προϊόν = προσωρινή ιδέα (χωρίς κουμπί).'));
      for (const site of sites) {
        const part = h('div', { class: 'stack s' }, h('h4', { class: 'pn-sub' }, sitePill(site), ' ', h('span', { class: 'muted' }, 'φόρτωση…')));
        box.appendChild(part);
        let r;
        try { r = await GET('/api/categories/new', { site }); } catch (e) { part.firstChild.lastChild.replaceWith(h('span', { class: 'faint' }, e.message)); continue; }
        const real = r.items.filter((x) => !(x.certainty && x.certainty.provisional)), prov = r.items.length - real.length;
        part.firstChild.lastChild.replaceWith(h('span', { class: 'faint' }, `${fmt.num(real.length)} προτάσεις · ${fmt.num(prov)} προσωρινές ιδέες`));
        const row = (x) => h('div', { class: 'pn-card' },
          h('div', { class: 'pn-head' }, h('b', null, x.path), h('span', { class: 'pill sm ' + (x.certainty && x.certainty.provisional ? '' : 'warn') }, x.certainty ? x.certainty.label : ''), h('span', { class: 'faint' }, `${fmt.num(x.n)} προϊόντα · ${x.type === 'brand' ? 'μάρκα' : x.type === 'facet' ? 'διάσταση' : 'είδος'}`),
            x.done ? h('span', { class: 'pill sm ok' }, `${fmt.num(x.done)} εγκρίθηκαν ήδη`) : null),
          h('div', { class: 'faint' }, x.why),
          (x.candidates || []).length ? h('div', { class: 'faint' }, 'Υποψήφια από αλλού: ' + x.candidates.slice(0, 5).map((q) => q.name).join(' · ')) : null,
          h('div', { class: 'faint' }, prodLinks((x.products || []).map((q) => Object.assign({ site }, q)))),
          App.acts.bar(x.acts, ctx));
        if (!real.length) part.appendChild(empty('Καμία νέα υποκατηγορία με ≥2 προϊόντα.'));
        else part.appendChild(shortList(real, row, 10));
        if (prov) part.appendChild(h('details', null, h('summary', { class: 'faint' }, `Προσωρινές ιδέες (1 προϊόν): ${fmt.num(prov)}`), h('div', { class: 'pn-list' }, r.items.filter((x) => x.certainty && x.certainty.provisional).slice(0, 40).map(row))));
      }
    }
    load();
    return box;
  }

  // ---------- the products behind a figure, with what can be done for each RIGHT HERE (a window over the page) ----------
  async function items(id, label, after) {
    const body = h('div', { class: 'stack s' }, loading('Φέρνω τα προϊόντα και τις προτάσεις τους…'));
    let changed = false;
    modal.open(h('div', null, dlgHead(label, 'Ναι / Όχι εδώ — ό,τι εγκρίνεις μπαίνει στο αρχείο των Διορθώσεων'), body), { wide: true, onClose: () => { if (changed && after) after(); } });
    const reload = async () => {
      let r;
      try { r = await GET('/api/catalog-health/items', { id, acts: '1' }); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      clear(body);
      body.appendChild(h('div', { class: 'row tight', style: { justifyContent: 'space-between', flexWrap: 'wrap' } },
        h('span', { class: 'faint' }, `${fmt.num(r.n)} προϊόντα${r.items.length < r.n ? ` · φαίνονται τα πρώτα ${fmt.num(r.items.length)}` : ''} · με έτοιμη πρόταση: ${fmt.num(r.ready || 0)}`),
        r.field ? btn('Όλες στις Διορθώσεις', { cls: 'sm ghost', icon: 'arrow' }, () => { modal.close(); App.go('fixes', { field: r.field }); }) : null));
      if (!r.items.length) { body.appendChild(empty('Κανένα.')); return; }
      const row = (x) => {
        const slot = h('div');
        const c = { site: x.site, id: x.id, slot, refresh: () => { changed = true; reload(); } };
        return h('div', { class: 'pn-card' + ((x.fixes || []).length ? ' has-fix' : '') },
          h('div', { class: 'pn-head' }, sitePill(x.site), x.id ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openProduct(x.site, x.id); } }, x.name) : h('b', null, x.name),
            x.approved ? h('span', { class: 'pill sm ok' }, 'εγκρίθηκε') : null),
          x.text ? h('div', { class: 'faint' }, x.text) : null,
          (x.fixes || []).map((f) => h('div', { class: 'pn-fix' }, h('span', { class: 'pill sm ' + (f.confidence >= 85 ? 'ok' : f.confidence >= 60 ? 'warn' : '') }, `${f.confidence}%`), ' ', h('b', null, f.label), ': ',
            f.from ? h('span', { class: 'strike faint' }, f.from) : null, f.from ? ' → ' : '', h('span', null, f.to || '—'), f.why ? h('div', { class: 'faint' }, f.why) : null)),
          App.acts.bar(x.acts, c), slot);
      };
      body.appendChild(shortList(r.items, row, 40));
    };
    await reload();
  }

  /** (9/12) the bar of the understanding: Κατανοητά / Μερικώς / Δεν κατανοήθηκαν, for both sites and each one. */
  function levelsBar(L, before) {
    if (!L || !L.total) return null;
    const parts = [['good', 'Κατανοητά', 'ok'], ['partial', 'Μερικώς', 'warn'], ['poor', 'Δεν κατανοήθηκαν', 'crit']];
    const diff = before && before.total ? Math.round((L.pct - before.pct) * 10) / 10 : null;
    return h('div', { class: 'lv-box' },
      h('div', { class: 'lv-top' }, h('span', { class: 'lv-pct' }, String(L.pct).replace('.', ',') + '%'), h('span', null, h('b', null, 'κατανοητά προϊόντα'), h('span', { class: 'faint' }, ` · ${fmt.num(L.good)} από ${fmt.num(L.total)}`),
        diff ? h('span', { class: 'pill sm ' + (diff > 0 ? 'ok' : 'crit') }, `${diff > 0 ? '▲' : '▼'} ${String(Math.abs(diff)).replace('.', ',')}% από την προηγούμενη`) : null)),
      h('div', { class: 'lv-bar', role: 'img', 'aria-label': parts.map(([k, l]) => `${l}: ${L[k]}`).join(', ') }, parts.filter(([k]) => L[k]).map(([k, l, c]) => h('i', { class: 'lv-' + c, style: { flexGrow: String(L[k]) }, title: `${l}: ${fmt.num(L[k])}` }))),
      h('div', { class: 'lv-legend' }, parts.map(([k, l, c]) => h('span', null, h('i', { class: 'lv-' + c }), `${l}: `, h('b', null, fmt.num(L[k])))),
        Object.entries(L.sites || {}).map(([site, x]) => h('span', { class: 'lv-site' }, sitePill(site), ` ${String(x.pct).replace('.', ',')}%`))));
  }

  App.panels = { merge, desc, brands, newcats, items };
  App.levelsBar = levelsBar;
})();
