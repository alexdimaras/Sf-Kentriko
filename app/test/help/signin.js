'use strict';
// The tests come in as this computer's browser does: no password (lib/devices.js). → the headers of every next request
async function signIn(base) {
  const r = await fetch(base + '/api/session', { headers: { 'X-Client': 'test' } });
  const d = await r.json();
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  if (!d.user) console.log('  (no user) ' + r.status + ' ' + JSON.stringify(d).slice(0, 400));
  return { status: r.status, user: d.user, csrf: d.csrf, cookie, raw: r.headers.get('set-cookie') || '', H: { Cookie: cookie, 'X-SFK': d.csrf, 'Content-Type': 'application/json' } };
}
/** Another device (as it comes through the tunnel), let in by `H` (someone who is already in) → its own headers. */
async function admit(base, H, role, ip) {
  const from = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || '198.51.100.20' };
  const q = await (await fetch(base + '/api/device/ask', { method: 'POST', headers: from, body: '{}' })).json();
  await fetch(base + '/api/devices/decide', { method: 'POST', headers: H, body: JSON.stringify({ id: q.id, yes: true, role }) });
  const r = await fetch(base + '/api/device/look', { method: 'POST', headers: from, body: JSON.stringify({ id: q.id, secret: q.secret }) });
  const d = await r.json();
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { state: d.state, user: d.user, H: { Cookie: cookie, 'X-SFK': d.csrf, 'Content-Type': 'application/json', 'CF-Connecting-IP': from['CF-Connecting-IP'] } };
}
module.exports = { signIn, admit };
