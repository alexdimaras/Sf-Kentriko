/* Start-up */
'use strict';
(async function () {
  App.applyTheme();
  App.shell();
  let started = false, other = false;
  const start = async () => {
    if (started) return;
    started = true;
    window.addEventListener('hashchange', () => App.route());
    await App.route();
    App.startSaveSign();
  };
  try {
    if (App.MODE === 'server') {
      // shared program: who we are is checked first — this computer is let in at once, a new device asks (lib/devices.js).
      // (30/11) public/js/conn.js: every answer read for what it is — starting / the cloud waking / the cloud's door /
      // the cloud suspended / an old link of the PC / no internet — the other known addresses tried, never «given up»
      const session = window.Conn ? Conn.connect() : fetch('/api/session', { credentials: 'same-origin', headers: { 'X-Client': 'boot' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      // every request waits for this check: it brings the token they need
      let release;
      App.setGate(new Promise((r) => { release = r; }));
      // what this device kept from last time is shown only AFTER the program confirms who is signed in, and only if it
      // is the same person (a shared computer never shows the previous person's screens, not even for a moment)
      const last = App.kept.load();
      const s = await session;
      if (s && s.user && last && last.user && s.user.id === last.user.id) { App.state = last; App.me = last.user; start().then(() => App.renderSyncBox()); }
      App.waking.hide();
      if (!s) { release(); throw new Error('Το πρόγραμμα δεν απαντά. Ξαναδοκίμασε σε λίγο.'); }
      App.setToken(s.csrf);
      if (window.Conn) Conn.learn(s.addrs);
      if (!s.user) {
        // not signed in (any more): nothing of the shop stays on the screen or on the device
        App.kept.wipe();
        App.clear(document.getElementById('main'));
        App.showAsk(); // (the page opens again by itself after the «Ναι»)
        return;
      } else if (last && last.user && s.user.id !== last.user.id) { App.kept.wipe(); other = true; } // another person signed in here since
      release();
      App.newVersion(s.ui || s.version);
      App.saidNew();
    } else {
      // with a PIN, nothing is shown before it is entered
      App.lockInfo = await App.GET('/api/lock').catch(() => null);
      if (App.lockInfo && App.lockInfo.locked) { App.showLock(); await App.whenUnlocked(); }
    }
    await App.refreshState();
  } catch (e) {
    if (!started) document.getElementById('main').textContent = e.message; else App.toast(e.message, { err: true });
    return;
  }
  if (started && other) await App.route(); // the kept screens were another person's: drawn again from the program
  await start(); // (already open when this device had the last screens kept: their fresh data is on its way)
  App.refreshBadges();
  App.live.start();
  if (App.tabBeat) App.tabBeat.start(); // (14/12) «here» / «gone»: the program on the PC closes with its last tab
  if (App.pulse) App.pulse.start(); // the bar «what happens now» on every screen
  // the failures of the connection kept on this device (cause, time) → Συμβάντα, once connected
  if (window.Conn && App.MODE === 'server') Conn.report((list) => App.POST('/api/conn-report', { list }));
  // keep the sidebar times fresh
  setInterval(() => { App.refreshState().catch(() => {}); }, 60000);
})();
