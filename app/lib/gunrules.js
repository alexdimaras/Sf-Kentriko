'use strict';
// SF Κέντρο — (31/12 «είμαστε κατάστημα με όπλα, να είναι σοβαρό») what a shop with guns must never mix.
//
// The categories are proposed from what the shop's own similar products have («18 ΠΙΣΤΟΛΙ GLOCK, οι 15 στα GLOCK»). That
// counts words, it does not know guns: it proposed an air pistol GLOCK 17 4.5MM among the real pistols (and out of the
// air ones), airsoft BBs among the air guns, a SAIGA magazine among the pistol magazines. Here are the few facts that no
// count may override. Each one needs a word of the TITLE that proves it; without one nothing is refused.
const U = require('./util');

const fold = (t) => U.foldKey(String(t || '')).replace(/,/g, '.');
// (foldKey writes the Greek letters that look Latin as Latin: the patterns below are written in Greek and folded the same way)
const rx = (re) => new RegExp(re.source.replace(/[Α-Ω]/g, (c) => U.foldKey(c)), re.flags);
const REAL_GUN = rx(/ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ|ΣΚΟΠΕΥΤΙΚΑ ΤΥΦΕΚΙΑ|ΚΑΡΑΜΠΙΝΕΣ|SUPER POSE|ΠΛΑΓΙΟΚΑΝΝΑ|ΜΟΝΟΚΑΝΝΑ/);
const AIR_CAT = rx(/ΑΕΡΟΒΟΛ/), SOFT_CAT = /AIRSOFT/;
const PELLET_CAT = rx(/ΒΛΗΜΑΤΑ/);
const PELLET = rx(/ΒΛΗΜ|ΒΟΛΙΔ|ΔΙΑΒΟΛ|ΣΚΑΓΙ|ΜΠΙΛΙ|PELLET|\bBBS?\b/);
// a live cartridge named in the title
const LIVE = rx(/\b9 ?[XΧ] ?(?:19|21|17|18)\b|\b7\.62 ?[XΧ] ?\d\d|\b5\.56\b|\b\.?(?:223|308) ?(?:REM|WIN)|\.45 ?ACP|\b\.?40 ?S&W|\.357|\.44 ?MAG|\b(?:9 ?MM|\.380) ?(?:PARA|LUGER|ACP)\b/);
// long guns and their magazines (a PMAG for a GLOCK is a pistol's)
const LONG = rx(/\bAR-?1[05]\b|\bLR\/SR\b|\bM4\b|\bM16\b|\bAK-?(?:47|74|M)\b|\b5\.56\b|\b\.?223\b|\b\.?308\b|\b7\.62\b|\bSAIGA\b|\bVEPR\b|\bTYPHOON\b|\bMKA\b|\bMOSSBERG\b|\bPMAG\b|ΤΥΦΕΚ|ΚΑΡΑΜΠΙΝ|\b12 ?(?:GA|GAUGE|CAL)\b/);
const PISTOL = rx(/\bGLOCK\b|\b1911\b|\bGL9\b|\bP[. ]?(?:226|228|229|320|365|99)\b|\bPP[QKS]\b|\bCZ ?(?:75|P-?\d\d|SHADOW|TS)\b|ΠΙΣΤΟΛΙ(?!ΘΗΚ)|ΠΕΡΙΣΤΡΟΦ/);
// something FOR a gun, never the gun: by its first word, or by its rounds without the word ΠΙΣΤΟΛΙ / ΤΥΦΕΚΙΟ («… P 99 cal. 9mm 20 Rounds»)
const PART = rx(/^(?:ΓΕΜΙΣΤΗΡ|ΘΗΚ|ΒΑΣ[ΗΕ]|ΛΑΒ[ΗΕ]|ΚΟΝΤΑΚ|ΡΑΓ|ΚΑΘΑΡΙΣ|ΣΤΟΧΑΣΤΡ|ΣΚΑΝΔΑΛ|ΕΛΑΤΗΡΙ|ΒΑΛΙΤΣ|ΦΥΣΙΓΓ)/);
const ROUNDS = rx(/\b\d{1,2} ?-?(?:ROUNDS?|RDS?|ΑΡΑ)\b/);
const GUN_WORD = rx(/ΠΙΣΤΟΛΙ(?!ΘΗΚ)|ΠΕΡΙΣΤΡΟΦ|ΤΥΦΕΚ|ΚΑΡΑΜΠΙΝ|\bPISTOL\b|\bRIFLE\b/);

const SHOTGUN = /\bMOSSBERG\b|\bSAIGA\b|\bVEPR\b|\bREMINGTON 870\b|\bSHELLS?\b/;
const AIR_WORD = rx(/ΑΕΡΟΒΟΛ/), MAG_PISTOL = rx(/ΓΕΜΙΣΤΗΡ\S* ΠΙΣΤΟΛΙ/), MAG_LONG = rx(/ΓΕΜΙΣΤΗΡ\S* ΤΥΦΕΚ/);

/** What the title proves: 'airsoft' · 'air' (4.5mm, CO2, ΑΕΡΟΒΟΛΟ) · 'live' (a real cartridge) · '' (nothing). */
function classOf(title) {
  const t = fold(title);
  if (/\bAIRSOFT\b|\bGBB\b|\bAEG\b|\b6 ?MM ?BB/.test(t)) return 'airsoft';
  if (AIR_WORD.test(t) || /\bAIR ?(?:GUN|RIFLE|PISTOL)|\bPCP\b|\bCO2\b|\b4\.5 ?MM\b|\b5\.5 ?MM\b|\b6\.35 ?MM\b|\.177\b/.test(t)) return 'air';
  if (LIVE.test(t)) return 'live';
  // «WALTHER PPK/S BLACK 6mm»: a pistol model in 6 mm is an airsoft one (no cartridge of 6 mm)
  if (/\b6 ?MM\b/.test(t) && PISTOL.test(t)) return 'airsoft';
  return '';
}
/**
 * May a product with this title go to this category? → '' or why not, in the owner's words.
 * @param {{ airsoft?: boolean }} [shop] airsoft: the shop has an AIRSOFT category (then airsoft never goes to the air guns)
 */
function conflict(title, path, shop) {
  const t = fold(title), c = fold(path);
  if (!t || !c) return '';
  const cls = classOf(title);
  const real = REAL_GUN.test(c) && !AIR_CAT.test(c) && !SOFT_CAT.test(c);
  if (real && cls === 'airsoft') return 'είναι airsoft, όχι πραγματικό όπλο';
  if (real && cls === 'air') return 'είναι αεροβόλο, όχι πραγματικό όπλο';
  if (real && (PART.test(t) || (ROUNDS.test(t) && !GUN_WORD.test(t)))) return 'είναι εξάρτημα / γεμιστήρα, όχι όπλο';
  if (AIR_CAT.test(c) && !SOFT_CAT.test(c) && cls === 'airsoft' && shop && shop.airsoft) return 'είναι airsoft και το κατάστημα έχει κατηγορία AIRSOFT';
  if (SOFT_CAT.test(c) && cls === 'air') return 'είναι αεροβόλο, όχι airsoft';
  if ((AIR_CAT.test(c) || SOFT_CAT.test(c)) && cls === 'live') return 'γράφει πραγματικό διαμέτρημα, δεν είναι αεροβόλο / airsoft';
  if ((AIR_CAT.test(c) || SOFT_CAT.test(c)) && !cls && SHOTGUN.test(t)) return 'είναι για πραγματικό όπλο, όχι για αεροβόλο / airsoft';
  if (PELLET_CAT.test(c) && !PELLET.test(t) && cls !== 'air') return 'δεν είναι βλήματα';
  const longGun = LONG.test(t) && !/\bGLOCK\b|\bGL9\b/.test(t);
  if (MAG_PISTOL.test(c) && longGun) return 'είναι γεμιστήρα τυφεκίου / καραμπίνας, όχι πιστολιού';
  if (MAG_LONG.test(c) && PISTOL.test(t) && !longGun) return 'είναι γεμιστήρα πιστολιού, όχι τυφεκίου';
  return '';
}
/** The shop's own facts, from its categories (lib/catalog.js categoryIndex). */
function shopOf(idx) { return { airsoft: !!(idx && [...idx.byId.values()].some((x) => SOFT_CAT.test(fold(x.name)))) }; }

module.exports = { conflict, classOf, shopOf };
