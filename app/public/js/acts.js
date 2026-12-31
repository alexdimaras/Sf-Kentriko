/* (8/12 «η εφαρμογή να μην δίνει απλά πληροφορίες — να πράττει και να ενεργεί παντού») ONE way every screen turns a
   finding into an action: the server says what can be done ({ do, label, … }), this file does it through what already
   exists — the approvals of the Διορθώσεις (a person's click is the approval: history, «Αναίρεση» in «Πρόσφατα»),
   the internet research, the AI, the brand registry. Nothing reaches a site without the file the person imports.

   kinds of action:
     fix       approve a ready proposal of the Διορθώσεις (and «Όχι») · undo: an approval back (Πρόσφατα does the same)
     set       a value for one product, approved as the person's own change (shown first: Πριν → Μετά)
     edit      the editor, filled with a value to start from (title, brand, code, EAN, category, description)
     choose    one of a few values (a subcategory)
     many      the same brand / category for many products: a preview first, every product can be left out
     research  the internet research for the product · research-many / research-metric for many
     aidesc    a description by the AI of the computer, from the product's own facts (it comes for approval)
     brand     a decision of the brand registry (same / distinct / «δεν ισχύει»), undoable
     go        another screen, already filtered · list / panel: something of the same screen
     link      a page of the shop's admin, in a new tab (delete an empty category, paste a description) — by the person
     copy      a text to the clipboard (a category description written for approval)
     catmerge  «Όχι, είναι διαφορετικές» on two categories that look alike (remembered; «Αναίρεση» brings them back)
     catdesc   the text of a category's description: approve · «Έγινε» (pasted in WooCommerce) · undo; catdesc-edit: change it first
     brandcheck  «Έλεγξε τη μάρκα»: the internet for one name (its own site, independent shops) — the answer comes back here */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, modal, dlgHead, watchJob } = App;
  const short = (v) => { const s = typeof v === 'string' ? v : v && v.path ? v.path : ''; return s.length > 90 ? s.slice(0, 88) + '…' : s; };
  const done = (ctx, msg, o) => { toast(msg, o); if (ctx && ctx.refresh) ctx.refresh(); };
  const lock = (b, on) => { if (b) b.disabled = !!on; };

  // the value written by a person: Πριν → Μετά once more, then it is approved (it waits in Διορθώσεις for the file)
  async function setOne(a, ctx, b) {
    const ok = a.noConfirm || await App.confirmBox(a.label, (a.show ? 'Νέα τιμή: ' + short(a.show) + '. ' : '') + 'Εγκρίνεται ως δική σου αλλαγή και περιμένει στις Διορθώσεις το αρχείο για το site (αναίρεση: Διορθώσεις → Πρόσφατα).', 'Ναι, έγκριση');
    if (!ok) return;
    lock(b, true);
    return POST('/api/fixes/manual', { site: a.site || ctx.site, id: a.id || ctx.id, field: a.field, value: a.value })
      .then(() => done(ctx, 'Εγκρίθηκε: ' + (short(a.show) || 'η αλλαγή') + ' — μπαίνει στο αρχείο των Διορθώσεων.'))
      .catch((e) => { lock(b, false); fail(e); });
  }

  // the editor of the field, under the buttons, filled with where to start from
  function editor(a, ctx) {
    const site = a.site || ctx.site, id = a.id || ctx.id;
    const slot = ctx.slot;
    if (!slot) return;
    let read;
    let node;
    if (App.EDIT_FIELDS[a.field]) {
      const start = a.field === 'cats' ? (a.value || {}) : a.field === 'price' ? (a.value || {}) : { value: typeof a.value === 'string' ? a.value : '' };
      const ed = App.fieldEditor(a.field, site, start);
      node = ed.node; read = ed.value;
    } else {
      const inp = a.field === 'name' ? h('input', { type: 'text', value: a.value || '', style: { width: '100%' } }) : h('textarea', { rows: a.field === 'desc' ? 8 : 3, style: { width: '100%' } }, a.value || '');
      node = inp; read = () => inp.value;
      setTimeout(() => inp.focus(), 40);
    }
    clear(slot).appendChild(h('div', { class: 'stack s act-edit' }, h('b', null, a.label), node,
      a.note ? h('div', { class: 'note warn' }, a.note) : null,
      a.field === 'name' ? h('div', { class: 'faint' }, 'Μόνο κεφαλαία, ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ [ΧΡΩΜΑ], χωρίς κωδικό (γίνεται μόνο του).') : null,
      h('div', { class: 'row tight' },
        btn('Αποθήκευση (εγκρίνεται)', { cls: 'sm primary', icon: 'check' }, (ev) => {
          const v = read();
          if (v == null || v === '') { toast('Συμπλήρωσε την τιμή.', { err: true }); return; }
          const b = ev.currentTarget; lock(b, true);
          POST('/api/fixes/manual', { site, id, field: a.field, value: v })
            .then((r) => { clear(slot); done(ctx, 'Αποθηκεύτηκε και εγκρίθηκε' + (r && typeof r.to === 'string' ? ': ' + short(r.to) : '') + ' — μπαίνει στο αρχείο των Διορθώσεων.'); })
            .catch((e) => { lock(b, false); fail(e); });
        }),
        btn('Άκυρο', { cls: 'sm ghost' }, () => clear(slot)))));
    slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // one of a few values (the subcategories of a parent): a list and «Βάλ' το εκεί»
  function chooser(a, ctx) {
    const s = h('select', null, (a.options || []).map((o, i) => h('option', { value: String(i), title: o.title || '' }, o.label)));
    return h('span', { class: 'row tight act-choose' }, s, btn(a.label || 'Βάλ\' το εκεί', { cls: 'sm' }, (ev) => {
      const o = (a.options || [])[Number(s.value)];
      if (o) setOne({ field: a.field, value: o.value, show: o.title || o.label, label: 'Κατηγορία: ' + (o.title || o.label) }, ctx, ev.currentTarget);
    }));
  }

  // the same change for many products: what each one has now and what it gets, each can be left out; the name of a new
  // category can be changed; then only the ones kept (one group in «Πρόσφατα», undone together)
  async function many(a, ctx) {
    const body = h('div', { class: 'stack s' }, h('span', { class: 'muted' }, 'Ετοιμάζω την προεπισκόπηση…'));
    modal.open(h('div', null, dlgHead(a.label, a.parent ? 'Γονική κατηγορία: ' + a.parent : null), body), { wide: true });
    const name = a.nameEdit ? h('input', { type: 'text', value: (a.value && a.value.name) || '', style: { width: '100%' } }) : null;
    const value = () => (a.nameEdit ? Object.assign({}, a.value, { name: name.value }) : a.value);
    const all = (a.items || []).map((x) => Object.assign({ pick: true }, x)).concat((a.extra || []).map((x) => Object.assign({ pick: false, extra: true }, x)));
    let rows = [];
    const list = h('div', { class: 'act-many' });
    const foot = h('div', { class: 'dlg-foot' });
    const draw = () => {
      clear(list);
      const by = new Map(rows.map((r) => [r.site + ':' + r.id, r]));
      for (const x of all) {
        const r = by.get(x.site + ':' + x.id) || {};
        const cb = h('input', { type: 'checkbox', checked: x.pick && !r.skip, disabled: !!r.skip, onchange: (e) => { x.pick = e.target.checked; count(); } });
        list.appendChild(h('label', { class: 'act-row' + (r.skip ? ' skip' : '') }, cb,
          h('span', { class: 'act-name' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openProduct(x.site, x.id); } }, r.name || x.name || '#' + x.id), x.extra ? h('span', { class: 'pill sm' }, 'από αλλού') : null),
          h('span', { class: 'act-ba faint' }, r.skip ? r.skip : [r.from ? h('span', { class: 'strike' }, short(r.from)) : h('span', null, 'κενό'), ' → ', h('b', null, short(r.to) || '…')])));
      }
      count();
    };
    const go = btn('Έγκριση', { cls: 'primary', icon: 'check' }, async () => {
      const keep = all.filter((x) => x.pick && !(rows.find((r) => r.site === x.site && r.id === x.id) || {}).skip);
      if (!keep.length) { toast('Δεν διάλεξες προϊόντα.', { err: true }); return; }
      lock(go, true);
      try {
        const r = await POST('/api/fixes/manual-many', { field: a.field, value: value(), items: keep.map((x) => ({ site: x.site, id: x.id })), via: a.via || '' });
        modal.close();
        done(ctx, `Εγκρίθηκε σε ${fmt.pl(fmt.num(r.count), 'προϊόντα')}${r.skipped ? ` (${fmt.num(r.skipped)} έμειναν: τα είχαν ήδη / δεν ταίριαζαν)` : ''} — περιμένουν στις Διορθώσεις το αρχείο για το site.`,
          { ms: 9000, action: { label: 'Διορθώσεις', fn: () => App.go('fixes', { tab: 'approved', field: a.field }) } });
      } catch (e) { lock(go, false); fail(e); }
    });
    const count = () => { const n = all.filter((x) => x.pick && !(rows.find((r) => r.site === x.site && r.id === x.id) || {}).skip).length; go.lastChild.textContent = `Έγκριση για ${fmt.num(n)}`; go.disabled = !n; };
    const preview = async () => {
      try {
        const r = await POST('/api/fixes/manual-many', { field: a.field, value: value(), items: all.map((x) => ({ site: x.site, id: x.id })), dry: true });
        rows = r.rows || [];
        draw();
      } catch (e) { clear(list).appendChild(h('div', { class: 'note crit' }, e.message)); go.disabled = true; }
    };
    App.add(clear(body), [
      a.note ? h('div', { class: 'note' }, a.note) : null,
      name ? h('label', { class: 'field' }, 'Όνομα νέας κατηγορίας', name, btn('Ενημέρωση προεπισκόπησης', { cls: 'sm ghost' }, preview)) : null,
      h('div', { class: 'row tight' }, btn('Όλα', { cls: 'sm ghost' }, () => { all.forEach((x) => { x.pick = true; }); draw(); }), btn('Κανένα', { cls: 'sm ghost' }, () => { all.forEach((x) => { x.pick = false; }); draw(); }),
        h('span', { class: 'faint' }, 'Βγάλε το τικ από όσα δεν είσαι σίγουρος. Κάθε προϊόν ανοίγει με κλικ.')),
      list]);
    foot.append(btn('Άκυρο', () => modal.close()), go);
    body.appendChild(foot);
    draw();
    await preview();
  }

  // the text of a category description: HTML on the left, how it looks on the right; «Έγκριση» keeps the person's text
  function descEditor(a, ctx) {
    const ta = h('textarea', { rows: 10, style: { width: '100%', fontFamily: 'monospace', fontSize: '12.5px' } }, a.html || '');
    // (a sandboxed frame: the text is shown as the shop shows it, and nothing in it runs)
    const view = h('iframe', { class: 'cd-preview', sandbox: '', title: 'Προεπισκόπηση' });
    const draw = () => { view.srcdoc = '<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui,sans-serif;margin:10px;color:#222}img{max-width:100%;height:auto}h2{font-size:18px}</style>' + ta.value; };
    ta.addEventListener('input', draw);
    const go = btn('Έγκριση αυτού του κειμένου', { cls: 'primary', icon: 'check' }, () => { modal.close(); run({ do: 'catdesc', key: a.key, verdict: 'approve', html: ta.value, id: a.id, path: a.path }, ctx); });
    modal.open(h('div', null, dlgHead('Περιγραφή κατηγορίας', a.path || ''),
      h('div', { class: 'cd-edit' }, h('div', { class: 'stack s' }, h('b', null, 'Κείμενο (HTML)'), ta), h('div', { class: 'stack s' }, h('b', null, 'Πώς φαίνεται'), view)),
      h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), go)), { wide: true });
    draw();
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (_) {
      const ta = h('textarea', { style: { position: 'fixed', top: '-1000px' } }, t); document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_e) { ok = false; }
      ta.remove(); return ok;
    }
  }

  function research(keys, label, ctx) {
    return POST('/api/codes/find', keys ? { keys } : { site: ctx.site, id: ctx.id, mode: 'full' })
      .then((job) => {
        // (11/12) the number the server took (at most 400), and where: the shop's computers or this one
        const n = job && job.queued != null ? job.queued : keys ? Math.min(keys.length, 400) : 0;
        toast(!keys ? 'Η έρευνα ξεκίνησε: ό,τι βρεθεί έρχεται εδώ για έγκριση.'
          : `Η έρευνα ξεκίνησε για ${fmt.pl(fmt.num(n), 'προϊόντα')}${job && job.computers ? ' στους υπολογιστές' : ''}${keys.length > n ? ` (από ${fmt.num(keys.length)}: τα υπόλοιπα με νέο πάτημα)` : ''}: ό,τι βρεθεί έρχεται στις Διορθώσεις για έγκριση.`, { ms: 8000 });
        watchJob(job, { done: () => done(ctx, (label || 'Έρευνα') + ': τελείωσε.') });
      })
      .catch(fail);
  }

  /** Do one action. ctx: { site, id, refresh, slot, list(id, label), panel(name) } */
  function run(a, ctx, ev) {
    ctx = ctx || {};
    const b = ev && ev.currentTarget;
    switch (a.do) {
      case 'fix': lock(b, true); return POST('/api/fixes/decide', { ids: [a.id], status: 'approved' }).then((r) => done(ctx, 'Εγκρίθηκε — μπαίνει στο αρχείο των Διορθώσεων.' + (r && r.headings ? ' Η επικεφαλίδα της περιγραφής ακολούθησε τον τίτλο.' : ''))).catch((e) => { lock(b, false); fail(e); });
      case 'undo':
        return App.confirmBox('Αναίρεση;', 'Η έγκριση γυρίζει πίσω (μια δική σου αλλαγή σβήνεται, μια πρόταση ξαναπεριμένει). Μένει γραμμή στο ιστορικό.', 'Αναίρεση').then((ok) => {
          if (!ok) return null;
          lock(b, true);
          return POST('/api/fixes/decide', { ids: a.ids || [], status: 'pending' }).then(() => done(ctx, 'Αναιρέθηκε.')).catch((e) => { lock(b, false); fail(e); });
        });
      case 'reject': lock(b, true); return POST('/api/fixes/decide', { ids: [a.id], status: 'rejected' }).then(() => done(ctx, 'Απορρίφθηκε.')).catch((e) => { lock(b, false); fail(e); });
      case 'set': return setOne(a, ctx, b);
      case 'edit': return editor(a, ctx);
      case 'many': return many(a, ctx);
      case 'research': return research(null, a.label, ctx);
      case 'research-many': return research(a.keys || [], a.label, ctx);
      case 'research-metric': return GET('/api/catalog-health/items', { id: a.id }).then((r) => { const keys = (r.items || []).filter((x) => x.id).map((x) => x.site + ':' + x.id).slice(0, 400); if (!keys.length) { toast('Κανένα προϊόν.'); return null; } return research(keys, a.label, ctx); }).catch(fail);
      case 'aidesc':
        lock(b, true); toast('Το AI γράφει… (μπορεί να πάρει 1–2 λεπτά)');
        return POST('/api/fixes/ai-desc', { site: ctx.site, id: ctx.id }).then((x) => done(ctx, 'Έτοιμη: διάβασέ τη πριν την έγκριση (Τι θέλει αυτό το προϊόν).' + ((x && x.notes) || []).slice(0, 1).map((n) => ' ' + n).join(''))).catch((e) => { lock(b, false); fail(e); });
      case 'brand':
        lock(b, true);
        return POST('/api/brands/decide', a.body).then((rec) => {
          done(ctx, a.done || 'Καταγράφηκε στο μητρώο μαρκών.', rec && rec.id ? { ms: 9000, action: { label: 'Αναίρεση', fn: () => POST('/api/brands/decide', { verdict: 'undo', id: rec.id, names: a.body.names }).then(() => done(ctx, 'Αναιρέθηκε.')).catch(fail) } } : undefined);
        }).catch((e) => { lock(b, false); fail(e); });
      case 'link': { const w = window.open('about:blank', '_blank'); if (w) { w.opener = null; w.location.href = a.url; } else toast('Ο browser μπλόκαρε το νέο παράθυρο: ' + a.url, { ms: 12000 }); return null; }
      case 'copy': return copyText(a.text || '').then((ok) => toast(ok ? (a.done || 'Αντιγράφηκε.') : 'Δεν έγινε αντιγραφή: επίλεξε το κείμενο με το χέρι.', { err: !ok, ms: 7000 }));
      case 'catmerge':
        lock(b, true);
        return POST('/api/categories/merge/decide', { key: a.key, verdict: a.verdict || 'different' })
          .then(() => done(ctx, a.verdict === 'undo' ? 'Οι κατηγορίες ξαναεμφανίζονται για απόφαση.' : 'Καταγράφηκε: διαφορετικές κατηγορίες (δεν ξαναπροτείνονται).', a.verdict === 'undo' ? undefined : { ms: 9000, action: { label: 'Αναίρεση', fn: () => POST('/api/categories/merge/decide', { key: a.key, verdict: 'undo' }).then(() => done(ctx, 'Αναιρέθηκε.')).catch(fail) } }))
          .catch((e) => { lock(b, false); fail(e); });
      case 'catdesc':
        lock(b, true);
        return POST('/api/catdesc/decide', { key: a.key, verdict: a.verdict, html: a.html, id: a.id, path: a.path })
          .then(() => done(ctx, a.verdict === 'approve' ? 'Εγκρίθηκε: αντέγραψέ το και επικόλλησέ το στην κατηγορία στο WooCommerce (το αρχείο προϊόντων δεν περνά περιγραφές κατηγοριών).' : a.verdict === 'done' ? 'Σημειώθηκε ότι πέρασε στο site.' : 'Αναιρέθηκε.', { ms: 9000 }))
          .catch((e) => { lock(b, false); fail(e); });
      case 'catdesc-edit': return descEditor(a, ctx);
      case 'brandcheck':
        lock(b, true); toast(`Ψάχνω στο internet για «${a.name}» (λίγα δευτερόλεπτα έως 1 λεπτό)…`);
        return POST('/api/brands/check', { name: a.name, kind: a.kind || '' })
          .then((job) => watchJob(job, { done: (res) => { const r = res || {}; done(ctx, `«${a.name}»: ${r.label || 'έλεγχος τελείωσε'}${(r.why || [])[0] ? ' — ' + r.why[0] : ''}`, { ms: 12000 }); } }))
          .catch((e) => { lock(b, false); fail(e); });
      case 'brandabout':
        lock(b, true); toast(`Διαβάζω το επίσημο site της «${a.name}» και γράφω 2–3 προτάσεις (έως 1–2 λεπτά)…`);
        return POST('/api/brands/about', { name: a.name })
          .then((job) => (job && job.job ? watchJob(job, { done: (res) => { const r = res || {}; done(ctx, `«${a.name}»: ${r.label || 'τελείωσε'}${(r.why || [])[0] ? ' — ' + r.why[0] : ''}`, { ms: 14000 }); } }) : done(ctx, (job && job.text) || 'Τελείωσε.')))
          .catch((e) => { lock(b, false); fail(e); });
      case 'go': return App.go(a.view, a.params || {});
      case 'open': return App.openProduct(a.site, a.id);
      case 'list': return ctx.list ? ctx.list() : null;
      case 'panel': return ctx.panel ? ctx.panel(a.panel) : null;
      default: return null;
    }
  }

  /** The buttons of a list of actions (the first one primary when the server says so). */
  function bar(list, ctx) {
    const acts = (list || []).filter(Boolean);
    if (!acts.length) return null;
    const row = h('div', { class: 'row tight act-bar' });
    for (const a of acts) {
      if (a.do === 'choose') { row.appendChild(chooser(a, ctx)); continue; }
      row.appendChild(btn(a.label, { cls: 'sm' + (a.primary ? ' primary' : a.ghost ? ' ghost' : ''), icon: a.do === 'research' || a.do === 'research-many' || a.do === 'research-metric' || a.do === 'brandcheck' || a.do === 'brandabout' ? 'search' : a.do === 'edit' ? 'edit' : a.do === 'go' || a.do === 'panel' || a.do === 'list' || a.do === 'link' ? 'arrow' : a.do === 'aidesc' ? 'bolt' : a.do === 'brand' || a.do === 'undo' || a.do === 'catmerge' || a.do === 'copy' || a.do === 'catdesc' ? null : a.do === 'catdesc-edit' ? 'edit' : 'check', title: a.show ? 'Νέα τιμή: ' + short(a.show) : a.note || '' }, (ev) => run(a, ctx, ev)));
      // a ready proposal: «Όχι» next to its approval
      if (a.do === 'fix') row.appendChild(btn('Όχι', { cls: 'sm ghost' }, (ev) => run({ do: 'reject', id: a.id }, ctx, ev)));
    }
    return row;
  }

  App.acts = { run, bar, copyText };
})();
