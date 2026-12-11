/* AI — μία σελίδα (30/11, «να βλέπω τι κάνουν τα AI και τι αποτελέσματα φέρνουν, και κουμπιά για έρευνες με τα AI»):
   τι κάνει τώρα κάθε υπολογιστής, τι βρήκε (κρίσεις σελίδων, αντιστοιχίες τιμών, φωτογραφίες), πού διαφωνεί με το
   πρόγραμμα, πόσο κοστίζει σε χρόνο — και κουμπιά για έρευνες με το AI (όλες περνούν από την ουρά / τις εργασίες·
   τίποτα δεν αλλάζει στα sites: ό,τι βρεθεί έρχεται για έγκριση). */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, siteName, debounce, watchJob } = App;
  const TASK = { research: 'Έρευνα internet (κρίση σελίδων, στο PC)', judge: 'Κρίση σελίδας («ίδιο;»)', match: 'Έλεγχος αντιστοιχίας τιμών', vision: 'Όραση (φωτογραφίες)', suggest: 'Πρόταση τίτλου', desc: 'Περιγραφή', text: 'Κείμενο', test: 'Δοκιμή' };
  const sec = (ms) => (ms >= 60000 ? `${Math.round(ms / 6000) / 10}′` : `${Math.round(ms / 100) / 10}″`);

  App.views.ai = {
    async render(main) {
      main.appendChild(pageHead('AI: τι κάνει και τι βρίσκει', 'Το τοπικό AI του υπολογιστή (δωρεάν, χωρίς αποστολή σε τρίτους). Κρίνει αμφίβολες σελίδες, ελέγχει αντιστοιχίες τιμών, κοιτάζει φωτογραφίες, προτείνει τίτλους — δεν εγκρίνει ποτέ μόνο του.'));
      const head = h('div', { class: 'stack s' });
      const live = h('div');
      const results = h('div');
      const hard = h('div');
      const chat = chatPanel();
      // (1/12 «πιο μαζεμένα — οι λεπτομέρειες με pop-up») in front: the state, the chat, ONE overview of the AI's work
      // (a line each, details in a pop-up) and the buttons; the full panels live in the pop-ups (still refreshed)
      const overview = h('div', { class: 'panel', style: { padding: '10px 14px' } }, h('h2', { style: { margin: 0 } }, 'Τι κάνει το AI'));
      const last = {};
      const nz = (v) => fmt.num(Number(v) || 0);
      const drawOverview = () => {
        clear(overview).appendChild(h('h2', { style: { margin: 0 } }, 'Τι κάνει το AI'));
        const sh = last.shift, cv = last.cov, a = last.act, rs = last.res;
        overview.appendChild(App.summaryRow({ title: 'Βάρδια', pill: sh ? (sh.waiting && sh.waiting.why ? 'περιμένει' : sh.last ? 'δουλεύει' : 'ξεκινά σε λίγο') : '…', pillCls: sh && sh.waiting && sh.waiting.why ? 'warn' : sh && sh.last ? 'ok' : '',
          text: sh ? (sh.waiting && sh.waiting.why ? sh.waiting.why : sh.last ? `Τελευταία: ${(sh.kinds.find((k) => k.id === sh.last.kind) || {}).label || sh.last.kind} · έκανε ${nz(sh.last.did)} · ${fmt.ago(sh.last.at)}` : `κάθε ${sh.every}′ όσο επιτρέπεται`) : '', wide: true, build: () => shift }));
        const areas = cv ? cv.areas.filter((x) => x.total) : [];
        overview.appendChild(App.summaryRow({ title: 'Κάλυψη', pill: cv ? `μένουν ${nz(cv.areas.reduce((x, y) => x + y.left, 0))}` : '…',
          text: areas.length ? areas.map((x) => `${x.label.split(' (')[0]} ${x.pct}%`).join(' · ') : cv ? 'Τίποτα να ελεγχθεί αυτή τη στιγμή.' : '', wide: true, build: () => cov }));
        overview.appendChild(App.summaryRow({ title: 'Τώρα και τι βρήκε', pill: a ? `${nz(a.counts.judged)} κρίσεις / 24ώ` : '…',
          text: a ? ((a.now.judging[0] ? `Κρίνει «${String(a.now.judging[0].title || '').slice(0, 50)}» · ` : a.now.computers.some((x) => x.busy) ? 'Σκέφτεται · ' : 'Κανένα AI δεν δουλεύει τώρα · ') + `ίδιο ${nz(a.counts.same)} · άλλο ${nz(a.counts.other)} · αβέβαιο ${nz(a.counts.unsure)} · φωτογραφίες ${nz(a.counts.vision)}`) : '', wide: true, build: () => live }));
        overview.appendChild(App.summaryRow({ title: 'Διαφωνεί με το πρόγραμμα', pill: rs ? nz(rs.doubts) : '…', pillCls: rs && rs.doubts ? 'warn' : 'ok',
          text: rs ? (rs.doubts ? 'Αντιστοιχίες τιμών που το AI λέει «όχι ίδιο» — δες τις εσύ.' : 'Καμία διαφωνία που περιμένει.') + ` · ερωτήσεις στο AI: ${nz(rs.calls)}` : '', wide: true, build: () => results }));
        overview.appendChild(App.summaryRow({ title: 'Εξωτερικό AI (Claude, ChatGPT, Gemini)', text: 'Δύσκολες περιπτώσεις και ό,τι δεν λύνεται εδώ: αντιγραφή → επικόλληση, σε μία σελίδα.', wide: true, build: () => hard }));
      };
      // (1/12 «όχι ένα κουμπί εδώ ένα εκεί») every research and its button: ONE place, the work centre
      const toWork = h('div', { class: 'panel', style: { padding: '10px 14px' } }, h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
        h('div', null, h('b', null, 'Όλες οι έρευνες και τα κουμπιά τους'), h('div', { class: 'faint', style: { fontSize: '13px' } }, 'Τι μένει, τι τρέχει στον υπολογιστή, κουμπί για κάθε δουλειά — σε μία σελίδα.')),
        btn('Κέντρο εργασιών', { cls: 'primary', icon: 'arrow' }, () => App.go('work'))));
      main.appendChild(head); main.appendChild(toWork); main.appendChild(chat); main.appendChild(overview);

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

      // ---- the AI's shift: what it works on, when, what is left (1/12 «κάθε πότε δουλεύει το AI και τι κάνει;») ----
      const shift = h('div');
      const drawShift = () => GET('/api/ai/shift').then((v) => {
        last.shift = v; drawOverview();
        clear(shift);
        const p = h('div', { class: 'panel stack s' }, h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } }, h('h2', { style: { margin: 0 } }, 'Η βάρδια του AI'),
          v.current ? h('span', { class: 'pill ok' }, `Δουλεύει τώρα: ${v.current.label}${v.current.of ? ` ${v.current.did}/${v.current.of}` : ''}`) : null),
          h('p', { class: 'faint', style: { margin: 0 } }, `Κάθε ${v.every}′, όσο επιτρέπεται (AI ανοιχτό, καμία βαριά εργασία, ο υπολογιστής ελεύθερος ή νύχτα): μία μικρή παρτίδα από την πρώτη δουλειά της σειράς που έχει κάτι. Το AI μόνο προσθέτει αμφιβολία — δεν εγκρίνει ποτέ.`));
        if (v.waiting && v.waiting.why) p.appendChild(h('div', { class: 'note' }, '⏸ ' + v.waiting.why, h('span', { class: 'faint' }, ' · ' + fmt.ago(v.waiting.at))));
        v.kinds.forEach((k, i) => p.appendChild(h('div', { class: 'fx-mini' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }, h('b', null, `${i + 1}. ${k.label}`),
            h('span', { class: 'row tight', style: { gap: '6px', flexWrap: 'wrap' } },
              h('span', { class: 'pill sm ' + (k.error ? 'warn' : k.left === 0 ? 'ok' : '') }, k.error ? 'σφάλμα' : k.left === 0 ? 'όλα ελεγμένα' : k.left != null ? `μένουν ${fmt.num(k.left)}` : 'δεν έχει ξεκινήσει'),
              // (1/12 «αν είναι φωτο AI να φαίνεται στο κουμπί») one button per work: started in the background, its progress on it
              App.pulse.busyButton(btn('Κάνε τα όλα', { cls: 'sm', icon: 'bolt' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/work/run', { id: 'ai-' + k.id }).then((r) => { b.disabled = false; if (r.error || !(r.running || r.queued)) toast(r.text || 'Έγινε.', r.error ? { err: true } : undefined); App.pulse.now(); setTimeout(drawShift, 1500); }).catch((err) => { b.disabled = false; fail(err); }); }), 'ai-' + k.id))),
          h('div', { class: 'faint' }, k.what),
          k.at ? h('div', { class: 'faint', style: { fontSize: '12px' } }, `Τελευταία: ${fmt.ago(k.at)} · έκανε ${fmt.num(k.did || 0)}${k.doubt ? ` · αμφιβολία σε ${fmt.num(k.doubt)}` : ''} · σύνολο ${fmt.num(k.total || 0)}${k.model ? ' · ' + k.model : ''}${k.error ? ' · ' + k.error : ''}`) : null)));
        shift.appendChild(p);
      }).catch(() => {});
      drawShift();

      // ---- how much the AI has covered, area by area · the sites the research learned to leave out (1/12) ----
      const cov = h('div');
      Promise.all([GET('/api/ai/coverage'), GET('/api/research/learned-sites').catch(() => [])]).then(([c, sites]) => {
        last.cov = c; drawOverview();
        const p = h('div', { class: 'panel stack s' }, h('h2', { style: { margin: 0 } }, 'Πόσα έχει καλύψει το AI'));
        for (const a of c.areas) p.appendChild(h('div', { class: 'fx-mini' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' } }, h('b', null, a.label), h('span', { class: 'pill sm ' + (!a.total ? '' : a.pct >= 90 ? 'ok' : a.pct >= 40 ? '' : 'warn') }, a.total ? a.pct + '%' : '—')),
          h('div', { class: 'bar', style: { height: '8px', background: 'var(--line-2)', borderRadius: '4px', overflow: 'hidden', margin: '6px 0' } }, h('i', { style: { display: 'block', height: '100%', width: a.pct + '%', background: a.pct >= 90 ? 'var(--ok, #3a7)' : 'var(--accent, #b77)' } })),
          h('div', { class: 'faint' }, (!a.total ? 'Τίποτα να ελεγχθεί αυτή τη στιγμή.' : `${fmt.num(a.done)} από ${fmt.num(a.total)} ελεγμένα · μένουν ${fmt.num(a.left)}` + (a.left ? ` → ${fmt.plural(a.batches, 'παρτίδα', 'παρτίδες')} της βάρδιας (~${a.hours < 1 ? fmt.pl(Math.max(1, Math.round(a.hours * 60)), 'λεπτά') : fmt.pl(String(a.hours).replace('.', ','), 'ώρες')} όταν το PC είναι ελεύθερο)` : ' · όλα ελεγμένα')) + (a.note ? ' · ' + a.note : ''))));
        const r = c.research;
        if (r) p.appendChild(h('div', { class: 'fx-mini' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' } }, h('b', null, 'Έρευνα internet (το AI κρίνει τις αμφίβολες σελίδες της)'), h('span', { class: 'pill sm' }, r.pct + '%')),
          h('div', { class: 'faint' }, `${fmt.pl(fmt.num(r.total), 'προϊόντα')} ερευνήθηκαν: ${fmt.num(r.complete)} πλήρη · ${fmt.num(r.partial)} μερικά · ${fmt.num(r.notFound)} δεν βρέθηκε το ίδιο · ${fmt.num(r.noResults)} καμία απάντηση μηχανών · ${fmt.num(r.failed)} απέτυχαν · ${fmt.num(r.waiting)} περιμένουν νέα έρευνα (όταν περάσει ο χρόνος τους ή λείπει κάτι).`),
          h('div', { class: 'faint', style: { fontSize: '12px' } }, '% = πλήρη + μισά τα μερικά. «Δεν βρέθηκε» σημαίνει ότι κανένα άλλο κατάστημα δεν έδειξε το ίδιο ακριβώς προϊόν — ξαναψάχνεται αργότερα.')));
        const ls = h('details', { class: 'lv-more' }, h('summary', null, `Μάθηση sites: ${fmt.num(sites.length)} sites εκτός έρευνας για 14 μέρες`),
          h('p', { class: 'faint', style: { margin: '6px 0' } }, 'Από κάθε έρευνα το πρόγραμμα μετρά τι έδωσε κάθε site. Όσα δεν έδωσαν ποτέ σελίδα προϊόντος (φόρουμ, περιοδικά, σελίδες αναζήτησης) ή μπλοκάρουν κάθε ανάγνωση (Cloudflare, 403) δεν ανοίγουν για 14 μέρες — έτσι οι σελίδες της έρευνας πάνε σε καταστήματα που έχουν το προϊόν. Ο κατασκευαστής, οι αντιπρόσωποι και οι γνωστοί ανταγωνιστές ανοίγουν πάντα.'),
          sites.length ? h('ul', { class: 'lv-steps' }, sites.slice(0, 60).map((x) => h('li', { class: 'lv-st' }, h('span', { class: 'lv-st-t' }, h('b', null, x.host), ` — ${x.why === 'blocked' ? `μπλοκάρει (${fmt.pl(x.blocked, 'φορές')})` : x.why === 'dead' ? `η διεύθυνση δεν απαντά / δεν υπάρχει (${fmt.pl(x.dead || 0, 'φορές')})` : `καμία σελίδα προϊόντος (${x.notProduct} σελίδες)`} · ξανά από ${new Date(x.skipUntil).toLocaleDateString('el-GR')}`)))) : h('p', { class: 'faint' }, 'Κανένα ακόμα: μαζεύονται από τις επόμενες έρευνες.'));
        p.appendChild(ls);
        clear(cov).appendChild(p);
      }).catch(() => {});

      // ---- buttons: research with the AI ----

      // ---- now + what it found (every 20″ while the page is open: small answers) ----
      const drawLive = () => GET('/api/ai/activity').then((a) => { if (!main.isConnected) return; last.act = a; drawOverview(); const open = [...live.querySelectorAll('details[data-k]')].filter((d) => d.open).map((d) => d.dataset.k); clear(live).appendChild(App.sysLive.aiBlock(a)); for (const k of open) { const d = live.querySelector(`details[data-k="${k}"]`); if (d) d.open = true; } if (a.matches && a.matches.length) live.appendChild(matchesPanel(a.matches)); }).catch((e) => { clear(live).appendChild(h('div', { class: 'note crit' }, e.message)); });
      await drawLive();
      // the shift's lines follow the AI as it works (the bar says it moved)
      let wasAi = '';
      App.pulse.onChange((d) => { if (!main.isConnected) return false; const ai = (d.lanes || []).find((l) => l.id === 'ai') || {}; const k = ai.state + (ai.done || 0); if (k !== wasAi) { wasAi = k; App.keepPlace(drawShift); } return true; });
      const timer = setInterval(() => { if (!main.isConnected) { clearInterval(timer); return; } if (!document.hidden) App.keepPlace(() => Promise.all([drawLive(), drawShift()])); }, 20000);

      // ---- results: where the AI disagrees with the program · what it costs ----
      const drawResults = async () => {
        clear(results);
        const [d, log] = await Promise.all([GET('/api/learn/ai-doubts', { n: 10 }).catch(() => ({ rows: [] })), GET('/api/ai/log').catch(() => ({ totals: {}, items: [] }))]);
        last.res = { doubts: d.rows.length, calls: Object.values(log.totals || {}).reduce((x, y) => x + (y.calls || 0), 0) }; drawOverview();
        const p = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Το AI διαφωνεί με το πρόγραμμα'));
        if (!d.rows.length) p.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Καμία διαφωνία που περιμένει: όπου έλεγξε, συμφωνεί με το πρόγραμμα (ή δεν έχει ελέγξει ακόμα — «Έλεγχος αντιστοιχιών τιμών»).'));
        for (const r of d.rows) p.appendChild(h('div', { class: 'fx-mini' },
          h('div', { style: { overflowWrap: 'anywhere' } }, h('b', null, r.ours.name || ''), ' ↔ ', h('a', { href: r.theirs.url, target: '_blank', rel: 'noopener noreferrer' }, r.theirs.shop || 'σελίδα'), r.theirs.name ? h('span', { class: 'faint' }, ' («' + r.theirs.name + '»)') : null),
          h('div', { class: 'faint', style: { overflowWrap: 'anywhere' } }, `Πρόγραμμα: ΙΔΙΟ${r.prog && (r.prog.why || (r.prog.ev || [])[0]) ? ' (' + (r.prog.why || r.prog.ev[0]) + ')' : ''} · AI: ΟΧΙ${r.ai && r.ai.why ? ' (' + r.ai.why + ')' : ''} — κρίνε εσύ στην Ακρίβεια`)));
        if (d.rows.length) p.appendChild(h('div', { class: 'row tight', style: { marginTop: '6px' } }, btn('Έλεγξέ τα εσύ (Ακρίβεια)', { cls: 'sm primary', icon: 'check' }, () => App.go('learn', { tab: 'sample', ai: '1' }))));
        results.appendChild(p);
        const t = Object.entries(log.totals || {});
        const c = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Πόση δουλειά έκανε'));
        if (!t.length) c.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Καμία ερώτηση στο AI ακόμα.'));
        else c.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Δουλειά', 'Ερωτήσεις', 'Μέσος χρόνος'].map((x) => h('th', null, x)))),
          h('tbody', null, t.sort((a, b) => b[1].calls - a[1].calls).map(([k, x]) => h('tr', null, h('td', null, TASK[k] || k), h('td', null, fmt.num(x.calls)), h('td', null, x.calls ? sec(x.ms / x.calls) : '—')))))));
        // (2/12 «δεν γράφονται επιδόσεις για AI») per model: questions, average time, failures — from what was written down
        GET('/api/ai/roles').then((r) => { const u = (r && r.usage) || []; if (!u.length || !c.isConnected) return; c.appendChild(h('div', { class: 'tbl-wrap', style: { marginTop: '8px' } }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Μοντέλο', 'Ρόλος', 'Ερωτήσεις', 'Μέσος χρόνος', 'Απέτυχαν'].map((x) => h('th', null, x)))),
          h('tbody', null, u.slice(0, 8).map((x) => h('tr', null, h('td', null, x.model || '—'), h('td', null, { fast: 'γρήγορο', strong: 'δυνατό', vision: 'όραση' }[x.role] || x.role), h('td', null, fmt.num(x.calls)), h('td', null, x.calls ? sec(x.ms / x.calls) : '—'), h('td', null, x.failed ? fmt.num(x.failed) : '0'))))))); }).catch(() => {});
        if ((log.items || []).length) c.appendChild(h('details', { class: 'lv-more' }, h('summary', null, `Οι τελευταίες ${log.items.length} ερωτήσεις`),
          h('ul', { class: 'lv-steps' }, log.items.slice(0, 30).map((x) => h('li', { class: 'lv-st ai' }, h('span', { class: 'lv-st-t' }, h('b', null, TASK[x.task] || x.task), ` · ${x.model || ''} · ${sec(x.ms || 0)}${x.ok === false ? ' · απέτυχε' : ''} · `, h('span', { class: 'faint' }, fmt.ago(x.at))))))));
        results.appendChild(c);
        // (2/12 «διασφάλισε την αποθήκευση και αξιοποίηση των δεδομένων από τα AI με ρόλους») what is kept, by whom
        const mem = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τι κρατά το AI (μνήμη)'));
        results.appendChild(mem);
        GET('/api/ai/memory').then((m) => {
          if (!mem.isConnected) return;
          mem.appendChild(h('p', { class: 'faint', style: { margin: '0 0 6px' } }, m.text));
          if (!m.db.enabled) mem.appendChild(h('div', { class: 'note warn' }, 'Η βάση δεδομένων δεν είναι ρυθμισμένη εδώ: οι απαντήσεις μένουν στον φάκελο του προγράμματος (και στα αντίγραφα).'));
          mem.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Περιοχή', 'Απαντήσεις', 'Σε χρήση', 'Ποιος απάντησε (ρόλος · μοντέλο)', 'Μέγεθος', 'Τελευταία'].map((x) => h('th', null, x)))),
            h('tbody', null, m.areas.map((a) => h('tr', null, h('td', null, a.label), h('td', null, fmt.num(a.n)), h('td', null, fmt.num(a.used), a.errors ? h('span', { class: 'faint' }, ` · ${fmt.num(a.errors)} ασαφείς`) : null),
              h('td', { class: 'faint', style: { fontSize: '12.5px' } }, a.by.slice(0, 3).map((x) => `${x.roleLabel} · ${x.model} (${fmt.num(x.n)})`).join(', ') || '—'), h('td', null, a.kb + ' KB'), h('td', null, a.last ? fmt.ago(a.last) : '—')))))));
          mem.appendChild(h('p', { class: 'faint', style: { margin: '6px 0 0', fontSize: '12.5px' } }, 'Κάθε απάντηση κρατά τον ρόλο, το μοντέλο και το κείμενό της: αν αλλάξει ο τρόπος ανάγνωσης, ξαναδιαβάζεται χωρίς νέα ερώτηση. Η ίδια ερώτηση δεν γίνεται δύο φορές. Το AI ποτέ δεν εγκρίνει μόνο του.'));
        }).catch((e) => mem.appendChild(h('p', { class: 'faint' }, e.message)));
      };
      await drawResults();

      // ---- the hard cases: Claude by hand (no API) ----
      if (App.aiToExt) hard.appendChild(App.aiToExt());
    },
  };

  /** «Μίλα στο AI»: a sentence → what would happen → «Επιβεβαίωση» (nothing changes before it). */
  function chatPanel() {
    const p = h('div', { class: 'panel stack s' }, h('h2', { style: { margin: 0 } }, 'Μίλα στο AI'),
      h('p', { class: 'faint', style: { margin: 0 } }, 'Γράψε μια οδηγία με δικά σου λόγια. Το πρόγραμμα δείχνει τι θα γίνει και πόσα προϊόντα αγγίζει· τίποτα δεν αλλάζει πριν πατήσεις «Επιβεβαίωση», και οι τίτλοι έρχονται πάντα για έγκριση στις Διορθώσεις.'));
    const log = h('div', { class: 'chat-log', style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '420px', overflowY: 'auto' } });
    const inp = h('textarea', { rows: 2, placeholder: 'π.χ. «Δεν θα χρησιμοποιούμε τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα»', style: { width: '100%', resize: 'vertical' } });
    const ex = h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } });
    const bubble = (x) => {
      const me = h('div', { style: { alignSelf: 'flex-end', maxWidth: '90%', background: 'var(--accent-soft, rgba(0,0,0,.06))', borderRadius: '12px', padding: '8px 10px', overflowWrap: 'anywhere' } }, x.text);
      const reply = h('div', { style: { alignSelf: 'flex-start', maxWidth: '95%', border: '1px solid var(--line-2)', borderRadius: '12px', padding: '8px 10px', overflowWrap: 'anywhere' } },
        h('div', null, String(x.reply || '').split('**').map((t, i) => (i % 2 ? h('b', null, t) : t))),
        x.how ? h('div', { class: 'faint', style: { fontSize: '12px', marginTop: '4px' } }, 'Κατάλαβε με: ' + x.how) : null);
      if (x.proposal && x.state === 'waiting') reply.appendChild(h('div', { class: 'row tight', style: { marginTop: '6px', flexWrap: 'wrap' } },
        btn('Επιβεβαίωση', { cls: 'sm primary', icon: 'check' }, () => POST('/api/assistant/confirm', { id: x.id }).then((r) => { toast(r.done || 'Έγινε.'); draw(); }).catch(fail)),
        btn('Άκυρο', { cls: 'sm ghost' }, () => POST('/api/assistant/cancel', { id: x.id }).then(draw).catch(fail))));
      else if (x.proposal) reply.appendChild(h('div', { class: 'faint', style: { marginTop: '4px' } }, x.state === 'done' ? '✓ ' + (x.done || 'Έγινε') : 'Ακυρώθηκε'));
      if ((x.products || []).length) reply.appendChild(h('div', { class: 'stack s', style: { marginTop: '6px' } }, x.products.map((pr) => h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } }, h('span', { style: { flex: '1 1 200px' } }, pr.name, h('span', { class: 'faint' }, ' · ' + siteName(pr.site))),
        btn('Έρευνα', { cls: 'sm primary', icon: 'search' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/codes/find', { site: pr.site, id: pr.id, mode: 'full' }).then((job) => watchJob(job, { done: () => { b.disabled = false; toast('Η έρευνα τελείωσε: οι λύσεις είναι στην καρτέλα του προϊόντος.'); App.openProduct(pr.site, pr.id); } })).catch((err) => { b.disabled = false; fail(err); }); }),
        btn('Άνοιγμα', { cls: 'sm ghost' }, () => App.openProduct(pr.site, pr.id))))));
      if (x.link) reply.appendChild(h('div', { style: { marginTop: '6px' } }, btn(x.link.label, { cls: 'sm ghost', icon: 'arrow' }, () => App.go(x.link.view))));
      return [me, reply];
    };
    const draw = async () => {
      let r; try { r = await GET('/api/assistant', { n: 20 }); } catch (e) { clear(log).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      clear(log);
      if (!r.items.length) log.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Καμία συζήτηση ακόμα.'));
      for (const x of r.items) for (const el of bubble(x)) log.appendChild(el);
      log.scrollTop = log.scrollHeight;
      if (!ex.childNodes.length) for (const t of r.examples || []) ex.appendChild(h('button', { type: 'button', class: 'chip', onclick: () => { inp.value = t; inp.focus(); } }, t));
    };
    const send = async () => {
      const text = inp.value.trim();
      if (!text) return;
      sendBtn.disabled = true;
      try { await POST('/api/assistant/say', { text }); inp.value = ''; } catch (e) { fail(e); }
      sendBtn.disabled = false;
      draw();
    };
    const sendBtn = btn('Αποστολή', { cls: 'primary', icon: 'arrow' }, send);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    p.appendChild(log); p.appendChild(inp); p.appendChild(h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, sendBtn)); p.appendChild(ex);
    draw();
    return p;
  }

  /** The AI's checks of the price matches (accuracy.aiRound): what it said for which product / shop. */
  function matchesPanel(rows) {
    const V = { yes: ['ίδιο', 'ok'], no: ['όχι ίδιο', 'warn'], unsure: ['αβέβαιο', ''] };
    const p = h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Έλεγχοι αντιστοιχιών τιμών από το AI'));
    p.appendChild(h('ul', { class: 'lv-steps' }, rows.slice(0, 12).map((x) => { const v = V[x.verdict] || [x.verdict, '']; return h('li', { class: 'lv-st ai' }, h('span', { class: 'pill sm ' + v[1] }, v[0]), ' ',
      h('span', { class: 'lv-st-t' }, h('b', null, String(x.product || '').slice(0, 60)), ' ↔ ', h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.host || 'σελίδα'),
        x.why ? h('span', { class: 'faint' }, ' · ' + x.why) : null, x.prog ? h('span', { class: 'faint' }, ` · το πρόγραμμα: ${x.prog === 'exact' ? 'ίδιο' : x.prog === 'similar' ? 'παρόμοιο' : x.prog}`) : null, h('span', { class: 'faint' }, ` · ${x.model || ''} · ${fmt.ago(x.at)}`))); })));
    return p;
  }

})();
