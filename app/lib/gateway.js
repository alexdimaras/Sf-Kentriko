'use strict';
// SF Κέντρο — the program lives on the shop's PC; the cloud (Render) is only its FIXED DOOR for the phone (29/11:
// «με βολεύει ο υπολογιστής, απλά θα ήθελα να τα βλέπω και από το κινητό»).
//
// The PC (lib/localapp.js) writes every 2 minutes, through the database, «I am the program, my phone link is …»
// (`pc-primary`). The cloud, when it starts and finds that, does NOT run a second program on the same data (no queue,
// no research, no writes — and almost no outgoing traffic): it answers every address with a small page that sends
// the phone to the PC's current link (it changes at every start of the PC; the cloud's address never does).
// The PC switched off → the page says so (and tries again by itself). SFK_GATEWAY=0 on the cloud: the full program again.
const KEY = 'pc-primary';            // { mode: 'pc', phone, at, host }
const FRESH_MS = 5 * 60000;          // a sign older than this = the PC is off / without internet now
const KEEP_DAYS = 30;                // a PC not seen for a month: the cloud is the program again
// (only a link of the Cloudflare tunnel or a name we know is ever followed — never an address written into the data)
const SAFE = /^https:\/\/([a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.(specialforces\.gr|stratiotikaeidi\.gr))\/?$/i;

/** On the PC: «I am the program, here is my phone link» (every 2′, only from the launcher's window-less program). */
function beat() {
  const la = require('./localapp');
  if (!la.isLocal()) return null;
  const phone = la.phoneLink();
  const row = { mode: 'pc', phone: SAFE.test(phone) ? phone : '', at: new Date().toISOString(), host: require('os').hostname().slice(0, 40) };
  try { require('./store').write(KEY, row); } catch (_) { /* next time */ }
  return row;
}
let beatT = null;
function startBeat() { if (beatT) return; beat(); beatT = setInterval(beat, 2 * 60000); beatT.unref(); }

/** On the cloud: is the PC the program? (a sign of the last month) */
function shouldGateway(sign) {
  if (process.env.SFK_GATEWAY === '0' || require('./localapp').isLocal()) return false;
  const s = sign || require('./store').read(KEY, null);
  return !!(s && s.mode === 'pc' && Date.now() - new Date(s.at).getTime() < KEEP_DAYS * 864e5);
}
let current = null;
/** The sign, read again from the database every minute (the PC's link changes at every start). */
async function refresh() {
  try {
    const url = String(process.env.SFK_DATABASE_URL || '').trim();
    if (!url) return current;
    const db = require('./db');
    const pool = await db.connect(url);
    const d = await db.docGet(pool, KEY + '.json');
    if (d && d.text) current = JSON.parse(d.text);
  } catch (_) { /* the last one known */ }
  return current;
}
function start(sign) { current = sign || require('./store').read(KEY, null); setInterval(() => { refresh().catch(() => {}); }, 60000).unref(); }

const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** The page of the door: to the PC now, or «the PC is off» (and again by itself in 30″). */
function page(sign) {
  const s = sign || current || {};
  const fresh = s.at && Date.now() - new Date(s.at).getTime() < FRESH_MS;
  const ok = fresh && SAFE.test(String(s.phone || ''));
  const when = s.at ? new Date(s.at).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const body = ok
    ? `<h1>SF Κέντρο</h1><p>Ανοίγει ο υπολογιστής του μαγαζιού…</p><p><a class="b" href="${esc(s.phone)}">Άνοιγμα</a></p><script>location.replace(${JSON.stringify(s.phone)})</script>`
    : `<h1>SF Κέντρο</h1><p><b>Ο υπολογιστής του μαγαζιού δεν απαντά τώρα</b> (κλειστός ή χωρίς internet).</p><p class="f">Τελευταίο σήμα: ${esc(when)}${s.host ? ' · ' + esc(s.host) : ''}. Η σελίδα ξαναδοκιμάζει μόνη της.</p><script>setTimeout(function(){location.reload()},30000)</script>`;
  return `<!doctype html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SF Κέντρο</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#eef0ea;color:#1d2a1f}main{max-width:420px;padding:24px;text-align:center}h1{font-size:24px}.b{display:inline-block;background:#3c6e47;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:600}.f{color:#667}</style></head><body><main>${body}</main></body></html>`;
}

module.exports = { KEY, FRESH_MS, SAFE, beat, startBeat, shouldGateway, refresh, start, page, current: () => current };
