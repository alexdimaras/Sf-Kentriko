'use strict';
// SF Κέντρο — the products that are ALREADY variable, and the duplicates of the whole catalog (29/11 master §4).
//
// lib/families.js proposes families of SEPARATE products (one model in several colours, each a product of its own).
// This looks at what is already a family on the site — a variable product and its variations — and at the catalog as
// a whole, from what was read from the site only (nothing is searched, nothing is written):
//   · a variable product without variations · variations without a size / colour of their own
//   · the same size / colour twice in one product
//   · the same code on two variations, or on two products · a code of a variation equal to another product's
//   · an EAN with a wrong check digit · the same EAN twice
//   · several colours, the same photo on each (or none) — the customer sees the wrong colour
//   · a variation in stock without price · prices of one product far apart
//   · the same title twice (probably the same product entered twice)
// Each finding has a level: crit (wrong data on the site) · warn (probably wrong, a person looks) · info (missing).
// Nothing is merged or changed here: a family of separate products goes through lib/families.js (proof + approval).
const U = require('./util');

const COLOUR_ATTR = /χρ[ωώ]μα|colou?r|farbe|couleur|απόχρωση|σχέδιο|pattern|camo/i;
const SIZE_ATTR = /μέγεθος|μεγεθος|size|νούμερο|grösse|taille|μήκος|length/i;

function gtinOk(v) {
  const g = String(v || '').replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(g.length)) return false;
  let s = 0;
  for (let i = 0; i < g.length - 1; i++) s += Number(g[g.length - 2 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (s % 10)) % 10 === Number(g[g.length - 1]);
}
/** «Χρώμα: Μαύρο, Μέγεθος: XL» → { colour: 'ΜΑΥΡΟ', size: 'XL', key: 'ΧΡΩΜΑ=ΜΑΥΡΟ|ΜΕΓΕΘΟΣ=XL' } */
function labelOf(v) {
  const parts = String(v.varLabel || '').split(/,\s*(?=[^,:]+:)/).map((x) => x.split(/:\s*/)).filter((x) => x.length >= 2);
  let colour = '', size = '';
  for (const [n, val] of parts) {
    if (!colour && COLOUR_ATTR.test(n)) colour = U.foldKey(val);
    else if (!size && SIZE_ATTR.test(n)) size = U.foldKey(val);
  }
  const key = parts.map(([n, val]) => U.foldKey(n) + '=' + U.foldKey(val)).sort().join('|');
  return { colour, size, key, any: parts.length > 0 };
}
const imgKey = (u) => String(u || '').replace(/\?.*$/, '').replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, '').toLowerCase();

/**
 * A site's catalog → { site, checked, variable, issues: [{ id, name, level, kind, text, ids? }], counts: { kind: n },
 * products: Map(id → [issues]) }. `products` (optional) = the catalog's products (tests).
 */
function audit(site, productsIn) {
  const products = productsIn || require('./catalog').load(site).products || [];
  const byParent = new Map();
  const tops = [];
  for (const p of products) {
    if (p.type === 'variation') { const l = byParent.get(p.parent) || byParent.set(p.parent, []).get(p.parent); l.push(p); } else tops.push(p);
  }
  const issues = [];
  const add = (p, level, kind, text, extra) => issues.push(Object.assign({ id: p.id, name: p.name, level, kind, text }, extra || {}));
  let variable = 0;
  // the codes and EANs of the whole site: who carries each (a product, or a variation of a product)
  const skus = new Map(), eans = new Map();
  const own = (code, who, map) => { if (!code) return; const k = U.normSku(code); if (!k || k.length < 3) return; const l = map.get(k) || map.set(k, []).get(k); l.push(who); };
  for (const p of tops) {
    const vars = byParent.get(p.id) || [];
    if (p.type === 'variable') {
      variable++;
      if (!vars.length) add(p, 'crit', 'no-variations', 'Μεταβλητό προϊόν χωρίς καμία παραλλαγή: στο site δεν αγοράζεται.');
      const keys = new Map();
      const colourImgs = new Map();
      let noLabel = 0, noPrice = 0, noSku = 0, noEan = 0;
      const prices = [];
      for (const v of vars) {
        const L = labelOf(v);
        if (!L.any) noLabel++;
        else { const k = keys.get(L.key) || keys.set(L.key, []).get(L.key); k.push(v.id); }
        if (L.colour) { const s = colourImgs.get(L.colour) || colourImgs.set(L.colour, new Set()).get(L.colour); if (v.image) s.add(imgKey(v.image)); }
        if (v.inStock !== false && !(Number(v.price) > 0)) noPrice++;
        if (Number(v.price) > 0) prices.push(Number(v.price));
        if (!String(v.sku || '').trim()) noSku++;
        if (v.ean) { if (!gtinOk(v.ean)) add(p, 'crit', 'bad-ean', `Παραλλαγή «${v.varLabel || v.id}»: το EAN ${v.ean} δεν έχει σωστό ψηφίο ελέγχου.`, { vid: v.id }); }
        else noEan++;
        own(v.sku, { pid: p.id, vid: v.id, label: v.varLabel || '' }, skus);
        if (v.ean) own(String(v.ean).replace(/\D/g, ''), { pid: p.id, vid: v.id, label: v.varLabel || '' }, eans);
      }
      for (const [, ids] of keys) if (ids.length > 1) add(p, 'crit', 'dup-variation', `Ίδιο μέγεθος / χρώμα σε ${ids.length} παραλλαγές («${(vars.find((v) => v.id === ids[0]) || {}).varLabel || ''}»): ο πελάτης βλέπει δύο φορές την ίδια επιλογή.`, { ids });
      if (noLabel) add(p, 'warn', 'no-label', `${noLabel} ${noLabel === 1 ? 'παραλλαγή' : 'παραλλαγές'} χωρίς μέγεθος / χρώμα («οποιοδήποτε»).`);
      if (noPrice) add(p, 'crit', 'no-price', `${noPrice} ${noPrice === 1 ? 'παραλλαγή διαθέσιμη' : 'παραλλαγές διαθέσιμες'} χωρίς τιμή.`);
      if (prices.length >= 2 && Math.max(...prices) > 3 * Math.min(...prices)) add(p, 'warn', 'price-spread', `Τιμές παραλλαγών από ${Math.min(...prices)} € έως ${Math.max(...prices)} €: έλεγξε ότι δεν είναι λάθος.`);
      // several colours: each should show its own photo (else the customer chooses olive and sees black)
      if (colourImgs.size >= 2) {
        const withImg = [...colourImgs.values()].filter((s) => s.size);
        const all = new Set(withImg.flatMap((s) => [...s]));
        if (!withImg.length) add(p, 'warn', 'colour-no-photo', `${colourImgs.size} χρώματα, καμία παραλλαγή με δική της φωτογραφία.`);
        else if (all.size === 1 && withImg.length >= 2) add(p, 'crit', 'colour-same-photo', `${withImg.length} διαφορετικά χρώματα δείχνουν την ίδια φωτογραφία.`);
        else if (withImg.length < colourImgs.size) add(p, 'info', 'colour-some-photo', `${colourImgs.size - withImg.length} από ${colourImgs.size} χρώματα χωρίς δική τους φωτογραφία.`);
      }
      if (vars.length && noSku === vars.length && !p.sku) add(p, 'info', 'no-codes', 'Ούτε το προϊόν ούτε οι παραλλαγές του έχουν κωδικό.');
      if (vars.length && noEan === vars.length && vars.length > 1) add(p, 'info', 'no-eans', `Καμία από τις ${vars.length} παραλλαγές δεν έχει EAN.`);
    }
    own(p.sku, { pid: p.id, vid: 0, label: '' }, skus);
    if (p.ean) { own(String(p.ean).replace(/\D/g, ''), { pid: p.id, vid: 0, label: '' }, eans); if (!gtinOk(p.ean)) add(p, 'crit', 'bad-ean', `Το EAN ${p.ean} δεν έχει σωστό ψηφίο ελέγχου.`); }
  }
  // one code / one EAN on two different things (two products, or two variations)
  const byId = new Map(tops.map((p) => [p.id, p]));
  for (const [map, what] of [[skus, 'κωδικός'], [eans, 'EAN']]) {
    for (const [code, who] of map) {
      if (who.length < 2) continue;
      const pids = [...new Set(who.map((w) => w.pid))];
      // (a variation that keeps its product's code — «one code» — is not a second owner)
      const real = who.filter((w) => !(w.vid && byId.get(w.pid) && U.normSku(byId.get(w.pid).sku || '') === code && what === 'κωδικός'));
      if (real.length < 2) continue;
      const p = byId.get(pids[0]);
      if (!p) continue;
      add(p, 'crit', what === 'EAN' ? 'dup-ean' : 'dup-sku', `Ο ίδιος ${what} ${code} σε ${real.length} ${pids.length > 1 ? 'προϊόντα / παραλλαγές' : 'παραλλαγές του ίδιου προϊόντος'}: ${pids.slice(0, 4).map((id) => (byId.get(id) || {}).name || id).join(' · ')}.`, { ids: pids, code });
    }
  }
  // the same title twice (folded): probably entered twice
  const titles = new Map();
  for (const p of tops) { const k = U.foldKey(p.name || '').replace(/\s+/g, ' ').trim(); if (k.length < 6) continue; const l = titles.get(k) || titles.set(k, []).get(k); l.push(p); }
  for (const [, l] of titles) if (l.length > 1) add(l[0], 'warn', 'dup-title', `Ο ίδιος τίτλος σε ${l.length} προϊόντα (#${l.map((x) => x.id).join(', #')}): πιθανώς το ίδιο προϊόν καταχωρήθηκε δύο φορές.`, { ids: l.map((x) => x.id) });
  const counts = {};
  for (const x of issues) counts[x.kind] = (counts[x.kind] || 0) + 1;
  const per = new Map();
  for (const x of issues) { const l = per.get(x.id) || per.set(x.id, []).get(x.id); l.push(x); }
  return { site, checked: tops.length, variable, issues, counts, products: per };
}

const KINDS = {
  'no-variations': 'Μεταβλητό χωρίς παραλλαγές', 'dup-variation': 'Διπλή παραλλαγή', 'no-label': 'Παραλλαγή χωρίς μέγεθος/χρώμα', 'no-price': 'Παραλλαγή χωρίς τιμή',
  'price-spread': 'Μεγάλη απόκλιση τιμών', 'colour-no-photo': 'Χρώματα χωρίς φωτογραφία', 'colour-same-photo': 'Ίδια φωτογραφία σε άλλα χρώματα', 'colour-some-photo': 'Χρώματα χωρίς δική τους φωτογραφία',
  'no-codes': 'Χωρίς κανέναν κωδικό', 'no-eans': 'Παραλλαγές χωρίς EAN', 'bad-ean': 'EAN με λάθος ψηφίο ελέγχου', 'dup-sku': 'Ίδιος κωδικός σε δύο', 'dup-ean': 'Ίδιο EAN σε δύο', 'dup-title': 'Ίδιος τίτλος (πιθανό διπλότυπο)',
};

module.exports = { audit, labelOf, gtinOk, KINDS };
