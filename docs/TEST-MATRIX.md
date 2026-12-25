# Ποια απαίτηση αποδεικνύει ποιο τεστ (TEST-MATRIX)

| Απαίτηση | Τεστ (αρχείο · τι ελέγχει) |
|---|---|
| Αρχείο ενημέρωσης: αλλάζει μόνο ό,τι εγκρίθηκε, κανένα κενό που σβήνει | `app/test/bench/woo/run.js` (πραγματικό WooCommerce, με το χέρι) · `app/test/csvgolden.js` · `app/test/durable.js files` |
| Παλιά ανάμεικτα αρχεία δεν ξαναδίνονται, «Σήμερα» λέει ποια | `app/test/durable.js files` |
| Έγκριση ανθρώπου δεν χάνεται από τη λίστα | `app/test/durable.js files` |
| Δεδομένα αντέχουν: κλειδωμένο αρχείο, διακοπή ρεύματος, αρχείο που λείπει, γεμάτος δίσκος | `app/test/durable.js disk`, `db` |
| Η βάση λείπει ώρες ή δεν απαντά στο άνοιγμα: δουλειά από το PC, «Ξανά» με πραγματική προσπάθεια, τίποτα χαμένο | `app/test/outage.js` (με `COORD_PG`: και η αποθήκευση) |
| Η βάση δεν γεμίζει: τι γράφεται και πότε, καθάρισμα εργασιών, «μόνο ανάγνωση», ανάγνωση μόνο των αλλαγών | `app/test/outage.js` (`parts/pgroom.js`), `app/test/db.js` (`parts/pgqueue.js`, με `COORD_PG`) |
| Ουρά με αργή βάση: κανένα αποτέλεσμα / «Σταμάτα» δεν αναιρείται | `app/test/durable.js queue`, `db` |
| Site που αργεί, πέφτει ή είναι σε αναστολή | `app/test/durable.js shops` |
| Μοντέλα που «σκέφτονται», σύγκριση μοντέλων | `app/test/ai.js` |
| Ίδιο EAN πριν από «άλλη μάρκα»· μάρκα με άλλη γραφή | `app/test/rules.js` · «the same EAN with the brand written another way…» |
| Άλλη παραλλαγή (χρώμα) δεν μετρά στην τιμή | `app/test/variants.js` · «the price of another colour does not count…» |
| Χειροκίνητη τιμή λήγει σε 14 μέρες / «χωρίς λήξη» | `app/test/variants.js` · «a hand-written price counts until its end…» |
| Μία πηγή ποτέ αλλαγή τιμής (`minShops` ≥ 2) | `app/test/variants.js` · «one shop alone never moves a price» |
| Πληρότητα καταλόγων χωριστά από τη σύγκριση | `app/test/variants.js` · «the coverage of the catalogs is told apart…» |
| Κανένας κατασκευασμένος κωδικός (επίθεμα, σκουπιδο-κωδικός, μάρκα) | `app/test/rules.js` · variant-code block, `junkSku`, `unifyCodes` |
| Κωδικός παραλλαγής μόνο από ≥2 ανεξάρτητα καταστήματα | `app/test/rules.js` · «the XL gets the code two shops show for the XL», «two pages of ONE site are one source» |
| Κωδικός μέσα σε τίτλο → πρόταση αφαίρεσης (όχι όνομα μοντέλου) | `app/test/rules.js` · `codesInTitle` |
| Οικογένεια μόνο με ≥2 καταστήματα, αλλιώς «πιθανή» | `app/test/variants.js` · «one shop only… → πιθανή οικογένεια» |
| Φωτογραφία μόνο της ίδιας παραλλαγής | `app/test/variants.js` · «photos only of OUR variant» |
| «Περιορισμένη κάλυψη» ≠ «δεν βρέθηκε» | `app/test/research.js` · «one engine ok with 0 results + the others failed…» |
| Πλάνο αναζητήσεων χωρίς σκουπιδο-κωδικούς | `app/test/research.js` · «a code with a copy's date stamp is never searched» |
| Παλιός worker δεν παίρνει έρευνα | `app/test/research.js` · «a stale worker… is not given internet research» |
| Νέος υπολογιστής σταματημένος, το cloud συνεχίζει | `app/test/coord.js` · «a new computer starts STOPPED», `someoneFor` |
| Αρχείο εγκατάστασης ασφαλές | `app/test/coord.js` · installer: τιμές, μόνο GitHub |
| Αυτο-ενημέρωση: SHA-256, όνομα, `node --check`, ποτέ προς τα πίσω | `app/test/coord.js` · selfupdate block |
| Προφίλ απόδοσης και αυτόματο κατέβασμα | `app/test/coord.js` · perf block |
| Ollama: ξεχωριστές καταστάσεις, μετρήσεις | `app/test/ai.js` |
| Έλεγχος υγείας: 4 επίπεδα, βάση με εγγραφή/ανάγνωση | `app/test/integrity.js` (μονάδες) · `app/test/db.js` (PostgreSQL) · `app/test/workers.js` (server) |
| Αρχείο συμβάντων: κανένα μυστικό, ×N αντί για πλημμύρα· πακέτο διάγνωσης χωρίς μυστικά | `app/test/integrity.js` (events / diagnostics) · `app/test/workers.js` (bundle, `/api/worker/event` μόνο με token) |
| Αυτοεπισκευές: μόνο επιτρεπτές, έλεγχος μετά, ανάπαυση, καμία αλλαγή δεδομένων | `app/test/integrity.js` (repair) · `app/test/workers.js` (`/api/system/repair`) |
| Η προετοιμασία δεν καθυστερεί από αιτήματα που περιμένουν | `app/test/integrity.js` · «a request that only waits does not hold the background work back» |
| Αναφορά ποιότητας: 3 καταστάσεις, χωρίς αναζήτηση στο άνοιγμα | `app/test/variants.js` · quality block |
| Worker που σβήνει στη μέση: τίποτα δεν χάνεται | `app/test/research.js`, `app/test/workers.js` |
| Είδος προϊόντος με τις λέξεις του καταστήματος (ΔΙΑΚΡΙΤΙΚΟ ≠ ΣΗΜΑ, κανένα είδος από 1 προϊόν, αποχή, XQ35/223REM μένουν) — regression | `app/test/knowledge.js` · μέτρηση: `node test/bench/naming-bench.js <products.json> …` |
| Ουρά: προσπάθεια (fencing), επιστροφή εργασίας, «ζωντανός αλλά αργός», γρήγορη λωρίδα codes.one | `app/test/coord.js`, `app/test/workers.js` (πραγματικός worker) |
| «Μόνο με ανοιχτό πρόγραμμα»: η εργασία δεν κόβεται στη μέση | `app/test/workers.js` |
| Έρευνες: δικές μου / αυτόματες, λεπτομέρειες της δικής μου μένουν | `app/test/research.js`, `app/test/workers.js` |
| Τιμοκατάλογος: εκδόσεις, διαφορές, τίποτα δεν διαγράφεται επειδή λείπει | `app/test/run.js` |
| Παραλλαγές ανταγωνιστών (Shopify / WooCommerce): τιμή/απόθεμα του δικού μας χρώματος | `app/test/variants.js` |
| Ιστορικό τιμών: μόνο αλλαγές, 30 ημέρες, πιθανή τεχνητή έκπτωση | `app/test/variants.js` |
| Κωδικοί: αντιγραμμένος κωδικός άλλου προϊόντος, «μέγεθος-αριθμός», κείμενο στη θέση κωδικού | `app/test/rules.js` |
| «Δεν μπήκε στο site» (αρχείο που δεν εισήχθη) · προέλευση προτάσεων | `app/test/run.js` |
| Χρώμα τίτλου vs χρώμα προϊόντος (μάρκες TASMANIAN TIGER / RED DOT / RAL δεν μετράνε) | `app/test/knowledge.js` |
| Ροή: «Μετά» + προέλευση δίπλα στο πρόβλημα | `app/test/run.js` |
| Προτεινόμενα καταστήματα στους ανταγωνιστές με ένα κλικ (κανένα δύο φορές) | `app/test/rules.js` |
| Σελίδα sitemap ProductGroup: χρώματα με δική τους τιμή/απόθεμα, κωδικός = κοινό μέρος, μεγέθη = ένα προϊόν | `app/test/integrity.js` |
| Περιγραφή AI για υπάρχον προϊόν: μόνο στοιχεία του, επινοημένοι αριθμοί αφαιρούνται, πρόταση «Συμπέρασμα», φεύγει όταν το site την έχει | `app/test/ai.js` |
| Φωτογραφίες: ποτέ λαδί σε μαύρο (καταχώριση πολλών χρωμάτων, τίτλος χωρίς χρώμα, αρχείο «olive», αντιπρόσωπος σε άλλο χρώμα) | `app/test/rules.js` |
| Ακρίβεια: τυχαίο δείγμα, %, περιθώριο, κατάστημα με λάθη δεν μετράει μόνο του, «Ίδιο/Όχι ίδιο» = Τιμές | `app/test/units.js` |
| AI δεύτερη γνώμη (μορφή απάντησης, σταματά σε σφάλμα, δεν μετράει πριν αποδειχθεί) · αυτόματη διόρθωση Σιγουριάς % | `app/test/units.js` · `app/test/ai.js` |
| Ελαφριά έρευνα cloud · σελίδες πέρα από το όριο αναζήτησης δεν χάνονται (B33) | `app/test/research.js` |
| Ενημέρωση υπολογιστών: το πακέτο φτιάχνεται από τα αρχεία της εικόνας Docker (B37) | `app/test/units.js` |
| Ουρά: χαμένη ανάθεση χωρίς χαμένη προσπάθεια · μία παράταση μετά από επανεκκίνηση · «κανένας εργάτης» μόνο αφού είχε ξεκινήσει (B38) | `app/test/coord.js` |
| «Τι κάνει τώρα»: εκτελείται / προχωρά / χωρίς εργάτη / χωρίς «ζω» / ξεκινά / άγνωστο, 7 επίπεδα, ουρά σε μία στιγμή, AI | `app/test/units.js` |
| Ακρίβεια ανά τομέα: χωριστή απόδειξη, αποφάσεις «με αλλαγή», benchmark χωριστά, τι χρειάζεται, ενέργειες, ιστορικό | `app/test/units.js` |
| Φωτογραφίες: 11 κατηγορίες, γκαλερί ανά παραλλαγή, απόφαση ανθρώπου + αναίρεση, μέτρηση στον τομέα «Φωτογραφίες» | `app/test/rules.js` |
| AI όρασης: μόνο με «vision» από το Ollama, εικόνες JPEG/PNG, απάντηση ανά μέρος, μόνο αμφιβολία, WebP απορρίπτεται | `app/test/ai.js` |
| Φωτογραφίες: απορριφθείσα δεν ξαναβγαίνει / εγκεκριμένη κλειδώνει / ορατή με αναίρεση / ονόματα WordPress / …-1 ≠ …-2 (B40) · κωδικοί εγκεκριμένοι πριν τις 19/11 ξαναελέγχονται (B41) | `app/test/rules.js` |
| Φωτογραφίες: ίδια εικόνα με άλλο όνομα/μέγεθος (bytes + dHash, JPEG/PNG, thread, όριο 8 MB, μνήμη) · επιλογή μία-μία στην έγκριση, ό,τι βγήκε = «όχι», αναίρεση (B45, #79) | `app/test/units.js` · `app/test/rules.js` |
| Μηχανές: σελίδα συγκατάθεσης Yahoo → παύση (όχι σφάλμα) · «999» → όριο ρυθμού · τελευταίο σφάλμα ανά μηχανή (B44) | `app/test/research.js` |

| Σύνδεση: ίδιο μήνυμα για λάθος χρήστη/κωδικό, κλείδωμα μετά από 5, «Πρώτη ρύθμιση» μόνο χωρίς χρήστες, πλαστό X-Forwarded-For αγνοείται (R3, 10/12) | `app/test/auth.js` (πραγματικός server· τυπώνει `note R3` για το κοινό κλείδωμα μέσω Tunnel) |
| Αρχείο ενημέρωσης WooCommerce byte-byte (BOM, κόμμα, CRLF, εισαγωγικά, κατηγορίες, φωτογραφίες) + κανόνες σε κάθε πραγματική εξαγωγή: αριθμητικό ID μία φορά, κανένα κελί μόνο με κενά, τίτλοι κεφαλαία, τιμές 12.34 (R2, 10/12) | `app/test/csvgolden.js` · `invariants` και στα `run.js`, `rules.js`, `understand.js` |
| Εκκινητής / ενημέρωση σε πραγματικά Windows (B23, B24) (R1, 10/12) | job `windows-launcher` στο `.github/workflows/test.yml` → `test/launcher.js`, `single.js`, `auth.js` |

| Ουρά υπό πίεση: ταυτόχρονα αιτήματα, θάνατοι υπολογιστών, αργοπορημένα/διπλά αποτελέσματα, επανεκκινήσεις server — καμία εργασία σε δύο, ένα αποτέλεσμα, τίποτα χαμένο/κολλημένο (R4) | `app/test/soak.js` (αρχεία· CI: 300 γύροι σε PostgreSQL) |
| Επαναφορά από αντίγραφο GitHub byte-byte · αντίγραφο ημέρας αμετάβλητο · χαλασμένο αντίγραφο = φανερή αποτυχία χωρίς σώσιμο από πάνω (R5) | `app/test/restore.js` (ψεύτικος GitHub) |
| Αναφορές (σελίδα + Excel, χωρίς XSS/NaN), dashboard, τιμοκατάλογος PDF, σύνδεση B2B (https μόνο, cookies μόνο στο ίδιο site) (R7) | `app/test/smoke.js` |

Δεν καλύπτεται από τεστ (θέλει πραγματικό περιβάλλον): πραγματικές μηχανές αναζήτησης, Ollama στο PC, εισαγωγή CSV
στο WooCommerce, restore από αντίγραφο GitHub.

| Απαίτηση (30/11) | Τεστ |
|---|---|
| Μητρώο μαρκών: γενική ανίχνευση χωρίς seed, απόφαση/αναίρεση, μάρκα≠κατασκευαστής≠διανομέας, «διαφορετικές» ποτέ ίδιες | `test/brain.js` |
| Κατηγορίες: δεύτερη από μοτίβο, χρώματα ενός μοντέλου = 1, αποκλειστικές, πρώτη, μετακίνηση, κενά, 2 «όχι» | `test/brain.js` · πραγματικά: `test/bench/knowledge-bench.js` |
| Διασταύρωση ανεξάρτητων πηγών, προφίλ LOCAL FULL / CLOUD LIGHT / MANUAL | `test/brain.js` |
| Ανεξάρτητα καταστήματα (allaboutarmy = allaboutarmy.gr), «Τι προτείνει η έρευνα», αυτόματη ενημέρωση PC σε ήσυχη ώρα | `test/brain.js` |
| Εικόνες για AI όρασης: WebP/GIF/AVIF/PNG διαφάνεια/EXIF, σπασμένα, μεγάλα, HTML αντί εικόνας, μνήμη, όρια | `test/images.js` |
| ΔΙΟΠΤΡΑ = ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ (και ανάποδα), μάθηση από αλλαγές τίτλων με το χέρι → κανόνας | `test/knowledge.js` |
| Ουρά: συνεχές γέμισμα, «Έρευνα τώρα» βγάζει το προϊόν από ομάδα που περιμένει, παράδοση cloud → PC | `test/coord.js` · `test/workers.js` |
| Σύνδεση PC/Tunnel: app health, παλιός σύνδεσμος, restart, χωρίς internet, browser reconnect | `test/conn.js` (browser μέρος παραλείπεται αν λείπει Playwright) |
| Worker άλλου PC: σύζευξη, κοινή ουρά, παράδοση εργασίας, χωρίς cloud fallback | `test/workers.js`, `test/coord.js` |
| Supabase/GitHub: προειδοποίηση όταν λείπουν ρυθμίσεις, προστατευμένα μυστικά και backup | `test/workers.js`, `test/units.js`, `test/db.js` (με `COORD_PG`) |

| Απαίτηση (B23, 6/12/2026) | Τεστ |
|---|---|
| Ενημέρωση ενώ ο worker τρέχει το `runtime\node.exe`: ολοκληρώνεται, `ekdosi.txt` νέο, κανένα `app.nea`/`app.palia`, ο worker ζει (B24) | `app/test/launcher.js` (Windows) · `app/test/units.js` |
| Μία εκκίνηση τη φορά (lock με pid+ticks, stale ανάκαμψη, release), κρυφή και ορατή (B23-2) | `app/test/launcher.js` |
| Δεύτερο κλικ όσο η πρώτη εκκίνηση ελέγχει για ενημέρωση δεν ξεκινά δεύτερο server (B23-2) | `app/test/launcher.js` |
| Κλειδωμένο `launcher.log`/`server.log`: εναλλακτικό `launcher-<run>`/`server-<run>` και η εκκίνηση προχωρά· το `logTail` τα βρίσκει (B23-1, B23-4) | `app/test/launcher.js` · `app/test/units.js` |
| Tunnel: σταματά μόνο το δικό μας· PID που ξαναχρησιμοποιήθηκε ή άλλη διαδρομή = κανένα kill (B23-3) | `app/test/launcher.js` |
| Αποτυχημένη αντικατάσταση `SF-Kentro.new.cmd`: η παλιά έκδοση συνεχίζει, τίποτα δεν χάνεται (B23-5) | `app/test/launcher.js` |
| Καθαρισμός παλιών logs: κρατούνται τα νεότερα + τα τρέχοντα, δεν σβήνεται αρχείο ενεργής διεργασίας (B23-6) | `app/test/launcher.js` |

| Απαίτηση (7/12/2026) | Τεστ |
|---|---|
| Κατηγορία: απόφαση στον δίσκο, CSV `Categories`, «στο αρχείο», επανεκκίνηση σε νέα διεργασία, «δεν εφαρμόστηκε» → ξανά, αναίρεση | `app/test/rules.js` (Κατηγορία: απόφαση → CSV → επανυπολογισμός) |
| Ίδια απόφαση δύο φορές: καμία νέα ώρα, καμία δεύτερη γραμμή ιστορικού | `app/test/rules.js` |
| Άρνηση εγγραφής δίσκου: το σφάλμα φτάνει στον χρήστη, η μνήμη = ο δίσκος, κανένα προσωρινό αρχείο | `app/test/rules.js` |
| CSV που δεν σώθηκε / σήμανση που απέτυχε: οι αλλαγές μένουν εγκεκριμένες | `app/test/rules.js` |
| Ένας server ανά υπολογιστή (δεύτερος στην ίδια πόρτα φεύγει) | `app/test/single.js` |
| Ένας επόπτης worker ανά σύζευξη· άλλη σύζευξη δεν μπλοκάρεται· κανένα κλείδωμα μετά από βίαιο τερματισμό | `app/test/single.js` |
