'use strict';
/**
 * «Καθαρή περιγραφή» (15/12 audit of the real catalogs: 601 descriptions of specialforces.gr carried the hidden code
 * of Google's AI answers — data-hveid, data-sfc-*, <!--TgQPHd…--> comments, ~9 KB each — 44 the data-start/data-end of
 * ChatGPT, 26 Word «mso» styles, and 35 had the AI's citation links «1, 2, 3» to other shops: tactical-corner,
 * bestprice…). The text pasted from an AI answer stays as it is; what the customer never sees, and the links that
 * send the customer to a competitor, go.
 *
 * clean(html, o) → { html, changed, markup: bytes removed, links: [{ host, text, how: 'cut' | 'unlink' }] } — never
 * changes a word of the text, except the citation numbers of an AI answer (a link whose text is only «1» / «2, 3»).
 * o.compSites: Set of sites (util.siteOf) that are competitors / price comparisons (their links lose the link, keep the
 * text); o.keepSites: Set of sites never touched (ours, the suppliers'); o.isOfficial(host): a brand's own site. Links to our own sites, to a brand's site, to a supplier, to anything else stay.
 */
const U = require('./util');

// sites that compare prices: a link there sends the customer to every other shop
const COMPARE = new Set(['skroutz', 'bestprice', 'shopflix', 'glami', 'idealo', 'pricerunner', 'kelkoo']);
// attributes of an AI answer / an editor that the page never needs
const JUNK_ATTR = /\s(?:data-[\w-]+|js(?:action|controller|name|model|uid|data|log|shadow|slot|owner)|aria-(?:describedby|labelledby|owns))(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi;
// class names of Google's answers (short random words: n6owBd awi2gc, pFdXHe) and of Word (MsoNormal)
const JUNK_CLASS = /\sclass=(?:"([^"]*)"|'([^']*)')/gi;
const googleClass = (v) => v.split(/\s+/).filter(Boolean).every((c) => /^Mso/i.test(c) || (/^[A-Za-z0-9_-]{4,8}$/.test(c) && /[A-Z]/.test(c.slice(1)) && /[a-z]/.test(c)) || /^[a-z0-9]{6}$/.test(c) && /\d/.test(c));

function clean(html0, o) {
  const opt = o || {};
  const html = String(html0 || '');
  if (!html) return { html, changed: false, markup: 0, links: [] };
  let out = html;
  // 1. hidden comments (Google: <!--TgQPHd|||…-->, Word: <!--[if gte mso 9]>…<![endif]-->)
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  // 2. attributes nobody sees
  out = out.replace(/<([a-z][a-z0-9]*)\b([^>]*)>/gi, (m, tag, attrs) => {
    let a = attrs.replace(JUNK_ATTR, '');
    a = a.replace(JUNK_CLASS, (cm, v1, v2) => (googleClass(v1 != null ? v1 : v2) ? '' : cm));
    a = a.replace(/\sstyle=(?:"([^"]*)"|'([^']*)')/gi, (sm, v1, v2) => (/mso-/i.test(v1 != null ? v1 : v2) ? '' : sm));
    a = a.replace(/\slang=(?:"[^"]*"|'[^']*')/gi, '');
    return '<' + tag + a.replace(/\s+$/, '') + '>';
  });
  // 3. a <span> / <font> left with nothing on it is only a wrapper
  for (let i = 0; i < 6; i++) {
    const next = out.replace(/<span>([^<]*(?:<(?!\/?span\b)[^<]*)*)<\/span>/gi, '$1');
    if (next === out) break;
    out = next;
  }
  const markup = Buffer.byteLength(html) - Buffer.byteLength(out);
  // 4. links: an AI citation («2», «1, 3») goes; a competitor / a price comparison loses the link, keeps the words
  const links = [];
  const comp = opt.compSites || new Set();
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (m, attrs, inner) => {
    const href = (attrs.match(/href=["']([^"']+)["']/i) || [])[1] || '';
    const host = U.hostOf(href);
    if (!host) return m;
    const site = U.siteOf(host);
    const text = U.collapse(U.decodeEntities(U.stripTags(inner)));
    // (never a link of ours, of a supplier, of a brand's own site — nor a value of a table: «1.2», rel="tag")
    if ((opt.keepSites && opt.keepSites.has(site)) || (opt.isOfficial && opt.isOfficial(host))) return m;
    if (/^\d{1,2}(\s*,\s*\d{1,2})*$/.test(text) && !/\brel=["']?tag/i.test(attrs)) { links.push({ host, text, how: 'cut' }); return ''; }
    if (comp.has(site) || COMPARE.has(site.split('.')[0])) { links.push({ host, text, how: 'unlink' }); return inner; }
    return m;
  });
  out = out.replace(/[ \t]{2,}/g, ' ');
  const changed = out !== html && (markup >= 200 || links.length > 0);
  return { html: changed ? out : html, changed, markup: Math.max(0, markup), links };
}

/** What a proposal says about it, in plain words. */
function whyOf(r) {
  const parts = [];
  if (r.markup >= 200) parts.push(`κρυφό κώδικα από απάντηση AI / Word (${Math.round(r.markup / 1024) || 1} KB που ο πελάτης δεν βλέπει, βαραίνει τη σελίδα)`);
  const cut = r.links.filter((x) => x.how === 'cut'), un = r.links.filter((x) => x.how === 'unlink');
  const hosts = (l) => [...new Set(l.map((x) => U.siteOf(x.host)))].slice(0, 4).join(', ');
  if (cut.length) parts.push(`${cut.length === 1 ? '1 αριθμό-σύνδεσμο' : cut.length + ' αριθμούς-συνδέσμους'} πηγών του AI προς άλλα sites (${hosts(cut)})`);
  if (un.length) parts.push(`${un.length === 1 ? '1 σύνδεσμο' : un.length + ' συνδέσμους'} προς ανταγωνιστές / σύγκριση τιμών (${hosts(un)}) — μένουν οι λέξεις, φεύγει ο σύνδεσμος`);
  return 'Η περιγραφή έχει ' + parts.join(' και ') + '. Το κείμενο μένει ίδιο.';
}

module.exports = { clean, whyOf, COMPARE };
