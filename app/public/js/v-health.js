/* Υγεία καταλόγου — the real state of the whole catalog: counts with their totals, compared with the measurement
   before, and the products behind every figure (29/11 master §12). Nothing is changed from here. */
'use strict';
(function () {
  const { h, clear, btn, fmt, GET, POST, toast, fail, pageHead, sitePill, watchJob } = App;
  const TREND = { better: ['▼ βελτίωση', 'ok'], worse: ['▲ επιδείνωση', 'crit'], same: ['= ίδιο', ''], none: ['πρώτη μέτρηση', ''], unknown: ['δεν μετρήθηκε', 'warn'] };
  const when = (t) => (t ? new Date(t).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—');

  App.views.health = {
    async render(main, p) {
      const head = h('div'), body = h('div', { class: 'stack' }), detail = h('div');
      main.appendChild(head); main.appendChild(body); main.appendChild(detail);
      let open = p.m || '';
      const measure = () => POST('/api/catalog-health/measure', {}).then((job) => {
        toast('Μετράω όλο τον κατάλογο (λίγα δευτερόλεπτα)…');
        watchJob(job, { done: () => { toast('Η μέτρηση έγινε.'); load(); } });
      }).catch(fail);
      const showItems = async (id, label) => {
        open = id; App.keep({ m: id });
        clear(detail);
        let r;
        try { r = await GET('/api/catalog-health/items', { id }); } catch (e) { return fail(e); }
        const list = h('ul', { class: 'hl-list' });
        for (const x of r.items) {
          list.appendChild(h('li', null, sitePill(x.site), ' ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); App.openProduct(x.site, x.id); } }, x.name), x.text ? h('div', { class: 'faint' }, x.text) : null));
        }
        detail.appendChild(h('div', { class: 'panel' }, h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } }, h('h2', { style: { margin: 0 } }, `${label} · ${fmt.num(r.n)}`), btn('Κλείσιμο', { cls: 'sm ghost' }, () => { open = ''; App.keep({ m: '' }); clear(detail); })),
          r.n > r.items.length ? h('p', { class: 'faint' }, `Φαίνονται τα πρώτα ${fmt.num(r.items.length)}.`) : null,
          r.items.length ? list : h('p', { class: 'faint' }, 'Κανένα.')));
        detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      const load = async () => {
        let v;
        try { v = await GET('/api/catalog-health'); } catch (e) { clear(body).appendChild(h('div', { class: 'note crit' }, e.message)); return; }
        clear(head).appendChild(pageHead('Υγεία καταλόγου', 'Η πραγματική εικόνα όλου του καταλόγου και των δύο sites: πόσα προϊόντα έχουν κάθε πρόβλημα, σε σύγκριση με την προηγούμενη μέτρηση. Πάτα ένα νούμερο για να δεις τα προϊόντα. Από εδώ δεν αλλάζει τίποτα.', [
          btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure)]));
        clear(body);
        if (!v.measured) { body.appendChild(h('div', { class: 'panel empty' }, h('h3', null, 'Δεν έχει γίνει μέτρηση ακόμα'), h('p', null, 'Η μέτρηση κοιτά όλα τα προϊόντα από ό,τι ήδη ξέρει το πρόγραμμα (δεν ψάχνει στο internet, δεν αλλάζει τίποτα).'), btn('Νέα μέτρηση', { cls: 'primary', icon: 'sync' }, measure))); return; }
        body.appendChild(h('div', { class: 'note' }, `Μέτρηση ${when(v.at)} · ${fmt.num(v.total)} προϊόντα (και τα δύο sites)` + (v.prevAt ? ` · σύγκριση με ${when(v.prevAt)}` : ' · πρώτη μέτρηση: η σύγκριση φαίνεται από την επόμενη') + (Object.values(v.read || {}).some((x) => !x) ? ' · ⚠ ένα site δεν έχει διαβαστεί: τα νούμερά του λείπουν' : '')));
        const byArea = new Map();
        for (const m of v.metrics) { if (!byArea.has(m.area)) byArea.set(m.area, []); byArea.get(m.area).push(m); }
        for (const [area, ms] of byArea) {
          body.appendChild(h('div', { class: 'panel' }, h('h3', { class: 'hl-area' }, v.areas[area] || area),
            h('div', { class: 'hl-grid' }, ms.map((m) => {
              const t = TREND[m.trend] || TREND.none;
              return h('button', { type: 'button', class: 'hl-tile' + (m.n ? '' : ' zero') + (open === m.id ? ' on' : ''), onclick: () => showItems(m.id, m.label), title: m.error ? 'Δεν μετρήθηκε: ' + m.error : '' },
                h('span', { class: 'hl-n' }, m.n == null ? '—' : fmt.num(m.n), m.n ? h('small', null, ` · ${String(m.pct).replace('.', ',')}%`) : null),
                h('span', { class: 'hl-l' }, m.label),
                h('span', { class: 'hl-t ' + t[1] }, t[0] + (m.before != null && m.trend !== 'same' && m.trend !== 'none' ? ` (ήταν ${fmt.num(m.before)})` : '')));
            }))));
        }
        if (open) { const m = v.metrics.find((x) => x.id === open); if (m) showItems(m.id, m.label); }
      };
      load();
    },
  };
})();
