/* Εξωτερικό AI (2/12): τα ενεργά προβλήματα → ΕΝΑ κείμενο για Claude / ChatGPT / Gemini (αντιγραφή) → η απάντηση
   επικολλάται εδώ → ελέγχεται σημείο-σημείο με τους κανόνες του καταστήματος → ό,τι περνά γίνεται πρόταση στις
   Διορθώσεις (ποτέ έγκριση, ποτέ αλλαγή στα sites). Για ό,τι δεν είναι δεδομένα (σφάλματα, κανόνες που λείπουν):
   «prompt επισκευής» για AI προγραμματισμού. Χωρίς API, χωρίς πληρωμή. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, watchJob } = App;
  const AIS = [['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app']];
  const KIND_ICON = { titles: 'edit', brands: 'check', cats: 'folder', matches: 'market', leads: 'search', system: 'alert' };

  App.views.extai = {
    async render(main) {
      main.appendChild(pageHead('Εξωτερικό AI', 'Δείξε τα ανοιχτά προβλήματα σε ένα δυνατό εξωτερικό AI (Claude, ChatGPT, Gemini — αυτό που ήδη έχεις, χωρίς κόστος). Η απάντησή του ελέγχεται από τους κανόνες του καταστήματος πριν γίνει πρόταση. Τίποτα δεν εγκρίνεται και τίποτα δεν αλλάζει στα sites μόνο του.'));
      main.appendChild(h('div', { class: 'panel ex-steps' },
        ...[['1', 'Πάτα «Φτιάξε πακέτο» σε ένα πρόβλημα'], ['2', '«Αντιγραφή» και επικόλληση στο εξωτερικό AI'], ['3', 'Αντέγραψε ΟΛΗ την απάντησή του και επικόλλησέ τη εδώ'], ['4', '«Έλεγχος»: ό,τι περνά τους κανόνες πάει στις Διορθώσεις για έγκριση']].map(([n, t]) => h('div', { class: 'ex-step' }, h('b', null, n), h('span', null, t)))));
      const probs = h('div', { class: 'stack s' });
      const work = h('div', { class: 'stack s' });
      const hist = h('div');
      main.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τα ενεργά προβλήματα'), h('p', { class: 'faint', style: { margin: '0 0 8px' } }, 'Μετρημένα τώρα από τα πραγματικά δεδομένα. Στέλνονται μόνο όσα το πρόγραμμα ΔΕΝ μπορεί να λύσει μόνο του.'), probs));
      main.appendChild(work);
      main.appendChild(hist);

      const draw = async () => {
        let v;
        try { v = await GET('/api/extai'); } catch (e) { clear(probs).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        clear(probs);
        for (const r of v.rows) {
          const sys = r.id === 'system';
          probs.appendChild(h('div', { class: 'ex-row' + (r.n ? '' : ' none') },
            h('div', { style: { minWidth: 0, flex: 1 } }, h('b', null, r.label), h('div', { class: 'faint', style: { fontSize: '13px' } }, sys ? (r.n ? `${fmt.num(r.n)} προβλήματα που θέλουν αλλαγή λογικής — όχι δεδομένα` : 'Κανένα μετρήσιμο πρόβλημα λογικής τώρα') : r.n ? `${fmt.num(r.n)} ανοιχτά · πακέτα των ${r.per}` : 'Τίποτα ανοιχτό')),
            r.n || sys ? btn(sys ? 'Prompt επισκευής' : 'Φτιάξε πακέτο', { cls: 'sm' + (r.n ? ' primary' : ''), icon: KIND_ICON[r.id] || 'file' }, () => makePack(r.id)) : h('span', { class: 'pill sm ok' }, 'OK')));
          if (sys && (r.items || []).length) probs.appendChild(h('details', { class: 'lv-more' }, h('summary', null, 'Ποια είναι'), h('ul', { class: 'hl-list' }, r.items.map((x) => h('li', null, h('b', null, x.area + ': '), x.text)))));
        }
        if (v.leads && (v.leads.waiting || v.leads.found || v.leads.none)) probs.appendChild(h('div', { class: 'note' }, `Σελίδες από εξωτερικό AI: ${fmt.num(v.leads.waiting)} περιμένουν έλεγχο · ${fmt.num(v.leads.found)} ήταν το ίδιο προϊόν · ${fmt.num(v.leads.none)} όχι · ${fmt.num(v.leads.failed)} δεν άνοιξαν. `,
          v.leads.waiting ? App.pulse.busyButton(btn('Έλεγχος σελίδων τώρα', { cls: 'sm' }, runLeads), 'job-extai-leads') : null));
        clear(hist);
        if ((v.last || []).length) hist.appendChild(h('div', { class: 'panel' }, h('h2', { style: { margin: '0 0 6px' } }, 'Τελευταίες απαντήσεις'), h('ul', { class: 'hl-list' }, v.last.map((x) => h('li', null, `${fmt.ago(x.at)} · ${(v.kinds.find((k) => k.id === x.kind) || {}).label || x.kind} · ${x.model}: `, h('b', null, `${x.accepted} δεκτά`), ` · ${x.rejected} απορρίφθηκαν · ${x.skipped} «δεν ξέρω»`)))));
      };
      const runLeads = () => POST('/api/extai/leads').then((job) => { toast('Το πρόγραμμα ανοίγει και ελέγχει τις σελίδες…'); watchJob(job, { done: () => draw() }); App.pulse.now(); }).catch(fail);

      async function makePack(kind) {
        clear(work).appendChild(h('div', { class: 'panel' }, h('span', { class: 'muted' }, 'Ετοιμάζεται…')));
        let pk;
        try { pk = await POST('/api/extai/pack', { kind }); } catch (e) { clear(work).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        clear(work);
        if (pk.empty) { work.appendChild(h('div', { class: 'note' }, pk.message)); return; }
        const sys = kind === 'system';
        const ta = h('textarea', { class: 'ex-text', readonly: true, rows: 10 }, pk.text);
        work.appendChild(h('div', { class: 'panel stack s' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } },
            h('h2', { style: { margin: 0 } }, sys ? 'Prompt επισκευής' : `Πακέτο ${pk.id}`),
            h('span', { class: 'faint' }, sys ? `${pk.n} προβλήματα · ${fmt.num(pk.chars)} χαρακτήρες` : `${pk.n} προϊόντα${pk.left ? ` · μένουν ${fmt.num(pk.left)} για επόμενα πακέτα` : ''} · ${fmt.num(pk.chars)} χαρακτήρες`)),
          pk.tooLong ? h('div', { class: 'note warn' }, 'Μεγάλο κείμενο: αν το AI το κόψει, φτιάξε μικρότερο πακέτο.') : null,
          sys ? h('p', { class: 'faint', style: { margin: 0 } }, 'Αυτό ΔΕΝ είναι για απάντηση εδώ: δώσ\' το σε AI που γράφει κώδικα (π.χ. Claude Code σε νέα συνεδρία του repository). Περιέχει τα προβλήματα με τα αποδεικτικά, τους κανόνες του καταστήματος και τι πρέπει να παραδώσει (αιτία, διόρθωση, τεστ). Χωρίς κωδικούς ή μυστικά.') : null,
          ta,
          h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } },
            btn('Αντιγραφή', { cls: 'primary', icon: 'copy' }, () => Promise.resolve(App.copyText(pk.text)).catch(() => { ta.select(); })),
            ...AIS.map(([n, u]) => btn('Άνοιγμα ' + n, { cls: 'ghost', icon: 'ext' }, () => App.openUrl(u))))));
        if (sys) return;
        const ans = h('textarea', { class: 'ex-text', rows: 8, placeholder: 'Επικόλλησε εδώ ΟΛΗ την απάντηση του AI (το JSON με "pack" και "answers")' });
        const model = h('input', { type: 'text', placeholder: 'Ποιο AI; (π.χ. Claude Opus, GPT-5)', style: { maxWidth: '260px' } });
        const rep = h('div', { class: 'stack s' });
        work.appendChild(h('div', { class: 'panel stack s' }, h('h2', { style: { margin: 0 } }, 'Η απάντηση του AI'), ans, h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } }, model,
          btn('Έλεγχος & εισαγωγή', { cls: 'primary', icon: 'check' }, (e) => { const b = e.currentTarget; b.disabled = true; POST('/api/extai/answer', { text: ans.value, model: model.value }).then((r) => { b.disabled = false; report(rep, r); draw(); }).catch((err) => { b.disabled = false; fail(err); }); })), rep));
      }
      function report(box, r) {
        clear(box);
        const leads = (r.accepted || []).filter((a) => a.field === 'lead');
        const props = (r.accepted || []).filter((a) => a.field !== 'lead');
        box.appendChild(h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: 'pill ok' }, `${props.length} δεκτά`), leads.length ? h('span', { class: 'pill' }, `${leads.length} με σελίδες για έλεγχο`) : null,
          h('span', { class: 'pill ' + (r.rejected.length ? 'crit' : '') }, `${r.rejected.length} απορρίφθηκαν`), h('span', { class: 'pill' }, `${r.skipped} «δεν ξέρω»`), r.unknown ? h('span', { class: 'pill warn' }, `${r.unknown} άγνωστα id`) : null));
        if (props.length) box.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Προϊόν', 'Πρόταση', 'Γιατί'].map((x) => h('th', null, x)))),
          h('tbody', null, props.map((a) => h('tr', null, h('td', { style: { overflowWrap: 'anywhere' } }, a.name || a.k), h('td', { style: { overflowWrap: 'anywhere' } }, h('b', null, typeof a.to === 'object' && a.to ? a.to.path || JSON.stringify(a.to) : String(a.to))), h('td', { class: 'faint', style: { fontSize: '12.5px' } }, [a.why, a.note].filter(Boolean).join(' · '))))))));
        if (r.rejected.length) box.appendChild(h('details', { class: 'lv-more', open: r.rejected.length <= 6 }, h('summary', null, `Γιατί απορρίφθηκαν (${r.rejected.length})`), h('ul', { class: 'hl-list' }, r.rejected.map((x) => h('li', null, h('b', null, (x.name || x.k) + ': '), x.why, x.said ? h('span', { class: 'faint' }, ` (έγραψε: «${x.said}»)`) : null)))));
        box.appendChild(h('div', { class: 'row tight', style: { flexWrap: 'wrap', gap: '6px' } },
          r.kind === 'matches' ? btn('Στην Ακρίβεια', { icon: 'arrow' }, () => App.go('learn')) : props.length ? btn('Στις Διορθώσεις (για έγκριση)', { cls: 'primary', icon: 'arrow' }, () => App.go('fixes')) : null,
          leads.length ? App.pulse.busyButton(btn('Έλεγχος σελίδων τώρα', {}, runLeads), 'job-extai-leads') : null,
          btn('Επόμενο πακέτο', { cls: 'ghost' }, () => makePack(r.kind))));
      }
      await draw();
    },
  };
})();
