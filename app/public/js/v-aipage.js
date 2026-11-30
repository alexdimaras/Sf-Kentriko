/* AI — μία σελίδα (30/11, «να βλέπω τι κάνουν τα AI και τι αποτελέσματα φέρνουν, και κουμπιά για έρευνες με τα AI»):
   τι κάνει τώρα κάθε υπολογιστής, τι βρήκε (κρίσεις σελίδων, αντιστοιχίες τιμών, φωτογραφίες), πού διαφωνεί με το
   πρόγραμμα, πόσο κοστίζει σε χρόνο — και κουμπιά για έρευνες με το AI (όλες περνούν από την ουρά / τις εργασίες·
   τίποτα δεν αλλάζει στα sites: ό,τι βρεθεί έρχεται για έγκριση). */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, siteName, debounce, watchJob } = App;
  const TASK = { judge: 'Κρίση σελίδας («ίδιο;»)', match: 'Έλεγχος αντιστοιχίας τιμών', vision: 'Όραση (φωτογραφίες)', suggest: 'Πρόταση τίτλου', desc: 'Περιγραφή', text: 'Κείμενο', test: 'Δοκιμή' };
  const sec = (ms) => (ms >= 60000 ? `${Math.round(ms / 6000) / 10}′` : `${Math.round(ms / 100) / 10}″`);

  App.views.ai = {
    async render(main) {
      main.appendChild(pageHead('AI: τι κάνει και τι βρίσκει', 'Το τοπικό AI του υπολογιστή (δωρεάν, χωρίς αποστολή σε τρίτους). Κρίνει αμφίβολες σελίδες, ελέγχει αντιστοιχίες τιμών, κοιτάζει φωτογραφίες, προτείνει τίτλους — δεν εγκρίνει ποτέ μόνο του.'));
      const head = h('div', { class: 'stack s' });
      const actions = h('div');
      const live = h('div');
      const results = h('div');
      const hard = h('div');
      main.appendChild(head); main.appendChild(actions); main.appendChild(live); main.appendChild(results); main.appendChild(hard);

      // ---- the state of the AI: on / off, the models, the eyes ----
      (async () => {
        const [s, v] = await Promise.all([GET('/api/ai/status').catch((e) => ({ error: e.message })), GET('/api/learn/vision').catch(() => null)]);
        const on = s && s.ok && !s.error;
        head.appendChild(h('div', { class: 'panel', style: { padding: '10px 12px' } },
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: 'pill ' + (on ? 'ok' : 'warn') }, on ? 'AI ανοιχτό' : 'AI κλειστό / δεν απαντά'),
            s && (s.models || []).length ? h('span', { class: 'pill' }, 'Μοντέλα: ' + s.models.slice(0, 4).join(', ')) : null,
            v ? h('span', { class: 'pill ' + (v.ok ? 'ok' : '') }, v.ok ? '👁 ' + v.text : 'Χωρίς όραση') : null,
            btn('Ρυθμίσεις AI', { cls: 'sm ghost', icon: 'settings' }, () => App.go('settings', { tab: 'ai' }))),
          s && s.error ? h('p', { class: 'faint', style: { margin: '6px 0 0' } }, s.error) : null,
          v && !v.ok && v.text ? h('p', { class: 'faint', style: { margin: '6px 0 0' } }, v.text) : null));
      })();

      // ---- buttons: research with the AI ----
      actions.appendChild(actionsPanel(() => { drawLive(); drawResults(); }));

      // ---- now + what it found (every 20″ while the page is open: small answers) ----
      const drawLive = () => GET('/api/ai/activity').then((a) => { if (!live.isConnected) return; const open = [...live.querySelectorAll('details[data-k]')].filter((d) => d.open).map((d) => d.dataset.k); clear(live).appendChild(App.sysLive.aiBlock(a)); for (const k of open) { const d = live.querySelector(`details[data-k="${k}"]`); if (d) d.open = true; } if (a.matches && a.matches.length) live.appendChild(matchesPanel(a.matches)); }).catch((e) => { clear(live).appendChild(h('div', { class: 'note crit' }, e.message)); });
      await drawLive();
      const timer = setInterval(() => { if (!live.isConnected) { clearInterval(timer); return; } if (!document.hidden) drawLive(); }, 20000);

      // ---- results: where the AI disagrees with the program · what it costs ----
      const drawResults = async () => {
        clear(results);
        const [d, log] = await Promise.all([GET('/api/learn/ai-doubts', { n: 10 }).catch(() => ({ rows: [] })), GET('/api/ai/log').catch(() => ({ totals: {}, items: [] }))]);
        const p = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Το AI διαφωνεί με το πρόγραμμα'));
        if (!d.rows.length) p.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Καμία διαφωνία που περιμένει: όπου έλεγξε, συμφωνεί με το πρόγραμμα (ή δεν έχει ελέγξει ακόμα — «Έλεγχος αντιστοιχιών τιμών»).'));
        for (const r of d.rows) p.appendChild(h('div', { class: 'fx-mini' },
          h('div', { style: { overflowWrap: 'anywhere' } }, h('b', null, r.ours.name || ''), ' ↔ ', h('a', { href: r.theirs.url, target: '_blank', rel: 'noopener noreferrer' }, r.theirs.shop || 'σελίδα'), r.theirs.name ? h('span', { class: 'faint' }, ' («' + r.theirs.name + '»)') : null),
          h('div', { class: 'faint', style: { overflowWrap: 'anywhere' } }, `Το πρόγραμμα: «ίδιο» · το AI: «όχι»${r.ai && r.ai.why ? ' — ' + r.ai.why : ''}${r.ai && r.ai.model ? ' · ' + r.ai.model : ''}`)));
        if (d.rows.length) p.appendChild(h('div', { class: 'row tight', style: { marginTop: '6px' } }, btn('Έλεγξέ τα εσύ (Ακρίβεια)', { cls: 'sm primary', icon: 'check' }, () => App.go('learn', { tab: 'sample', ai: '1' }))));
        results.appendChild(p);
        const t = Object.entries(log.totals || {});
        const c = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Πόση δουλειά έκανε'));
        if (!t.length) c.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Καμία ερώτηση στο AI ακόμα.'));
        else c.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Δουλειά', 'Ερωτήσεις', 'Μέσος χρόνος'].map((x) => h('th', null, x)))),
          h('tbody', null, t.sort((a, b) => b[1].calls - a[1].calls).map(([k, x]) => h('tr', null, h('td', null, TASK[k] || k), h('td', null, fmt.num(x.calls)), h('td', null, x.calls ? sec(x.ms / x.calls) : '—')))))));
        if ((log.items || []).length) c.appendChild(h('details', { class: 'lv-more' }, h('summary', null, `Οι τελευταίες ${log.items.length} ερωτήσεις`),
          h('ul', { class: 'lv-steps' }, log.items.slice(0, 30).map((x) => h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-t' }, h('b', null, TASK[x.task] || x.task), ` · ${x.model || ''} · ${sec(x.ms || 0)}${x.ok === false ? ' · απέτυχε' : ''} · `, h('span', { class: 'faint' }, fmt.ago(x.at))))))));
        results.appendChild(c);
      };
      await drawResults();

      // ---- the hard cases: Claude by hand (no API) ----
      if (App.aiHard) await App.aiHard(hard);
    },
  };

  /** The AI's checks of the price matches (accuracy.aiRound): what it said for which product / shop. */
  function matchesPanel(rows) {
    const V = { yes: ['ίδιο', 'ok'], no: ['όχι ίδιο', 'warn'], unsure: ['αβέβαιο', ''] };
    const p = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Έλεγχοι αντιστοιχιών τιμών από το AI'));
    p.appendChild(h('ul', { class: 'lv-steps' }, rows.slice(0, 12).map((x) => { const v = V[x.verdict] || [x.verdict, '']; return h('li', { class: 'lv-st ai' }, h('span', { class: 'pill sm ' + v[1] }, v[0]), ' ',
      h('span', { class: 'lv-st-t' }, h('b', null, String(x.product || '').slice(0, 60)), ' ↔ ', h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.host || 'σελίδα'),
        x.why ? h('span', { class: 'faint' }, ' · ' + x.why) : null, x.prog ? h('span', { class: 'faint' }, ` · το πρόγραμμα: ${x.prog === 'exact' ? 'ίδιο' : x.prog === 'similar' ? 'παρόμοιο' : x.prog}`) : null, h('span', { class: 'faint' }, ` · ${x.model || ''} · ${fmt.ago(x.at)}`))); })));
    return p;
  }

  /** The buttons: research with the AI — for many products, and for one product chosen here. */
  function actionsPanel(after) {
    const p = h('div', { class: 'panel stack s' }, h('h2', { style: { margin: 0 } }, 'Έρευνες με το AI'));
    const run = (path, done) => (e) => { const b = e.currentTarget; b.disabled = true; POST(path).then((job) => watchJob(job, { done: (j) => { b.disabled = false; toast(done(j && j.result ? j.result : j)); after(); } })).catch((err) => { b.disabled = false; fail(err); }); };
    p.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } },
      btn('Έλεγχος 15 αντιστοιχιών τιμών', { cls: 'sm primary', icon: 'check', title: 'Το AI κρίνει 15 τυχαίες αντιστοιχίες της έρευνας τιμών («είναι το ίδιο προϊόν;»): όπου διαφωνεί, το βλέπεις εδώ' }, run('/api/learn/ai', (r) => `Το AI έλεγξε ${fmt.num(r.judged || 0)} αντιστοιχίες (μένουν ${fmt.num(r.left || 0)}). Δες «Έλεγχοι αντιστοιχιών» και «Διαφωνεί» πιο κάτω.`)),
      btn('Το AI κοιτάζει φωτογραφίες', { cls: 'sm', icon: 'search', title: 'Η «όραση» κοιτάζει 12 προτεινόμενες φωτογραφίες: σωστό / άλλο χρώμα / αξεσουάρ… (μόνο αμφιβολία, ποτέ έγκριση)' }, run('/api/ai/vision-round', (r) => `Κοίταξε ${fmt.num(r.looked || 0)} φωτογραφίες${r.doubt ? ` · αμφιβολία σε ${fmt.num(r.doubt)}` : ''}${r.errors ? ` · ${fmt.num(r.errors)} δεν διαβάστηκαν` : ''}.`)),
      btn('Δοκιμή AI', { cls: 'sm ghost', icon: 'bolt', title: 'Μία πραγματική ερώτηση στο μοντέλο: απαντά; πόσο γρήγορα;' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/ai/test').then((r) => { b.disabled = false; const bad = (r.steps || []).find((x) => !x.ok); toast(r.ok ? `Απαντά (${r.model || 'μοντέλο'}) σε ${sec(r.ms || 0)}: «${String(r.answer || '').slice(0, 40)}».` : 'Δεν απάντησε: ' + (bad ? bad.text : r.state || ''), r.ok ? undefined : { err: true }); }).catch((err) => { b.disabled = false; fail(err); }); })));
    // one product: search, then the AI's research for it
    let site = 'sf';
    const inp = h('input', { type: 'search', placeholder: 'Ένα προϊόν: τίτλος ή κωδικός', style: { width: '100%' } });
    const list = h('div', { class: 'stack s' });
    const out = h('div');
    const pick = (x) => {
      clear(list).appendChild(h('div', { class: 'fx-mini' }, h('b', null, x.name), h('span', { class: 'faint' }, ' · ' + siteName(site)),
        h('div', { class: 'row tight', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
          btn('Έρευνα internet με AI', { cls: 'sm primary', icon: 'search', title: 'Πλήρης έρευνα: αναζητήσεις, σελίδες καταστημάτων· το AI κρίνει τις αμφίβολες σελίδες. Ό,τι βρεθεί έρχεται για έγκριση.' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/codes/find', { site, id: x.id, mode: 'full' }).then((job) => watchJob(job, { done: () => { b.disabled = false; toast('Η έρευνα τελείωσε: οι λύσεις είναι στην καρτέλα του προϊόντος.'); App.openProduct(site, x.id); } })).catch((err) => { b.disabled = false; fail(err); }); }),
          btn('Πρόταση τίτλου & χαρακτηριστικών', { cls: 'sm', icon: 'bolt' }, (e) => { const b = e.currentTarget; b.disabled = true; clear(out).appendChild(h('p', { class: 'muted' }, 'Το AI γράφει…')); POST('/api/ai/suggest', { site, id: x.id }).then((r) => { b.disabled = false; clear(out).appendChild(h('div', { class: 'fx-mini stack s' }, r.title ? h('div', null, h('b', null, 'Τίτλος: '), r.title) : h('div', { class: 'faint' }, 'Κανένας τίτλος που να τηρεί τους κανόνες.'), (r.features || []).length ? h('ul', null, r.features.map((f) => h('li', null, f))) : null, r.category ? h('div', null, h('b', null, 'Κατηγορία: '), r.category) : null, h('div', { class: 'faint' }, `${r.model || ''}${r.ms ? ' · ' + sec(r.ms) : ''} · μόνο πρόταση: ο τίτλος αλλάζει από την καρτέλα, με έγκριση`))); }).catch((err) => { b.disabled = false; clear(out); fail(err); }); }),
          btn('Περιγραφή με AI', { cls: 'sm', icon: 'edit', title: 'Από τα στοιχεία του προϊόντος μόνο· αριθμοί που δεν υπάρχουν αφαιρούνται. Έρχεται για έγκριση.' }, (e) => { const b = e.currentTarget; b.disabled = true; toast('Το AI γράφει… (1–2 λεπτά)'); POST('/api/fixes/ai-desc', { site, id: x.id }).then(() => { b.disabled = false; toast('Έτοιμη: είναι στην καρτέλα του προϊόντος για έγκριση.'); App.openProduct(site, x.id); }).catch((err) => { b.disabled = false; fail(err); }); }),
          btn('Άνοιγμα', { cls: 'sm ghost', icon: 'ext' }, () => App.openProduct(site, x.id)))));
    };
    const search = debounce(async () => {
      const q = inp.value.trim();
      clear(out);
      if (q.length < 2) { clear(list); return; }
      let r; try { r = await GET('/api/products', { site, search: q, per: 6 }); } catch (e) { clear(list).appendChild(h('div', { class: 'faint' }, e.message)); return; }
      const rows = (r.rows || []).slice(0, 6);
      clear(list);
      if (!rows.length) list.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Δεν βρέθηκε.'));
      for (const x of rows) list.appendChild(h('button', { type: 'button', class: 'pick-row', style: { textAlign: 'left', width: '100%', padding: '8px', border: '1px solid var(--line-2)', borderRadius: '8px', background: 'var(--bg-2, transparent)', overflowWrap: 'anywhere' }, onclick: () => pick(x) }, x.name));
    }, 300);
    inp.addEventListener('input', search);
    p.appendChild(h('h3', { style: { margin: '6px 0 0' } }, 'Για ένα προϊόν'));
    p.appendChild(App.seg([['sf', siteName('sf')], ['st', siteName('st')]], site, (v) => { site = v; search(); }));
    p.appendChild(inp); p.appendChild(list); p.appendChild(out);
    p.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Η έρευνα internet τρέχει στον υπολογιστή (γρήγορη λωρίδα). Το AI κρίνει μόνο όσα είναι αμφίβολα, και μόνο όταν το PC είναι ελεύθερο ή «πάντα» (κάρτα υπολογιστή).'));
    return p;
  }
})();
