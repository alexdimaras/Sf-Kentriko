/* Κέντρο εργασιών (1/12: «βγάλε τρόπο να στα φέρνω όλα συγκεντρωτικά, όχι ένα κουμπί εδώ ένα εκεί· δεν ξέρω σε τι
   εργάζεται το PC, τι έρευνες με το AI πρέπει να γίνουν ακόμα· δεν κλείνει τις εκκρεμότητες, μόνο λέει «μένουν», ή δεν
   δίνει κουμπί — θέλω και τα δύο»). ONE page: what runs now on the computer, and every pending work IN ORDER, each with
   what is left, whether it runs by itself, why it waits, and the button that does it now. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, siteName, debounce, watchJob } = App;
  const STATE = { done: ['✓ τελείωσε', 'ok'], running: ['τρέχει τώρα', ''], todo: ['μένει', 'warn'], waiting: ['περιμένει', 'crit'] };

  const DIFF = () => h('div', { class: 'stack s' },
    h('p', null, h('b', null, 'Έρευνα τιμών'), ' — διαβάζει τους καταλόγους των ανταγωνιστών της λίστας σου («Τιμές αγοράς») και βρίσκει ποιος έχει το ίδιο προϊόν και σε τι τιμή. Μία φορά τη μέρα, και οι κατάλογοι που δεν τελείωσαν συνεχίζουν κάθε 10′. Βγάζει: τιμή αγοράς, προτεινόμενη τιμή.'),
    h('p', null, h('b', null, 'Έρευνα internet'), ' — ψάχνει ένα-ένα τα προϊόντα με μηχανές αναζήτησης σε όποιο κατάστημα ή κατασκευαστή υπάρχει, και κρατά μόνο το ίδιο ακριβώς προϊόν. Βγάζει: κωδικό, EAN, φωτογραφίες, μάρκα, τιμές — ως προτάσεις στις Διορθώσεις. Το AI κρίνει μόνο τις αμφίβολες σελίδες.'),
    h('p', { class: 'faint' }, 'Και οι δύο συνεχίζουν από εκεί που έμειναν αν σβήσει ο υπολογιστής· τίποτα δεν αλλάζει στα sites χωρίς έγκριση.'));
  const WORKERS = () => h('div', { class: 'stack s' },
    h('p', null, 'Ο υπολογιστής έχει πολλούς «εργάτες»: όσους χωρά η μνήμη του (έως 48). Ξεκινά με 12 και προσθέτει όσο οι μηχανές αναζήτησης έχουν περιθώριο — η δουλειά είναι κυρίως αναμονή για το internet. Κάθε εργάτης παίρνει ', h('b', null, 'μία εργασία'), ' από τη σειρά· όταν τελειώσει, παίρνει την επόμενη.'),
    h('ul', { class: 'hl-list' },
      h('li', null, h('b', null, 'Έρευνα internet: '), 'τα προϊόντα που μένουν μοιράζονται σε μικρές ομάδες, όσες και οι ελεύθεροι εργάτες — όλοι δουλεύουν μαζί, και μόλις τελειώσει μία ομάδα μπαίνει η επόμενη (2″).'),
      h('li', null, h('b', null, 'Έρευνα τιμών / κατάλογοι: '), 'ένα κατάστημα = ένας εργάτης. Πολλά καταστήματα τρέχουν ταυτόχρονα σε διαφορετικούς εργάτες· το ΙΔΙΟ κατάστημα δεν διαβάζεται από δύο μαζί, επίτηδες: αλλιώς μας μπλοκάρει (ένα αίτημα κάθε ~1,2″ ανά site).'),
      h('li', null, h('b', null, 'AI: '), 'ένα μοντέλο στην κάρτα γραφικών, έως 2 ερωτήσεις μαζί στο ίδιο μοντέλο — οι εργάτες στέλνουν τις ερωτήσεις σε μία κοινή ουρά.'),
      h('li', null, h('b', null, 'Αν πέσει ένας εργάτης: '), 'η εργασία του γυρίζει στη σειρά σε 90″ και τη συνεχίζει άλλος, από εκεί που έμεινε.')),
    h('p', { class: 'faint' }, 'Γι\'αυτό μπορεί να βλέπεις λίγες εργασίες να τρέχουν ενώ ο υπολογιστής έχει πολλούς εργάτες: όταν μένει μόνο ένα μεγάλο κατάστημα να διαβαστεί, το διαβάζει ένας, με τον ρυθμό που αντέχει το site.'));

  App.views.work = {
    async render(main) {
      // (11/12 «όλα μαζί στο AI, συγχωνευμένα, κουμπί start/pause») ONE place: the switch, the version, what runs now, what
      //  comes next in order, how fast and when it ends — the same one line of work for the AI and every research
      main.appendChild(pageHead('Κέντρο AI', 'Όλη η δουλειά του AI και των ερευνών σε μία ουρά: τι τρέχει τώρα, τι έρχεται μετά, πόσο γρήγορα και πότε τελειώνει. Ένα κουμπί τα σταματά ή τα συνεχίζει όλα. Τίποτα δεν αλλάζει στα sites χωρίς την έγκρισή σου.'));
      // (9/12 «το PC σέρνεται… να πατάω pause, κουμπί μεγάλο στο κέντρο, ωραίο») the switch of the whole program, first
      //  and in the middle: what works now, and one press stops it all (the same switch is on the bar of every screen)
      const pzBox = h('section', { class: 'pz-hero', 'aria-label': 'Παύση / Συνέχεια όλης της δουλειάς' });
      main.appendChild(pzBox);
      // (11/12 «δεν καταλαβαίνω αν το έχεις φτιάξει») the newest version — or what is old and one press to update it
      const verBox = h('div', { class: 'aic-ver' });
      main.appendChild(verBox);
      // (11/12 «να μπαίνουν έξυπνα αυτόματα όταν είναι ανοιχτό το PC … να τελειώσουν κάποια στιγμή») one switch: every
      //  computer works fully whenever it is open and the AI goes on until nothing is left · when the AI ends
      const autoBox = h('div', { class: 'panel aic-auto' });
      main.appendChild(autoBox);
      // (9/12 «να βλέπω με ωραίο UI τι κάνει όντως τώρα σε όλα και τι ρεαλιστικά απομένει») «Τώρα, ζωντανά»: four cards
      //  (internet · computers · prices · AI) — what moves now, what is left, when it ends (public/js/nowboard.js)
      const nbBox = h('div');
      main.appendChild(nbBox);
      App.nowBoard(nbBox);
      const drawPause = (d) => {
        if (!main.isConnected && pzBox._seen) return false;
        pzBox._seen = true;
        const on = App.pause.on();
        const p = (d && d.paused) || {};
        const busyNow = ((d && d.lanes) || []).filter((l) => l.state === 'working').map((l) => l.title);
        clear(pzBox);
        pzBox.classList.toggle('is-paused', on);
        pzBox.appendChild(App.pause.button());
        const since = p.at ? new Date(p.at).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }) : '';
        pzBox.appendChild(h('div', { class: 'pz-state' }, on ? `Σε παύση${since ? ' από τις ' + since : ''}${p.by ? ' (' + p.by + ')' : ''}` : busyNow.length ? 'Δουλεύει τώρα: ' + busyNow.join(' · ') : 'Όλα έτοιμα — τίποτα βαρύ δεν τρέχει αυτή τη στιγμή'));
        pzBox.appendChild(h('p', { class: 'pz-sub' }, on
          ? 'Τίποτα δεν τρέχει μόνο του: οι υπολογιστές είναι ελεύθεροι. Ό,τι πατάς εσύ (ένα προϊόν, μια ερώτηση στο AI) γίνεται κανονικά. Πάτα «Συνέχεια» — ξαναρχίζει από εκεί που έμεινε.'
          : 'Αν ο υπολογιστής σέρνεται, πάτα «Παύση»: σταματούν οι έρευνες και το AI σε λίγα δευτερόλεπτα, σε όλους τους υπολογιστές. Τίποτα δεν χάνεται.'));
        return true;
      };
      drawPause(App.pulse.get());
      App.pulse.onChange(drawPause);
      // (9/12) TWO different things, each with its own name: what the program UNDERSTANDS of each product (title, fields,
      // categories — Υγεία καταλόγου) and how complete the INTERNET research of each product is
      const lvBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      const undBox = h('div', { class: 'panel und', style: { padding: '10px 14px' } });
      const openPanels = new Set();
      const panelNodes = new Map(); // (the page refreshes every 15″: an open panel is kept as it is, not loaded again)
      const nowBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      const stepsBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      const oneBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      // (11/12) the line of work right under the switch: now, then next — the measurements of the catalog after it
      main.appendChild(nowBox); main.appendChild(stepsBox);
      main.appendChild(lvBox);
      // (10/12) the completeness of the internet research is already the «Έρευνα internet» card above: its breakdown on a click
      main.appendChild(h('details', { class: 'panel wk-more' }, h('summary', null, 'Έρευνα internet: ανάλυση πληρότητας'), undBox));
      main.appendChild(oneBox);

      // (2/12 «να καταλαβαίνω οπτικά πόσα προϊόντα έχει καταλάβει πλήρως, πόσα θέλει ξανά») one bar for the whole catalog
      const PARTS = [['complete', 'Πλήρως', 'ok'], ['partial', 'Μισά (λείπει κάτι)', 'warn'], ['empty', 'Δεν βρέθηκαν στο internet', 'mute'], ['failed', 'Απέτυχαν (ξανά σύντομα)', 'crit'], ['never', 'Δεν ερευνήθηκαν ακόμα', 'none']];
      let lastUnd = '', lastWork = '';
      const drawUnd = async () => {
        let u; try { u = await GET('/api/research/understanding'); } catch (_) { return; }
        if (!main.isConnected || !u || !u.total) return;
        // (10/12) the same answer as before: nothing drawn again (the reader's place stays as it is)
        const uk = JSON.stringify(u); if (uk === lastUnd) return; lastUnd = uk;
        clear(undBox);
        undBox.appendChild(h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } },
          h('h2', { style: { margin: 0 } }, 'Έρευνα internet: πληρότητα'), h('span', { class: 'und-pct' }, h('b', null, u.pct + '%'), ' πλήρως · ', fmt.num(u.complete), ' από ', fmt.num(u.total))));
        undBox.appendChild(h('div', { class: 'und-bar', role: 'img', 'aria-label': PARTS.map(([k, l]) => `${l}: ${u[k]}`).join(', ') }, ...PARTS.filter(([k]) => u[k]).map(([k, l, c]) => h('i', { class: 'u-' + c, style: { flexGrow: String(u[k]) }, title: `${l}: ${fmt.num(u[k])}` }))));
        undBox.appendChild(h('div', { class: 'und-legend' }, ...PARTS.map(([k, l, c]) => h('span', null, h('i', { class: 'u-' + c }), `${l}: `, h('b', null, fmt.num(u[k]))))));
        undBox.appendChild(h('div', { class: 'faint', style: { fontSize: '13px', marginTop: '4px' } },
          `Σήμερα ερευνήθηκαν ${fmt.num(u.researchedToday)} · 7 ημέρες ${fmt.num(u.researched7d)} · ξανά στις επόμενες 24 ώρες: ${fmt.num(u.next24h)} · σε 7 ημέρες: ${fmt.num(u.next7d)}` +
          (u.pullable ? ` · ο ελεύθερος υπολογιστής παίρνει μπροστά ${fmt.num(u.pullable)} (κάτι λείπει, πέρασαν ≥3 μέρες)` : '')));
        // (9/12 «τελείωσαν τα "δεν ερευνήθηκαν" — δεν ξέρω τι κάνει, ούτε αν το κάνει σωστά») what it does now, what
        // today's rounds brought, what the half-done ones still miss
        const t = u.today || {}, miss = u.missing || {};
        const line = (label, txt) => h('div', { style: { fontSize: '13.5px', marginTop: '6px' } }, h('b', null, label + ' '), txt);
        if (u.phase === 'again') undBox.appendChild(line('Τι κάνει τώρα:', 'όλα τα προϊόντα ερευνήθηκαν τουλάχιστον μία φορά. Ξαναψάχνει όσα είναι «μισά», «δεν βρέθηκαν» ή «απέτυχαν», για να βρει δεύτερο κατάστημα, EAN, τιμή ή φωτογραφίες. Όσα δεν φέρνουν τίποτα νέο ξαναψάχνονται όλο και πιο αραιά, ώστε ο χρόνος να πηγαίνει σε όσα μπορεί ακόμα να βρει.'));
        else if (u.phase === 'first') undBox.appendChild(line('Τι κάνει τώρα:', `ερευνά πρώτη φορά όσα δεν ερευνήθηκαν ακόμα (${fmt.num(u.never)}), και ανάμεσα ξαναψάχνει όσα ήρθε η σειρά τους.`));
        else undBox.appendChild(line('Τι κάνει τώρα:', 'τίποτα δεν λείπει: ξαναψάχνει μόνο όταν αλλάξει κάτι.'));
        if (u.researchedToday) {
          const parts = [[t.closed, `βρήκαν κάτι που έλειπε${t.completed ? ` (${fmt.num(t.completed)} έγιναν πλήρη)` : ''}`, 'ok'], [t.shops, 'βρήκαν νέο κατάστημα (θέλει κι άλλο για σίγουρο)', 'ok'], [t.same, 'ίδια με πριν — τίποτα νέο στο internet', ''], [t.failed, 'απέτυχαν (μηχανές/σελίδες) — ξανά σύντομα', 'crit'], [t.unmeasured, 'πριν την ενημέρωση (χωρίς μέτρηση)', '']].filter(([n]) => n);
          undBox.appendChild(line(`Τι έφεραν οι σημερινές ${fmt.num(u.researchedToday)} έρευνες:`, parts.map(([n, l]) => `${fmt.num(n)} ${l}`).join(' · ') || '—'));
        }
        const NEED = [['ean', 'EAN'], ['price', 'τιμή από 2 καταστήματα'], ['images', 'φωτογραφίες'], ['sku', 'κωδικός'], ['brand', 'μάρκα']];
        const need = NEED.filter(([k]) => miss[k]).map(([k, l]) => `${l} ${fmt.num(miss[k])}`);
        if (need.length) undBox.appendChild(line('Τι λείπει σε όσα δεν είναι πλήρη (ένα προϊόν μπορεί να θέλει πολλά):', need.join(' · ') + (u.oneShop ? ` — ${fmt.num(u.oneShop)} τα έχει ΜΟΝΟ ένα κατάστημα στο internet (για «σίγουρο» θέλει δεύτερο)` : '') + (u.dry ? ` · ${fmt.num(u.dry)} ψάχτηκαν 2+ φορές χωρίς τίποτα νέο: ξανά αραιότερα` : '') + '.'));
      };
      const drawVer = (ver) => {
        clear(verBox);
        if (!ver) return;
        const oldPcs = (ver.computers || []).filter((c) => c.online && !c.current);
        if (ver.newer || oldPcs.length) {
          verBox.className = 'aic-ver note warn';
          verBox.appendChild(h('div', null, h('b', null, 'Δεν τρέχει η τελευταία έκδοση: '),
            [ver.newer ? `πρόγραμμα ${ver.current} → υπάρχει ${ver.latest}` : '', oldPcs.length ? `${oldPcs.map((c) => c.name).join(', ')}: ${oldPcs[0].rev || '—'} → ${ver.worker}` : ''].filter(Boolean).join(' · '),
            '. Οι τελευταίες διορθώσεις δεν ισχύουν ακόμα. Αυτόματα γίνεται τη νύχτα (02:00–05:30) όταν κανείς δεν δουλεύει στο PC.'));
          if (ver.newer && ver.canRestart) verBox.appendChild(h('div', { style: { marginTop: '6px' } }, btn('Ενημέρωση τώρα', { cls: 'sm primary', icon: 'download' }, async (e) => {
            if (!(await App.confirmBox('Ενημέρωση τώρα', 'Το πρόγραμμα κλείνει, ενημερώνεται και ξανανοίγει μόνο του (1–3 λεπτά). Ό,τι τρέχει συνεχίζει μετά, τίποτα δεν χάνεται.', 'Ενημέρωση τώρα'))) return;
            e.currentTarget.disabled = true; POST('/api/system/update-now').then(() => toast('Ενημερώνεται… η σελίδα ξανασυνδέεται μόνη της.', { ms: 9000 })).catch(fail);
          })));
          else if (!ver.newer && oldPcs.length) verBox.appendChild(h('div', { class: 'faint', style: { fontSize: '13px', marginTop: '4px' } }, 'Οι υπολογιστές παίρνουν τη νέα έκδοση μόνοι τους στο επόμενο λεπτό· αν μείνει, κλείσε και άνοιξε τον worker.'));
        } else {
          verBox.className = 'aic-ver faint';
          verBox.appendChild(h('div', { style: { fontSize: '13px' } }, `✓ Τρέχει η τελευταία έκδοση${ver.current ? ' (' + ver.current + ')' : ''}${(ver.computers || []).some((c) => c.online) ? ' · υπολογιστές ' + ver.worker : ''}`));
        }
      };
      const drawAuto = (a) => {
        clear(autoBox);
        if (!a) { autoBox.style.display = 'none'; return; }
        autoBox.style.display = '';
        const sw = h('input', { type: 'checkbox', checked: !!a.on, 'aria-label': 'Αυτόματα, συνεχώς όσο είναι ανοιχτό το PC' });
        sw.onchange = async () => {
          sw.disabled = true;
          try { const r = await POST('/api/work/auto', { on: sw.checked }); toast(r.text, { ms: 7000 }); lastWork = ''; draw(); } catch (e) { sw.checked = !sw.checked; fail(e); } finally { sw.disabled = false; }
        };
        const ai = a.ai || {};
        const hrs = (x) => x == null ? '' : x < 1 ? `~${Math.max(1, Math.round(x * 60))} λεπτά` : `~${fmt.num(Math.round(x))} ώρ${Math.round(x) === 1 ? 'α' : 'ες'}`;
        autoBox.appendChild(h('label', { class: 'aic-sw' }, sw, h('span', null, h('b', null, 'Αυτόματα, συνεχώς'), h('span', { class: 'faint' }, a.on
          ? ' — οι υπολογιστές δουλεύουν στο φουλ όσο είναι ανοιχτοί · η έρευνα προϊόντων παίρνει μπροστά ό,τι θα ερχόταν τις επόμενες 7 μέρες (όχι ό,τι ψάχτηκε τις τελευταίες 24 ώρες) · όλες οι δουλειές του AI τρέχουν σε μία σειρά, χωρίς παύσεις, μέχρι να τελειώσουν. «Παύση» πάνω τα σταματά όλα.'
          : ' — τώρα δουλεύουν στο φουλ μόνο τη νύχτα και όταν το PC είναι αδρανές. Άναψέ το για να τελειώσουν όσο πιο γρήγορα γίνεται.'))));
        autoBox.appendChild(h('div', { class: 'faint', style: { fontSize: '13px', marginTop: '6px' } }, ai.left
          ? `AI: μένουν ${fmt.num(ai.left)}` + (ai.unknown ? ' · η ώρα τέλους φαίνεται μετά την πρώτη παρτίδα κάθε δουλειάς' : ` · τελειώνει σε ${hrs(ai.hours)} με τον σημερινό ρυθμό`) + ' — ' + ai.kinds.map((k) => `${k.label.split(' (')[0]} ${fmt.num(k.left)}${k.perMin ? ` (${fmt.num(k.perMin)}/λεπτό)` : ''}`).join(' · ') + '. Η έρευνα: δες «μένουν» στις κάρτες κάτω.'
          : 'AI: τίποτα δεν μένει τώρα — όλα ελεγμένα.'));
      };
      drawUnd();
      const draw = async () => {
        drawUnd();
        let v;
        try { v = await GET('/api/work'); } catch (e) { clear(stepsBox).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        if (!main.isConnected) return;
        const vk = JSON.stringify(v); if (vk === lastWork) return; lastWork = vk;
        drawVer(v.version);
        drawAuto(v.auto);
        // ---- what the program understands of the products (the daily measurement of the Υγεία καταλόγου) ----
        clear(lvBox).appendChild(h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } },
          h('h2', { style: { margin: 0 } }, 'Κατανόηση προϊόντων'), h('a', { href: '#/health', class: 'faint' }, 'Υγεία καταλόγου →')));
        lvBox.appendChild(v.levels ? App.levelsBar(v.levels, v.levelsBefore) : h('p', { class: 'faint', style: { margin: '4px 0 0' } }, 'Μετριέται μία φορά τη μέρα (ή «Μέτρησε τώρα» παρακάτω): τι καταλαβαίνει το πρόγραμμα για κάθε προϊόν — είδος, μάρκα, μοντέλο, χωρίς αντιφάσεις.'));
        // ---- now on the computer ----
        clear(nowBox).appendChild(h('h2', { style: { margin: '0 0 6px' } }, `Τρέχει τώρα (${v.now.filter((x) => x.status === 'τρέχει').length}) · στη σειρά (${v.now.filter((x) => x.status !== 'τρέχει').length})`));
        nowBox.classList.toggle('hidden', !v.now.length && !v.aiStop); // (10/12) nothing running: the card is not shown (the bar on top says it)
        // (14/12) the AI's line stopped with work left: one line, why — and what starts it again
        if (v.aiStop) nowBox.appendChild(h('div', { class: 'note warn', style: { margin: '0 0 8px', padding: '6px 10px' } }, h('b', null, '⏸ Σταμάτησε: '), v.aiStop.why, ' ', h('span', { class: 'faint' }, '→ ' + v.aiStop.start)));
        for (const x of v.now.slice(0, 12)) {
          const pct = x.total ? Math.min(100, Math.round((100 * x.done) / x.total)) : null;
          nowBox.appendChild(h('div', { style: { padding: '6px 0', borderTop: '1px solid var(--line-2)' } },
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' } }, h('b', { style: { overflowWrap: 'anywhere' } }, x.label), h('span', { class: 'pill sm ' + (x.status === 'τρέχει' ? 'ok' : '') }, x.status + (x.worker ? ' · ' + x.worker : ''))),
            pct != null ? h('div', { style: { height: '6px', background: 'var(--line-2)', borderRadius: '3px', overflow: 'hidden', margin: '4px 0' } }, h('i', { style: { display: 'block', height: '100%', width: pct + '%', background: 'var(--ok)' } })) : null,
            x.msg || pct != null ? h('div', { class: 'faint', style: { fontSize: '12.5px', overflowWrap: 'anywhere' } }, (pct != null ? `${fmt.num(x.done)} / ${fmt.num(x.total)} · ` : '') + (x.msg || '')) : null));
        }
        if (v.now.length > 12) nowBox.appendChild(h('p', { class: 'faint' }, `και ${v.now.length - 12} ακόμα`));
        // ---- every pending work, in order ----
        clear(stepsBox).appendChild(h('h2', { style: { margin: '0 0 2px' } }, 'Μετά, με σειρά'));
        stepsBox.appendChild(h('p', { class: 'faint', style: { margin: '0 0 6px' } }, 'Σειρά: ό,τι πατάς εσύ περνά πρώτο (η αυτόματη δουλειά κάνει στην άκρη αμέσως)· μετά το AI διαλέγει μόνο του τα πιο χρήσιμα και γρήγορα. Γίνονται και μόνες τους· το κουμπί τις κάνει τώρα.'));
        v.steps.forEach((x, i) => {
          const st = App.pulse.busy(x.id) ? STATE.running : STATE[x.state] || ['', ''];
          const go = x.link ? btn(x.button, { cls: 'sm' + (x.state === 'todo' ? ' primary' : ''), icon: 'arrow' }, () => { location.hash = '#/' + x.link; })
            : x.state === 'done' && !App.pulse.busy(x.id) ? null : App.pulse.busyButton(btn(x.button, { cls: 'sm' + (x.state === 'todo' ? ' primary' : ''), icon: 'bolt' }, (e) => {
              const b = e.currentTarget; b.disabled = true;
              POST('/api/work/run', { id: x.id }).then((r) => {
                b.disabled = false;
                if (r && r.job && r.job.id) watchJob(r.job, { done: () => draw() });
                // (2/12 «να μην λαμβάνω συνεχώς τόσα μηνύματα») what started / went in line shows on the button and the bar —
                // a message only for an error, or when nothing could start (e.g. «τίποτα δεν μένει»)
                if (r && (r.error || !(r.started || r.running || r.queued || r.job))) toast(r.text || 'Έγινε.', r.error ? { err: true } : undefined);
                App.pulse.now(); // (1/12) the button and the bar show its progress at once
                draw();
              }).catch((err) => { b.disabled = false; fail(err); });
            }), x.id);
          // (9/12 «τα κουμπιά βάλτα και εδώ») the work of the catalog opens RIGHT HERE, under its line, with its buttons
          const slot = h('div', { class: 'wk-slot' });
          const drawPanel = () => {
            clear(slot);
            if (!openPanels.has(x.id)) { panelNodes.delete(x.id); return; }
            if (!panelNodes.has(x.id)) panelNodes.set(x.id, h('div', { class: 'wk-panel' }, App.panels[x.panel]({ site: 'sf', sites: ['sf', 'st'] })));
            slot.appendChild(panelNodes.get(x.id));
          };
          const here = x.panel && App.panels[x.panel] ? btn(openPanels.has(x.id) ? 'Κλείσε' : 'Άνοιξε εδώ', { cls: 'sm' + (x.state === 'todo' && !x.button ? ' primary' : ' ghost'), icon: 'arrow' }, (e) => { if (openPanels.has(x.id)) openPanels.delete(x.id); else openPanels.add(x.id); e.currentTarget.lastChild.textContent = openPanels.has(x.id) ? 'Κλείσε' : 'Άνοιξε εδώ'; drawPanel(); }) : null;
          drawPanel();
          const quietDone = x.state === 'done' && !openPanels.has(x.id) && !App.pulse.busy(x.id);
          stepsBox.appendChild(h('div', { style: { padding: '8px 0', borderTop: '1px solid var(--line-2)', opacity: x.state === 'done' && !openPanels.has(x.id) ? 0.7 : 1 } },
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
              h('div', { style: { flex: '1 1 220px', minWidth: 0 } }, h('b', null, `${i + 1}. ${x.title}`), ' ', h('span', { class: 'pill sm ' + st[1] }, st[0]),
                x.left ? h('div', { style: { fontSize: '14px', marginTop: '2px' } }, 'Μένουν: ', h('b', null, x.left)) : null),
              h('div', { class: 'row tight', style: { gap: '6px', flexWrap: 'wrap' } }, x.button ? go : null, here)),
            x.why ? h('div', { class: 'note warn', style: { margin: '6px 0 0', padding: '6px 10px' } }, '⏸ ' + x.why) : null,
            // (10/12 «τα απαραίτητα») a finished line: only its title — the details when it is opened
            x.note && !quietDone ? h('div', { class: 'faint', style: { fontSize: '12.5px', marginTop: '2px', overflowWrap: 'anywhere' } }, x.note) : null,
            x.auto && !quietDone ? h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Αυτόματα: ' + x.auto) : null, slot));
        });
        stepsBox.appendChild(App.summaryRow({ title: 'Ποια η διαφορά έρευνας τιμών και έρευνας internet;', build: DIFF }));
        stepsBox.appendChild(App.summaryRow({ title: 'Πώς μοιράζεται η δουλειά στους εργάτες του υπολογιστή;', build: WORKERS }));
      };

      // ---- one product: the research for it, the AI's proposals ----
      oneBox.appendChild(h('h2', { style: { margin: '0 0 6px' } }, 'Για ένα προϊόν'));
      let site = 'sf';
      const inp = h('input', { type: 'search', placeholder: 'Τίτλος ή κωδικός', style: { width: '100%' } });
      const list = h('div', { class: 'stack s' });
      const pick = (x) => clear(list).appendChild(h('div', { class: 'fx-mini' }, h('b', { style: { overflowWrap: 'anywhere' } }, x.name), h('span', { class: 'faint' }, ' · ' + siteName(site)),
        h('div', { class: 'row tight', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
          btn('Έρευνα internet (με AI)', { cls: 'sm primary', icon: 'search' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/codes/find', { site, id: x.id, mode: 'full' }).then((job) => watchJob(job, { done: () => { b.disabled = false; toast('Τελείωσε: οι λύσεις είναι στην καρτέλα του προϊόντος.'); App.openProduct(site, x.id); } })).catch((err) => { b.disabled = false; fail(err); }); }),
          btn('Έρευνα τιμών', { cls: 'sm', icon: 'market' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/market/run', { targets: [{ site, id: x.id }] }).then((job) => watchJob(job, { done: () => { b.disabled = false; toast('Τελείωσε η έρευνα τιμών.'); } })).catch((err) => { b.disabled = false; fail(err); }); }),
          btn('Περιγραφή με AI', { cls: 'sm', icon: 'edit' }, (e) => { const b = e.currentTarget; b.disabled = true; toast('Το AI γράφει… (1–2 λεπτά)'); POST('/api/fixes/ai-desc', { site, id: x.id }).then(() => { b.disabled = false; toast('Έτοιμη: στην καρτέλα του προϊόντος, για έγκριση.'); App.openProduct(site, x.id); }).catch((err) => { b.disabled = false; fail(err); }); }),
          btn('Άνοιγμα', { cls: 'sm ghost', icon: 'ext' }, () => App.openProduct(site, x.id)))));
      const search = debounce(async () => {
        const q = inp.value.trim();
        if (q.length < 2) { clear(list); return; }
        let r; try { r = await GET('/api/products', { site, search: q, per: 6 }); } catch (e) { clear(list).appendChild(h('div', { class: 'faint' }, e.message)); return; }
        clear(list);
        const rows = (r.rows || []).slice(0, 6);
        if (!rows.length) list.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Δεν βρέθηκε.'));
        for (const x of rows) list.appendChild(h('button', { type: 'button', class: 'pick-row', style: { textAlign: 'left', width: '100%', padding: '8px', border: '1px solid var(--line-2)', borderRadius: '8px', background: 'transparent', overflowWrap: 'anywhere' }, onclick: () => pick(x) }, x.name));
      }, 300);
      inp.addEventListener('input', search);
      oneBox.appendChild(App.seg([['sf', siteName('sf')], ['st', siteName('st')]], site, (x) => { site = x; search(); }));
      oneBox.appendChild(inp); oneBox.appendChild(list);

      await draw();
      const timer = setInterval(() => { if (!main.isConnected) { clearInterval(timer); return; } if (!document.hidden) App.keepPlace(draw, main); }, 15000);
    },
  };
})();
