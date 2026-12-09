'use strict';
// SF Κέντρο — «ΠΑΥΣΗ» (9/12: «όταν κάνει τις έρευνες το PC μου σέρνεται… θέλω εύκολα να μπορώ να το σταματάω, να πατάω
// pause, κουμπί μεγάλο στο κέντρο»).
//
// ΕΝΑ σημείο που ρωτούν όλα τα μέρη του προγράμματος:
//   • οι υπολογιστές (worker): σε παύση σταματούν ΑΜΕΣΑ τους εργάτες τους (σε ~3″, με την αναφορά φόρτου) και δίνουν
//     πίσω στη σειρά ό,τι κρατούσαν — συνεχίζει από εκεί με «Συνέχεια»· καμία νέα εργασία από τη σειρά·
//   • η έρευνα internet / τιμών που μπαίνει μόνη της στη σειρά, οι κατάλογοι, ο ημερήσιος γύρος, η βάρδια AI, οι
//     φωτογραφίες στο παρασκήνιο, οι αυτόματοι έλεγχοι: δεν ξεκινούν· όσα τρέχουν εδώ σταματούν·
//   • το AI: καμία ερώτηση που δεν τη ζήτησε άνθρωπος.
// Ό,τι πατάς ΕΣΥ μετά την παύση (ένα προϊόν, μια ερώτηση στο AI, ένας συγχρονισμός) γίνεται κανονικά: «ποιος το
// ζήτησε» το κρατά ένα AsyncLocalStorage — το αίτημα της οθόνης (server.js) και οι εργασίες που ξεκίνησε άνθρωπος
// (lib/jobs.js) είναι «άνθρωπος»· ό,τι ξεκινά μόνο του (χρονόμετρα, αυτόματες εργασίες) όχι.
// Η παύση μένει (και μετά από επανεκκίνηση) μέχρι να πατηθεί «Συνέχεια». Τίποτα δεν σβήνεται, τίποτα δεν χάνεται.
const { AsyncLocalStorage } = require('async_hooks');
const store = require('./store');

const als = new AsyncLocalStorage();
const listeners = [];

function raw() { const s = store.read('settings', {}) || {}; return s.pause && typeof s.pause === 'object' ? s.pause : null; }
/** Is the program paused now? */
function on() { const p = raw(); return !!(p && p.on); }
/** → { on, at, by } (the last change, also after «Συνέχεια») */
function view() { const p = raw() || {}; return { on: !!p.on, at: p.at || null, by: p.by || '' }; }
/**
 * Pause (true) / go on (false). `by`: who pressed it (a name, for the log). → view()
 * The change is kept in the settings (so a restart keeps it) and told to the listeners (server.js: stop what runs).
 */
function set(v, by) {
  const was = on();
  const next = { on: !!v, at: new Date().toISOString(), by: String(by || '').slice(0, 60) };
  if (was === next.on) return view();
  require('./settings').save({ pause: next });
  for (const f of listeners.slice()) { try { f(next.on, next); } catch (_) { /* a listener never stops the change */ } }
  return view();
}
function onChange(f) { if (typeof f === 'function') listeners.push(f); }

/** Run fn as work a person asked for (person = true) or as the program's own (person = false). */
function as(person, fn) { return als.run({ person: !!person }, fn); }
/** Was the work running now asked by a person (a screen's request, a job a person started)? */
function person() { const s = als.getStore(); return !!(s && s.person); }
/** Is this work held back by the pause? (the pause is on and nobody asked for it) */
function blocks() { return on() && !person(); }

const TEXT = 'Σε παύση: πάτησες «Παύση». Τίποτα δεν τρέχει μόνο του — πάτα «Συνέχεια» για να συνεχίσει από εκεί που έμεινε.';
/** The error of work held back by the pause (code 'paused': said plainly, never written as a failure). */
function error(what) { return Object.assign(new Error((what ? what + ': ' : '') + 'σε παύση — πάτα «Συνέχεια» για να ξαναδουλέψει.'), { code: 'paused', paused: true }); }

module.exports = { on, view, set, onChange, as, person, blocks, error, TEXT };
