/* Ο «παλμός» (1/12: «να βλέπω οπτικά την πρόοδο του AI συγκεντρωτικά πάντα, και έρευνες και AI … να φαίνεται στο κουμπί
   … να κατανοώ πότε δουλεύει σε κάποια εργασία το PC και πότε όχι — απλά»).
   Μία γραμμή πάνω σε ΚΑΘΕ οθόνη: ο υπολογιστής (δουλεύει / ανοιχτός χωρίς δουλειά / σταματημένος / κλειστός) και τρεις
   λωρίδες — AI · Έρευνα internet · Έρευνα τιμών — με τις ίδιες λέξεις παντού (Δουλεύει τώρα / Περιμένει / Τίποτα να κάνει /
   Κλειστό) και μπάρα x/y. Πάτημα → όλες οι λεπτομέρειες σε pop-up. Τα κουμπιά που ξεκινούν κάτι (App.pulse.busyButton)
   δείχνουν μόνα τους «Τρέχει 4/12» όσο τρέχει, και ξανά το κανονικό τους όταν τελειώσει.
   Κίνηση: ~1–2 KB κάθε 8″ μόνο όσο κάτι δουλεύει, αλλιώς κάθε 30″· τίποτα όταν η καρτέλα είναι κρυφή. */
'use strict';
(function () {
  const { h, clear, GET, modal, dlgHead, fmt, btn } = App;
  const CLS = { working: 'working', waiting: 'waiting', idle: 'idle', off: 'off', none: 'off', stopped: 'waiting' };
  const SHORT = { web: 'Internet', market: 'Τιμές' }; // (the bar: one line on a phone; the full names in the pop-up)
  const PCW = { working: 'Δουλεύει', idle: 'Ανοιχτός · χωρίς δουλειά', stopped: 'Σταματημένος', off: 'Κλειστός', none: 'Κανένας υπολογιστής' };
  let data = null, timer = null, started = false, failures = 0;
  const buttons = new Set();

  const bar = (done, total) => (total ? h('span', { class: 'pl-bar', 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(100, Math.round((100 * (done || 0)) / total)) + '%' } })) : null);

  function host() {
    let el = document.getElementById('pulse');
    if (!el) {
      const main = document.getElementById('main');
      if (!main || !main.parentNode) return null;
      el = h('div', { id: 'pulse', class: 'pulse', role: 'status', 'aria-live': 'off' });
      main.parentNode.insertBefore(el, main);
    }
    return el;
  }
  function render() {
    const el = host();
    if (!el || !data) return;
    clear(el);
    const pc = data.pc || {};
    const strip = h('button', { type: 'button', class: 'pulse-in', title: 'Τι γίνεται τώρα — πάτα για λεπτομέρειες', onclick: details },
      h('span', { class: 'pl pc s-' + (CLS[pc.state] || 'idle') }, h('span', { class: 'pl-dot' }), h('b', null, 'PC'), h('span', { class: 'pl-t' }, PCW[pc.state] || '')),
      ...(data.lanes || []).filter((l) => ['ai', 'web', 'market'].includes(l.id) || l.state === 'working').map((l) =>
        h('span', { class: 'pl s-' + (CLS[l.state] || 'idle') },
          h('span', { class: 'pl-dot' }), h('b', null, SHORT[l.id] || l.title),
          h('span', { class: 'pl-t' }, l.state === 'working' && l.total ? `${fmt.num(l.done)}/${fmt.num(l.total)}` : l.word),
          l.state === 'working' ? bar(l.done, l.total) : null)));
    el.appendChild(strip);
  }
  function details() {
    const d = data;
    if (!d) return;
    const pc = d.pc || {};
    const body = h('div', { class: 'stack s' },
      h('div', { class: 'pulse-row s-' + (CLS[pc.state] || 'idle') }, h('span', { class: 'pl-dot' }), h('div', null, h('b', null, 'Υπολογιστής: ' + (PCW[pc.state] || '')), h('div', { class: 'faint' }, pc.text || ''))),
      ...(d.lanes || []).map((l) => h('div', { class: 'pulse-row s-' + (CLS[l.state] || 'idle') },
        h('span', { class: 'pl-dot' }),
        h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' } }, h('b', null, l.title), h('span', { class: 'pill sm ' + (l.state === 'working' ? 'ok' : l.state === 'waiting' ? 'warn' : '') }, l.word)),
          h('div', { style: { overflowWrap: 'anywhere' } }, l.text || ''),
          l.state === 'working' && l.total ? h('div', { class: 'pl-bar wide' }, h('i', { style: { width: Math.min(100, Math.round((100 * (l.done || 0)) / l.total)) + '%' } })) : null,
          l.left ? h('div', { class: 'faint', style: { fontSize: '13px' } }, l.left) : null,
          (l.areas || []).length ? h('div', { class: 'stack s', style: { marginTop: '6px' } }, ...l.areas.map((a) => h('div', null,
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', fontSize: '13px' } }, h('span', null, a.label), h('span', { class: 'faint' }, a.total ? `${a.pct}% · μένουν ${fmt.num(a.left)}` : '—')),
            h('div', { class: 'pl-bar wide' }, h('i', { style: { width: (a.total ? a.pct : 100) + '%' } }))))) : null))),
      h('p', { class: 'faint', style: { margin: '4px 0 0', fontSize: '12.5px' } }, 'Δουλεύει τώρα = κάτι εκτελείται αυτή τη στιγμή · Περιμένει = έχει δουλειά, κάτι το κρατά (γράφει τι) · Τίποτα να κάνει = τελείωσε · Κλειστό = απενεργοποιημένο. Ενημερώνεται μόνο του.'),
      h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } },
        btn('Κέντρο εργασιών (όλα τα κουμπιά)', { cls: 'primary', icon: 'arrow' }, () => { modal.close(); App.go('work'); }),
        btn('Σελίδα AI', { icon: 'arrow' }, () => { modal.close(); App.go('ai'); }),
        // (2/12) a run of the AI to the end can be stopped from here
        (d.lanes || []).some((l) => l.id === 'ai' && l.all) ? btn('Σταμάτα το AI', { cls: 'danger' }, (e) => { e.currentTarget.disabled = true; App.POST('/api/ai/stop').then((r) => { App.toast(r.text || 'Σταματά.'); modal.close(); App.pulse.now(); }).catch(App.fail); }) : null));
    modal.open(h('div', null, dlgHead('Τι γίνεται τώρα', 'Ο υπολογιστής, το AI και οι έρευνες — ζωντανά'), body));
  }
  // ---- the buttons that start something: their progress on them ----
  function paint(b) {
    // (a button is registered before it is on the screen: dropped only once it was there and left)
    if (!b.isConnected) { if (b._seen || Date.now() - (b._at || 0) > 60000) buttons.delete(b); return; }
    b._seen = true;
    const x = data && data.busy ? data.busy[b.dataset.busyId] : null;
    if (x) {
      if (!b._orig) b._orig = [...b.childNodes].map((n) => n.cloneNode(true));
      b.disabled = true; b.classList.add('is-busy');
      clear(b); b.appendChild(h('span', { class: 'spin', 'aria-hidden': 'true' })); b.appendChild(document.createTextNode(x.text || 'Τρέχει…'));
      b.title = 'Τρέχει ήδη — η πρόοδος ενημερώνεται μόνη της';
    } else if (b.classList.contains('is-busy')) {
      b.classList.remove('is-busy'); b.disabled = false; b.title = '';
      if (b._orig) { clear(b); b._orig.forEach((n) => b.appendChild(n.cloneNode(true))); }
    }
  }
  const paintAll = () => buttons.forEach(paint);

  async function tick() {
    clearTimeout(timer);
    if (document.hidden || !App.state) { timer = setTimeout(tick, 30000); return; }
    try {
      data = await GET('/api/pulse');
      failures = 0;
      render(); paintAll();
      // (a listener that answers false is done: its screen closed)
      App.pulse.listeners = (App.pulse.listeners || []).filter((f) => { try { return f(data) !== false; } catch (_) { return false; } });
    } catch (_) { failures++; }
    timer = setTimeout(tick, data && data.working ? 8000 : failures ? 60000 : 30000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started) tick(); });

  App.pulse = {
    listeners: [],
    start() { started = true; tick(); },
    /** Ask again now (after a button started something): the bar and the buttons follow at once. */
    now() { if (started) setTimeout(tick, 600); },
    get: () => data,
    /** A button that starts work `id` (sync · market · web · ai-photos · ai-review · ai-matches): shows its progress. */
    busyButton(b, id) { b.dataset.busyId = id; b._at = Date.now(); buttons.add(b); if (data) { paint(b); requestAnimationFrame(() => paint(b)); setTimeout(() => paint(b), 300); } return b; },
    /** Is work `id` running now? → { done, total, text } or null */
    busy: (id) => (data && data.busy ? data.busy[id] || null : null),
    onChange(f) { this.listeners.push(f); },
  };
})();
