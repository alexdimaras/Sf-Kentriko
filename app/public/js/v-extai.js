/* Εξωτερικό AI (2/12): τα ενεργά προβλήματα → κείμενα για Claude / ChatGPT / Gemini (αντιγραφή) → η απάντηση
   επικολλάται εδώ → ελέγχεται σημείο-σημείο με τους κανόνες του καταστήματος → ό,τι περνά γίνεται πρόταση στις
   Διορθώσεις (ποτέ έγκριση, ποτέ αλλαγή στα sites). Για ό,τι δεν είναι δεδομένα (σφάλματα, κανόνες που λείπουν):
   «prompt επισκευής» για AI προγραμματισμού. Χωρίς API, χωρίς πληρωμή.
   (2/12 «πολύ μικρά πακέτα · μου κλείνει τη σελίδα · καταλήγω με ένα αποτέλεσμα και δεν ξέρω πού να το βάλω»)
   · ΕΝΑ μόνιμο κουτί απάντησης στην κορυφή: δέχεται όποια απάντηση, όποιου πακέτου, και πολλές μαζί
   · ό,τι γράφεις / επικολλάς και η τελευταία σειρά πακέτων μένουν στη συσκευή (δεν χάνονται σε ανανέωση)
   · μέγεθος πακέτου ή «Όλα» σε αριθμημένα μέρη, με ✓ σε όσα απαντήθηκαν */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, watchJob } = App;
  const AIS = [['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app']];
  const KIND_ICON = { titles: 'edit', brands: 'check', cats: 'folder', matches: 'market', leads: 'search', system: 'alert' };
  const SIZES = { titles: [50, 120, 200], brands: [50, 150, 200], cats: [30, 60, 100], matches: [20, 40, 80], leads: [20, 40, 80] };
  const KEY_DRAFT = 'sfk:extai:draft', KEY_LAST = 'sfk:extai:last';
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } }, set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private window */ } } };

  App.views.extai = {
    async render(main) {
      main.appendChild(pageHead('Εξωτερικό AI', 'Δείξε τα ανοιχτά προβλήματα σε ένα δυνατό εξωτερικό AI (Claude, ChatGPT, Gemini — αυτό που ήδη έχεις, χωρίς κόστος). Η απάντησή του ελέγχεται από τους κανόνες του καταστήματος πριν γίνει πρόταση. Τίποτα δεν εγκρίνεται και τίποτα δεν αλλάζει στα sites μόνο του.'));
      main.appendChild(h('div', { class: 'panel ex-steps' },
        ...[['1', 'Διάλεξε πρόβλημα και μέγεθος (ή «Όλα»)'], ['2', '«Αντιγραφή» κάθε μέρους και επικόλληση στο AI'], ['3', 'Αντέγραψε ΟΛΕΣ τις απαντήσεις του στο κουτί «Απαντήσεις» (και πολλές μαζί)'], ['4', '«Έλεγχος»: ό,τι περνά τους κανόνες πάει στις Διορθώσεις']].map(([n, t]) => h('div', { class: 'ex-step' }, h('b', null, n), h('span', null, t)))));

      // ---- ONE answer box, always here ----
      const draft = ls.get(KEY_DRAFT) || {};
      const ans = h('textarea', { class: 'ex-text', rows: 6, placeholder: 'Επικόλλησε εδώ τις απαντήσεις του AI — όπως είναι (PACK … και γραμμές «T1 | …»). Μπορείς να βάλεις πολλές απαντήσεις μαζί.' });
      ans.value = draft.text || '';
      const model = h('input', { type: 'text', placeholder: 'Ποιο AI; (π.χ. Claude, GPT)', style: { maxWidth: '220px' } });
      model.value = draft.model || '';
      const keep = () => ls.set(KEY_DRAFT, ans.value || model.value ? { text: ans.value, model: model.value } : null);
      ans.addEventListener('input', keep); model.addEventListener('input', keep);
      const rep = h('div', { class: 'stack s' });
      const checkBtn = btn('Έλεγχος & εισαγωγή', { cls: 'primary', icon: 'check' }, () => {
        if (!ans.value.trim()) { toast('Επικόλλησε πρώτα την απάντηση του AI.', { err: true }); return; }
        checkBtn.disabled = true;
        POST('/api/extai/answer', { text: ans.value, model: model.value }).then((r) => { checkBtn.disabled = false; report(rep, r); ans.value = ''; keep(); draw(); drawSeries(); }).catch((err) => { checkBtn.disabled = false; fail(err); });
      });
      main.appendChild(h('div', { class: 'panel stack s ex-answer' }, h('h2', { style: { margin: 0 } }, 'Απαντήσεις του AI'), ans, h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } }, model, checkBtn), rep));

      const probs = h('div', { class: 'stack s' });
      const work = h('div', { class: 'stack s' });
      const hist = h('div');
      main.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τα ενεργά προβλήματα'), h('p', { class: 'faint', style: { margin: '0 0 8px' } }, 'Μετρημένα τώρα από τα πραγματικά δεδομένα. Στέλνονται μόνο όσα το πρόγραμμα ΔΕΝ μπορεί να λύσει μόνο του. Κάθε μέρος χωράει σε ΕΝΑ μήνυμα του AI (η απάντηση είναι μία γραμμή ανά προϊόν).'), probs));
      main.appendChild(work);
      // (9/12 «ένωσε») the local models' disagreements (once «Claude χωρίς API» in Ρυθμίσεις → AI): the same copy → paste
      const hardBox = h('div');
      main.appendChild(hardBox);
      main.appendChild(hist);
      if (App.aiHard) App.aiHard(hardBox, { compact: true }).catch(() => {});

      const draw = async () => {
        let v;
        try { v = await GET('/api/extai'); } catch (e) { clear(probs).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        if (!main.isConnected) return;
        clear(probs);
        for (const r of v.rows) {
          const sys = r.id === 'system';
          const sizes = SIZES[r.id] || [];
          const sel = sys || !r.n ? null : h('select', { 'aria-label': 'Μέγεθος πακέτου', class: 'sm' }, ...sizes.map((n, i) => h('option', { value: String(n), selected: i === 1 }, `${n} / μέρος`)));
          probs.appendChild(h('div', { class: 'ex-row' + (r.n ? '' : ' none') },
            h('div', { style: { minWidth: 0, flex: 1 } }, h('b', null, r.label), h('div', { class: 'faint', style: { fontSize: '13px' } }, sys ? (r.n ? `${fmt.num(r.n)} προβλήματα που θέλουν αλλαγή λογικής — όχι δεδομένα` : 'Κανένα μετρήσιμο πρόβλημα λογικής τώρα') : (r.n ? `${fmt.num(r.n)} για αποστολή` : 'Τίποτα για αποστολή')),
              // (2/12 «δεν λιγοστεύουν — θέλω να είναι αληθινά») where everything that was sent is now (14 days)
              !sys && r.tried && (r.tried.accepted || r.tried.skipped || r.tried.rejected) ? h('div', { style: { fontSize: '12.5px', marginTop: '2px' } },
                r.tried.accepted ? h('a', { href: '#/fixes', class: 'pill sm ok' }, `${fmt.pl(fmt.num(r.tried.accepted), 'προτάσεις')} → Διορθώσεις`) : null, ' ',
                r.tried.skipped ? h('span', { class: 'pill sm' }, `${fmt.num(r.tried.skipped)} «δεν ήξερε»`) : null, ' ',
                r.tried.rejected ? h('span', { class: 'pill sm crit' }, `${fmt.num(r.tried.rejected)} απορρίφθηκαν από τους κανόνες`) : null) : null),
            sys ? btn('Prompt επισκευής', { cls: 'sm' + (r.n ? ' primary' : ''), icon: KIND_ICON[r.id] }, () => makePack(r.id, {}))
              : r.n ? h('div', { class: 'row tight', style: { gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' } }, sel,
                btn('Ένα μέρος', { cls: 'sm', icon: KIND_ICON[r.id] || 'file' }, () => makePack(r.id, { n: Number(sel.value) })),
                btn(`Όλα (${fmt.num(r.n)})`, { cls: 'sm primary', icon: 'bolt' }, () => makePack(r.id, { n: Number(sel.value), all: true })))
                : h('span', { class: 'pill sm ok' }, 'OK')));
          if (sys && (r.items || []).length) probs.appendChild(h('details', { class: 'lv-more' }, h('summary', null, 'Ποια είναι'), h('ul', { class: 'hl-list' }, r.items.map((x) => h('li', null, h('b', null, x.area + ': '), x.text)))));
        }
        if (v.leads && (v.leads.waiting || v.leads.found || v.leads.none)) probs.appendChild(h('div', { class: 'note' }, `Σελίδες από εξωτερικό AI: ${fmt.num(v.leads.waiting)} περιμένουν έλεγχο · ${fmt.num(v.leads.found)} ήταν το ίδιο προϊόν · ${fmt.num(v.leads.none)} όχι · ${fmt.num(v.leads.failed)} δεν άνοιξαν. `,
          v.leads.waiting ? App.pulse.busyButton(btn('Έλεγχος σελίδων τώρα', { cls: 'sm' }, runLeads), 'job-extai-leads') : null));
        clear(hist);
        if ((v.last || []).length) hist.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τελευταίες απαντήσεις'), h('ul', { class: 'hl-list' }, v.last.map((x) => h('li', null, `${fmt.ago(x.at)} · ${(v.kinds.find((k) => k.id === x.kind) || {}).label || x.kind} · ${x.model}: `, h('b', null, `${x.accepted} δεκτά`), ` · ${x.rejected} απορρίφθηκαν · ${x.skipped} «δεν ξέρω»`)))));
        answered = new Map((v.packs || []).map((x) => [x.id, x.answered]));
        paintDone();
      };
      let answered = new Map();
      const runLeads = () => POST('/api/extai/leads').then((job) => { watchJob(job, { done: () => draw() }); App.pulse.now(); }).catch(fail);

      // ---- the packs: one part, or a whole series in numbered parts ----
      const partRows = new Map();
      function paintDone() { for (const [id, el] of partRows) { const a = answered.get(id); el.classList.toggle('done', !!a); const st = el.querySelector('.ex-st'); if (st) st.textContent = a ? `✓ απαντήθηκε · ${a.accepted} δεκτά · ${a.rejected} όχι · ${a.skipped} «δεν ξέρω»` : 'περιμένει απάντηση'; } }
      function showParts(pk) {
        clear(work); partRows.clear();
        const parts = pk.parts || [pk];
        const sys = pk.kind === 'system';
        const box = h('div', { class: 'panel stack s' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } },
            h('h2', { style: { margin: 0 } }, sys ? 'Prompt επισκευής' : parts.length > 1 ? `Όλα σε ${parts.length} μέρη` : `Πακέτο ${parts[0].id}`),
            h('span', { class: 'faint' }, sys ? `${pk.n} προβλήματα · ${fmt.num(pk.chars)} χαρακτήρες` : `${fmt.pl(fmt.num(pk.n), 'προϊόντα')}${pk.left ? ` · μένουν ${fmt.num(pk.left)} για επόμενη σειρά` : ''}`)),
          sys ? h('p', { class: 'faint', style: { margin: 0 } }, 'Αυτό ΔΕΝ είναι για απάντηση εδώ: δώσ\' το σε AI που γράφει κώδικα (π.χ. Claude Code σε νέα συνεδρία του repository). Περιέχει τα προβλήματα με τα αποδεικτικά, τους κανόνες του καταστήματος και τι πρέπει να παραδώσει. Χωρίς κωδικούς ή μυστικά.')
            : h('p', { class: 'faint', style: { margin: 0 } }, parts.length > 1 ? 'Κάθε μέρος σε ΝΕΑ συνομιλία (ή στην ίδια, ένα-ένα). Τις απαντήσεις τις επικολλάς όλες μαζί στο κουτί «Απαντήσεις» πάνω.' : 'Η απάντηση πάει στο κουτί «Απαντήσεις» πάνω.'),
          h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } }, ...AIS.map(([n, u]) => btn('Άνοιγμα ' + n, { cls: 'ghost sm', icon: 'ext' }, () => App.openUrl(u)))));
        parts.forEach((x, i) => {
          const ta = h('textarea', { class: 'ex-text', readonly: true, rows: parts.length > 1 ? 3 : 10 }, x.text);
          const row = h('div', { class: 'ex-part' },
            h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
              h('div', null, h('b', null, parts.length > 1 ? `Μέρος ${i + 1} / ${parts.length}` : (sys ? 'Κείμενο' : x.id)), h('span', { class: 'faint' }, ` · ${x.n} ${sys ? 'προβλήματα' : 'προϊόντα'} · ${fmt.num(x.chars)} χαρ.`), sys ? null : h('div', { class: 'ex-st faint', style: { fontSize: '12.5px' } }, 'περιμένει απάντηση')),
              btn('Αντιγραφή', { cls: 'sm primary', icon: 'copy' }, () => { Promise.resolve(App.copyText(x.text)).catch(() => ta.select()); row.classList.add('copied'); })),
            ta, x.tooLong ? h('div', { class: 'faint', style: { fontSize: '12.5px' } }, 'Μεγάλο: αν το AI το κόψει, διάλεξε μικρότερο μέγεθος.') : null);
          if (!sys) partRows.set(x.id, row);
          box.appendChild(row);
        });
        work.appendChild(box);
        paintDone();
      }
      async function makePack(kind, o) {
        clear(work).appendChild(h('div', { class: 'panel' }, h('span', { class: 'muted' }, o.all ? 'Ετοιμάζονται όλα τα μέρη…' : 'Ετοιμάζεται…')));
        let pk;
        try { pk = await POST('/api/extai/pack', Object.assign({ kind }, o)); } catch (e) { clear(work).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        if (!main.isConnected) return;
        if (pk.empty) { clear(work).appendChild(h('div', { class: 'note' }, pk.message)); return; }
        if (kind !== 'system') ls.set(KEY_LAST, pk);
        showParts(pk);
      }
      // (the last series made is kept on this device: a refresh does not lose it)
      const drawSeries = () => { const last = ls.get(KEY_LAST); if (last && (last.parts || last.text) && !work.childNodes.length) showParts(last); else paintDone(); };

      function report(box, r) {
        clear(box);
        const leads = (r.accepted || []).filter((a) => a.field === 'lead');
        const props = (r.accepted || []).filter((a) => a.field !== 'lead');
        box.appendChild(h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
          r.packs ? h('span', { class: 'pill' }, `${r.packs.length} πακέτα`) : null,
          h('span', { class: 'pill ok' }, `${props.length} δεκτά`), leads.length ? h('span', { class: 'pill' }, `${leads.length} με σελίδες για έλεγχο`) : null,
          h('span', { class: 'pill ' + (r.rejected.length ? 'crit' : '') }, `${r.rejected.length} απορρίφθηκαν`), h('span', { class: 'pill' }, `${r.skipped} «δεν ξέρω»`), r.unknown ? h('span', { class: 'pill warn' }, `${r.unknown} άγνωστα id`) : null));
        if (props.length) box.appendChild(h('details', { class: 'lv-more', open: props.length <= 30 }, h('summary', null, `Δεκτά (${props.length}) — πάνε στις Διορθώσεις για έγκριση`), h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Προϊόν', 'Πρόταση', 'Γιατί'].map((x) => h('th', null, x)))),
          h('tbody', null, props.map((a) => h('tr', null, h('td', { style: { overflowWrap: 'anywhere' } }, a.name || a.k), h('td', { style: { overflowWrap: 'anywhere' } }, h('b', null, typeof a.to === 'object' && a.to ? a.to.path || JSON.stringify(a.to) : String(a.to))), h('td', { class: 'faint', style: { fontSize: '12.5px' } }, [a.why, a.note].filter(Boolean).join(' · ')))))))));
        if (r.rejected.length) box.appendChild(h('details', { class: 'lv-more', open: r.rejected.length <= 6 }, h('summary', null, `Γιατί απορρίφθηκαν (${r.rejected.length})`), h('ul', { class: 'hl-list' }, r.rejected.map((x) => h('li', null, h('b', null, (x.name || x.k) + ': '), x.why, x.said ? h('span', { class: 'faint' }, ` (έγραψε: «${x.said}»)`) : null)))));
        box.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } },
          r.kind === 'matches' ? btn('Στην Ακρίβεια', { icon: 'arrow' }, () => App.go('learn')) : props.length ? btn('Στις Διορθώσεις (για έγκριση)', { cls: 'primary', icon: 'arrow' }, () => App.go('fixes')) : null,
          leads.length ? App.pulse.busyButton(btn('Έλεγχος σελίδων τώρα', {}, runLeads), 'job-extai-leads') : null));
      }
      await draw();
      drawSeries();
    },
  };
})();
