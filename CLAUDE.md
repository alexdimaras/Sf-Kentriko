# SF Κέντρο — οδηγός για νέα συνεδρία (διάβασε ΜΟΝΟ αυτό πρώτα)

Back office (Node 22, vanilla JS, χωρίς framework) για δύο WooCommerce sites: **specialforces.gr (`sf`, κεντρικό)** και
**stratiotikaeidi.gr (`st`, διαφημίσεις)**. Έκδοση 1.6.0. Branch εργασίας: `claude/friendly-sagan-bfjrkj` — **κάθε push = deploy στο Render**.
Ο χρήστης μιλά ελληνικά, όχι προγραμματιστής: απαντήσεις στα ελληνικά, απλά, βήμα-βήμα όταν πρέπει να κάνει κάτι.

## Κανόνες που ΔΕΝ αλλάζουν
1. Το πρόγραμμα **δεν γράφει ποτέ στα sites**: φτιάχνει αρχεία CSV που ανεβάζει ο χρήστης (WooCommerce → Εισαγωγή, «Ενημέρωση υπαρχόντων»).
2. **Τίποτα δεν αλλάζει χωρίς έγκριση** (Διορθώσεις → Έγκριση). Κάθε πρόταση: Πριν/Μετά, Γιατί, Πηγή, Σιγουριά %.
3. Ασφάλεια: κωδικοί ποτέ σε log/chat/repo· οι κωδικοί διαχειριστή των sites δεν ζητούνται ποτέ· σύνδεση με κωδικό (30 μέρες «μείνε συνδεδεμένος»).
4. Δωρεάν: Render free (0,1 CPU / 512 MB, **5 GB εξερχόμενη κίνηση τον μήνα — αλλιώς αναστολή όλου του workspace**, 28/11), Supabase free (500 MB), χωρίς κάρτα, χωρίς πληρωμένο AI. Κάθε νέο «ζωντανό» polling / μεγάλη απάντηση / εγγραφή → μέτρησε την κίνηση (`lib/bandwidth.js`).
5. Τίτλοι: **μόνο κεφαλαία** (και κωδικοί/μονάδες: B12I, 4.5MM), **κανένας κωδικός (SKU) σε τίτλο/υπότιτλο**, μόνο ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ [ΧΡΩΜΑ]. Μέγεθος → ιδιότητα/παραλλαγή.
6. Κωδικοί (πλάνο ελέγχου του χρήστη 19/11/2026, αντικαθιστά τα προηγούμενα): **κανένας κατασκευασμένος κωδικός** — ποτέ γονικός κωδικός + επίθεμα (P-B-10-XL, K13079-SAND), ποτέ «καθάρισμα» σκουπιδο-κωδικού (Mora-1755379572 → «Mora»), ποτέ γενικό brand ως κωδικός. Πρόταση SKU / κωδικού παραλλαγής **μόνο από εξωτερική απόδειξη**: προμηθευτής, ή ο ίδιος κωδικός για την ίδια ακριβώς παραλλαγή σε **≥2 ανεξάρτητα καταστήματα** (δύο URL ίδιου domain = μία πηγή)· μία πηγή = «αβέβαιο εύρημα, χειροκίνητη επιβεβαίωση». Διάκρινε MPN κατασκευαστή από SKU καταστήματος. EAN μόνο με σωστό ψηφίο ελέγχου και ίδια παραλλαγή. Ξεχωριστός κωδικός ανά παραλλαγή (Google) μόνο όταν είναι πραγματικός (`variantSku: 'suffix'` = πραγματικοί μόνο).
7. Ακρίβεια πάνω από ταχύτητα: «ίδιο προϊόν» μόνο με απόδειξη (κωδικός/EAN ή μάρκα+μοντέλο+χρώμα+ποσότητα). Σίγουρο = ≥2 ανεξάρτητες πηγές.
8. Πριν παραδώσεις: `cd app && npm test` πράσινο (και με `COORD_PG=...` για βάση) + έλεγχος οθόνης σε κινητό (Playwright, `/opt/pw-browsers`).

## Αρχιτεκτονική (σύντομα — λεπτομέρειες: docs/PROJECT.md §2β, §2γ)
- **Cloud (Render)**: `app/server.js` (API, χρήστες, ουρά). Δεδομένα: JSON αρχεία στο `SFK_DATA` (store.js) με **PostgreSQL/Supabase**
  ως πηγή αλήθειας (`lib/pgsave.js`, `SFK_DATABASE_URL`) και **GitHub** ως ημερήσιο αντίγραφο (`lib/cloudsave.js`, branches `backup-ΗΗΗΗ-ΜΜ-ΗΗ`).
- **Ουρά** `lib/coord.js` (+ `coord-store.js` αρχεία / `db.js` PG): leases 90″, heartbeat, idempotency, dedup, ανάθεση ανά δυνατότητες,
  cloud μόνο αν χωρά στη μνήμη (`cloudRamMB`). Τύποι: `lib/jobtypes.js` → `market.shop` (έρευνα ενός καταστήματος), `codes.web` (έρευνα internet), `codes.one` (ένα προϊόν που ζήτησε άνθρωπος· γρήγορη λωρίδα), `ai.call` (Ollama του PC· γρήγορη λωρίδα).
- **Εγκατάσταση/ενημέρωση υπολογιστή**: Ρυθμίσεις → **Σύστημα** → «Αρχείο εγκατάστασης» (`lib/installer.js`: .cmd με διεύθυνση + κωδικό μίας χρήσης 24 ωρών → κατεβάζει, `worker.js ensure`, ξεκινά με τα Windows). Νέος υπολογιστής = **σταματημένος** (`mode: 'off'`, το cloud κάνει τη δουλειά). Αυτο-ενημέρωση: `hello` → `rev`, `/api/worker/update` (`lib/selfupdate.js`, SHA-256 + `node --check`, έξοδος 4 → επανεκκίνηση). Ενιαίος έλεγχος: `/api/system/status`, `/api/system/check`.
- **Worker στο PC** `app/worker.js` (+ `SF-Kentro-Worker.cmd`): επόπτης + 1 εργάτης/πυρήνα, κοινός ρυθμός αναζητήσεων (IPC permits),
  αναφορά φόρτου `/api/worker/load` → Ρυθμίσεις → Υπολογιστές (ζωντανά). Τρέχει και από το zip του GitHub (`vendor/node-html-parser.js`).
- **Έρευνα τιμών** `lib/market.js` (αντιστοίχιση `compare/score`, `MATCH_VERSION`), `lib/research.js` (κατανεμημένη), `lib/compcat.js` + `lib/sitemapcat.js` (κατάλογοι ανταγωνιστών).
- **Έρευνα internet** `lib/codefind.js` (v2 29/11, D-29e–j: σταματά στο «stale» · πρώτα αναζήτηση μέσα σε καταστήματα της μάρκας `lib/shopsearch.js` · Skroutz/BestPrice = «compare», μία πηγή, τιμή «από» δεν μετράει · AI μόνο σε ελεύθερο PC/νύχτα `lib/userpresence.js` · SearXNG `engines=` αυτο-ρύθμιση): 6–8 ερωτήματα (`queriesOf`) σε DDG+Bing+Yahoo → έως 3 σελίδες/κατάστημα (`extract.fromUrl`) → μόνο ίδιο (EAN/κωδικός/`exact`, ίδιο χρώμα & έκδοση) → SKU/EAN/φωτο/μάρκα/τιμή+διαθεσιμότητα (`market.mergeWeb`). Κατάσταση + καταγραφή ανά προϊόν (`web-trace`), επανάληψη ανά πεδίο (`openNeeds`/`dueAt`).
- **Οικογένειες / παραλλαγές**: `market.compare` → exact | family | similar | none· `lib/families.js` (ξεχωριστά προϊόντα ενός μοντέλου → αρχεία μεταβλητού)· `lib/seoaudit.js` (σελίδα όπως τη βλέπει το Google).
- **Ρόλοι AI** `lib/aimodels.js` (30/11): γρήγορο (qwen2.5:3b) / δυνατό (qwen2.5:7b) / όραση (gemma3:4b, μόνο αν το Ollama λέει «vision») · `localai.modelFor(task)` · στον worker: το γρήγορο πρώτα, το δυνατό μόνο όταν η απάντηση αλλάζει «ίδιο» (`airesearch.forWorker.judge`) · ουρά AI που προτιμά το φορτωμένο μοντέλο (`aimodels.nextIndex`, ≤15″) · όραση στις φωτογραφίες των Διορθώσεων (`photocheck.visionRound`, μόνο προσθέτει αμφιβολία) · **Claude χωρίς API** `lib/aiescalate.js` (διαφωνίες μοντέλων → κείμενο αντιγραφής → απάντηση επικόλληση) · UI `public/js/v-ai.js` (Ρυθμίσεις → AI) · **«Πότε στο φουλ»** ανά PC: νύχτα / αδρανές / πάντα (`userpresence.setWhen`, `coord.setWhen`, κάρτα υπολογιστή).
- **Local AI** `lib/localai.js` + `lib/airesearch.js` (JSON Schema, κρίση αμφίβολων σελίδων): `resolveUrl`, `pickModel`, `test()` (πραγματικό generate), `guardFacts`· στο cloud μέσω `ai.call` στον υπολογιστή με το μοντέλο.
- **Αναφορά ποιότητας** `lib/quality.js` (Ροή / Internet / SEO χωριστά, μόνο αποθηκευμένα)· **Προφίλ υπολογιστών** `lib/perf.js` (Ήπια/Κανονική/Ενίσχυση).
- **Διορθώσεις** `lib/fixes.js` (προτάσεις, `confidenceOf`, εξαγωγή CSV)· **Ροή εργασίας** `lib/flow.js` (βήματα 1 Κωδικός → 2 Στοιχεία → 3 Περιεχόμενο → 4 Τιμή).
- **Έλεγχοι τίτλων/ειδών** `lib/checks.js`, `lib/kinds.js`· χαρακτήρες `lib/util.js` (`repairEntities`, `capsTitle`).
- UI: `app/public/js/*.js` (`core.js` κοινά, `v-*.js` οθόνες), `app/public/app.css`.
- Ασφάλεια δικτύου: `http.assertPublic` (κανένα ιδιωτικό IP, σε κάθε redirect). Τεστ με τοπικούς mock servers: `SFK_ALLOW_PRIVATE=1`.

## Τεστ
`cd app && npm test` (= `test/all.js`: ΟΛΑ τα αρχεία, σύνοψη στο τέλος) → brain (53: μητρώο μαρκών, κατηγορίες, διασταύρωση, προφίλ, ανεξάρτητες πηγές, λύσεις, αυτόματη ενημέρωση PC) · images (21: WebP/AVIF/GIF/EXIF → AI όρασης) · conn (29: σύνδεση σε Chromium) · run (98) · rules (179) · knowledge (58, πραγματικές περιπτώσεις: ΔΙΑΚΡΙΤΙΚΟ, XQ35, 223REM, ΔΙΟΠΤΡΑ = ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, μάθηση από αλλαγές) · units (162: αντίγραφο με κλειδωμένα αρχεία (Windows), μάρκα στον τίτλο χωρίς λάθος πεδίο (FALX/FALCON, CZ/GLOCK), DNS rebinding, παραλλαγές/διπλότυπα (variantaudit), κατηγορίες CZ/BREDA (catstructure), μάρκα στον τίτλο, τιμοκατάλογοι, αντίγραφα που ανοίγουν (verifyBackup), AI σε ελεύθερο PC (userpresence), σταθερή πόρτα κινητού (gateway), αξιοπιστία πηγών (sources), SearXNG (searxng), εκκίνηση χωρίς CMD, εκκινητής SF-Kentro.cmd (localapp), ίδια φωτογραφία (photohash), Cloudflare, ζωντανή εικόνα PC, ακρίβεια ανά τομέα, κίνηση Render, διαφημίσεις, PIN, αντιπρόσωποι, ιστορικό, ακρίβεια/εκμάθηση) · jobs (37) · integrity (46) · coord (85) · workers (55) · ai (110: + κομμένες απαντήσεις, μία φωτογραφία όταν δύο δεν απαντούν, ρόλοι μοντέλων, κλιμάκωση, όραση, Claude, «πότε») · research (132) · variants (73, πραγματικά δεδομένα στο `test/fixtures`) · db (13, με `COORD_PG`).
Μετρήσεις: `node test/bench/recall-bench.js` (υποψήφιοι έρευνας τιμών, πραγματικοί κατάλογοι) · `node app/worker.js measure 30` (πραγματική έρευνα internet, στο PC) · `node test/bench/research-bench.js` (παλιά vs νέα, συνθετικό) · `node test/bench/live-research.js` (ζωντανά σε πραγματικά καταστήματα).
Τοπική PG: `service postgresql start`, `COORD_PG=postgres://sfk:sfk-test-pass@127.0.0.1:5432/sfk`. CI: `.github/workflows/test.yml`.
Αληθινά δεδομένα για μετρήσεις (αν υπάρχουν στο scratchpad): κατάλογοι ~9.900 sf + 7.400 st προϊόντα.

## Προσοχή
Κάθε αλλαγή σε κώδικα που τρέχει στον υπολογιστή (`worker.js`, `lib/*` των εργασιών, `SF-Kentro-Worker.cmd`) → **νέο `lib/workerrev.js`**, αλλιώς οι υπολογιστές δεν την παίρνουν (αυτο-ενημέρωση μόνο σε νέο rev).

## Έγγραφα
**AGENTS.md** (χάρτης για κάθε AI) · **docs/PROMPT-RESEARCH-v2.md** (πρόχειρο για τη μεγάλη αλλαγή στην έρευνα, με ερωτήσεις προς τον χρήστη) · **docs/DEEP_RESEARCH.md** (μελέτη 28/11 + 9 έγγραφα: αξιοπιστία, AI, μηχανές, πηγές, εγκρίσεις, roadmap) · **docs/STATE.md** (τι τρέχει, τι δεν έχει αποδειχθεί) · **docs/DECISIONS.md** (αποφάσεις — μην τις αναιρείς) · **docs/BUGS.md** · **docs/RUNBOOKS.md** · **docs/TEST-MATRIX.md**.
- **Συμβάντα** `lib/events.js` (ένα αρχείο για όλα τα μέρη, χωρίς μυστικά) + **πακέτο διάγνωσης για AI** `lib/diagnostics.js` (Σύστημα → Συμβάντα).
- **Αυτοεπισκευές** `lib/repair.js` (μόνο λίστα ακίνδυνων ενεργειών, έλεγχος πριν/μετά, όρια). **Μενού** σε 4 ενότητες (`GROUPS` στο `core.js`).
- **Πρόγραμμα στο PC** (όσο το Render είναι κλειστό): ΕΝΑ εικονίδιο «SF Kentro» → `SF-Kentro.vbs` (χωρίς παράθυρο, `logs\server.log`) → `app/launcher/SF-Kentro.cmd` (ίδιο με `SF-Kentro-Topiko.cmd` — άλλαξε και τα δύο) + `lib/localapp.js` (εικονίδιο, έλεγχος νέας έκδοσης, «Ενημέρωση τώρα»/«Επανεκκίνηση» = έξοδος 4, «Τερματισμός» = 0) + `lib/searxng.js` (SearXNG αυτόματα, embeddable Python, 127.0.0.1:8888) + `lib/gateway.js` (το PC είναι το πρόγραμμα· το Render, όταν βρει το σήμα `pc-primary`, γίνεται ΜΟΝΟ σταθερή πόρτα για το κινητό — καμία ουρά/εγγραφή· `SFK_GATEWAY=0` = πλήρες πρόγραμμα). Μνήμη αναζητήσεων στο PC (`supplierfind` qcache), `RESEARCH_VERSION` (`codefind`).
- **Τι κάνει τώρα** `lib/liveview.js` + `v-live.js` (`GET /api/workers/live`): ανά PC και ανά εργασία από πραγματικές ενδείξεις (online ≠ worker ≠ runner ≠ εκτέλεση ≠ πρόοδος `progressAt`), εξωτερικές υπηρεσίες.
- **Φωτογραφίες** `lib/photohash.js` (ίδια εικόνα με άλλο όνομα/μέγεθος: bytes + dHash, JPEG από `vendor-server/jpeg-decode.js`, σε thread· στο παρασκήνιο για τις προτάσεις) · επιλογή μία-μία + `App.lightbox` στις Διορθώσεις · `lib/photocheck.js`: κατηγορία ανά φωτογραφία (σωστό / άλλο χρώμα / άλλη έκδοση / αξεσουάρ / συσκευασία / γενική / διπλή / κακή / αβέβαιο), γκαλερί ανά παραλλαγή, έλεγχος ανθρώπου με αναίρεση, AI όρασης ΜΟΝΟ με μοντέλο «vision» (`localai.visionModels`), ποτέ απόδειξη μόνο του.
- **Ακρίβεια & εκμάθηση** `lib/accuracy.js` + `v-learn.js` (10 τομείς χωριστά, `domains()` / `actions()`): τυχαίο δείγμα ελέγχου (αντικειμενικό %), AI δεύτερη γνώμη (σιωπηλά, μετράει μόνο αν αποδειχθεί), αυτόματη διόρθωση Σιγουριάς % (`fixes.calibrate`), καταστήματα με λάθη (`doubtShops`). Μόνο προς το πιο προσεκτικό.
- **Ιστορικό εγκρίσεων** `lib/decisionlog.js` (κάθε απόφαση μία γραμμή, αλυσίδα sha256 — Σύστημα «Ιστορικό εγκρίσεων»· ιστορικό προϊόντος + «Επαναφορά» ως νέα αλλαγή)· **κωδικοί / τιμές ποτέ μαζικά** (`fixes.ONE_BY_ONE`)· **σίγουρα EAN / μάρκες / τίτλοι: «Έγκριση ανά είδος»** με προεπισκόπηση (D-29a, `fixes.sureOf`, κατηγορίες EAN `eanProof`)· Διορθώσεις → **«Πρόσφατα»** (`decisionlog.recent/annotate`: αναίρεση, μαζική ομάδα)· Σύστημα → **«Τώρα»** (βήματα έρευνας `io.act` → `coord.actsOf`)· **«Δεδομένα για ανάλυση»** `lib/analysis.js`· **αλλαγές με το χέρι** παντού (`fixes.editedValue`, `App.fieldEditor`)· **αξιοπιστία πηγών ανά πεδίο** `lib/sources.js` (Ακρίβεια → Πηγές).
- **30/11 (ε)**: εικόνες για AI `lib/imageprep.js` · ανεξάρτητα καταστήματα `util.shopOf` / `fixes.independence` (D-30y) · «Τι προτείνει η έρευνα» `evidence.solutionsOf` · «Τι κάνει το AI» `lib/aiactivity.js` (`/api/ai/activity`) + σελίδα `public/js/v-aipage.js` (`#/ai`, κουμπιά ερευνών με AI) · μάθηση από αλλαγές τίτλων `knowledge.patterns/adopt/flip` (ΔΙΟΠΤΡΑ = ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, D-30z) · αυτόματη ενημέρωση PC `localapp.autoPlan` (D-30aa).
- **1/12**: Βοηθός «Μίλα στο AI» `lib/assistant.js` (D-1b) · Βάρδια AI + έλεγχος εγκεκριμένων + κάλυψη % `lib/aishift.js` (D-1c) · μάθηση sites έρευνας `codefind.learnHosts/hostAdvice` (D-1d) · Διορθώσεις «Τι να κάνω τώρα» `fixes.planOf` · ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ (D-1a) · μαζεμένες οθόνες με pop-up `App.summaryRow` (Σύστημα «Τι μένει») · **Κέντρο εργασιών** `public/js/v-work.js` (`#/work`, `GET /api/work`, `POST /api/work/run`): ΕΝΑ σημείο για τι τρέχει + όλες τις εκκρεμότητες με σειρά και κουμπί.
- **Υγεία συστήματος** `lib/health.js`: 4 επίπεδα ΟΚ/ΠΡΟΣΟΧΗ/ΚΡΙΣΙΜΟ/ΑΓΝΩΣΤΟ από πραγματικούς ελέγχους (βάση, αποθήκευση, αντίγραφο, ουρά), κάθε 15′ και με «Έλεγχος όλων».

## Master prompt 30/11 «PC-first intelligence» + σύνδεση (δες docs/KNOWLEDGE_IMPLEMENTATION.md)
- **Σύνδεση** `public/js/conn.js` (διάγνωση απάντησης, εναλλακτικές διευθύνσεις, ποτέ «τα παράτησα») · `/healthz` `/readyz` · πόρτα με JSON + απόσυρση service worker (`lib/gateway.js`) · επόπτης συνδέσμου Cloudflare + σταθερή διεύθυνση (`lib/tunnel.js`) · worker συνεχίζει με το τοπικό πρόγραμμα.
- **Μητρώο μαρκών** `lib/brands.js` (`resolve/coreKey/same/distinct/alts/audit/decide`) — το χρησιμοποιούν market, checks, codefind, families, fixes, cataloghealth, catpredict. Ομοιότητα ≠ απόδειξη (D-30q).
- **Κατηγορίες** `lib/catpredict.js` (κανόνες ανά site, ανεξάρτητα προϊόντα, Wilson, κενά διάστασης, μάθηση ναι/όχι) → προτάσεις `cats` με `to.add/remove` (εξαγωγή κρατά όλες).
- **Αποδείξεις / κατάσταση έρευνας / εισερχόμενο** `lib/evidence.js` · **όλα τα χρώματα** `families.colourMatrix` · δείκτες στην Υγεία καταλόγου (`catalog-trust`).
- **Προφίλ έρευνας** `codefind.profileLimits` (CLOUD LIGHT / LOCAL FULL / MANUAL) · **sf πρώτα** (`researchOrder`) · διάγνωση υλικού στον worker (`hw`).
- Πραγματικοί κατάλογοι για μετρήσεις: `test/bench/realdata.js` + `test/bench/knowledge-bench.js <φάκελος Store API>`.

## Master prompt 29/11 (υλοποιήθηκε, δες docs/AI_IMPLEMENTATION_PROGRESS.md)
- **Αποφάσεις** (`fixes.compute`): ισχύει / αντίφαση (`c.prior`) / χειροκίνητη με νεότερο εύρημα (`c.review`) · «Έλεγχος ξανά» (`recheckPlan`, `/api/fixes/recheck`) · λόγος απόρριψης (`setReason`).
- **Τελικός έλεγχος πριν το CSV** `fixes.exportGate` (απαγορεύεται / έλεγχος / παρατηρήσεις — ό,τι δεν περνά δεν μπαίνει).
- **Κατηγορίες** `lib/catstructure.js` (οργάνωση ανά μάρκα, νέα υποκατηγορία μόνο με ≥2 προϊόντα) · **παραλλαγές/διπλότυπα** `lib/variantaudit.js` · **Υγεία καταλόγου** `lib/cataloghealth.js` + `v-health.js`.
- **Φωτογραφίες**: ένα κατάστημα μόνο με κωδικό/EAN + δεμένη παραλλαγή · αναξιόπιστη πηγή για φωτογραφίες δεν δίνει (`C.photoTrust`).
- **Τίτλοι**: καταχωρημένη μάρκα μετά το είδος (`checks.brandToAdd`) · επικεφαλίδα περιγραφής = τίτλος (`fixes.descHeading`).
- **Τιμοκατάλογοι**: ταυτότητα γραμμής κωδικός+χρώμα+μέγεθος · παραλλαγές αντιπροσώπων · έλεγχος ΦΠΑ · **νέα προϊόντα** «υπάρχει ήδη» (EAN, παραλλαγή, ίδιο προϊόν, οικογένεια).
- **Αντίγραφα**: OK μόνο με αντίγραφο που ανοίγει (`store.verifyBackup`).

## Δουλειά που εκκρεμεί
Δες **docs/BACKLOG.md** (λίστα του χρήστη με προτεραιότητα, διάγνωση και κατάσταση). Ενημέρωνέ το όταν κλείνει κάτι.
