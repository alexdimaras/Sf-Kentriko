/* Διορθώσεις — everything the program filled in by itself, waiting for a yes */
'use strict';
(function () {
  const { h, clear, btn, icon, fmt, GET, POST, toast, fail, modal, dlgHead, thumb, pageHead, siteName, sitePill, fileReady, watchJob, debounce } = App;
  const STATUS = [['pending', 'Περιμένουν'], ['recent', 'Πρόσφατα'], ['approved', 'Εγκρίθηκαν'], ['exported', 'Στο αρχείο'], ['rejected', 'Απορρίφθηκαν']];
  const EAN_PROOF_CLS = { supplier: 'ok', shops3: 'ok', shops2: 'ok', weak: 'warn', one: 'warn' };

  // word-level difference of two titles → the old title with what leaves marked, the new one with what comes marked
  function wordDiff(a, b) {
    const A = String(a || '').split(/\s+/).filter(Boolean), B = String(b || '').split(/\s+/).filter(Boolean);
    const n = A.length, m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const before = [], after = [];
    let i = 0, j = 0, changed = false;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { before.push(h('span', null, A[i]), ' '); after.push(h('span', null, B[j]), ' '); i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { before.push(h('del', null, A[i]), ' '); i++; changed = true; }
      else { after.push(h('ins', null, B[j]), ' '); j++; changed = true; }
    }
    if (!changed) after.push(h('span', { class: 'faint' }, ' (αλλάζουν μόνο τα κενά)'));
    return { before, after };
  }
  // (14/12 owner «να λέει καλύτερα το πριν και μετά») the two sides said in words: what the site has NOW, what it
  //  becomes once you approve — the same words on every card, the big and the one-line ones
  const NOW_CAP = 'Τώρα στο site', NEXT_CAP = 'Μετά την έγκριση';
  /** «Πριν» over «Μετά», the same way for every kind of change: what is there now, what it becomes. */
  function beforeAfter(before, after, opts) {
    const o = opts || {};
    return h('div', { class: 'ba' + (o.cls ? ' ' + o.cls : '') },
      h('div', { class: 'ba-row ba-old' }, h('span', { class: 'ba-cap' }, NOW_CAP), h('div', { class: 'ba-val' }, before)),
      h('div', { class: 'ba-row ba-new' }, h('span', { class: 'ba-cap' }, NEXT_CAP), h('div', { class: 'ba-val' }, after)));
  }
  const none = (text) => h('span', { class: 'ba-none' }, text || '—');
  // plain text of a description (a space between paragraphs and list items, not "μέροςΘήκη")
  // (parsed as an inert document: nothing in a supplier's text can run or load)
  const textOf = (html) => { const d = new DOMParser().parseFromString(String(html || '').replace(/<(\/?)(p|li|h\d|div|tr|td|th|ul|ol|br)\b/gi, ' <$1$2'), 'text/html'); return ((d.body && d.body.textContent) || '').replace(/\s+/g, ' ').trim(); };

  function preview(label, html, empty) {
    const box = h('div', { class: 'fx-prev' }, h('div', { class: 'faint fx-cap' }, label));
    const t = textOf(html);
    if (!t) { box.appendChild(h('div', { class: 'fx-empty' }, empty || 'Τίποτα')); return box; }
    box.appendChild(h('div', { class: 'fx-text' }, t.length > 260 ? t.slice(0, 260) + '…' : t, h('span', { class: 'faint' }, ` · ${fmt.num(t.length)} χαρ.`)));
    box.appendChild(h('button', { type: 'button', class: 'linkish', onclick: () => modal.open(h('div', null, dlgHead(label), App.sandboxPreview(html), h('div', { class: 'dlg-foot' }, btn('Κλείσιμο', { cls: 'primary' }, () => modal.close())))) }, 'Πλήρης προβολή'));
    return box;
  }

  // (14/12 #11 «να φαίνεται τι αλλάζει στην περιγραφή») ONE text, word by word: what leaves struck out, what comes with a
  //  soft underline; long unchanged stretches shortened to a few words around each change (easy on the eye, both themes)
  function textDiff(a, b) {
    const A = textOf(a).split(' ').filter(Boolean), B = textOf(b).split(' ').filter(Boolean);
    if (!A.length || !B.length || A.length * B.length > 2500000) return null;
    // (14/12 «γιατί δείχνει +0 λέξεις −0;»: 26 από 1.666 προτάσεις του πραγματικού καταλόγου — η επικεφαλίδα που ακολουθεί
    //  τον τίτλο αλλάζει μόνο κεφαλαία / σημεία: Led → LED, 5000lm → 5000LM, «Pvs-07 NNVT» → «PVS-07: Nnvt» — και η σύγκριση
    //  τα αγνοούσε) λέξη προς λέξη ακριβώς όπως γράφεται: ό,τι αλλάζει, ακόμα και ένα γράμμα ή ένα σημείο, φαίνεται
    const n = A.length, m = B.length, norm = (w) => w;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = norm(A[i]) === norm(B[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ops = []; let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && norm(A[i]) === norm(B[j])) { ops.push(['=', B[j]]); i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { ops.push(['-', A[i]]); i++; }
      else { ops.push(['+', B[j]]); j++; }
    }
    const out = []; let added = 0, removed = 0, k = 0;
    const CTX = 8;
    while (k < ops.length) {
      const t = ops[k][0];
      let e = k; const words = [];
      while (e < ops.length && ops[e][0] === t) { words.push(ops[e][1]); e++; }
      const txt = words.join(' ');
      if (t === '+') { out.push(h('ins', { class: 'dw-ins' }, txt), ' '); added += words.length; }
      else if (t === '-') { out.push(h('del', { class: 'dw-del' }, txt), ' '); removed += words.length; }
      else if (words.length > CTX * 2 + 3) out.push((k ? words.slice(0, CTX).join(' ') + ' ' : ''), h('span', { class: 'dw-gap', title: `${words.length - (k ? CTX : 0) - (e < ops.length ? CTX : 0)} λέξεις ίδιες` }, '…'), (e < ops.length ? ' ' + words.slice(-CTX).join(' ') : ''), ' ');
      else out.push(txt, ' ');
      k = e;
    }
    return { nodes: out, added, removed };
  }
  function descDiff(label, from, to, emptyText) {
    const d = textDiff(from, to);
    if (!d) return null;
    const full = (lab, html) => h('button', { type: 'button', class: 'linkish', onclick: () => modal.open(h('div', null, dlgHead(lab), App.sandboxPreview(html), h('div', { class: 'dlg-foot' }, btn('Κλείσιμο', { cls: 'primary' }, () => modal.close())))) }, lab);
    return h('div', { class: 'fx-prev dw' },
      h('div', { class: 'faint fx-cap' }, label, ' · ', ...(d.added || d.removed ? [
        d.added ? h('span', { class: 'dw-k dw-ins' }, `+${fmt.num(d.added)} ${d.added === 1 ? 'λέξη' : 'λέξεις'}`) : null, d.added && d.removed ? ' ' : null,
        d.removed ? h('span', { class: 'dw-k dw-del' }, `−${fmt.num(d.removed)} ${d.removed === 1 ? 'λέξη' : 'λέξεις'}`) : null]
        : ['ίδιο κείμενο λέξη προς λέξη — αλλάζει μόνο η μορφή (επικεφαλίδες, έντονα, παράγραφοι)'])),
      d.added || d.removed ? h('div', { class: 'dw-text' }, d.nodes) : null,
      h('div', { class: 'faint dw-full' }, 'Ολόκληρο: ', full(NOW_CAP, from), ' · ', full(NEXT_CAP, to)));
  }

  // (14/12) the search words: the ones it has plain, the added ones as «+ λέξη»
  function tagList(list, mark, had) {
    const arr = Array.isArray(list) ? list : [];
    if (!arr.length) return none('Χωρίς λέξεις αναζήτησης');
    const old = new Set((Array.isArray(had) ? had : []).map((x) => String(x).toLowerCase()));
    return h('span', { class: 'row tight', style: { flexWrap: 'wrap', display: 'inline-flex', gap: '4px' } }, arr.map((t) => (mark && !old.has(String(t).toLowerCase()) ? h('ins', { class: 'pill ok' }, '+ ' + t) : h('span', { class: 'pill' }, t))));
  }
  function changeBody(c, st) {
    const to = c.to, from = c.from;
    switch (c.field) {
      case 'name': { const d = wordDiff(from, to); return beforeAfter(d.before, d.after, { cls: 'wdiff' }); }
      case 'desc': return h('div', { class: 'fx-cmp' }, descDiff('Τι αλλάζει', from, to.html) || [preview(NOW_CAP, from, 'Χωρίς περιγραφή'), preview(NEXT_CAP, to.html)], to.meta ? h('div', { class: 'hint fx-meta' }, h('b', null, 'Meta description (Google): '), to.meta) : null);
      case 'short': return h('div', { class: 'fx-cmp' }, descDiff('Τι αλλάζει', from, to) || [preview(NOW_CAP, from, 'Χωρίς σύντομη περιγραφή'), preview(NEXT_CAP, to)]);
      case 'images': return photoPicker(c, st);
      case 'price': return beforeAfter(h('del', null, fmt.money(from.price)), [h('ins', null, fmt.money(to.sale > 0 ? to.sale : to.regular)), to.sale > 0 ? h('span', { class: 'faint' }, ` (προσφορά· κανονική ${fmt.money(to.regular)})`) : null]);
      // (30/11) a category ADDED: the ones it has stay (not struck out), the new one with «+»; one proven wrong (another brand's) struck out
      case 'cats': if (to && to.add) return beforeAfter(from && from !== '—' ? h('span', null, from) : none('Χωρίς κατηγορία'), [h('span', { class: 'pill ok' }, (to.remove || []).length ? 'μετακίνηση' : '+ προσθήκη'), ' ', h('ins', null, to.path), (to.remove || []).length ? [' ', h('span', { class: 'pill warn' }, 'βγαίνει από κατηγορία άλλης μάρκας')] : null]);
        return beforeAfter(from && from !== '—' ? h('del', null, from) : none('Χωρίς κατηγορία'), [h('ins', null, to.path), to.newCat ? [' ', h('span', { class: 'pill warn', title: 'Δεν υπάρχει ακόμα: τη φτιάχνει η εισαγωγή του αρχείου στο WooCommerce' }, 'νέα κατηγορία')] : null]);
      case 'published': return beforeAfter(h('del', null, 'Δημοσιευμένο'), h('ins', null, 'Πρόχειρο (δεν φαίνεται στο site)'));
      case 'gla': return beforeAfter(h('del', null, 'Στο site και στο Google Shopping'), h('ins', null, 'Μόνο στο site'));
      // (14/12) the tags it keeps as they are, the new ones with «+»
      case 'tags': return beforeAfter(tagList(from, false), tagList(to, true, from));
      case 'featured': return beforeAfter(h('del', null, 'Κανονικό'), h('ins', null, '★ Προβεβλημένο'));
      // (D-14a) an approval still waiting for the file: «Πριν» is what was approved, not the empty field of the site
      case 'brand': { const was = from || (c.prior && c.prior.status !== 'rejected' ? c.prior.tv : ''); return beforeAfter(was ? h('del', null, was) : none('Χωρίς μάρκα'), h('ins', null, to)); }
      case 'gtin': return beforeAfter(from ? h('del', null, from) : none('Χωρίς EAN'), [h('ins', { class: 'mono' }, to), h('span', { class: 'faint' }, ' · σωστό ψηφίο ελέγχου'), c.proof && App.EAN_PROOF ? [' ', h('span', { class: 'pill ' + (EAN_PROOF_CLS[c.proof] || '') }, App.EAN_PROOF[c.proof])] : null, c.gs1 ? h('div', { class: 'faint', style: { fontSize: '12px' } }, c.gs1 + ' (τα πρώτα ψηφία λένε πού καταχωρήθηκε ο κωδικός, όχι πού φτιάχτηκε)') : null]);
      case 'sku': return beforeAfter(from ? h('del', null, from) : none('Χωρίς κωδικό'), [h('ins', { class: 'mono' }, to), (c.vars || []).length ? varList(c.vars) : null]);
      case 'varsku': return beforeAfter(Array.isArray(from) && from.length ? [none(`${(to || []).length - from.length ? (to || []).length - from.length + ' χωρίς κωδικό · ' : ''}${from.length} με κωδικό που δεν είναι πραγματικός:`), varList(from)] : none(`${(to || []).length} χωρίς κωδικό`), varList(to || []));
      default: return null;
    }
  }
  // ---------- the photos: one by one (asked 28/11: «να μην είναι ίδιες · επιλογή μία-μία · μεγέθυνση») ----------
  const PCAT = { right: ['Σωστό', 'ok'], maybe: ['Δες τη', 'warn'], uncertain: ['Αβέβαιη', 'warn'], accessory: ['Αξεσουάρ', 'warn'], packaging: ['Συσκευασία', ''], duplicate: ['Ίδια με άλλη', 'crit'], other_colour: ['Άλλο χρώμα', 'crit'], other_version: ['Άλλη έκδοση', 'crit'], generic: ['Γενική εικόνα', 'crit'], poor: ['Μικρή / κακή', 'crit'], wrong_product: ['Λάθος προϊόν', 'crit'], rejected: ['Την απέρριψες', 'crit'] };
  /**
   * Every photo as a square of its own: what the site has now, what is proposed (with what the check said), what the
   * check left out (and why) — each with «μπαίνει / δεν μπαίνει», a tap for the big view, and a photo of your own.
   * The choice is kept on the change (c.pick()) and sent with «Έγκριση».
   */
  function photoPicker(c, st) {
    const pending = st === 'pending';
    const from = c.from || [], to = c.to || [];
    const ph = new Map((c.photos || []).map((x) => [x.u, x]));
    const dups = c.siteDups || {};
    const items = [];
    const push = (u, kind, x) => { if (u && !items.some((it) => it.u === u)) items.push(Object.assign({ u, kind }, x || {})); };
    for (const u of from) push(u, 'old', { dupOf: dups[u] || '' });
    for (const u of to) if (!from.includes(u)) push(u, 'new', ph.get(u) || {});
    for (const x of c.photosLeft || []) push(x.u, 'left', x);
    const sel = new Map(items.map((it) => [it.u, to.includes(it.u)]));
    const root = h('div', { class: 'pp' });
    const order = () => items.filter((it) => sel.get(it.u)).map((it) => it.u);
    c.pick = () => { const list = order(); return { list, changed: list.join('\n') !== to.join('\n') }; };
    const label = (it) => {
      if (it.kind === 'old') return it.dupOf ? ['Ίδια με άλλη του site', 'crit'] : ['Στο site', ''];
      if (it.kind === 'mine') return ['Δική σου', 'ok'];
      return PCAT[it.category] || (it.kind === 'new' ? ['Νέα', 'ok'] : ['Έξω', 'crit']);
    };
    const why = (it) => it.kind === 'old' ? (it.dupOf ? 'Η ίδια εικόνα υπάρχει ήδη στο site (ίδιο αρχείο ή ίδια φωτογραφία σε άλλο μέγεθος): μπορείς να τη βγάλεις.' : 'Είναι ήδη στο site.') : it.kind === 'mine' ? 'Την πρόσθεσες εσύ.' : [it.why, it.src].filter(Boolean).join(' · ');
    const big = (list, it) => App.lightbox(list.map((x) => ({ u: x.u, title: label(x)[0], cls: label(x)[1], text: why(x), ref: x })), {
      index: list.indexOf(it),
      actions: (x, i, redraw) => (pending ? [h('button', { type: 'button', class: 'btn sm ' + (sel.get(x.u) ? 'primary' : ''), onclick: () => { sel.set(x.u, !sel.get(x.u)); draw(); redraw(); } }, sel.get(x.u) ? '✓ Μπαίνει — πάτα για να βγει' : (x.ref.kind === 'left' ? '+ Βάλ’ τη' : 'Δεν μπαίνει — πάτα για να μπει'))] : []),
    });
    const tile = (it, list, n) => {
      const on = sel.get(it.u), lb = label(it);
      const im = thumb(it.u, 'pp-img');
      return h('figure', { class: 'pp-tile ' + it.kind + (on ? ' on' : ' off') + (lb[1] ? ' t-' + lb[1] : ''), title: why(it) },
        h('button', { type: 'button', class: 'pp-view', 'aria-label': 'Μεγέθυνση', onclick: () => big(list, it) }, im, on && n ? h('span', { class: 'pp-n' }, String(n)) : null, h('span', { class: 'pp-zoom', 'aria-hidden': 'true' }, '⤢')),
        h('figcaption', null, h('span', { class: 'pp-cat ' + lb[1] }, lb[0]),
          // (14/12) a proposed photo the AI has not looked at: said on the card (only rules and sources so far)
          it.kind === 'new' && it.aiNot ? h('span', { class: 'pp-ai faint', title: 'Ο έλεγχος όρασης του AI δεν την έχει δει ακόμα: μόνο κανόνες και πηγές.' }, 'AI: όχι ακόμα') : null,
          pending ? h('button', { type: 'button', class: 'pp-tog', 'aria-pressed': String(!!on), onclick: () => { sel.set(it.u, !on); draw(); } }, on ? '✓ Μπαίνει' : it.kind === 'left' ? '+ Βάλ’ τη' : 'Δεν μπαίνει') : null));
    };
    const draw = () => {
      clear(root);
      const list = order();
      const num = new Map(list.map((u, k) => [u, k + 1]));
      const groups = [
        ['old', `Στο site τώρα (${from.length})`, ''],
        ['new', `Προτείνονται (${items.filter((it) => it.kind === 'new').length})`, ''],
        ['mine', 'Δικές σου', ''],
        ['left', `Αφέθηκαν έξω από τον έλεγχο (${(c.photosLeft || []).length})`, 'fold'],
      ];
      for (const [k, title, fold] of groups) {
        const its = items.filter((it) => it.kind === k);
        if (!its.length) { if (k === 'old') root.appendChild(h('div', { class: 'pp-h' }, h('b', null, 'Στο site τώρα'), h('span', { class: 'faint' }, ' · καμία φωτογραφία'))); continue; }
        const grid = h('div', { class: 'pp-grid' + (k === 'old' ? ' small' : '') }, its.map((it) => tile(it, its, num.get(it.u))));
        if (fold) root.appendChild(h('details', { class: 'pp-left', open: its.some((it) => sel.get(it.u)) }, h('summary', null, title, h('span', { class: 'faint' }, ' · ίδιες, άλλο χρώμα/έκδοση, μικρές… — μπορείς να βάλεις όποια θέλεις')), grid));
        else root.appendChild(h('div', null, h('div', { class: 'pp-h' }, h('b', null, title)), grid));
      }
      const added = list.filter((u) => !from.includes(u)).length, removed = from.filter((u) => !list.includes(u)).length;
      const changed = c.pick().changed;
      root.appendChild(h('div', { class: 'pp-sum' + (changed ? ' changed' : '') },
        h('span', null, h('b', null, `Θα έχει ${fmt.plural(list.length, 'φωτογραφία', 'φωτογραφίες')}`), ` · ${added} ${added === 1 ? 'νέα' : 'νέες'}` + (removed ? ` · ${removed} βγαίνει${removed === 1 ? '' : 'ουν'} από το site` : '') + (changed ? ' · η επιλογή σου' : '')),
        pending ? h('button', { type: 'button', class: 'linkish', onclick: addMine }, '+ Δική σου φωτογραφία (διεύθυνση)') : null,
        pending && changed ? h('button', { type: 'button', class: 'linkish', onclick: () => { for (const it of items) sel.set(it.u, to.includes(it.u)); draw(); } }, 'Όπως πρότεινε το πρόγραμμα') : null));
    };
    const addMine = () => {
      const inp = h('input', { type: 'url', placeholder: 'https://… (η διεύθυνση της εικόνας: δεξί κλικ → «Αντιγραφή διεύθυνσης εικόνας»)', style: { width: '100%' } });
      const prev = h('div', { class: 'pp-prev' });
      inp.addEventListener('input', debounce(() => { clear(prev); if (/^https?:\/\//.test(inp.value.trim())) prev.appendChild(thumb(inp.value.trim(), 'pp-img')); }, 300));
      modal.open(h('div', null, dlgHead('Δική σου φωτογραφία', c.name),
        h('p', { class: 'muted' }, 'Η διεύθυνση μιας φωτογραφίας του ίδιου προϊόντος, στο ίδιο χρώμα (π.χ. από τη σελίδα του κατασκευαστή). Μπαίνει τελευταία· το WooCommerce την κατεβάζει με το αρχείο.'),
        inp, prev, h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), btn('Προσθήκη', { cls: 'primary', icon: 'check' }, () => {
          const u = inp.value.trim();
          if (!/^https?:\/\/[^\s"'<>]+$/i.test(u)) { toast('Δώσε μια διεύθυνση που αρχίζει με https://', { err: true }); return; }
          if (!items.some((it) => it.u === u)) items.push({ u, kind: 'mine' });
          sel.set(u, true); modal.close(); draw();
        }))));
      setTimeout(() => inp.focus(), 50);
    };
    draw();
    return root;
  }
  // the codes of the sizes / colours: the first few, and how many more
  function varList(vs) {
    const show = vs.slice(0, 6);
    return h('div', { class: 'fx-vars' }, show.map((v) => h('div', null, h('span', { class: 'faint' }, (v.label || '—').replace(/^[^:]*:\s*/, '') + ' → '), v.sku ? h('span', { class: 'mono' }, v.sku) : h('span', { class: 'faint' }, 'ο κωδικός του προϊόντος (ενιαίος)'))), vs.length > show.length ? h('div', { class: 'faint' }, `και ${vs.length - show.length} ακόμα`) : null);
  }
  // how sure a proposal is, in words, next to its source
  const CERT = { confirmed: ['Επιβεβαιωμένο', 'Κανόνας του καταστήματος, το άλλο μας site, ο προμηθευτής ή εσύ.'], high: ['Υψηλή', '≥2 ανεξάρτητα καταστήματα λένε το ίδιο, χωρίς αμφιβολία.'], medium: ['Μέτρια', 'Μία ανεξάρτητη πηγή, ή κάτι κατέβασε τη βεβαιότητα — θέλει ματιά.'], low: ['Χαμηλή', 'Μόνο ένδειξη — έλεγξέ το πριν το εγκρίνεις.'], conflicting: ['Αντιφατικά στοιχεία', 'Οι πηγές διαφωνούν, με παλιότερη απόφασή σου ή με το AI — δες γιατί.'], insufficient: ['Ανεπαρκή στοιχεία', 'Καμία ανεξάρτητη πηγή ακόμα.'] };
  const SURE = { high: 'υψηλή — κανόνας ή ίδια ταυτότητα προϊόντος (κωδικός / EAN / το άλλο σας site)', medium: 'μέτρια — πιθανότατα σωστό, ρίξε μια ματιά' };

  App.views.fixes = {
    async render(main, p) {
      let status = STATUS.some(([k]) => k === p.tab) ? p.tab : 'pending';
      let site = p.site === 'sf' || p.site === 'st' ? p.site : '';
      let group = p.group || '';
      let level = p.level === 'high' ? 'high' : '';
      let origin = p.origin || '';
      let notApplied = p.na === '1';
      let field = p.field || '', proof = p.proof || '';
      let state = ['contra', 'review', 'look'].includes(p.state) ? p.state : '';
      // (10/12 «ωραία φίλτρα») σιγουριά · μάρκα · κατηγορία · σήμα · σειρά — and where the changes come from («Από παντού»)
      let cert = p.cert || '', brand = p.brand || '', cat = p.cat || '', flag = p.flag || '', sort = p.sort || '';
      let src = p.src || 'products';
      // «Πρόσφατα»: its own filters
      const R = { field: '', open: false, q: '' };
      let q = p.q || '';
      let page = Math.max(1, Number(p.page) || 1);
      const head = h('div');
      const top = h('div', { class: 'fx-top' }); // the site and where a change stands (waiting → approved → in the file)
      const tabs = h('div', { class: 'tabs fx-tabs' });
      const siteBox = h('div', { class: 'fx-site' });
      const layout = h('div', { class: 'fx-layout' });
      // (31/12 «το μενού εξαφανίζεται από αριστερά») ONE menu at the left, in every tab and every place: it is built whole
      //  and only then put on the screen — never emptied first
      const aside = h('aside', { class: 'fx-facets', 'aria-label': 'Τι θέλεις να δεις' });
      const col = h('div', { class: 'fx-col' });
      const srcBox = h('div', { class: 'fx-srcview', hidden: '' }); // another place of decisions, opened HERE
      const prod = h('div', { class: 'fx-prod' }); // the changes of the products
      const bar = h('div', { class: 'fx-cmd' });
      const tokens = h('div', { class: 'fx-tokens' });
      const act = h('div', { class: 'fx-act' });
      const list = h('div', { class: 'stack s fx-list' });
      const pager = h('div');
      main.appendChild(head); main.appendChild(top); main.appendChild(layout);
      top.appendChild(siteBox); top.appendChild(tabs);
      layout.appendChild(aside); layout.appendChild(col);
      col.appendChild(srcBox); col.appendChild(prod);
      for (const x of [bar, tokens, act, list, pager]) prod.appendChild(x);
      const search = h('input', { type: 'search', class: 'fx-search', placeholder: 'Προϊόν, κωδικός ή μάρκα', 'aria-label': 'Αναζήτηση', value: q, oninput: debounce((e) => { q = e.target.value; page = 1; load(); }, 300) });
      const by = () => (App.me ? App.me.name : '');

      const find = () => POST('/api/fixes/find', {}).then((job) => {
        toast('Ψάχνω στους τιμοκαταλόγους και στις σελίδες των αντιπροσώπων. Μπορείς να συνεχίσεις τη δουλειά σου.');
        watchJob(job, { done: (r) => { if (r) toast(`Βρέθηκαν πηγές για ${fmt.num(r.found)} από ${fmt.pl(fmt.num(r.needs), 'προϊόντα')} (${fmt.num(r.pages)} σελίδες αντιπροσώπων).`, { ms: 9000 }); App.refreshBadges(); if (App.parseHash().view === 'fixes') load(); } });
      }).catch(fail);
      // (29/11 master §10) what the last check kept out of the file, and why — inside the «file ready» box
      const gateNode = (g) => {
        if (!g || !(g.blocked.length || g.held.length || g.notes.length)) return null;
        const row = (x) => h('li', null, h('b', null, x.name), ` · ${x.label}: `, x.why);
        const part = (title, list, cls, open) => (list.length ? h('details', { class: 'gate-part ' + cls, open: open ? '' : null }, h('summary', null, `${title} (${list.length})`), h('ul', { class: 'gate-list' }, list.slice(0, 60).map(row))) : null);
        return h('div', { class: 'note warn', style: { marginTop: '10px' } }, h('b', null, 'Τελικός έλεγχος: '), `${fmt.pl(g.ok, 'αλλαγές')} χωρίς παρατήρηση.`,
          part('Δεν μπήκαν — πρέπει να διορθωθούν', g.blocked, 'crit', true), part('Δεν μπήκαν — θέλουν πρώτα τη ματιά σου', g.held, 'warn', true), part('Μπήκαν, με παρατηρήσεις', g.notes, '', false),
          g.blocked.length || g.held.length ? h('div', { class: 'faint' }, 'Όσα δεν μπήκαν μένουν στα «Εγκρίθηκαν»: διόρθωσέ τα («Αλλαγή») ή αναίρεσέ τα, και φτιάξε ξανά το αρχείο.') : null);
      };
      const doExport = (s) => POST('/api/fixes/export', { site: s }).then((r) => {
        fileReady(Object.assign({ site: s }, r), { title: 'Αρχείο διορθώσεων έτοιμο', extra: gateNode(r.gate) });
        if (r.gtin) toast('Το αρχείο έχει και EAN (στήλη GTIN): χρειάζεται WooCommerce 9.2 ή νεότερο — αλλιώς στην εισαγωγή άφησέ τη στήλη «Να μη γίνει εισαγωγή».', { ms: 12000 });
        load(); App.refreshBadges();
      }).catch(fail);

      // A decision shows at once: the change leaves the list, the numbers follow, and the program saves it behind the
      // screen. The list is brought up to date quietly when the decisions stop for a moment (never while you tap).
      let settleTimer = null, waiting = 0;
      // (asked 24/11: «not reload and jump after each approval» — the list is read again only when it runs short)
      const settle = () => { clearTimeout(settleTimer); settleTimer = setTimeout(() => { if (waiting || !main.isConnected) return; App.refreshBadges(); if (list.querySelectorAll('.fx-card').length < 4) load(); else recount(); }, 700); };
      // a group heading whose cards have all been decided goes too
      const tidy = () => { for (const g of list.querySelectorAll('.fx-grp')) { const nx = g.nextElementSibling; if (!nx || !nx.classList.contains('fx-card')) g.remove(); } };
      const leave = (ids) => {
        const gone = new Set(ids);
        let n = 0;
        for (const row of list.querySelectorAll('.fx-change[data-id]')) {
          if (!gone.has(row.dataset.id)) continue;
          n++;
          const cardEl = row.closest('.fx-card');
          row.classList.add('leaving'); row.removeAttribute('data-id');
          const left = cardEl ? cardEl.querySelectorAll('.fx-change[data-id]').length : 1;
          if (cardEl && !left) cardEl.classList.add('leaving');
          setTimeout(() => { row.remove(); if (cardEl && !left) cardEl.remove(); tidy(); }, 170);
        }
        return n;
      };
      const bump = (from, to, n) => {
        if (!n) return;
        for (const [k, d] of [[from, -n], [to, n]]) {
          const b = tabs.querySelector(`button[data-k="${k}"] .badge`);
          if (b) b.textContent = fmt.num(Math.max(0, Number(String(b.textContent).replace(/\D/g, '')) + d));
        }
        if (from === 'pending' && App.badges.fixes) { App.badges.fixes.n = Math.max(0, App.badges.fixes.n - n); App.renderNav('fixes'); }
      };
      // (14/12 «η αλλαγή να περνάει αμέσως σε όλη την εφαρμογή») a decision changes the product everywhere: what the other
      //  screens kept (κατάλογος, τιμές, μάρκες, ροή) is forgotten, so they open with it — nothing is drawn again here
      const spread = () => { App.kept.forget(/^\/api\/(products?|market|brands|categories|flow|catalog|work|dashboard|now)\b/); lastDecide = Date.now(); };
      let lastDecide = 0;
      // (31/12) the last decision can be taken back at once, from the same place of the screen
      let undoEl = null, undoT = null;
      const undoBar = (ids, st) => {
        clearTimeout(undoT);
        if (undoEl) undoEl.remove();
        undoEl = null;
        if (!ids || !ids.length) return;
        const n = ids.length;
        undoEl = h('div', { class: 'fx-undo', role: 'status' }, h('span', null, st === 'approved' ? (n === 1 ? '✓ Εγκρίθηκε' : `✓ Εγκρίθηκαν ${fmt.num(n)}`) : (n === 1 ? 'Είπες όχι' : `Είπες όχι σε ${fmt.num(n)}`)),
          h('button', { type: 'button', onclick: () => { undoBar(null); waiting++; POST('/api/fixes/decide', { ids, status: 'pending' }).then(() => { waiting--; spread(); App.refreshBadges(); load(); }).catch((e) => { waiting--; fail(e); load(); }); } }, 'Αναίρεση'));
        main.appendChild(undoEl);
        undoT = setTimeout(() => undoBar(null), 9000);
      };
      const decide = (ids, st, edited) => {
        if (!ids.length) return Promise.resolve();
        const n = leave(ids);
        bump(status, st, n);
        waiting++; lastDecide = Date.now();
        if (st !== 'pending') undoBar(ids, st); else undoBar(null);
        return POST('/api/fixes/decide', { ids, status: st, edited }).then((r) => { waiting--; spread(); settle(); return r; }).catch((e) => { waiting--; fail(e); load(); });
      };
      // (14/12) a change elsewhere while this screen is open: never the whole list again under the reader. Right after own
      //  decisions it is their echo (the program saving them behind the screen) → only the numbers; otherwise a small bar.
      App.liveHooks.fixes = () => {
        if (!main.isConnected) { delete App.liveHooks.fixes; return; }
        if (waiting || Date.now() - lastDecide < 60000) { settle(); return; }
        App.live.showBar();
      };
      // a note of one change answered («Κράτα…»): only that note goes, the card stays where it is
      const quiet = (c) => { const row = list.querySelector(`.fx-change[data-id="${CSS.escape(c.id)}"]`); if (row) for (const b of row.querySelectorAll('.fx-prior, .note.warn')) b.remove(); lastDecide = Date.now(); };
      // one card decided outside «Έγκριση/Όχι» (Αλλαγή, Κράτα…): it leaves the list in place, the numbers follow
      const done1 = (c, st) => { const n = leave([c.id]); if (st) bump(status, st, n); spread(); settle(); };

      // approve: a photo proposal whose photos were chosen one by one goes with that choice (and alone: one choice per call)
      const approve = (cs) => {
        const mine = cs.filter((c) => c.field === 'images' && c.pick && c.pick().changed);
        const rest = cs.filter((c) => !mine.includes(c)).map((c) => c.id);
        for (const c of mine) { const p = c.pick(); if (!p.list.length) { toast('Διάλεξε τουλάχιστον μία φωτογραφία (ή πάτα «Όχι»).', { err: true }); return Promise.resolve(); } }
        return Promise.all([decide(rest, 'approved')].concat(mine.map((c) => decide([c.id], 'approved', { images: c.pick().list }))));
      };
      const edit = (c) => {
        // brand / code / EAN / category / price: the person's own value (it counts as the approval)
        if (App.EDIT_FIELDS[c.field]) {
          const cur = c.field === 'cats' ? { id: c.to && c.to.id } : c.field === 'price' ? c.to || {} : { value: typeof c.to === 'string' ? c.to : '' };
          const ed = App.fieldEditor(c.field, c.site, cur);
          modal.open(h('div', null, dlgHead('Αλλαγή · ' + App.EDIT_FIELDS[c.field], c.name), ed.node,
            h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), btn('Αποθήκευση και έγκριση', { cls: 'primary', icon: 'check' }, () => {
              const v = ed.value();
              if (v == null || v === '') { toast('Συμπλήρωσε την τιμή.', { err: true }); return; }
              POST('/api/fixes/decide', { ids: [c.id], status: 'approved', edited: v }).then((r) => { modal.close(); toast('Αποθηκεύτηκε και εγκρίθηκε με τη δική σου τιμή.' + (r && r.headings ? ' Η επικεφαλίδα της περιγραφής ακολούθησε τον τίτλο.' : '')); done1(c, status === 'approved' ? '' : 'approved'); }).catch(fail);
            }))), { wide: c.field === 'cats' });
          return;
        }
        const cur = c.field === 'desc' ? c.to.html : c.to;
        const ta = h(c.field === 'name' ? 'input' : 'textarea', c.field === 'name' ? { type: 'text', value: cur, class: 'fix-edit', style: { width: '100%' } } : { rows: 14, style: { width: '100%', fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: '12.5px' } });
        if (c.field !== 'name') ta.value = cur;
        modal.open(h('div', null, dlgHead('Αλλαγή πρότασης · ' + c.label, c.name),
          c.field === 'name' ? h('p', { class: 'hint' }, 'Γίνεται αυτόματα κεφαλαία χωρίς τόνους.') : h('p', { class: 'hint' }, 'HTML: <p>, <ul><li>, <strong>, <h2>. Ό,τι άλλο καθαρίζεται.'),
          ta, h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), btn('Αποθήκευση και έγκριση', { cls: 'primary', icon: 'check' }, () => { modal.close(); decide([c.id], 'approved', c.field === 'desc' ? { html: ta.value } : ta.value); }))), { wide: c.field !== 'name' });
      };
      const pageSource = (card) => {
        const url = h('input', { type: 'url', placeholder: 'https://… (σελίδα κατασκευαστή ή αντιπροσώπου)', autofocus: true, style: { width: '100%' } });
        modal.open(h('div', null, dlgHead('Πηγή από σελίδα', card.name),
          h('p', { class: 'muted' }, 'Δώσε τη σελίδα του ίδιου προϊόντος στον κατασκευαστή ή στον αντιπρόσωπο. Το πρόγραμμα παίρνει περιγραφή, χαρακτηριστικά και φωτογραφίες, και ελέγχει ότι είναι το ίδιο προϊόν.'),
          url, h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), btn('Ανάγνωση', { cls: 'primary', icon: 'download' }, () => POST('/api/fixes/page', { site: card.site, id: card.pid, url: url.value }).then((r) => { modal.close(); toast(r.sameProduct ? 'Διαβάστηκε: «' + r.name + '».' : 'Διαβάστηκε, αλλά ο τίτλος της σελίδας («' + r.name + '») δεν μοιάζει με το προϊόν — έλεγξε την πρόταση.', { ms: 9000, err: !r.sameProduct }); load(); }).catch(fail)))));
      };

      // ---------- the sure ones: ONE box, kind by kind, with what will change (31/12) ----------
      const v0 = (pk) => (App.EAN_PROOF || {})[pk];
      const bulkDialog = async () => {
        let r;
        try { r = await GET('/api/fixes/sure', { site, field }); } catch (e) { return fail(e); }
        const kinds = r.kinds || [];
        if (!kinds.length) { toast('Δεν υπάρχουν σίγουρες για έγκριση μαζί. Οι υπόλοιπες θέλουν ένα-ένα.'); load(); return; }
        const on = new Set(kinds.filter((k) => k.on).map((k) => k.field));
        const go = btn('', { cls: 'primary', icon: 'check' }, () => {
          const send = {};
          for (const k of kinds) if (on.has(k.field)) send[k.field] = k.n;
          go.disabled = true;
          POST('/api/fixes/approve-sure', { site, kinds: send }).then((x) => { modal.close(); toast(`Εγκρίθηκαν ${fmt.num(x.count)}. Αναιρούνται από τα «Πρόσφατα».`, { ms: 8000 }); spread(); App.refreshBadges(); page = 1; load(); }).catch((e) => { modal.close(); fail(e); load(); });
        });
        const said = go.querySelector('span') || go;
        const total = () => { const n = kinds.filter((k) => on.has(k.field)).reduce((a, k) => a + k.n, 0); go.disabled = !n; go.replaceChildren(icon('check'), h('span', null, n ? `Ναι, έγκριση ${fmt.num(n)}` : 'Διάλεξε κάτι')); };
        void said;
        const row = (k) => h('div', { class: 'fx-bk' },
          h('label', { class: 'fx-bk-h' }, h('input', { type: 'checkbox', checked: on.has(k.field), onchange: (e) => { if (e.target.checked) on.add(k.field); else on.delete(k.field); total(); } }), h('b', null, k.label), h('span', { class: 'fx-bk-n' }, fmt.num(k.n)),
            k.field === 'published' ? h('span', { class: 'pill warn' }, 'βγαίνουν από το site') : null),
          h('details', null, h('summary', null, 'Δες παραδείγματα'), h('ul', { class: 'fx-bulk-prev' }, k.sample.map((x) => h('li', null, h('div', { class: 'fx-bulk-name' }, x.name, ' ', site ? null : sitePill(x.site)),
            k.field === 'desc' || k.field === 'short' || k.field === 'images' ? h('div', { class: 'faint' }, x.to) : h('div', null, h('del', null, x.from || '—'), ' → ', h('ins', null, x.to || '—'))))),
            k.n > k.sample.length ? h('button', { type: 'button', class: 'linkish', onclick: () => { modal.close(); toKind(k.field); level = 'high'; load(); } }, `Δες και τις ${fmt.num(k.n)}`) : null));
        total();
        modal.open(h('div', null, dlgHead('Σίγουρες διορθώσεις', site ? siteName(site) : 'Και τα δύο sites'),
          h('p', { class: 'muted' }, 'Βγαίνουν από κανόνες ή από σίγουρη πηγή. Διάλεξε τι εγκρίνεις. Στο site μπαίνουν μόνο με το αρχείο, και όλα αναιρούνται.'),
          kinds.map(row),
          h('p', { class: 'faint' }, 'Κωδικοί και τιμές δεν είναι εδώ: εγκρίνονται πάντα ένα-ένα.'),
          h('div', { class: 'dlg-foot' }, btn('Άκυρο', () => modal.close()), go)));
      };

      // ---------- «Πρόσφατα»: what was decided, newest first, by day and by moment (a bulk approval = one group) ----------
      const RST = { approved: ['Εγκρίθηκε', 'ok'], rejected: ['Απορρίφθηκε', 'warn'], undo: ['Αναιρέθηκε', ''], exported: ['Στο αρχείο', 'ok'] };
      const dayOf = (t) => new Date(t).toLocaleDateString('el-GR', { timeZone: 'Europe/Athens', weekday: 'long', day: 'numeric', month: 'long' });
      const hm = (t) => new Date(t).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const undoIds = (ids, text) => App.confirmBox('Αναίρεση;', text, 'Αναίρεση').then((ok) => { if (!ok) return; POST('/api/fixes/decide', { ids, status: 'pending' }).then((r) => { toast(`Αναιρέθηκαν ${fmt.num(r.count)}: γύρισαν στις «Περιμένουν».`); App.refreshBadges(); load(); }).catch(fail); });
      const recentView = async () => {
        clear(list);
        const fbar = h('div', { class: 'toolbar' });
        const box = h('div', { class: 'stack s' });
        list.appendChild(fbar); list.appendChild(box);
        let r;
        try { r = await GET('/api/decisions/recent', { site, field: R.field, open: R.open ? '1' : '', q: R.q, n: 400 }); } catch (e) { box.appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        const fields = r.fields || {};
        const sq = h('input', { type: 'search', placeholder: 'Αναζήτηση προϊόντος', value: R.q, oninput: debounce((e) => { R.q = e.target.value; recentView(); }, 350) });
        void fields;
        fbar.appendChild(h('button', { type: 'button', class: 'chip' + (R.open ? ' on' : ''), title: 'Μόνο όσα ισχύουν ακόμα και δεν έχουν μπει σε αρχείο', onclick: () => { R.open = !R.open; recentView(); } }, 'Μόνο όσα αναιρούνται'));
        fbar.appendChild(sq);
        const rows = r.rows || [];
        if (!rows.length) { box.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Καμία απόφαση εδώ'), h('p', null, 'Κάθε έγκριση, απόρριψη, αναίρεση ή αλλαγή με το χέρι γράφεται εδώ με την ώρα της — και δεν αλλάζει ποτέ μετά.'))); return; }
        box.appendChild(h('p', { class: 'hint', style: { margin: 0 } }, `${fmt.plural(rows.length, 'απόφαση', 'αποφάσεις')}, η πιο πρόσφατη πρώτη (τελευταίοι 3 μήνες). «Αναίρεση» = πίσω στις «Περιμένουν», σαν να μην αποφασίστηκε· όσα μπήκαν ήδη σε αρχείο γυρίζουν με «Επαναφορά» (νέα αλλαγή, με το αρχείο).`));
        const line = (x) => {
          const st = RST[x.status] || [x.status, ''];
          return h('li', { class: 'rc-row' + (x.latest ? '' : ' old') },
            h('span', { class: 'rc-at faint' }, hm(x.at)),
            h('div', { class: 'rc-main' },
              h('div', { class: 'rc-head' }, h('span', { class: 'pill ' + st[1] }, st[0]), ' ', h('b', null, x.label || x.field), x.hand ? h('span', { class: 'pill' }, 'με το χέρι') : null, ' · ',
                h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openProduct(x.site, x.pid); } }, x.name || ('#' + x.pid)), ' ', sitePill(x.site)),
              x.from || x.to ? h('div', { class: 'hist-ba' }, x.from ? h('span', { class: 'strike' }, x.from) : h('span', { class: 'faint' }, '—'), ' → ', h('b', null, x.to || '—')) : null,
              h('div', { class: 'faint rc-meta' }, [x.src ? 'Πηγή: ' + x.src : '', x.mech ? x.mech : '', x.cf ? 'σιγουριά ' + x.cf + '%' : '', x.by ? 'από ' + x.by : '', !x.latest ? 'άλλαξε αργότερα' : x.cur === 'exported' ? 'μπήκε σε αρχείο' : ''].filter(Boolean).join(' · '))),
            h('div', { class: 'rc-act' },
              x.canUndo ? btn('Αναίρεση', { cls: 'sm ghost', title: 'Πίσω στις «Περιμένουν»' }, () => undoIds([x.id], `«${x.label}» του «${x.name}» γυρίζει στις «Περιμένουν», σαν να μην αποφασίστηκε.`)) : null,
              !x.canUndo && x.canRestore ? btn('Επαναφορά', { cls: 'sm ghost', icon: 'sync', title: 'Η παλιά τιμή ως νέα αλλαγή (με το αρχείο)' }, async () => {
                if (!(await App.confirmBox('Επαναφορά;', `Το «${x.label}» γίνεται ξανά «${x.from}». Είναι νέα αλλαγή: εγκρίνεται τώρα και μπαίνει στο αρχείο για το site.`, 'Επαναφορά'))) return;
                POST('/api/product/restore', { site: x.site, id: x.pid, hash: x.hash, which: 'from' }).then(() => { toast('Έγινε: η παλιά τιμή περιμένει στο αρχείο των Διορθώσεων.'); load(); }).catch(fail);
              }) : null));
        };
        let day = '', i = 0;
        let ul = null;
        while (i < rows.length) {
          const x = rows[i];
          const d = dayOf(x.at);
          if (d !== day) { day = d; box.appendChild(h('h4', { class: 'rc-day' }, d)); ul = h('ul', { class: 'rc-list' }); box.appendChild(ul); }
          // the lines of one moment (one bulk approval): one group, with «Αναίρεση όλων»
          let j = i + 1;
          while (j < rows.length && rows[j].at === x.at && rows[j].status === x.status && rows[j].by === x.by) j++;
          const group = rows.slice(i, j);
          if (group.length >= 3) {
            const by = {};
            for (const g of group) by[g.label || g.field] = (by[g.label || g.field] || 0) + 1;
            const open = group.filter((g) => g.canUndo).map((g) => g.id);
            const st = RST[x.status] || [x.status, ''];
            ul.appendChild(h('li', { class: 'rc-batch' }, h('details', { 'data-k': 'b-' + x.at },
              h('summary', null, h('span', { class: 'rc-at faint' }, hm(x.at)), h('span', { class: 'pill ' + st[1] }, (x.status === 'approved' ? 'Μαζική έγκριση' : x.status === 'undo' ? 'Μαζική αναίρεση' : st[0])), ' ', h('b', null, fmt.plural(group.length, 'αλλαγή', 'αλλαγές')), h('span', { class: 'faint' }, ' · ' + Object.entries(by).map(([k2, n2]) => `${k2} ${n2}`).join(', ') + (x.by ? ' · από ' + x.by : '')),
                open.length ? btn(`Αναίρεση όλων (${fmt.num(open.length)})`, { cls: 'sm ghost' }, (e) => { e.preventDefault(); undoIds(open, `${fmt.plural(open.length, 'αλλαγή', 'αλλαγές')} αυτής της ομάδας γυρίζουν στις «Περιμένουν». Όσες μπήκαν ήδη σε αρχείο δεν αγγίζονται.`); }) : null),
              h('ul', { class: 'rc-list' }))));
            // (a group of hundreds: its lines are made when it is opened, the first 200)
            const dt = ul.lastChild.firstChild;
            dt.addEventListener('toggle', () => { const in1 = dt.lastChild; if (dt.open && !in1.firstChild) { for (const g of group.slice(0, 200)) in1.appendChild(line(g)); if (group.length > 200) in1.appendChild(h('li', { class: 'faint' }, `… και ${fmt.num(group.length - 200)} ακόμα. Βρες προϊόν από την αναζήτηση.`)); } });
          } else for (const g of group) ul.appendChild(line(g));
          i = j;
        }
      };

      // ---------- (29/11 master §3) an earlier decision against a newer finding ----------
      const LVL = { reliable: 'αξιόπιστη', limited: 'περιορισμένη', unreliable: 'αναξιόπιστη', unconfirmed: 'ανεπιβεβαίωτη (λίγοι έλεγχοι)' };
      const day = (t) => (t ? new Date(t).toLocaleDateString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
      const priorBox = (c) => {
        const p = c.prior;
        return h('div', { class: 'fx-prior' },
          h('div', null, h('b', null, '⚠ Αντίφαση με προηγούμενη απόφαση')),
          // (D-14a) two plain lines: what the person decided · what the program found now, each with its own facts
          h('div', null, h('b', null, 'Εσύ ενέκρινες: '), h('b', { class: 'mono' }, p.tv || '—'), ` (${day(p.at).slice(0, 5)}${p.by ? ', ' + p.by : ''}, ${p.onSite ? 'μπήκε σε αρχείο για το site' : 'περιμένει αρχείο'})`),
          h('div', null, h('b', null, 'Το πρόγραμμα βρήκε: '), h('b', { class: 'mono' }, typeof c.to === 'string' ? c.to : (c.to && (c.to.path || c.to.html && textOf(c.to.html).slice(0, 80))) || 'δες «Μετά»'), c.source ? ` · πηγή: ${c.source.label}` : '', p.newSource ? ` · αξιοπιστία της πηγής: ${LVL[p.newSource.level] || p.newSource.level}${p.newSource.n ? ` (${p.newSource.n} έλεγχοι)` : ''}` : ''),
          h('div', { class: 'faint' }, h('b', null, 'Αν το δεχτείς: '), p.consequence),
          h('div', { class: 'row tight' }, btn('Κράτα την παλιά απόφαση', { cls: 'sm', title: p.onSite ? 'Η νέα πρόταση απορρίπτεται· το site μένει όπως είναι' : 'Η παλιά τιμή μένει εγκεκριμένη (ως δική σου)' }, () => POST('/api/fixes/keep-prior', { id: c.id }).then(() => { toast('Κρατήθηκε η παλιά απόφαση.'); done1(c, 'approved'); }).catch(fail))));
      };
      const reviewBox = (c) => {
        const r = c.review;
        const val = (x) => (x == null ? '—' : typeof x === 'string' ? x : x.path || (Array.isArray(x) ? fmt.plural(x.length, 'φωτογραφία', 'φωτογραφίες') : x.html ? textOf(x.html).slice(0, 120) : JSON.stringify(x)));
        return h('div', { class: 'fx-prior' },
          h('div', null, h('b', null, 'ℹ Νεότερο εύρημα, διαφορετικό από τη δική σου τιμή: '), h('b', { class: 'mono' }, val(r.to))),
          h('div', { class: 'faint' }, r.why ? r.why + ' · ' : '', r.source ? 'πηγή: ' + r.source.label : '', r.confidence ? ` · σιγουριά ${r.confidence}%` : ''),
          h('div', { class: 'row tight' },
            btn('Κράτα τη δική μου', { cls: 'sm' }, () => POST('/api/fixes/ack', { id: c.id }).then((r0) => { toast('Μένει η δική σου τιμή.'); quiet(c); }).catch(fail)),
            btn('Δέξου το νέο', { cls: 'sm ghost' }, async () => { if (!(await App.confirmBox('Δέξου το νέο;', `Η δική σου τιμή αντικαθίσταται από «${val(r.to)}». Γράφεται στο ιστορικό· αναιρείται από τα «Πρόσφατα».`, 'Δέξου το νέο'))) return; POST('/api/fixes/take-new', { id: c.id }).then(() => { toast('Πέρασε το νέο εύρημα.'); quiet(c); spread(); }).catch(fail); })));
      };
      // (29/11 master §11) why it was refused: what the learning and the measure of the sources use
      const REASONS = [['wrong_product', 'Λάθος προϊόν'], ['wrong_colour', 'Λάθος χρώμα'], ['wrong_variant', 'Λάθος παραλλαγή'], ['bad_source', 'Κακή πηγή'], ['bad_quality', 'Κακή ποιότητα'], ['other', 'Άλλο']];
      const reasonRow = (c) => {
        const row = h('div', { class: 'row tight fx-reason' }, h('span', { class: 'faint', style: { fontSize: '12.5px' } }, 'Γιατί απορρίφθηκε;'));
        for (const [k, l] of REASONS) row.appendChild(h('button', { type: 'button', class: 'chip' + (c.why0 === k ? ' on' : ''), onclick: (e) => POST('/api/fixes/reason', { id: c.id, reason: k }).then(() => { c.why0 = k; for (const b of row.querySelectorAll('.chip')) b.classList.remove('on'); e.target.classList.add('on'); toast('Κρατήθηκε: το πρόγραμμα μαθαίνει από αυτό.'); }).catch(fail) }, l));
        return row;
      };
      const recheck = (o, full) => POST('/api/fixes/recheck', Object.assign({ full }, o)).then((r) => {
        toast(r.text || `Έλεγχος ξανά: ${fmt.plural(r.queued, 'προϊόν', 'προϊόντα')} στην έρευνα${r.already ? ` · ${r.already} ήταν ήδη στη σειρά` : ''}${r.more ? ` · μένουν άλλα ${r.more}: πάτα ξανά όταν τελειώσουν αυτά` : ''}${r.skipped ? ` · ${r.skipped} ερευνήθηκαν ήδη μετά την έγκριση (παραλείπονται)` : ''}${r.computers === 0 ? ' · χωρίς υπολογιστή: γίνεται εδώ, πιο αργά' : ''}. Αν βρεθεί κάτι διαφορετικό, θα φανεί ως «αντίφαση» στις «Περιμένουν».`, { ms: 12000 });
      }).catch(fail);

      // the head: what this screen is, the file when there is something for it, the rest behind «Περισσότερα»
      const drawHead = (v) => {
        const files = ['sf', 'st'].filter((s) => (!site || s === site) && v.counts.sites[s]);
        clear(head).appendChild(pageHead('Διορθώσεις', 'Το πρόγραμμα βρίσκει τι λείπει ή είναι λάθος. Εσύ λες ναι ή όχι. Στο site μπαίνει μόνο με το αρχείο.', [
          btn('Περισσότερα', { cls: 'ghost' }, () => moreDialog(v)),
          files.map((s) => btn(`Αρχείο ${App.SITE_SHORT[s]} (${fmt.num(v.counts.sites[s])})`, { cls: 'primary', icon: 'download', title: 'Αρχείο ενημέρωσης WooCommerce με τις εγκεκριμένες διορθώσεις του ' + siteName(s) }, () => doExport(s))),
        ]));
      };
      const moreDialog = (v) => {
        const q1 = (x) => h('div', { class: 'panel fx-q' },
          h('div', { class: 'fx-q-head' }, sitePill(x.site), h('span', { class: 'faint' }, fmt.pl(fmt.num(x.products), 'προϊόντα'))),
          h('div', { class: 'fx-q-score' }, h('b', { class: 'now' }, x.score), h('span', { class: 'faint' }, '/100'), x.after > x.score ? [icon('arrow'), h('b', { class: 'after' }, x.after), h('span', { class: 'faint' }, 'αν εγκριθούν όσες περιμένουν')] : null),
          h('div', { class: 'fx-q-parts' }, x.parts.map((pt) => h('div', { class: 'fx-q-part', title: `${pt.label}: ${pt.pct}% των προϊόντων` }, h('span', null, pt.label), h('div', { class: 'bar' }, h('i', { style: { width: pt.pct + '%' }, class: pt.pct >= 85 ? 'ok' : pt.pct >= 60 ? 'mid' : 'low' })), h('b', null, pt.pct + '%')))));
        modal.open(h('div', null, dlgHead('Περισσότερα'),
          h('div', { class: 'fx-more' }, h('div', null, h('b', null, 'Βρες περιγραφές και φωτογραφίες'), h('div', { class: 'hint' }, 'Ψάχνει τώρα στους τιμοκαταλόγους και στις σελίδες των αντιπροσώπων. Γίνεται και μόνο του κάθε μέρα.')), btn('Ψάξε τώρα', { icon: 'search' }, () => { modal.close(); find(); })),
          h('div', { class: 'fx-more' }, h('div', null, h('b', null, 'Έλεγχος ξανά όσων εγκρίθηκαν'), h('div', { class: 'hint' }, 'Νέα έρευνα στο internet για κωδικούς, EAN, φωτογραφίες, μάρκες και τιμές που έχεις ήδη εγκρίνει.')), btn('Έλεγχος', { icon: 'sync' }, () => { modal.close(); recheck({ site, field }, false); })),
          v.quality.length ? [h('h3', null, 'Ποιότητα καταλόγου'), h('div', { class: 'fx-q-grid' }, v.quality.map(q1))] : null,
          h('div', { class: 'dlg-foot' }, btn('Κλείσιμο', { cls: 'primary' }, () => modal.close()))), { wide: true });
      };

      // ---------- (10/12 «ωραία φίλτρα») the filters: what changes · how sure · signals · origin · brand · category ----------
      const CERT_DOT = { confirmed: 'ok', high: 'ok2', medium: 'warn', low: 'crit', conflicting: 'crit', insufficient: 'none' };
      const FLAG_ORDER = ['contra', 'review', 'na', 'ai', 'weak', 'edited', 'stock'];
      const reset = () => { page = 1; };
      // one filter row: a name, how many it leaves, a thin bar of its share — pressed again it lets go
      const fRow = (label, n, on, pick, o) => h('button', { type: 'button', class: 'fc-row' + (on ? ' on' : '') + (o && o.sub ? ' sub' : '') + (n === 0 && !on ? ' zero' : ''), 'aria-pressed': String(!!on), onclick: () => { pick(); reset(); load(); if (o && o.after) o.after(); } },
        h('i', { class: 'fc-dot ' + ((o && o.dot) || 'blank'), 'aria-hidden': 'true' }), h('span', { class: 'fc-l' }, label), n == null ? null : h('span', { class: 'fc-n' }, o && o.done && !n ? '✓' : fmt.num(n || 0)),
        o && o.max ? h('span', { class: 'fc-bar', 'aria-hidden': 'true' }, h('i', { style: { width: Math.max(2, Math.round((100 * (n || 0)) / o.max)) + '%' } })) : null);
      const fSec = (key, title, rows, o) => {
        if (!rows.length) return null;
        const open = !(o && o.closed) || !!(o && o.active); // (11/12) the rarer filters start closed, unless in use
        return h('details', { class: 'fc-sec', open: open ? '' : null, 'data-k': key }, h('summary', null, h('span', null, title), o && o.active ? h('button', { type: 'button', class: 'fc-clear', onclick: (e) => { e.preventDefault(); o.clear(); reset(); load(); } }, 'καθαρισμός') : null), h('div', { class: 'fc-rows' }, rows));
      };
      // a long list (brands, categories): the first 8, a box to find one, the rest one tap away
      const fLong = (items, isOn, pick, label) => {
        const wrap = h('div', { class: 'fc-long' });
        const max = items.reduce((m, x) => Math.max(m, x.n), 0);
        const rows = items.map((x) => fRow(x.label, x.n, isOn(x), () => pick(x), { max }));
        let more = false;
        const box = h('div', { class: 'fc-rows' });
        const find = h('input', { type: 'search', class: 'fc-find', placeholder: label, 'aria-label': label });
        const draw = () => {
          clear(box);
          const t = find.value.trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
          const shown = items.map((x, i) => [x, rows[i]]).filter(([x], i) => (t ? x.label.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t) : more || i < 8 || isOn(x)));
          for (const [, r] of shown) box.appendChild(r);
          if (!t && !more && items.length > 8) box.appendChild(h('button', { type: 'button', class: 'linkish fc-more', onclick: () => { more = true; draw(); } }, `Όλες (${fmt.num(items.length)})`));
          if (t && !shown.length) box.appendChild(h('div', { class: 'faint fc-none' }, 'Καμία.'));
        };
        find.addEventListener('input', draw);
        if (items.length > 8) wrap.appendChild(find);
        wrap.appendChild(box);
        draw();
        return wrap;
      };
      // (31/12 «πιο απλό στο μάτι — φαντάσου κάποιος που δεν την ξέρει») what a change is about, in the words of the shop, always the
      //  same ten lines in the same order; a kind with nothing left shows ✓ instead of vanishing
      const KINDS = [['name', 'Τίτλοι'], ['images', 'Φωτογραφίες'], ['desc,short', 'Περιγραφές'], ['brand', 'Μάρκες'], ['cats', 'Κατηγορίες'], ['price', 'Τιμές'], ['sku,varsku', 'Κωδικοί'], ['gtin', 'EAN'], ['published,gla', 'Δημοσίευση / Google'], ['tags,featured', 'Λέξεις αναζήτησης']];
      const kindLabel = (f, v) => (f === 'one' ? 'Κωδικοί, EAN, τιμές' : (KINDS.find(([k]) => k === f) || [])[1] || String(f).split(',').map((x) => ((v && v.fields) || {})[x] || x).join(', '));
      const noFilters = () => { group = ''; field = ''; proof = ''; level = ''; cert = ''; flag = ''; state = ''; notApplied = false; origin = ''; brand = ''; cat = ''; q = ''; search.value = ''; };
      const toKind = (f) => { noFilters(); field = f; page = 1; };
      const toProducts = () => { if (src === 'products') return; src = 'products'; srcBox.hidden = true; clear(srcBox); prod.hidden = false; };
      const put = (box, nodes) => { for (const n of [].concat(nodes)) if (n) box.appendChild(n); return box; };
      const menuNode = (v, after) => {
        const F = v.facets || {}, fields = F.fields || {}, recent = status === 'recent', here = src === 'products';
        const pl = Object.fromEntries((v.plan || []).map((x) => [x.id, x.n]));
        const box = h('div', { class: 'fc' });
        // (a line of the menu always leads to the products, also from another place)
        const line = (label, n, on, pick, o) => fRow(label, n, here && on, () => { toProducts(); pick(); }, Object.assign({ after }, o || {}));
        const plain = !field && !group && !level && !state && !flag && !cert && !notApplied && !origin && !brand && !cat;
        const all = Object.entries(fields).reduce((a, [f, n]) => a + (f === 'tags' && status === 'pending' ? 0 : n), 0);
        const topRows = recent ? [line('Όλες', null, !R.field, () => { R.field = ''; })] : [
          line('Όλες', all, plain, () => { noFilters(); }),
          status === 'pending' ? line('Μόνο σίγουρες', v.counts.high, level === 'high', () => { const was = level === 'high'; level = was ? '' : 'high'; state = ''; }, { dot: 'ok' }) : null,
          status === 'pending' && (v.counts.contra || state === 'contra') ? line('Θέλουν προσοχή', v.counts.contra, state === 'contra', () => { const was = state === 'contra'; noFilters(); state = was ? '' : 'contra'; }, { dot: 'warn' }) : null,
          status === 'approved' && (pl.look || state === 'look') ? line('Θέλουν προσοχή', pl.look, state === 'look', () => { const was = state === 'look'; noFilters(); state = was ? '' : 'look'; }, { dot: 'warn' }) : null];
        box.appendChild(put(h('div', { class: 'fc-top' }), topRows));
        const kinds = KINDS.map(([k, l]) => {
          const n = recent ? null : k.split(',').reduce((a, f) => a + (fields[f] || 0), 0);
          const on = recent ? R.field === k : field === k || (field && !KINDS.some(([x]) => x === field) && k.split(',').includes(field));
          return line(l, n, on, () => { if (recent) { R.field = on ? '' : k; return; } field = on ? '' : k; group = ''; proof = ''; }, { done: !n });
        });
        box.appendChild(put(h('div', { class: 'fc-kinds', role: 'group', 'aria-label': 'Τι αλλάζει' }), [h('div', { class: 'fc-h' }, 'Τι αλλάζει')].concat(kinds)));
        // the other decisions of the program (brands, same categories, shops…): only where something waits
        const others = inbox ? inbox.parts.filter((x) => x.id !== 'products' && (x.n || src === x.id)) : [];
        if (others.length) box.appendChild(put(h('div', { class: 'fc-kinds', role: 'group', 'aria-label': 'Άλλες αποφάσεις' }), [h('div', { class: 'fc-h' }, 'Άλλες αποφάσεις')].concat(others.map((x) => h('button', { type: 'button', class: 'fc-row' + (src === x.id ? ' on' : ''), 'data-src': x.id, 'aria-pressed': String(src === x.id), title: x.sub || '', onclick: () => { pickSrc(x); if (after) after(); } }, h('i', { class: 'fc-dot blank', 'aria-hidden': 'true' }), h('span', { class: 'fc-l' }, x.label), h('span', { class: 'fc-n' }, fmt.num(x.n || 0)))))));
        // the rare filters, folded: how sure, signals, where from, brand, category
        if (!recent) {
          const o = (x) => Object.assign({ after }, x || {});
          const secs = [
            fSec('cert', 'Σιγουριά', (v.certOrder || []).filter((k) => (F.cert || {})[k] || cert === k).map((k) => fRow(v.certs[k], (F.cert || {})[k], cert === k, () => { cert = cert === k ? '' : k; }, o({ dot: CERT_DOT[k] }))), { active: !!cert, clear: () => { cert = ''; } }),
            fSec('flag', 'Σήματα', FLAG_ORDER.filter((k) => (v.flags || {})[k] && ((F.flags || {})[k] || flag === k)).map((k) => fRow(v.flags[k], (F.flags || {})[k], flag === k, () => { flag = flag === k ? '' : k; state = ''; notApplied = false; }, o())), { active: !!flag, clear: () => { flag = ''; }, closed: true }),
            fSec('origin', 'Προέλευση', Object.entries(v.origins || {}).filter(([k]) => (F.origins || {})[k] || origin === k).map(([k, l]) => fRow(l, (F.origins || {})[k], origin === k, () => { origin = origin === k ? '' : k; }, o())), { active: !!origin, clear: () => { origin = ''; }, closed: true }),
            (F.brands || []).length ? fSec('brand', 'Μάρκα', [fLong(F.brands, (x) => (brand === '-' ? x.k === '-' : brand && x.k === foldKey(brand)), (x) => { const was = brand && (x.k === '-' ? brand === '-' : x.k === foldKey(brand)); brand = was ? '' : x.k === '-' ? '-' : x.label; if (after) after(); }, 'Βρες μάρκα')], { active: !!brand, clear: () => { brand = ''; }, closed: true }) : null,
            (F.cats || []).length ? fSec('cat', 'Κατηγορία', [fLong(F.cats, (x) => cat === x.k, (x) => { cat = cat === x.k ? '' : x.k; if (after) after(); }, 'Βρες κατηγορία')], { active: !!cat, clear: () => { cat = ''; }, closed: true }) : null];
          const used = [cert, flag, origin, brand, cat].filter(Boolean).length;
          if (secs.some(Boolean)) box.appendChild(put(h('details', { class: 'fc-more-f', 'data-k': 'more', open: used ? '' : null }, h('summary', null, 'Περισσότερα φίλτρα', used ? ` (${used})` : '')), secs));
        }
        return box;
      };
      // the menu on the screen: the new one whole in place of the old — the sections stay open, the scroll stays where it was
      const drawMenu = (v) => {
        const node = menuNode(v);
        for (const d of aside.querySelectorAll('details[data-k]')) { const n = node.querySelector(`details[data-k="${d.dataset.k}"]`); if (n && d.open) n.open = true; }
        const y = aside.scrollTop;
        aside.replaceChildren(node);
        aside.scrollTop = y;
      };
      const drawTop = (v) => {
        if (!siteBox.firstChild || siteBox.dataset.v !== site) { siteBox.dataset.v = site; siteBox.replaceChildren(App.seg([['', 'Και τα δύο'], ['sf', siteName('sf')], ['st', siteName('st')]], site, (x) => { site = x; page = 1; load(); if (src !== 'products') showSrc(); })); }
        tabs.replaceChildren(...STATUS.map(([k, l]) => h('button', { type: 'button', 'aria-selected': String(status === k), 'data-k': k, onclick: () => { toProducts(); if (status !== k) { noFilters(); R.field = ''; } status = k; page = 1; load(); } }, l, k === 'recent' ? null : h('span', { class: 'badge' + (k === 'pending' ? ' coy' : ''), hidden: v.counts.status[k] ? null : '' }, fmt.num(v.counts.status[k] || 0)))));
      };
      const ask = (per) => GET('/api/fixes', { site, status: status === 'recent' ? 'pending' : status, group, level, origin, notApplied: notApplied ? '1' : '', q, page, per: per || (status === 'recent' ? 1 : 30), field, proof, state, cert, brand, cat, flag, sort });
      // after decisions: only the numbers (menu, tabs, box) — the list under the reader's hand is not touched
      let lastV = null;
      const recount = async () => { let v; try { v = await ask(1); } catch (_) { return; } if (!main.isConnected || waiting) return; lastV = v; drawHead(v); drawTop(v); drawMenu(v); if (src === 'products' && status !== 'recent') { drawCount(v); drawAct(v); } };
      // the same folding as the server (U.foldKey): upper case, no accents, one space
      const foldKey = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
      // the filters in use, each with ✕, and «Καθαρισμός όλων»
      const drawTokens = (v) => {
        clear(tokens);
        const STATE_L = { contra: 'Αντιφάσεις', review: 'Νεότερο εύρημα', look: 'Θέλουν τη ματιά σου' };
        const T = [
          group && [v.groups[group], () => { group = ''; }],
          field && !KINDS.some(([k]) => k === field) && [kindLabel(field, v), () => { field = ''; proof = ''; }],
          proof && [(v.eanProof || {})[proof] || proof, () => { proof = ''; }],
          cert && ['Σιγουριά: ' + ((v.certs || {})[cert] || cert), () => { cert = ''; }],
          flag && [(v.flags || {})[flag] || flag, () => { flag = ''; }],
          state && state === 'review' && [STATE_L[state] || state, () => { state = ''; }],
          notApplied && ['Δεν μπήκαν στο site', () => { notApplied = false; }],
          origin && ['Προέλευση: ' + ((v.origins || {})[origin] || origin), () => { origin = ''; }],
          brand && ['Μάρκα: ' + (brand === '-' ? 'χωρίς μάρκα' : brand), () => { brand = ''; }],
          cat && ['Κατηγορία: ' + cat, () => { cat = ''; }],
          q && [`«${q}»`, () => { q = ''; search.value = ''; }],
        ].filter(Boolean);
        tokens.hidden = !T.length;
        for (const [l, off] of T) tokens.appendChild(h('button', { type: 'button', class: 'fx-token', title: 'Βγάλε αυτό το φίλτρο', onclick: () => { off(); reset(); load(); } }, h('span', null, l), h('span', { class: 'fx-token-x', 'aria-hidden': 'true' }, '✕')));
        if (T.length > 1) tokens.appendChild(h('button', { type: 'button', class: 'linkish', onclick: () => { group = ''; field = ''; proof = ''; level = ''; cert = ''; flag = ''; state = ''; notApplied = false; origin = ''; brand = ''; cat = ''; q = ''; search.value = ''; reset(); load(); } }, 'Καθαρισμός όλων'));
      };
      // the phone: the filters in a sheet (the same rows; a choice closes it)
      const sheet = (v) => modal.open(h('div', { class: 'fx-sheet' }, dlgHead('Φίλτρα', `${fmt.pl(fmt.num(v.total), 'προϊόντα')} · ${fmt.pl(fmt.num(v.changes || 0), 'αλλαγές')}`), menuNode(v, () => modal.close()), h('div', { class: 'dlg-foot' }, btn('Κλείσιμο', { cls: 'primary' }, () => modal.close()))));
      const activeN = () => [group || field || (status === 'recent' && R.field), cert, flag || state || notApplied, origin, brand, cat, level].filter(Boolean).length;

      // ---------- «Άλλες αποφάσεις»: every other place of the program that waits for a yes (lib/inbox.js), opened HERE ----------
      let inbox = null;
      const loadInbox = (fresh) => GET('/api/fixes/inbox', fresh ? { fresh: '1' } : {}).then((r) => { inbox = r; if (!main.isConnected) return; if (lastV) drawMenu(lastV); if (src !== 'products' && srcBox.dataset.id !== src) showSrc(); }).catch(() => { if (src !== 'products') { toProducts(); load(); } });
      const pickSrc = (x) => {
        if (x.go) { App.go(x.go); return; }
        src = x.id;
        showSrc();
        if (lastV) drawMenu(lastV);
      };
      const showSrc = () => {
        prod.hidden = true; srcBox.hidden = false;
        if (!inbox) { clear(srcBox).appendChild(h('div', { class: 'pn-loading' }, h('span', { class: 'spin' }), 'Φόρτωση…')); return; }
        const x = inbox.parts.find((y) => y.id === src);
        if (!x || !x.panel || !App.panels[x.panel]) { toProducts(); load(); return; }
        App.keep({ src });
        srcBox.dataset.id = src;
        clear(srcBox).appendChild(h('div', { class: 'fx-srchead' }, h('div', { class: 'grow' }, h('h2', null, x.label), x.how ? h('p', { class: 'faint' }, x.how) : null)));
        srcBox.appendChild(h('div', { class: 'panel fx-srcbody' }, App.panels[x.panel]({ site: site || 'sf', sites: ['sf', 'st'], panel: (name) => { const y = inbox.parts.find((z) => z.panel === name); if (y) pickSrc(y); } })));
        loadInbox(true); // the counts of the places follow the decisions taken there
      };

      const drawCount = (v) => { clear(bar.querySelector('.fx-cmd-n')).appendChild(h('span', null, h('b', null, fmt.num(v.changes || 0)), ` ${v.changes === 1 ? 'αλλαγή' : 'αλλαγές'} σε `, h('b', null, fmt.num(v.total)), ` ${v.total === 1 ? 'προϊόν' : 'προϊόντα'}`)); };
      const load = () => App.keepPlace(() => load0()); /* (14/12 «χάνομαι») the reader's place kept */ const load0 = async () => {
        App.keep({ src: src === 'products' ? '' : src, tab: status === 'pending' ? '' : status, site, group, level, origin, na: notApplied ? '1' : '', q, page: page > 1 ? page : '', field, proof, state, cert, brand, cat, flag, sort });
        let v;
        const recentTab = status === 'recent';
        try { v = await ask(); } catch (e) { if (e && e.locked) return; clear(list).appendChild(h('div', { class: 'note crit' }, e.message, ' ', btn('Ξανά', { cls: 'sm' }, () => load()))); return; }
        if (!main.isConnected || waiting) return; // a newer decision is on its way: its own refresh follows
        lastV = v;
        App.EAN_PROOF = v.eanProof || App.EAN_PROOF;
        drawHead(v); drawTop(v); drawMenu(v);
        if (src !== 'products') return;
        // «Πρόσφατα»: everything decided, newest first, with «Αναίρεση» (its own list, not the cards)
        bar.hidden = recentTab;
        if (recentTab) { tokens.hidden = true; clear(act); clear(pager); recentView(); return; }
        // the command bar: the search (made once: it keeps the focus while you type), the order, how many
        if (!bar.firstChild) {
          bar.appendChild(h('div', { class: 'fx-cmd-f' }));
          bar.appendChild(h('label', { class: 'fx-searchbox' }, icon('search'), search));
          bar.appendChild(h('div', { class: 'fx-cmd-sort' }));
          bar.appendChild(h('div', { class: 'fx-cmd-n' }));
        }
        clear(bar.querySelector('.fx-cmd-sort')).appendChild(h('label', { class: 'fx-sort' }, h('span', { class: 'faint' }, 'Σειρά'), App.select(Object.entries(v.sorts || {}), v.sort, (x) => { sort = x; page = 1; load(); }, { 'aria-label': 'Σειρά' })));
        drawCount(v);
        const nAct = activeN();
        clear(bar.querySelector('.fx-cmd-f')).appendChild(h('button', { type: 'button', class: 'btn sm fx-fbtn' + (nAct ? ' on' : ''), onclick: () => sheet(lastV || v) }, 'Επιλογές', nAct ? h('span', { class: 'badge coy' }, String(nAct)) : null));
        drawTokens(v);
        drawAct(v);
        const have = new Map();
        for (const el of list.querySelectorAll('.fx-card[data-sig]')) if (!el.classList.contains('leaving')) have.set(el.dataset.sig, el);
        // (11/12) the cards of the page in groups of the same kind (Τιμές, Τίτλοι, Περιγραφή…), in the order of the list:
        //  a heading says how many and how they are decided, then the cards
        const groups = new Map();
        for (const cd of v.cards) {
          const k = cd.changes.length === 1 ? cd.changes[0].field : '*';
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(cd);
        }
        const nodes = [];
        for (const [k, cds] of groups) {
          if (groups.size > 1 || cds.length > 2) {
            const label = k === '*' ? 'Πολλές αλλαγές στο ίδιο προϊόν' : cds[0].changes[0].label;
            const how = status !== 'pending' ? '' : k === '*' ? 'δες τις μαζί, έγκριση με ένα κουμπί' : ONE_BY_ONE.has(k) ? 'εγκρίνονται μία-μία' : cds.every((cd) => cd.changes[0].level === 'high') ? 'όλες σίγουρες' : '';
            nodes.push(h('div', { class: 'fx-grp', role: 'heading', 'aria-level': '3' }, h('b', null, label), h('span', { class: 'fx-grp-n' }, fmt.num(cds.length)), how ? h('span', { class: 'faint' }, how) : null));
          }
          const under = nodes.length && nodes[nodes.length - 1].classList.contains('fx-grp');
          for (const cd of cds) {
            const sig = status + '|' + cd.site + ':' + cd.pid + '|' + cd.changes.map((c) => c.id + ':' + c.hash + (c.edited ? 'e' : '')).join(',');
            let el = have.get(sig);
            if (!el) { el = card(cd, v); el.dataset.sig = sig; }
            el.classList.toggle('in-grp', !!under); // (the heading already says what changes: not again on every line)
            nodes.push(el);
          }
        }
        if (!nodes.length) nodes.push(emptyBox(v)); // (31/12: it was put on the screen and taken off again at once — an empty page)
        for (const el of [...list.children]) if (!nodes.includes(el)) el.remove();
        nodes.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null); });
        clear(pager);
        const pages = Math.ceil(v.total / 30);
        const toTop = () => layout.scrollIntoView({ block: 'start' });
        if (pages > 1) pager.appendChild(h('div', { class: 'pager' }, btn('‹', { cls: 'sm', disabled: page <= 1 }, () => { page--; load(); toTop(); }), h('span', null, `Σελίδα ${page} από ${pages} · ${fmt.pl(fmt.num(v.total), 'προϊόντα')}`), btn('›', { cls: 'sm', disabled: page >= pages }, () => { page++; load(); toTop(); })));
      };

      // ---------- the ONE box over the list: what to do now with what is shown ----------
      const drawAct = (v) => {
        const c = v.counts, box = [];
        const say = (cls, title, text, button) => h('div', { class: 'fx-box ' + cls }, h('div', { class: 'grow' }, h('b', null, title), text ? h('div', { class: 'hint' }, text) : null), button || null);
        if (status === 'pending') {
          const fs = field ? (field === 'one' ? v.oneByOne || [] : field.split(',')) : null;
          const narrowed = group || cert || flag || state || origin || brand || cat || q || notApplied || proof;
          const by = c.sureBy || {}, out = new Set(v.notInAll || []);
          const mine = Object.keys(by).filter((k) => by[k] && (fs ? fs.includes(k) : k !== 'tags'));
          const n = mine.filter((k) => fs || !out.has(k)).reduce((a, k) => a + by[k], 0);
          if (state === 'contra') box.push(say('warn', 'Εδώ είχες ήδη αποφασίσει κάτι άλλο', 'Βρέθηκαν νεότερα στοιχεία που διαφωνούν με παλιότερη έγκρισή σου. Δεν αλλάζει τίποτα χωρίς εσένα.'));
          else if (n && !narrowed) box.push(say('ok', fmt.plural(n, 'σίγουρη διόρθωση', 'σίγουρες διορθώσεις'), 'Από κανόνες ή σίγουρη πηγή. Βλέπεις τι αλλάζει πριν πεις ναι.', btn('Δες και έγκρινε', { cls: 'primary', icon: 'check' }, bulkDialog)));
          else if (!narrowed && v.total && c.high && (!fs || fs.some((f) => (v.oneByOne || []).includes(f)))) box.push(say('', 'Εγκρίνονται ένα-ένα', 'Κωδικοί, EAN με μία πηγή και τιμές δεν εγκρίνονται ποτέ μαζικά.'));
          if (field === 'gtin' && Object.keys(c.ean || {}).length) box.push(h('div', { class: 'row tight fx-proofs' }, Object.entries(v.eanProof || {}).filter(([pk]) => c.ean[pk]).map(([pk, pl]) => h('button', { type: 'button', class: 'chip ' + (EAN_PROOF_CLS[pk] || '') + (proof === pk ? ' on' : ''), onclick: () => { proof = proof === pk ? '' : pk; page = 1; load(); } }, pl, ' ', h('b', null, fmt.num(c.ean[pk]))))));
          if (c.notApplied && !notApplied && !narrowed) box.push(say('warn', `${fmt.plural(c.notApplied, 'αλλαγή', 'αλλαγές')} δεν πέρασαν στο site`, 'Μπήκαν σε αρχείο, αλλά το αρχείο δεν ανέβηκε στο WooCommerce. Έγκρινέ τες ξανά και ανέβασε το νέο αρχείο.', btn('Δείξε τες', { cls: 'sm' }, () => { noFilters(); notApplied = true; page = 1; load(); })));
        }
        if (status === 'approved') {
          if (state === 'look') box.push(say('warn', 'Ρίξε μια ματιά', 'Εγκρίθηκαν, αλλά στηρίζονται σε μία μόνο πηγή ή βρέθηκε κάτι νεότερο. Κράτα τες ή άλλαξέ τες.'));
          else if (c.status.approved) box.push(say('', 'Εγκρίθηκαν, αλλά δεν είναι ακόμα στο site', 'Κατέβασε το αρχείο από πάνω δεξιά και ανέβασέ το: WooCommerce → Προϊόντα → Εισαγωγή → «Ενημέρωση υπαρχόντων».'));
        }
        if (status === 'exported') box.push(say('', 'Μπήκαν σε αρχείο', 'Μόλις το ανεβάσεις και διαβαστεί ξανά το site, φεύγουν από εδώ. Αν δεν περάσουν, γυρίζουν μόνες τους στις «Περιμένουν».'));
        act.replaceChildren(...box.filter(Boolean));
      };
      // nothing left: said for the site, with the next thing to do (never an empty page)
      const emptyBox = (v) => {
        const c = v.counts, sites = site ? [site] : ['sf', 'st'], name = site ? siteName(site) : 'Και τα δύο sites';
        const act1 = [];
        if (activeN() || q) {
          act1.push(btn('Δείξε όλες', { cls: 'primary' }, () => { noFilters(); page = 1; load(); }));
          return h('div', { class: 'panel empty fx-done' }, h('h3', null, status === 'pending' && field && !q ? `${kindLabel(field, v)}: τελείωσαν ✓` : 'Τίποτα με αυτή την επιλογή'), h('p', null, name), h('div', { class: 'row', style: { justifyContent: 'center' } }, act1));
        }
        if (status !== 'pending') return h('div', { class: 'panel empty fx-done' }, h('h3', null, 'Καμία εδώ'), h('p', null, name));
        for (const s of sites) if (c.sites[s]) act1.push(btn(`Κατέβασε το αρχείο ${App.SITE_SHORT[s]} (${fmt.num(c.sites[s])})`, { cls: 'primary', icon: 'download' }, () => doExport(s)));
        const other = site === 'sf' ? 'st' : site === 'st' ? 'sf' : '';
        if (other && c.wait[other]) act1.push(btn(`Συνέχισε με ${siteName(other)} (${fmt.num(c.wait[other])})`, {}, () => { site = other; page = 1; load(); }));
        if (c.words) act1.push(btn(`Λέξεις αναζήτησης (${fmt.num(c.words)})`, { cls: 'ghost' }, () => { toKind('tags,featured'); load(); }));
        return h('div', { class: 'panel empty fx-done' }, h('h3', null, 'Τελείωσαν όλες ✓'), h('p', null, name + '. Μόλις βρεθεί κάτι νέο, θα εμφανιστεί εδώ.'), act1.length ? h('div', { class: 'row', style: { justifyContent: 'center' } }, act1) : null);
      };

      // (11/12 «στις Διορθώσεις μου φαίνεται λίγο χάος») one decision = one pair of buttons; how sure = one chip; a
      //  simple change (price, title, brand, code, EAN, category…) = one line «πριν → μετά», the reasons one tap away
      const SIMPLE = new Set(['price', 'name', 'brand', 'gtin', 'sku', 'cats', 'published', 'gla', 'tags', 'featured']);
      const ONE_BY_ONE = new Set(['sku', 'varsku', 'gtin', 'price']);
      const special = (c) => !!(c.prior || c.review || c.weakProof || c.aiDoubt || c.notApplied || c.oldRule);
      const isCompact = (cd) => status === 'pending' && cd.changes.length === 1 && SIMPLE.has(cd.changes[0].field) && !special(cd.changes[0]) && !(cd.changes[0].field === 'sku' && (cd.changes[0].vars || []).length);
      const certChip = (c) => h('span', { class: 'fx-conf ' + (c.certainty || (c.level === 'high' ? 'high' : 'medium')), title: (CERT[c.certainty] || [])[1] || SURE[c.level] || SURE.medium }, (c.confidence ? c.confidence + '%' : (c.level === 'high' ? 'Υψηλή' : 'Μέτρια')) + (CERT[c.certainty] ? ' · ' + CERT[c.certainty][0] : ''));
      const srcLine = (c, v) => h('div', { class: 'fx-src' }, h('b', null, 'Πηγή: '), c.source && c.source.url ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(c.source.url); } }, c.source.label) : (c.source ? c.source.label : '—'),
        (c.sources || []).map((x) => h('span', { class: 'fx-also' }, '+ ', x.url ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openUrl(x.url); } }, x.label) : x.label)),
        c.origin && v.origins ? h('span', { class: 'faint' }, '· ' + v.origins[c.origin]) : null);
      const editable = (c) => status !== 'exported' && (['name', 'desc', 'short'].includes(c.field) || (App.EDIT_FIELDS[c.field] && !(c.field === 'price' && c.type === 'variable')));
      // the short form of «πριν → μετά» on one line
      const inlineBA = (c) => {
        const val = (x) => (x == null || x === '' ? null : typeof x === 'string' ? x : x.path || '');
        if (c.field === 'name') { const d = wordDiff(c.from, c.to); return h('div', { class: 'fx-inl wdiff' }, h('div', { class: 'fx-inl-old' }, h('span', { class: 'fx-k' }, 'Τώρα'), d.before), h('div', { class: 'fx-inl-new' }, h('span', { class: 'fx-k' }, 'Θα γίνει'), d.after)); }
        if (c.field === 'price') return h('div', { class: 'fx-inl' }, h('del', null, fmt.money(c.from.price)), h('span', { class: 'fx-arrow', 'aria-hidden': 'true' }, '→'), h('ins', null, fmt.money(c.to.sale > 0 ? c.to.sale : c.to.regular)), c.to.sale > 0 ? h('span', { class: 'faint' }, ` προσφορά · κανονική ${fmt.money(c.to.regular)}`) : null);
        if (c.field === 'published') return h('div', { class: 'fx-inl' }, h('del', null, 'Δημοσιευμένο'), h('span', { class: 'fx-arrow' }, '→'), h('ins', null, 'Πρόχειρο'));
        if (c.field === 'gla') return h('div', { class: 'fx-inl' }, h('del', null, 'Site + Google Shopping'), h('span', { class: 'fx-arrow' }, '→'), h('ins', null, 'Μόνο στο site'));
        if (c.field === 'tags') return h('div', { class: 'fx-inl' }, h('span', { class: 'fx-k' }, 'Μετά'), tagList(c.to, true, c.from));
        if (c.field === 'featured') return h('div', { class: 'fx-inl' }, h('del', null, 'Κανονικό'), h('span', { class: 'fx-arrow' }, '→'), h('ins', null, '★ Προβεβλημένο'));
        const f = c.field === 'cats' ? (c.from && c.from !== '—' ? c.from : null) : val(c.from);
        const t = c.field === 'cats' ? (c.to && c.to.path) : val(c.to);
        const keep = c.field === 'cats' && c.to && c.to.add && !(c.to.remove || []).length;
        return h('div', { class: 'fx-inl' }, h('span', { class: 'fx-k' }, 'Τώρα'), f ? h(keep ? 'span' : 'del', { class: c.field === 'gtin' || c.field === 'sku' ? 'mono' : '' }, f) : none('κενό'), h('span', { class: 'fx-arrow', 'aria-hidden': 'true' }, keep ? '+' : '→'), h('span', { class: 'fx-k' }, keep ? 'Προστίθεται' : 'Θα γίνει'), h('ins', { class: c.field === 'gtin' || c.field === 'sku' ? 'mono' : '' }, t || '—'),
          c.field === 'gtin' && c.proof && App.EAN_PROOF ? h('span', { class: 'pill ' + (EAN_PROOF_CLS[c.proof] || '') }, App.EAN_PROOF[c.proof]) : null,
          c.field === 'cats' && c.to && c.to.newCat ? h('span', { class: 'pill warn' }, 'νέα κατηγορία') : null);
      };
      const compactCard = (cd, v) => {
        const c = cd.changes[0];
        return h('div', { class: 'panel fx-card compact' },
          h('div', { class: 'fx-c-prod' }, cd.img ? h('button', { type: 'button', class: 'fx-zoom', 'aria-label': 'Μεγέθυνση', onclick: () => App.lightbox([{ u: cd.img, title: cd.name }]) }, thumb(cd.img)) : thumb(cd.img),
            h('div', { class: 'fx-c-name' }, h('a', { href: '#', class: 'fx-title', onclick: (e) => { e.preventDefault(); App.openProduct(cd.site, cd.pid); } }, cd.name),
              h('div', { class: 'fx-c-meta' }, sitePill(cd.site), cd.sku ? h('span', { class: 'mono faint' }, cd.sku) : null, App.backendBtn(cd.site, cd.pid)))),
          h('div', { class: 'fx-change ' + c.level, 'data-id': c.id },
            h('div', { class: 'fx-c-what' }, h('span', { class: 'fx-c-label' }, c.label), certChip(c)),
            inlineBA(c),
            h('details', { class: 'fx-c-why' }, h('summary', null, 'Γιατί;'), h('p', { class: 'fx-why' }, c.why), srcLine(c, v)),
            h('div', { class: 'fx-c-act' },
              c.exportable !== false ? btn('Έγκριση', { cls: 'sm primary', icon: 'check' }, () => approve([c])) : h('span', { class: 'pill', title: 'Χρειάζεται δική σου απόφαση στο WooCommerce· δεν μπαίνει σε αρχείο' }, 'μόνο για έλεγχο'),
              btn('Όχι', { cls: 'sm ghost' }, () => decide([c.id], 'rejected')),
              editable(c) ? h('button', { type: 'button', class: 'x fx-c-edit', title: 'Αλλαγή της τιμής', 'aria-label': 'Αλλαγή', onclick: () => edit(c) }, icon('edit')) : h('span', { class: 'fx-c-edit', 'aria-hidden': 'true' }))));
      };
      const WEAK = new Set(['low', 'conflicting', 'insufficient']);
      const card = (cd, v) => {
        if (isCompact(cd)) return compactCard(cd, v);
        const ids = cd.changes.map((c) => c.id);
        const one = cd.changes.length === 1;
        // (31/12) the one button of a product never takes along what is weak or contradicts an earlier decision: those have their own
        const solid = cd.changes.filter((c) => c.exportable !== false && !WEAK.has(c.certainty) && !c.prior);
        const el = h('div', { class: 'panel fx-card' + (one ? ' one' : '') });
        el.appendChild(h('div', { class: 'fx-card-head' }, cd.img ? h('button', { type: 'button', class: 'fx-zoom', 'aria-label': 'Μεγέθυνση', onclick: () => App.lightbox([{ u: cd.img, title: cd.name }]) }, thumb(cd.img)) : thumb(cd.img),
          h('div', { class: 'grow fx-c-name' }, h('a', { href: '#', class: 'fx-title', onclick: (e) => { e.preventDefault(); App.openProduct(cd.site, cd.pid); } }, cd.name),
            h('div', { class: 'fx-c-meta' }, sitePill(cd.site), cd.sku ? h('span', { class: 'mono faint' }, cd.sku) : null, one ? null : h('span', { class: 'faint' }, fmt.plural(cd.changes.length, 'αλλαγή', 'αλλαγές')), App.backendBtn(cd.site, cd.pid))),
          // (a product with ONE change: its buttons are on the change itself — never two «Έγκριση» for the same thing)
          one ? null : h('div', { class: 'row tight' },
            status === 'pending' ? (solid.length > 1 ? btn(solid.length === cd.changes.length ? `Έγκριση και των ${solid.length}` : `Έγκριση ${solid.length} από ${cd.changes.length}`, { cls: 'sm primary', icon: 'check', title: solid.length === cd.changes.length ? null : 'Οι αβέβαιες μένουν: δες τες μία-μία' }, () => approve(solid)) : null) : btn('Επαναφορά όλων', { cls: 'sm' }, () => decide(ids, 'pending')),
            status === 'approved' || status === 'exported' ? btn('Έλεγχος ξανά', { cls: 'sm ghost', icon: 'sync', title: 'Νέα έρευνα για τα πεδία αυτού του προϊόντος' }, () => recheck({ keys: [cd.site + ':' + cd.pid] }, true)) : null,
            status === 'pending' ? btn('Όχι σε όλες', { cls: 'sm ghost', icon: 'x' }, () => decide(ids, 'rejected')) : null)));
        for (const c of cd.changes) {
          el.appendChild(h('div', { class: 'fx-change ' + c.level, 'data-id': c.id },
            h('div', { class: 'fx-ch-head' }, h('span', { class: 'fx-c-label' }, c.label), certChip(c),
              c.edited ? h('span', { class: 'pill' }, 'αλλαγμένο από εσένα') : null,
              c.oldRule ? h('span', { class: 'pill warn', title: `Εγκρίθηκε ${String(c.oldRule).slice(0, 10)}, πριν από τους κανόνες κωδικών της 19/11: δεν μπαίνει σε αρχείο αν δεν το ξαναεγκρίνεις` }, 'εγκρίθηκε με παλιό κανόνα') : null,
              c.notApplied ? h('span', { class: 'pill warn', title: 'Είχε μπει σε αρχείο ' + fmt.ago(c.notApplied) + ', αλλά το site δεν άλλαξε' }, 'δεν μπήκε στο site') : null,
              c.exportable === false ? h('span', { class: 'pill', title: 'Χρειάζεται δική σου απόφαση στο WooCommerce· δεν μπαίνει σε αρχείο' }, 'μόνο για έλεγχο') : null, c.by ? h('span', { class: 'faint', style: { fontSize: '12px' } }, c.by + ' · ' + fmt.ago(c.at)) : null,
              h('span', { class: 'grow' }),
              status === 'pending' && c.exportable !== false ? btn('Έγκριση', { cls: one ? 'sm primary' : 'sm', icon: 'check' }, () => approve([c])) : null,
              status === 'pending' ? btn('Όχι', { cls: 'sm ghost' }, () => decide([c.id], 'rejected')) : null,
              // (any decision can be taken back: it goes back to «waiting», as if never decided)
              status !== 'pending' ? h('span', { class: 'faint', style: { fontSize: '12px' } }, (status === 'approved' ? 'εγκρίθηκε ' : status === 'exported' ? 'σε αρχείο ' : 'απορρίφθηκε ') + (c.at ? fmt.ago(c.at) : '') + (c.by ? ' · ' + c.by : '')) : null,
              status !== 'pending' ? btn('Αναίρεση', { cls: 'sm ghost', title: 'Πίσω στις «σε αναμονή», σαν να μην αποφασίστηκε ποτέ' }, () => decide([c.id], 'pending')) : null,
              editable(c) ? btn('Αλλαγή', { cls: 'sm ghost', icon: 'edit' }, () => edit(c)) : null,
              one && (status === 'approved' || status === 'exported') ? btn('Έλεγχος ξανά', { cls: 'sm ghost', icon: 'sync', title: 'Νέα έρευνα για τα πεδία αυτού του προϊόντος' }, () => recheck({ keys: [cd.site + ':' + cd.pid] }, true)) : null),
            c.prior && c.prior.status !== 'rejected' ? priorBox(c) : c.prior ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, `Είχες απορρίψει παλιότερη πρόταση για αυτό${c.prior.tv ? ' («' + c.prior.tv + '»)' : ''} στις ${fmt.date ? fmt.date(c.prior.at) : String(c.prior.at).slice(0, 10)}· αυτή είναι νέα.`) : null,
            c.review ? reviewBox(c) : null,
            // (30/11) approved on ONE independent shop (its catalog and its internet page were counted as two)
            c.weakProof ? h('div', { class: 'fx-prior' }, h('div', null, h('b', null, '⚠ Μία μόνο ανεξάρτητη πηγή'), c.weakProof.same.length ? ` (${c.weakProof.same.join(', ')} είναι το ίδιο κατάστημα)` : ''),
              h('div', { class: 'faint' }, 'Η έγκρισή σου μένει, αλλά δεν μπαίνει στο αρχείο μέχρι να βρεθεί δεύτερο κατάστημα (η έρευνα το ψάχνει πρώτα) ή να την κρατήσεις.'),
              h('div', { class: 'row tight' }, btn('Κράτα την έγκριση', { cls: 'sm' }, () => POST('/api/fixes/ack', { id: c.id }).then(() => { toast('Κρατήθηκε: μπαίνει στο αρχείο.'); quiet(c); }).catch(fail)))) : null,
            // (1/12) the AI's shift: the approved title says another kind / brand than the product
            c.aiDoubt ? h('div', { class: 'fx-prior' }, h('div', null, h('b', null, '🤖 Το AI διαφωνεί'), ' — ', c.aiDoubt.why || ''),
              h('div', { class: 'faint' }, `Έλεγχος εγκεκριμένων (${c.aiDoubt.model || 'AI'}): ο τίτλος δεν λέει το ίδιο είδος / μάρκα με την κατηγορία του προϊόντος. Το AI δεν αλλάζει τίποτα — δες το εσύ.`),
              h('div', { class: 'row tight' }, btn('Είναι σωστό, κράτα το', { cls: 'sm' }, () => POST('/api/fixes/ack', { id: c.id }).then(() => { toast('Κρατήθηκε.'); quiet(c); }).catch(fail)))) : null,
            status === 'rejected' ? reasonRow(c) : null,
            changeBody(c, status),
            h('p', { class: 'fx-why' }, h('b', null, 'Γιατί: '), c.why),
            h('div', { class: 'fx-src-row' }, srcLine(c, v),
              c.field === 'desc' && c.english && v.ai ? btn('Μετάφραση με AI', { cls: 'sm ghost' }, () => { toast('Μετάφραση… (μπορεί να πάρει λίγο)'); POST('/api/fixes/translate', { site: cd.site, id: cd.pid }).then(() => { toast('Μεταφράστηκε: διάβασέ τη πριν την έγκριση.'); load(); }).catch(fail); }) : null,
              c.group === 'content' && status === 'pending' ? h('button', { type: 'button', class: 'linkish', onclick: () => pageSource(cd) }, 'άλλη σελίδα ως πηγή…') : null)));
        }
        return el;
      };
      loadInbox(false);
      load().then(() => { if (src !== 'products') showSrc(); });
    },
  };
})();
