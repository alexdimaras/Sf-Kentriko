/* AI — the roles of the local models (fast / strong / vision), what to install, what each costs, the AI's eyes on the
   photos, and the hard cases for Claude by hand (30/11). Drawn inside Ρυθμίσεις → AI. Nothing here changes the sites. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, select } = App;
  const ROLE_ORDER = ['fast', 'strong', 'vision'];
  const VL = { exact: 'ίδιο', family: 'άλλη παραλλαγή', similar: 'μοιάζει', different: 'άλλο προϊόν' };

  async function rolesPanel(box) {
    const p = h('div', { class: 'panel' }, h('h2', null, 'Ρόλοι μοντέλων'), h('p', { class: 'faint' }, 'Φορτώνω…'));
    box.appendChild(p);
    let v;
    try { v = await GET('/api/ai/roles', { fresh: '1' }); } catch (e) { clear(p).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
    clear(p);
    p.appendChild(h('h2', null, 'Ρόλοι μοντέλων'));
    p.appendChild(h('p', { class: 'muted' }, 'Κάθε ερώτηση πάει στο μοντέλο που της ταιριάζει: το «Γρήγορο» για τις πολλές εύκολες, το «Δυνατό» μόνο όταν η απάντηση αλλάζει κάτι, η «Όραση» για τις φωτογραφίες. Το AI ποτέ δεν εγκρίνει και ποτέ δεν είναι απόδειξη μόνο του.'));
    if (v.error) p.appendChild(h('div', { class: 'note warn' }, 'Τα μοντέλα δεν διαβάστηκαν: ' + v.error));
    const models = v.models || [];
    const want = Object.assign({ fast: '', strong: '', vision: '' }, v.chosen || {});
    const sel = {};
    const grid = h('div', { class: 'ai-roles' });
    for (const r of ROLE_ORDER) {
      const cur = v[r] || {};
      const opts = [['', 'Αυτόματα']].concat(models.filter((m) => (r === 'vision' ? m.vision : true)).map((m) => [m.name, m.name + (m.gb ? ` · ${String(m.gb).replace('.', ',')} GB` : '') + (m.vision ? ' · βλέπει' : '')]));
      if (want[r] && !opts.some((o) => o[0] === want[r])) opts.push([want[r], want[r] + ' (δεν είναι εγκατεστημένο)']);
      sel[r] = select(opts, want[r]);
      grid.appendChild(h('div', { class: 'ai-role ' + (cur.model ? '' : 'missing') },
        h('div', { class: 'ai-role-h' }, h('b', null, (v.roles[r] || {}).label || r), cur.model ? h('span', { class: 'pill ok' }, cur.model) : h('span', { class: 'pill warn' }, r === 'vision' ? 'κανένα μοντέλο δεν βλέπει' : 'κανένα')),
        h('div', { class: 'faint' }, (v.roles[r] || {}).text || ''),
        cur.model ? h('div', { class: 'faint', style: { fontSize: '12px' } }, cur.how || '') : null,
        h('label', { class: 'faint', style: { fontSize: '12.5px', display: 'block', marginTop: '6px' } }, 'Μοντέλο: ', sel[r])));
    }
    p.appendChild(grid);
    for (const n of v.notes || []) p.appendChild(h('div', { class: 'note warn', style: { fontSize: '13px' } }, n));
    // what this computer could add (sized for its card / memory)
    if ((v.recommend || []).length) {
      const hw = v.hw || {};
      p.appendChild(h('div', { class: 'note' }, h('b', null, 'Πρόταση για ' + (hw.computer || 'τον υπολογιστή') + (hw.gpu ? ` (${hw.gpu}${hw.vramMB ? ', ' + Math.round(hw.vramMB / 1024) + ' GB κάρτα' : ''})` : '') + ': '),
        'στο PC, στη γραμμή εντολών:',
        h('ul', { class: 'todo-list', style: { margin: '6px 0 0' } }, v.recommend.map((x) => h('li', null, h('code', null, x.cmd), ` — «${x.label}» (${String(x.gb).replace('.', ',')} GB): ${x.why} `, btn('Αντιγραφή', { cls: 'sm ghost' }, () => App.copyText(x.cmd))))),
        h('div', { class: 'faint', style: { marginTop: '6px' } }, 'Μετά από 1–2 λεπτά το πρόγραμμα τα βρίσκει μόνο του. Στην κάρτα 6 GB φορτώνεται ένα μοντέλο τη φορά: το πρόγραμμα ομαδοποιεί τις ερωτήσεις ανά μοντέλο ώστε να αλλάζει όσο πιο σπάνια γίνεται.')));
    }
    const visionOn = h('input', { type: 'checkbox', checked: v.visionOn !== false });
    p.appendChild(h('label', { class: 'check', style: { marginTop: '10px' } }, visionOn, 'Το AI κοιτάζει τις φωτογραφίες που περιμένουν στις Διορθώσεις (μόνο όταν επιτρέπεται: νύχτα / αδρανές / «πάντα στο φουλ»· μόνο προσθέτει αμφιβολία)'));
    p.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
      btn('Αποθήκευση ρόλων', { cls: 'primary sm' }, () => POST('/api/settings', { localAI: { models: { fast: sel.fast.value, strong: sel.strong.value, vision: sel.vision.value }, vision: visionOn.checked } }).then(() => { toast('Αποθηκεύτηκε. Ισχύει από την επόμενη ερώτηση (στον υπολογιστή σε ~15″).'); clear(box); App.aiPanels(box); }).catch(fail)),
      !(v.vision && v.vision.model) ? null : btn('Κοίτα τώρα 12 φωτογραφίες', { cls: 'sm', icon: 'search', title: 'Το μοντέλο της «Όρασης» κοιτάζει 12 φωτογραφίες που περιμένουν (λίγα λεπτά)' }, () => POST('/api/ai/vision-round', {}).then((job) => { toast('Το AI κοιτάζει φωτογραφίες…'); App.watchJob(job, { done: (r) => toast(r ? `Κοίταξε ${r.looked}: ${r.doubt} θέλουν ματιά${r.skipped ? ` · ${r.skipped} δεν διαβάζονται (π.χ. WebP)` : ''}.` : 'Έγινε.', { ms: 9000 }) }); }).catch(fail))));
    // what each role cost (the AI's log) and the computer's queue
    if ((v.usage || []).length) {
      p.appendChild(h('h3', { style: { fontSize: '15px', margin: '14px 0 6px' } }, 'Χρήση (τελευταίες 300 ερωτήσεις)'));
      p.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ρόλος', 'Μοντέλο', 'Ερωτήσεις', 'Μέσος χρόνος', 'Αποτυχίες'].map((x) => h('th', null, x)))),
        h('tbody', null, v.usage.map((u) => h('tr', null, h('td', null, (v.roles[u.role] || {}).label || u.role), h('td', null, u.model || '—'), h('td', null, fmt.num(u.calls)), h('td', null, (u.avgMs / 1000).toFixed(1).replace('.', ',') + '″'), h('td', { class: u.failed ? 'crit' : '' }, fmt.num(u.failed))))))));
    }
    for (const c of v.computers || []) p.appendChild(h('div', { class: 'faint', style: { marginTop: '6px', fontSize: '12.5px' } }, `Υπολογιστής: φορτωμένο ${c.model || '—'} · ${fmt.num(c.given)} ερωτήσεις έρευνας · ${fmt.pl(fmt.num(c.swaps), 'αλλαγές')} μοντέλου` + (c.waiting ? ` · ${c.waiting} περιμένουν` : '') + (c.aiAllowed ? '' : ' · τώρα σε αναμονή (δουλεύεις στο PC)')));
  }

  /** (23/12) «Σύγκρινε τα μοντέλα»: which installed model judges better HERE — the same questions, known answers. */
  async function comparePanel(box) {
    const p = h('div', { class: 'panel' });
    box.appendChild(p);
    const draw = async () => {
      let v;
      try { v = await GET('/api/ai/compare'); } catch (e) { clear(p).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      clear(p);
      p.appendChild(h('h2', null, 'Σύγκρινε τα μοντέλα'));
      p.appendChild(h('p', { class: 'muted' }, `Βγήκε καινούργιο μοντέλο; Κάθε εγκατεστημένο απαντά στις ίδιες ${v.questions} ερωτήσεις «ίδιο προϊόν ή όχι;» που ξέρουμε τη σωστή απάντηση. Οι ερωτήσεις είναι ίδιες με της έρευνας (άλλο χρώμα, άλλη έκδοση, αξεσουάρ, σετ) και απαντιούνται στον δικό σου υπολογιστή. Τίποτα δεν αλλάζει μόνο του.`));
      if ((v.models || []).length) {
        const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + '″';
        p.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Μοντέλο', 'Σωστές', 'Είπε «ίδιο» ενώ δεν ήταν', 'Χωρίς απάντηση', 'Χρόνος ανά ερώτηση'].map((x) => h('th', null, x)))),
          h('tbody', null, v.models.map((m) => h('tr', null, h('td', null, h('b', null, m.model), (m.sameAs || []).length ? h('span', { class: 'faint' }, ` (ίδιο με ${m.sameAs.join(', ')})`) : null, m.model === v.current || (m.sameAs || []).includes(v.current) ? h('span', { class: 'faint' }, ' · το «Δυνατό» τώρα') : null), h('td', null, `${m.right} από ${m.asked}`), h('td', { class: m.wrongSame ? 'crit' : '' }, fmt.num(m.wrongSame)), h('td', { title: m.error || '' }, fmt.num(m.failed)), h('td', null, m.avgMs ? sec(m.avgMs) : '—')))))));
        if (v.advice && v.advice.text) p.appendChild(h('div', { class: 'note', style: { margin: '10px 0' } }, v.advice.text));
        const wrong = v.models.filter((m) => (m.wrong || []).length);
        if (wrong.length) p.appendChild(h('details', null, h('summary', null, 'Πού έκανε λάθος το καθένα'), wrong.map((m) => h('div', { style: { marginTop: '8px' } }, h('b', null, m.model), h('ul', { class: 'todo-list', style: { margin: '6px 0 0' } }, m.wrong.map((w) => h('li', null, `${w.what}: «${w.our}» και «${w.page}» — σωστό «${VL[w.right] || w.right}», είπε ${w.said ? '«' + (VL[w.said] || w.said) + '»' : (m.error || 'τίποτα')}`)))))));
        p.appendChild(h('div', { class: 'faint', style: { marginTop: '6px', fontSize: '12.5px' } }, 'Μέτρηση: ' + fmt.dateTime(v.at)));
      }
      for (const t of v.tryThese || []) p.appendChild(h('div', { class: 'faint', style: { marginTop: '8px' } }, 'Για δοκιμή: ', h('code', null, t.cmd), ` (${String(t.gb).replace('.', ',')} GB) — ${t.why} `, btn('Αντιγραφή', { cls: 'sm ghost' }, () => App.copyText(t.cmd))));
      p.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, btn((v.models || []).length ? 'Σύγκρινε ξανά' : 'Σύγκρινε τώρα', { cls: 'sm', icon: 'search', title: 'Λίγα λεπτά ανά μοντέλο. Μπορείς να συνεχίσεις τη δουλειά σου.' }, () => POST('/api/ai/compare', {}).then((job) => { toast('Τα μοντέλα απαντούν… λίγα λεπτά το καθένα.'); App.watchJob(job, { done: () => { if (p.isConnected) draw(); } }); }).catch(fail))));
    };
    await draw();
  }

  async function hardPanel(box, o) {
    // (9/12) compact: only what was answered and who agrees — the copy / paste is the row «Δύσκολες αντιστοιχίες» of
    // the external AI (one way to send them, one box for every answer)
    const compact = !!(o && o.compact);
    const p = h('div', { class: 'panel' });
    box.appendChild(p);
    const draw = async () => {
      let L;
      try { L = await GET('/api/ai/hard', { n: 12 }); } catch (e) { clear(p).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
      clear(p);
      if (compact && !L.counts.answered) { p.remove(); return; }
      if (compact) {
        const A = L.agreement || {};
        const pct = (x) => (x && x.n ? Math.round((100 * x.same) / x.n) + '% (' + x.n + ')' : '—');
        p.appendChild(h('h2', null, 'Δύσκολες αντιστοιχίες: τι απάντησε το εξωτερικό AI'));
        p.appendChild(h('p', { class: 'faint' }, `Απαντημένες ${fmt.num(L.counts.answered)} · ανοιχτές ${fmt.num(L.counts.open)} (στέλνονται από τη γραμμή «Δύσκολες αντιστοιχίες» πάνω).` + (A.n ? ` Συμφωνεί: με το δυνατό τοπικό ${pct(A.strong)} · με το γρήγορο ${pct(A.fast)} · με το αποτέλεσμα ${pct(A.result)}.` : '')));
        const rows = L.rows.filter((x) => x.claude);
        if (rows.length) p.appendChild(h('details', { class: 'lv-more' }, h('summary', null, `Οι τελευταίες (${rows.length})`), h('ul', { class: 'hl-list' }, rows.map((x) => h('li', null, h('b', null, x.our.name), ' ↔ ', h('a', { href: x.other.url, target: '_blank', rel: 'noopener' }, x.other.name || x.other.host),
          h('div', { class: 'faint', style: { fontSize: '12.5px' } }, (x.opinions || []).map((o2) => `${o2.who === 'fast' ? 'γρήγορο' : 'δυνατό'}: ${VL[o2.verdict] || o2.verdict}`).join(' · ') + ` · εξωτερικό AI: ${VL[x.claude.verdict] || x.claude.verdict}${x.claude.reason ? ' — ' + x.claude.reason : ''}`))))));
        return;
      }
      p.appendChild(h('h2', null, 'Διαφωνίες των τοπικών μοντέλων (ίδιο προϊόν ή όχι;)'));
      p.appendChild(h('p', { class: 'muted' }, 'Όπου τα τοπικά μοντέλα διαφώνησαν μεταξύ τους, η σελίδα μπαίνει εδώ. Πάτα «Αντιγραφή», επικόλλησέ το στο εξωτερικό AI (Claude, ChatGPT, Gemini), και την απάντησή του επικόλλησέ τη στο κουτί αυτής της κάρτας. Χωρίς κόστος· η γνώμη του φαίνεται δίπλα, δεν αλλάζει τίποτα μόνη της.'));
      const A = L.agreement || {};
      const pct = (x) => (x && x.n ? Math.round((100 * x.same) / x.n) + '% (' + x.n + ')' : '—');
      p.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'pill' }, `Ανοιχτές ${fmt.num(L.counts.open)}`), h('span', { class: 'pill' }, `Με απάντηση ${fmt.num(L.counts.answered)}`),
        A.n ? h('span', { class: 'faint', style: { fontSize: '12.5px' } }, `Ο Claude συμφωνεί: με το δυνατό ${pct(A.strong)} · με το γρήγορο ${pct(A.fast)} · με το αποτέλεσμα ${pct(A.result)}`) : null));
      const ta = h('textarea', { rows: 4, placeholder: 'Επικόλλησε εδώ την απάντηση του AI για τις διαφωνίες ([{"id": …, "verdict": …}])', style: { width: '100%', marginTop: '8px' } });
      p.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
        L.counts.open ? btn(`Αντιγραφή (${Math.min(20, L.counts.open)})`, { cls: 'primary sm' }, () => GET('/api/ai/hard/pack', { n: 20 }).then((r) => App.copyText(r.text)).catch(fail)) : h('span', { class: 'faint' }, 'Καμία ανοιχτή περίπτωση: τα μοντέλα δεν διαφώνησαν (ή δεν υπάρχει «Γρήγορο» μοντέλο).')));
      if (L.counts.open || L.counts.answered) {
        p.appendChild(ta);
        p.appendChild(btn('Αποθήκευση απάντησης', { cls: 'sm', style: { marginTop: '6px' } }, () => POST('/api/ai/hard/answer', { text: ta.value }).then((r) => { toast(`Κρατήθηκαν ${r.saved}` + (r.unknown ? ` · ${r.unknown} άγνωστες` : '') + (r.bad ? ` · ${r.bad} με λάθος απάντηση` : '')); draw(); }).catch(fail)));
      }
      if (L.rows.length) {
        const ul = h('ul', { class: 'hl-list' });
        for (const x of L.rows) {
          ul.appendChild(h('li', null, h('b', null, x.our.name), ' ↔ ', h('a', { href: x.other.url, target: '_blank', rel: 'noopener' }, x.other.name || x.other.host),
            h('div', { class: 'faint', style: { fontSize: '12.5px' } }, (x.opinions || []).map((o) => `${o.who === 'fast' ? 'γρήγορο' : 'δυνατό'}: ${VL[o.verdict] || o.verdict}`).join(' · ') + ` · κρατήθηκε: ${VL[x.result] || x.result}` + (x.claude ? ` · Claude: ${VL[x.claude.verdict] || x.claude.verdict}${x.claude.reason ? ' — ' + x.claude.reason : ''}` : ''))));
        }
        p.appendChild(ul);
      }
    };
    await draw();
  }

  // (9/12 «ένωσε») the hard cases live with the rest of the external AI: one screen (#/extai) for copy → paste
  const toExt = () => h('div', { class: 'note' }, 'Δύσκολες περιπτώσεις και κάθε αντιγραφή / επικόλληση σε εξωτερικό AI (Claude, ChatGPT, Gemini): ', h('a', { href: '#/extai' }, 'Εξωτερικό AI →'));
  App.aiPanels = async (box) => { await rolesPanel(box); await comparePanel(box); box.appendChild(toExt()); };
  App.aiToExt = toExt;
  App.aiHard = hardPanel;
})();
