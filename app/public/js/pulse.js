/* Ο «παλμός» (1/12: «να βλέπω οπτικά την πρόοδο του AI συγκεντρωτικά πάντα, και έρευνες και AI … να φαίνεται στο κουμπί
   … να κατανοώ πότε δουλεύει σε κάποια εργασία το PC και πότε όχι — απλά»).
   Μία γραμμή πάνω σε ΚΑΘΕ οθόνη: ο υπολογιστής (δουλεύει / ανοιχτός χωρίς δουλειά / σταματημένος / κλειστός) και τρεις
   λωρίδες — AI · Έρευνα internet · Έρευνα τιμών — με τις ίδιες λέξεις παντού (Δουλεύει τώρα / Περιμένει / Τίποτα να κάνει /
   Κλειστό) και μπάρα x/y. Πάτημα → όλες οι λεπτομέρειες σε pop-up. Τα κουμπιά που ξεκινούν κάτι (App.pulse.busyButton)
   δείχνουν μόνα τους «Τρέχει 4/12» όσο τρέχει, και ξανά το κανονικό τους όταν τελειώσει.
   Κίνηση: ~1–2 KB κάθε 8″ μόνο όσο κάτι δουλεύει, αλλιώς κάθε 30″· τίποτα όταν η καρτέλα είναι κρυφή.
   (9/12 «το PC σέρνεται… να πατάω pause, κουμπί μεγάλο») «Παύση» / «Συνέχεια» στη γραμμή, σε ΚΑΘΕ οθόνη (App.pause) —
   ένα πάτημα, χωρίς ερώτηση· σε παύση όλη η γραμμή το λέει. Και «Το πρόγραμμα έκλεισε» (App.closing) μετά τον Τερματισμό. */
'use strict';
(function () {
  const { h, clear, GET, modal, dlgHead, fmt, btn } = App;
  const CLS = { working: 'working', waiting: 'waiting', idle: 'idle', off: 'off', none: 'off', stopped: 'waiting', paused: 'paused' };
  const SHORT = { web: 'Internet', market: 'Τιμές' }; // (the bar: one line on a phone; the full names in the pop-up)
  const PCW = { working: 'Δουλεύει', idle: 'Ανοιχτός · χωρίς δουλειά', stopped: 'Σταματημένος', off: 'Κλειστός', none: 'Κανένας υπολογιστής', paused: 'Σε παύση' };
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8c0 .9 1 1.4 1.7.9l9.4-6.4c.6-.4.6-1.4 0-1.8L9.7 4.7C9 4.2 8 4.7 8 5.6z"/></svg>';
  const icon = (svg, cls) => { const i = h('span', { class: cls || 'pz-ico' }); i.innerHTML = svg; return i; };
  const isPaused = () => !!(data && data.paused && data.paused.on);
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
  // (9/12) the switch of the whole program: «Παύση» / «Συνέχεια» — one press, no question (it never loses anything)
  let switching = false;
  async function setPause(on, b) {
    if (switching) return null;
    switching = true;
    if (b) b.disabled = true;
    try {
      const r = await App.POST('/api/pause', { on: !!on });
      if (data) data.paused = { on: !!r.on, at: r.at, by: r.by };
      App.toast(r.text || (r.on ? 'Σε παύση.' : 'Συνέχεια.'));
      render(); notify();
      setTimeout(tick, 400); // (the lanes say «Σε παύση» / work again at once)
      return r;
    } catch (e) { App.fail(e); return null; } finally { switching = false; if (b) b.disabled = false; }
  }
  function pauseButton(big) {
    const on = isPaused();
    const b = h('button', { type: 'button', class: (big ? 'pz-big ' : 'pl-pause ') + (on ? 'is-paused' : 'is-running'), title: on ? 'Συνέχεια: η δουλειά ξαναρχίζει από εκεί που έμεινε' : 'Παύση: σταματά αμέσως ό,τι κάνει το πρόγραμμα μόνο του (έρευνες, AI) — ο υπολογιστής ελευθερώνεται', 'aria-pressed': on ? 'true' : 'false' },
      icon(on ? ICON_PLAY : ICON_PAUSE, big ? 'pz-ring' : 'pz-ico'),
      h('span', { class: big ? 'pz-word' : 'pz-w' }, on ? 'Συνέχεια' : 'Παύση'));
    b.onclick = () => setPause(!on, b);
    return b;
  }
  function notify() { App.pulse.listeners = (App.pulse.listeners || []).filter((f) => { try { return f(data) !== false; } catch (_) { return false; } }); }

  const render = () => { App.whenFree('pulse', render0); }; // (never under the finger: the press would be lost)
  function render0() {
    const el = host();
    if (!el || !data) return;
    clear(el);
    el.classList.toggle('is-paused', isPaused());
    const pc = data.pc || {};
    const strip = h('button', { type: 'button', class: 'pulse-in', title: 'Τι γίνεται τώρα — πάτα για λεπτομέρειες', onclick: details },
      h('span', { class: 'pl pc s-' + (CLS[pc.state] || 'idle') }, h('span', { class: 'pl-dot' }), h('b', null, 'PC'), h('span', { class: 'pl-t' }, PCW[pc.state] || '')),
      ...(data.lanes || []).filter((l) => ['ai', 'web', 'market'].includes(l.id) || l.state === 'working').map((l) =>
        h('span', { class: 'pl s-' + (CLS[l.state] || 'idle') },
          h('span', { class: 'pl-dot' }), h('b', null, SHORT[l.id] || l.title),
          // (9/12) the internet research: «μένουν ~3.800 · ~6 ώρες», never «2.985/2.999»
          h('span', { class: 'pl-t' }, l.state === 'working' && l.short ? l.short : l.state === 'working' && l.total ? `${fmt.num(l.done)}/${fmt.num(l.total)}` : l.word),
          l.state === 'working' ? bar(l.done, l.total) : null)));
    el.appendChild(strip);
    el.appendChild(pauseButton(false));
  }
  function details() {
    const d = data;
    if (!d) return;
    const pc = d.pc || {};
    const body = h('div', { class: 'stack s' },
      h('div', { class: 'row', style: { gap: '12px', alignItems: 'center', padding: '4px 0 8px' } }, (() => { const b = pauseButton(true); const f = b.onclick; b.onclick = async () => { const r = await f(); if (r) modal.close(); }; return b; })(),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, isPaused() ? 'Σε παύση' : 'Όλα δουλεύουν'), h('div', { class: 'faint', style: { fontSize: '13px' } }, isPaused() ? 'Πάτα για «Συνέχεια»: ξαναρχίζει από εκεί που έμεινε.' : 'Πάτα «Παύση» αν ο υπολογιστής σέρνεται: σταματούν όλα σε λίγα δευτερόλεπτα, τίποτα δεν χάνεται.'))),
      // (9/12 «να βλέπω τι κάνει όντως τώρα σε όλα και τι ρεαλιστικά απομένει») the same cards as the Κέντρο εργασιών
      App.nowBoard ? (() => { const x = h('div'); App.nowBoard(x, { compact: true }); return x; })() : null,
      App.nowBoard ? null : h('div', { class: 'pulse-row s-' + (CLS[pc.state] || 'idle') }, h('span', { class: 'pl-dot' }), h('div', null, h('b', null, 'Υπολογιστής: ' + (PCW[pc.state] || '')), h('div', { class: 'faint' }, pc.text || ''))),
      ...(App.nowBoard ? [] : d.lanes || []).map((l) => h('div', { class: 'pulse-row s-' + (CLS[l.state] || 'idle') },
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
        btn('Κέντρο AI (όλα τα κουμπιά)', { cls: 'primary', icon: 'arrow' }, () => { modal.close(); App.go('work'); }),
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
      notify();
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
  // (9/12) «Παύση» for every screen: the state, the switch, a big button (Κέντρο εργασιών)
  App.pause = {
    on: isPaused,
    set: (on) => setPause(on),
    /** a big round button that follows the state by itself */
    button: () => pauseButton(true),
  };
  // (9/12 «όταν πατάω τερματισμό να κλείνει κατευθείαν») after «Τερματισμός» / «Ενημέρωση»: the screen says it at once,
  //  and «Το πρόγραμμα έκλεισε» as soon as it stops answering (a few seconds)
  App.closing = function (title) {
    clearTimeout(timer); started = false;
    const msg = h('p', { class: 'cl-sub' }, 'Σταματούν οι έρευνες και το AI, όλα μένουν σωσμένα στον υπολογιστή…');
    const box = h('div', { class: 'closing-screen', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'cl-card' }, h('span', { class: 'cl-spin', 'aria-hidden': 'true' }), h('h2', null, title || 'Το πρόγραμμα κλείνει'), msg));
    document.body.appendChild(box);
    const t0 = Date.now();
    const poll = async () => {
      let up = true;
      try { const r = await fetch('/ping', { cache: 'no-store', signal: AbortSignal.timeout(1500) }); up = r.ok; } catch (_) { up = false; }
      if (!up) {
        box.classList.add('done');
        clear(box.firstChild);
        box.firstChild.appendChild(h('span', { class: 'cl-ok', 'aria-hidden': 'true' }, '✓'));
        box.firstChild.appendChild(h('h2', null, 'Το SF Kentro έκλεισε'));
        box.firstChild.appendChild(h('p', { class: 'cl-sub' }, `Σε ${Math.max(1, Math.round((Date.now() - t0) / 1000))}″. Μπορείς να κλείσεις αυτό το παράθυρο. Για να ξανανοίξει: το εικονίδιο «SF Kentro» στην επιφάνεια εργασίας.`));
        return;
      }
      if (Date.now() - t0 > 20000) msg.textContent = 'Κλείνει ακόμα… (αν δεν κλείσει, κλείσε το παράθυρο του προγράμματος)';
      setTimeout(poll, 700);
    };
    setTimeout(poll, 700);
  };
})();
