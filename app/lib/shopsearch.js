'use strict';
// SF Κέντρο — the search INSIDE a shop, without a search engine (29/11, έρευνα v2 «στάδιο 2»).
//
// Why: the speed of the research is the pace of the search engines (~3.000 searches an hour on Bing for the whole
// computer). A shop that has shown the same products of a brand again and again (proven by EAN / code) is asked
// directly — through the search its own site offers to everyone — and that costs no search of an engine:
//   · WooCommerce: the Store API (`/wp-json/wc/store/v1/products?search=…`, public, the same the shop's pages use)
//   · Shopify:     the search suggestions (`/search/suggest.json?q=…&resources[type]=product`)
// What comes back is only a list of ADDRESSES of product pages: they are read and compared exactly like the pages an
// engine brings (lib/codefind.js) — a page is «the same product» only by its proof, never because the shop said so.
// Polite: one request per shop at a time for the whole computer (the same permits as its pages), a shop that has no
// such search is remembered as «none» (not asked again for a day), never more than 8 results.
const http = require('./http');
const U = require('./util');

const NONE_MS = 24 * 3600e3;
// (25/12) a shop that asks for a slower pace (429, Cloudflare 1015 — seen on hardgearhellas.gr after a few searches) is
// left alone for half an hour, its pages too: before, its search went on asking for every product
const REST_MS = 30 * 60000;
const rests = new Map(); // host → until
const restKey = (h) => String(h || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
function resting(host) { const t = rests.get(restKey(host)); if (!t) return false; if (t > Date.now()) return true; rests.delete(restKey(host)); return false; }
const platforms = new Map(); // host → { kind: 'woo' | 'woo-old' | 'shopify' | 'none', at }

// (a host, or — the tests' local shops — a base address with its scheme)
const baseOf = (host) => (/^https?:\/\//.test(host) ? host.replace(/\/+$/, '') : 'https://' + host);
const abs = (host, u) => { try { return new URL(u, baseOf(host) + '/').toString(); } catch (_) { return ''; } };
const clean = (s) => U.collapse(String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"')).slice(0, 160);

const KINDS = {
  woo: { url: (host, q) => `${baseOf(host)}/wp-json/wc/store/v1/products?per_page=8&search=${encodeURIComponent(q)}`, parse: (host, j) => (Array.isArray(j) ? j.map((p) => ({ url: abs(host, p.permalink || ''), title: clean(p.name), sku: String(p.sku || '').slice(0, 60) })) : null) },
  'woo-old': { url: (host, q) => `${baseOf(host)}/wp-json/wc/store/products?per_page=8&search=${encodeURIComponent(q)}`, parse: (host, j) => KINDS.woo.parse(host, j) },
  shopify: { url: (host, q) => `${baseOf(host)}/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=8`, parse: (host, j) => { const p = j && j.resources && j.resources.results && j.resources.results.products; return Array.isArray(p) ? p.map((x) => ({ url: abs(host, String(x.url || '').split('?')[0]), title: clean(x.title) })) : null; } },
};
const ORDER = ['woo', 'woo-old', 'shopify'];

async function permit(host) {
  if (process.env.SFK_RUNNER && process.send) await require('./supplierfind').askPermit('site:' + U.siteOf(host));
}
async function ask(kind, host, q, signal) {
  await permit(U.hostOf(baseOf(host)));
  const r = await http.getJson(KINDS[kind].url(host, q), { retries: 0, timeout: 15000, signal });
  return KINDS[kind].parse(host, r.json);
}

/**
 * The product pages a shop's own search gives for `q` → { kind, list: [{ url, title }] } (kind 'none': the shop has no
 * public search of these kinds — remembered for a day). Never throws for a shop that refuses: { kind, list: [], error }.
 */
async function find(host0, q, o) {
  const raw = String(host0 || '').trim();
  const host = /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, '') : raw.toLowerCase().replace(/^www\./, '');
  const key = host.replace(/^https?:\/\//, '');
  const opts = o || {};
  if (!host || !q) return { kind: 'none', list: [] };
  if (resting(key)) return { kind: '', list: [], error: 'το κατάστημα ζήτησε πιο αργό ρυθμό: ξεκουράζεται για μισή ώρα' };
  const known = platforms.get(key);
  if (known && known.kind === 'none' && Date.now() - known.at < NONE_MS) return { kind: 'none', list: [] };
  const tryKinds = known && known.kind !== 'none' ? [known.kind] : ORDER;
  let lastErr = '';
  for (const kind of tryKinds) {
    try {
      const list = await ask(kind, host, q, opts.signal);
      if (!list) continue;
      platforms.set(key, { kind, at: Date.now() });
      const seen = new Set();
      const own = U.hostOf(baseOf(host)).replace(/^www\./, '');
      return { kind, list: list.filter((x) => /^https?:\/\//.test(x.url) && U.hostOf(x.url).replace(/^www\./, '') === own && !seen.has(x.url) && seen.add(x.url)).slice(0, 8) };
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw e;
      lastErr = String(e.message || e).slice(0, 140);
      // a shop that answers 429 / 5xx now may have the search: not «none», only not now
      if (e.status === 429 || (e.cf && e.cf.kind === 'rate')) rests.set(restKey(key), Date.now() + REST_MS);
      if (e.status === 429 || e.status >= 500) return { kind: known ? known.kind : '', list: [], error: lastErr };
    }
  }
  platforms.set(key, { kind: 'none', at: Date.now() });
  return { kind: 'none', list: [], error: lastErr };
}

module.exports = { resting, reset: () => { rests.clear(); platforms.clear(); }, find, platforms, KINDS, NONE_MS };
