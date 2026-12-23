/* Σήμερα — today's task list */
'use strict';
(function () {
  const { h, btn, fmt, GET, POST, go, fail, modal, dlgHead, startSync, siteName, sitePill } = App;

  function runAction(a, t) {
    if (!a) return;
    if (a.kind === 'sync') return startSync();
    if (a.kind === 'check') return go('checks', { open: a.id });
    if (a.kind === 'old-exports') return oldExports();
    if (a.kind === 'view') return go(a.view, Object.assign({}, a.tab ? { tab: a.tab } : {}, a.id ? { id: a.id } : {}, a.f ? { f: a.f } : {}, a.group ? { group: a.group } : {}));
    void t;
  }

  // (23/12) the old correction files that would erase fields, and the products that look hurt on the site now
  async function oldExports() {
    let d;
    try { d = await GET('/api/fixes/old-exports'); } catch (e) { return fail(e); }
    const row = (x) => h('div', { class: 'file-row' }, h('div', { class: 'file-t' }, h('b', null, x.name || `Προϊόν #${x.id}`), h('div', { class: 'faint' }, `${siteName(x.site)} · ${x.what}`)), App.backendBtn(x.site, x.id));
    modal.open(h('div', null,
      dlgHead('Παλιά αρχεία διορθώσεων', 'Φτιάχτηκαν πριν τη διόρθωση της 23/12/2026'),
      h('div', { class: 'note warn' }, h('b', null, 'Μην τα ανεβάσεις.'), ' Έχουν κενά κελιά, και το WooCommerce σβήνει ό,τι βρίσκει κενό. Τα νέα αρχεία βγαίνουν ένα για κάθε είδος αλλαγής και δεν σβήνουν τίποτα.'),
      d.hurt.length ? h('div', null, h('h3', { style: { fontSize: '15px', margin: '14px 0 4px' } }, `Θέλουν έλεγχο (${fmt.num(d.hurt.length)})`), h('p', { class: 'faint' }, 'Ήταν μέσα σε τέτοιο αρχείο και τώρα κάτι λείπει στο site. Ίσως υπάρχει άλλος λόγος: άνοιξέ τα στο WordPress και δες.'), h('div', { class: 'file-list' }, d.hurt.slice(0, 200).map(row)))
        : h('p', null, 'Σε όσα από αυτά τα προϊόντα διαβάστηκαν ξανά μετά το αρχείο δεν φαίνεται να άδειασε κάτι.'),
      h('details', { class: 'gate-part' }, h('summary', null, `Τα αρχεία (${fmt.num(d.files.length)})`), h('ul', { class: 'gate-list' }, d.files.map((f) => h('li', null, h('span', { class: 'mono' }, f.name), ` · ${fmt.dateTime(f.at)} · ${fmt.pl(fmt.num(f.products), 'προϊόντα')} · σβήνει: ${f.columns.join(', ')}`)))),
      h('div', { class: 'dlg-foot' }, btn('Κλείσιμο', {}, () => modal.close()),
        btn('Το είδα', { cls: 'primary' }, () => POST('/api/fixes/old-exports/seen').then(() => { modal.close(); App.kept.forget(/^\/api\/dashboard\b/); go('today'); }).catch(fail)))), { wide: false });
  }

  const KIND = { research: 'Έρευνα', prices: 'Τιμές', brands: 'Μάρκες', ai: 'AI', decisions: 'Αποφάσεις', jobs: 'Εργασία', program: 'Πρόγραμμα' };
  const dayName = (k) => { const t = new Date(k + 'T12:00:00'); const s = t.toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'short' }); return s; };
  async function drawJournal(box, day) {
    let j;
    try { j = await GET('/api/journal' + (day ? '?day=' + encodeURIComponent(day) : '')); } catch (_) { return; }
    box.textContent = '';
    const isToday = j.day === j.today;
    const pick = j.days.length > 1 ? h('select', { class: 'journal-day', 'aria-label': 'Ημέρα', onchange: (e) => drawJournal(box, e.target.value) },
      j.days.map((x) => h('option', { value: x.day, selected: x.day === j.day ? '' : null }, (x.day === j.today ? 'Σήμερα' : dayName(x.day)) + (x.total ? ` · ${fmt.num(x.total)}` : '')))) : null;
    box.appendChild(h('div', { class: 'section-title' }, h('h2', null, isToday ? 'Τι έκανε σήμερα το πρόγραμμα' : 'Τι έκανε το πρόγραμμα ' + dayName(j.day)), pick || h('span', { class: 'faint' }, 'ημερολόγιο κάθε μέρας')));
    if (isToday && j.resume && j.resume.length) {
      box.appendChild(h('div', { class: 'journal-resume' },
        h('b', null, 'Συνεχίζουν από εκεί που έμειναν'),
        h('span', { class: 'faint' }, ' — αν κλείσει το πρόγραμμα, ξεκινούν ξανά μόνα τους στο επόμενο άνοιγμα (το «Σταμάτα» τα σβήνει)'),
        h('ul', null, j.resume.map((r) => h('li', null, r.label, r.total ? h('span', { class: 'faint' }, ` · μένουν ${fmt.num(r.left)} από ${fmt.num(r.total)}`) : null, r.restarts ? h('span', { class: 'faint' }, ` · συνέχισε ${fmt.plural(r.restarts, 'φορά', 'φορές')} μετά από κλείσιμο`) : null)))));
    }
    if (!j.counts.length && !j.lines.length) { box.appendChild(h('div', { class: 'panel empty' }, h('p', null, 'Τίποτα καταγραμμένο ακόμα για αυτή τη μέρα.'))); return; }
    if (j.counts.length) box.appendChild(h('div', { class: 'journal-counts', role: 'list' }, j.counts.map((c) => h('div', { role: 'listitem' }, h('b', null, fmt.num(c.n)), h('span', null, c.label)))));
    if (j.lines.length) {
      box.appendChild(h('details', { class: 'journal-lines' }, h('summary', null, `Αναλυτικά (${fmt.plural(j.lines.length, 'γραμμή', 'γραμμές')})`),
        h('ul', null, j.lines.map((l) => h('li', { class: l.lvl ? 'warn' : '' }, h('time', null, new Date(l.at).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })), h('span', { class: 'journal-kind' }, KIND[l.k] || l.k), h('span', null, l.t))))));
    }
  }

  App.views.today = {
    async render(main) {
      const d = await App.refreshBadges() || await GET('/api/dashboard');
      const now = new Date();
      const day = now.toLocaleDateString('el-GR', { weekday: 'long' });
      const date = now.toLocaleDateString('el-GR', { day: 'numeric', month: 'long' });
      const k = d.kpi;
      main.appendChild(h('div', { class: 'today-head' },
        h('div', null,
          h('div', { class: 'today-date' }, day.charAt(0).toUpperCase() + day.slice(1) + ' ' + date),
          h('div', { class: 'today-sub' }, d.tasks.length ? `${fmt.plural(d.tasks.length, 'εκκρεμότητα', 'εκκρεμότητες')} για σήμερα, η πιο σημαντική πρώτη.` : 'Δεν υπάρχει τίποτα επείγον. Καλή δουλειά.')),
        h('div', { class: 'ledger', role: 'list' },
          h('div', { role: 'listitem' }, h('b', null, fmt.num(k.sf)), h('span', null, siteName('sf'))),
          h('div', { role: 'listitem' }, h('b', null, fmt.num(k.st)), h('span', null, siteName('st'))),
          h('div', { role: 'listitem' }, h('b', null, fmt.num(k.both)), h('span', null, 'Και στα δύο')),
          h('div', { role: 'listitem', class: k.critical ? 'crit' : '' }, h('b', null, fmt.num(k.critical + k.high)), h('span', null, 'Σοβαρά θέματα')))));

      // each site by itself: when it was read, how many products, whether the reading finished or failed.
      // On top only when a site needs attention; when both are fine, a quiet line under the day's work.
      const readsBad = ['sf', 'st'].some((x) => !['ok', 'running'].includes(App.readInfo(x).state));
      if (readsBad) main.appendChild(App.readsCard());

      const list = h('div', { class: 'tasks' });
      for (const t of d.tasks) {
        list.appendChild(h('div', { class: 'task ' + t.level },
          h('div', { class: 'bar' }),
          h('div', null, h('h3', null, t.title, t.site ? h('span', { class: 'site-tag' }, sitePill(t.site)) : null), t.text ? h('p', null, t.text) : null),
          t.action ? btn(t.action.label, { cls: t.level === 'start' || t.level === 'critical' ? 'primary' : '' }, () => runAction(t.action, t)) : null));
      }
      if (!d.tasks.length) list.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Όλα εντάξει'), h('p', null, 'Πάτα «Ανάγνωση από τα sites» αριστερά όταν αλλάξουν προϊόντα, για να ξαναγίνουν οι έλεγχοι.')));
      main.appendChild(list);
      // (10/12 «όχι το ίδιο πράγμα πιο κάτω») readings that went well are already in the side menu: here only when something is wrong

      // (14/12 «να καταγράφει κάθε μέρα τι κάνει» + «να θυμάται … και συνεχίζει») the program's own day, and what goes on
      //  after a close; loaded after the tasks, so the first look never waits for it
      const jbox = h('div', { class: 'journal' });
      main.appendChild(jbox);
      drawJournal(jbox, '');
      if (d.history && d.history.length) {
        main.appendChild(h('div', { class: 'section-title' }, h('h2', null, 'Τι άλλαξε στα sites'), h('span', { class: 'faint' }, 'σε σχέση με την προηγούμενη ανάγνωση')));
        const hist = h('div', { class: 'history' });
        for (const e of d.history) {
          const c = e.counts || {};
          const parts = [];
          if (c.added) parts.push(fmt.plural(c.added, 'νέο', 'νέα'));
          if (c.removed) parts.push(fmt.plural(c.removed, 'αφαιρέθηκε', 'αφαιρέθηκαν'));
          if (c.priceChanged) parts.push(fmt.plural(c.priceChanged, 'αλλαγή τιμής', 'αλλαγές τιμής'));
          if (c.renamed) parts.push(fmt.plural(c.renamed, 'αλλαγή τίτλου', 'αλλαγές τίτλου'));
          hist.appendChild(h('details', null,
            h('summary', null, sitePill(e.site), ' ', fmt.dateTime(e.at), ' — ', parts.length ? parts.join(', ') : 'καμία αλλαγή'),
            parts.length ? h('ul', null,
              (e.added || []).slice(0, 40).map((x) => h('li', null, 'Νέο: ' + x.name)),
              (e.removed || []).slice(0, 40).map((x) => h('li', null, 'Αφαιρέθηκε: ' + x.name)),
              (e.priceChanged || []).slice(0, 60).map((x) => h('li', null, `${x.name}: ${fmt.money(x.from)} → ${fmt.money(x.to)}`)),
              (e.renamed || []).slice(0, 40).map((x) => h('li', null, `«${x.from}» → «${x.to}»`))) : null));
        }
        main.appendChild(hist);
      }
    },
  };
})();
