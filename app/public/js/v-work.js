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
    h('p', null, 'Ο υπολογιστής έχει πολλούς «εργάτες» (έναν ανά πυρήνα, όσους επιτρέπει το προφίλ του). Κάθε εργάτης παίρνει ', h('b', null, 'μία εργασία'), ' από τη σειρά· όταν τελειώσει, παίρνει την επόμενη.'),
    h('ul', { class: 'hl-list' },
      h('li', null, h('b', null, 'Έρευνα internet: '), 'τα προϊόντα που μένουν μοιράζονται σε μικρές ομάδες, όσες και οι ελεύθεροι εργάτες — όλοι δουλεύουν μαζί, και μόλις τελειώσει μία ομάδα μπαίνει η επόμενη (2″).'),
      h('li', null, h('b', null, 'Έρευνα τιμών / κατάλογοι: '), 'ένα κατάστημα = ένας εργάτης. Πολλά καταστήματα τρέχουν ταυτόχρονα σε διαφορετικούς εργάτες· το ΙΔΙΟ κατάστημα δεν διαβάζεται από δύο μαζί, επίτηδες: αλλιώς μας μπλοκάρει (ένα αίτημα κάθε ~1,2″ ανά site).'),
      h('li', null, h('b', null, 'AI: '), 'ένα μοντέλο στην κάρτα γραφικών, μία ερώτηση τη φορά — οι εργάτες στέλνουν τις ερωτήσεις σε μία κοινή ουρά.'),
      h('li', null, h('b', null, 'Αν πέσει ένας εργάτης: '), 'η εργασία του γυρίζει στη σειρά σε 90″ και τη συνεχίζει άλλος, από εκεί που έμεινε.')),
    h('p', { class: 'faint' }, 'Γι\'αυτό μπορεί να βλέπεις λίγες εργασίες να τρέχουν ενώ ο υπολογιστής έχει πολλούς εργάτες: όταν μένει μόνο ένα μεγάλο κατάστημα να διαβαστεί, το διαβάζει ένας, με τον ρυθμό που αντέχει το site.'));

  App.views.work = {
    async render(main) {
      main.appendChild(pageHead('Κέντρο εργασιών', 'Όλα όσα κάνει ή περιμένει το πρόγραμμα, με τη σειρά τους. Κάθε γραμμή: τι μένει, αν γίνεται μόνο του, και κουμπί για να γίνει τώρα. Τίποτα δεν αλλάζει στα sites χωρίς την έγκρισή σου.'));
      const nowBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      const stepsBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      const oneBox = h('div', { class: 'panel', style: { padding: '10px 14px' } });
      main.appendChild(nowBox); main.appendChild(stepsBox); main.appendChild(oneBox);

      const draw = async () => {
        let v;
        try { v = await GET('/api/work'); } catch (e) { clear(stepsBox).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        if (!main.isConnected) return;
        // ---- now on the computer ----
        clear(nowBox).appendChild(h('h2', { style: { margin: '0 0 6px' } }, 'Τώρα στον υπολογιστή'));
        if (!v.now.length) nowBox.appendChild(h('p', { class: 'faint', style: { margin: 0 } }, 'Τίποτα δεν τρέχει αυτή τη στιγμή.'));
        for (const x of v.now.slice(0, 12)) {
          const pct = x.total ? Math.min(100, Math.round((100 * x.done) / x.total)) : null;
          nowBox.appendChild(h('div', { style: { padding: '6px 0', borderTop: '1px solid var(--line-2)' } },
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' } }, h('b', { style: { overflowWrap: 'anywhere' } }, x.label), h('span', { class: 'pill sm ' + (x.status === 'τρέχει' ? 'ok' : '') }, x.status + (x.worker ? ' · ' + x.worker : ''))),
            pct != null ? h('div', { style: { height: '6px', background: 'var(--line-2)', borderRadius: '3px', overflow: 'hidden', margin: '4px 0' } }, h('i', { style: { display: 'block', height: '100%', width: pct + '%', background: 'var(--ok)' } })) : null,
            x.msg || pct != null ? h('div', { class: 'faint', style: { fontSize: '12.5px', overflowWrap: 'anywhere' } }, (pct != null ? `${fmt.num(x.done)} / ${fmt.num(x.total)} · ` : '') + (x.msg || '')) : null));
        }
        if (v.now.length > 12) nowBox.appendChild(h('p', { class: 'faint' }, `και ${v.now.length - 12} ακόμα`));
        // ---- every pending work, in order ----
        clear(stepsBox).appendChild(h('h2', { style: { margin: '0 0 2px' } }, 'Εκκρεμότητες με σειρά'));
        stepsBox.appendChild(h('p', { class: 'faint', style: { margin: '0 0 6px' } }, 'Γίνονται και μόνες τους (δες «Αυτόματα»). Το κουμπί τις κάνει τώρα.'));
        v.steps.forEach((x, i) => {
          const st = App.pulse.busy(x.id) ? STATE.running : STATE[x.state] || ['', ''];
          const go = x.link ? btn(x.button, { cls: 'sm' + (x.state === 'todo' ? ' primary' : ''), icon: 'arrow' }, () => { location.hash = '#/' + x.link; })
            : x.state === 'done' && !App.pulse.busy(x.id) ? null : App.pulse.busyButton(btn(x.button, { cls: 'sm' + (x.state === 'todo' ? ' primary' : ''), icon: 'bolt' }, (e) => {
              const b = e.currentTarget; b.disabled = true;
              POST('/api/work/run', { id: x.id }).then((r) => {
                b.disabled = false;
                if (r && r.job && r.job.id) watchJob(r.job, { done: () => draw() });
                toast((r && r.text) || (r && r.started ? 'Ξεκίνησε.' : 'Έγινε.'), r && r.error ? { err: true } : undefined);
                App.pulse.now(); // (1/12) the button and the bar show its progress at once
                draw();
              }).catch((err) => { b.disabled = false; fail(err); });
            }), x.id);
          stepsBox.appendChild(h('div', { style: { padding: '8px 0', borderTop: '1px solid var(--line-2)', opacity: x.state === 'done' ? 0.7 : 1 } },
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
              h('div', { style: { flex: '1 1 220px', minWidth: 0 } }, h('b', null, `${i + 1}. ${x.title}`), ' ', h('span', { class: 'pill sm ' + st[1] }, st[0]),
                x.left ? h('div', { style: { fontSize: '14px', marginTop: '2px' } }, 'Μένουν: ', h('b', null, x.left)) : null),
              go),
            x.why ? h('div', { class: 'note warn', style: { margin: '6px 0 0', padding: '6px 10px' } }, '⏸ ' + x.why) : null,
            x.note ? h('div', { class: 'faint', style: { fontSize: '12.5px', marginTop: '2px', overflowWrap: 'anywhere' } }, x.note) : null,
            x.auto ? h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Αυτόματα: ' + x.auto) : null));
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
      const timer = setInterval(() => { if (!main.isConnected) { clearInterval(timer); return; } if (!document.hidden) draw(); }, 15000);
    },
  };
})();
