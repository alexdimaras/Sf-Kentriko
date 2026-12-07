# SF Kentro: performance architecture and bottlenecks (code audit, 7/12/2026)

Scope: the code on branch `local-first-no-render` (HEAD 4f8ed32), Node 22, worker rev `2026-12-04b`. Sources are repository files, cited as `path:line`. "Synthetic" means I measured it here on a 4-core Linux container with made-up data. It was not measured on the shop PC. No network calls to real shops were made.

## 1. Queue (coord.js + coord-store.js + db.js): storage, leasing, priority, dedup, latency

### Takeaway
The queue is a lease-based job table. On the PC-first setup it lives in **remote Supabase PostgreSQL** whenever `SFK_DATABASE_URL` is set, and in an in-memory Map that is persisted as one whole JSON file otherwise. Each claim or heartbeat costs about 5–6 sequential SQL round-trips, and `takeNext` pulls up to 100 full job rows (payload included) on every claim. Idle runners poll every 15 s, the feeder runs every 30 s, and the sweep runs every 15 s. The measured Supabase latency (SELECT 1 = 1,066 ms under load, pool timeouts) makes the queue protocol itself a real latency source.

### Cited Findings
- **Backend selection.** At start the server uses PostgreSQL if a pool exists, else the file backend: `coord.use(pool ? db.coordBackend(pool) : coord-store.fileBackend())`. With Supabase configured (the documented PC-first setup), the queue lives in the remote DB. — [app/server.js:2090](app/server.js); [CLAUDE.md, rule 4](CLAUDE.md)
- **Timing constants.**
  - Lease 90 s: `LEASE_MS = 90*1000`.
  - Worker offline after 2 min.
  - Cloud takes over after 10 min.
  — [app/lib/coord.js:22-24](app/lib/coord.js)
- **Server timers.**
  - `coord.sweep()` every 15 s.
  - `cloudTick` every 10 s.
  - `feedWebResearch` every 30 s (`SFK_FEED_MS`).
  - `feedSoon()` 2 s after any `complete`.
  — [app/server.js:2101-2106](app/server.js); [app/server.js:1711](app/server.js); [app/server.js:1350](app/server.js)
- **Worker timers.**
  - Idle runner poll `POLL = 15000` ms.
  - Quick lane `codes.one` polls every 4 s; the AI lane every 1.5 s.
  - After a job finishes, the next claim comes after 300 ms.
  - On connection errors the wait doubles, up to 120 s.
  — [app/worker.js:29](app/worker.js); [app/worker.js:366-380](app/worker.js)
- **Heartbeat frequency.**
  - Every 15 s (`SFK_BEAT_MS`).
  - Also forced by any `act()` (search, page, AI step) if more than 5 s have passed since the last beat, so busy runners beat about every 5 s.
  — [app/worker.js:297](app/worker.js); [app/worker.js:303-304](app/worker.js)
- **PG claim (`takeNext`).**
  - It does `SELECT data FROM jobs WHERE status='queued' ORDER BY priority DESC, auto, created_at LIMIT 100`, which returns whole JSONB rows including payload items.
  - It filters in JS (`fits`, `notBefore`), then a compare-and-set `UPDATE ... WHERE id=$1 AND status='queued'`.
  - It does **not** use `FOR UPDATE SKIP LOCKED`, even though the header comment in coord.js says it does.
  — [app/lib/db.js:113-121](app/lib/db.js); [app/lib/coord.js:96](app/lib/coord.js)
- **Round-trips per claim** (PG mode). The worker is first authenticated with `workerByToken`, then:
  - `backend.worker()`
  - `touchWorker` → `saveWorker`: a full upsert, because the PG `saveWorker` ignores the `light` flag
  - `byWorker()`
  - `takeNext` SELECT (100 rows)
  - UPDATE
  - optionally `prepare`

  That is ≥6 sequential queries. — [app/server.js:1293](app/server.js); [app/lib/coord.js:87-106](app/lib/coord.js); [app/lib/coord.js:384-392](app/lib/coord.js); [app/lib/db.js:123-128](app/lib/db.js)
- **Round-trips per heartbeat.** Auth SELECT, `backend.job` SELECT, `save` (light JSONB patch UPDATE, or a **full row upsert including payload** when a partial result was taken: `light: !took`), `backend.worker` SELECT, `saveWorker` full upsert. That is about 5 queries. — [app/lib/coord.js:146-169](app/lib/coord.js); [app/lib/db.js:95-104](app/lib/db.js)
- **Pool size and measured DB latency.**
  - Pool: `max = SFK_DB_POOL || (local ? 5 : 8)`, `connectionTimeoutMillis: 15000`, idle 5 min. — [app/lib/db.js:41-42](app/lib/db.js)
  - Measured (B116, diagnostics pack 3/12 10:38): "βάση «1066 ms» για SELECT 1, «timeout exceeded when trying to connect» (`/api/workers/live`) → 3 συνδέσεις στη Supabase για 12 εργάτες + αποθηκεύσεις + οθόνες: όλα σε ουρά".
  - Fix: 8 connections on the PC. Screens themselves take 0.01–0.25 s, "άρα η αναμονή ήταν η βάση".
  - Not re-measured on the PC after the fix.
  — [docs/BACKLOG.md:171](docs/BACKLOG.md); [docs/STATE.md, 3/12 (β)](docs/STATE.md)
- **File backend.**
  - All jobs live in a `Map`. Any non-light save schedules `persistJobs` (300 ms debounce), which rewrites the **whole** `coord-jobs` JSON (live jobs + newest 300 done) through `store.write` (sync).
  - Heartbeats are memory-only.
  - `takeNext` filters and sorts **all** jobs on every claim.
  - `persistJobs` uses `live.includes(j)` / `done.includes(j)` inside a loop: O(n²), but n is ≤ a few hundred.
  — [app/lib/coord-store.js:11-58](app/lib/coord-store.js)
- **Priority order.** `priority DESC`, then person-requested before `auto`, then oldest `createdAt`. There are dedicated "quick" lanes (`ai.call`, `codes.one`) with one runner each so they never wait behind long jobs. — [app/lib/coord.js:87-89](app/lib/coord.js); [app/lib/coord.js:593](app/lib/coord.js)
- **Dedup.**
  - Through `dedupKey`. A live job with the same key is joined; a completed one younger than `h.fresh` is reused.
  - For automatic web research, though, the key is `'codes.web:' + items[i].k + ':' + Date.now()`, so key dedup is effectively off. Dedup relies on an in-memory `busy` set built from live payloads.
  — [app/lib/coord.js:48-58](app/lib/coord.js); [app/server.js:1730](app/server.js); [app/server.js:1753](app/server.js)
- **Batching.**
  - Web research is enqueued in groups of 1–20 products: `per = min(20, ceil(items/free))`.
  - The target depth is `slots + 2×computers` live groups.
  - The worker caps a job at 40 items.
  — [app/server.js:1722-1753](app/server.js); [app/lib/jobtypes.js:310](app/lib/jobtypes.js)
- **Retries.**
  - `fail` → requeue with `notBefore = now + 30 s × attempts` (maxAttempts 2 for `codes.web`).
  - `release` → requeue at once without consuming a try (up to 5).
  - Worker restart → requeue without a try (up to 3).
  - With an alive report from the PC, the lease can stretch to 10 min (`ALIVE_GRACE_MS`).
  - After a server restart: +3 min grace.
  — [app/lib/coord.js:213-238](app/lib/coord.js); [app/lib/coord.js:257-330](app/lib/coord.js); [app/lib/jobtypes.js:266-276](app/lib/jobtypes.js)
- **Partial results.** They are delivered with every heartbeat after each product. The server applies them **inside the heartbeat HTTP request** (`takePartial` → `applyPartial` → `codefind.save`). — [app/lib/coord.js:162-165](app/lib/coord.js); [app/lib/jobtypes.js:342-355](app/lib/jobtypes.js)
- **Earlier bandwidth incident (B42).** Before 28/11, each heartbeat rewrote the whole job (40 products) to Supabase, about 200 MB/hour with 12 jobs. It is now a light patch ("394 B αντί ~9,6 KB"). — [docs/BUGS.md:53](docs/BUGS.md)

### Inferences
- Pickup latency. The worst case for a newly enqueued group is ~15 s (idle runner poll), or ~30 s if the feeder has not run yet. In steady state it is ~0.3 s, plus the claim round-trips.
- Death detection. A dead worker's job returns after 90–105 s (lease + sweep), or up to 10 min if the supervisor's load report still claims it.
- Cost of the protocol. With ~1 s DB latency under contention, one claim (≥6 sequential queries) could take several seconds. Twelve runners each beating every ~5 s means ~12 SQL statements per second against an 8-connection remote pool, before counting screens and `pgsave`.
- Where the queue could live instead. The queue is only reached by the main PC's server. A local SQLite/PG, or the in-memory file backend with a write-ahead log, would remove WAN latency from the job lifecycle. Supabase is supposed to be the shared truth for data documents; the queue is a different concern. This is a design option for the report, not verified.

### Gaps
- No per-route DB timing after the 8-connection fix. `reqtime.js` collects it, but no numbers are recorded in the docs.
- The real Supabase region and RTT from the shop PC are not documented.

## 2. Worker concurrency (worker.js, perf.js, cloudRamMB)

### Takeaway
Concurrency is **process-per-slot**. The supervisor forks K = min(cpus, GB RAM, 24) runner processes, plus 1 AI lane and 1 `codes.one` lane. Each runner runs **one job at a time**, and products inside a job run **strictly sequentially**. `perf.js` sets how many runners are unpaused, re-evaluated every 15 s from RAM %, smoothed CPU % and user presence. It does **not** look at event-loop lag, network latency or throughput. Paused runners still exist and use RAM.

### Cited Findings
- **K and forking.**
  - `slotsOf()` = `min(cpus, floor(ramGB/1.0), 24)` (`SFK_SLOTS` overrides).
  - All K runners are forked at start (`for (let i = 0; i < K; i++) start(i)`); those above the profile's slots are sent `pause`.
  - Runners run with `PRIORITY_BELOW_NORMAL`.
  — [app/worker.js:165-172](app/worker.js); [app/worker.js:525](app/worker.js); [app/worker.js:539](app/worker.js); [app/worker.js:358](app/worker.js)
- **Measured process count and memory.**
  - "1 επόπτης + 14 runners … 16 διεργασίες node (1 server + 15 worker)". — [docs/STATE.md, 6/12](docs/STATE.md)
  - "«πρόγραμμα MB» … 1.448 MB (~110 MB/εργάτη)", with 12/12 runners, CPU 65%, RAM 74% (28/11). — [docs/IMPLEMENTATION_ROADMAP.md:8-12](docs/IMPLEMENTATION_ROADMAP.md)
  - `perf.js` says one runner takes "150–350 MB while reading pages" (`RUNNER_MB = 450`). — [app/lib/perf.js:20](app/lib/perf.js)
- **Profiles.**

  | Profile | Share of cores | maxSlots | Pages in flight | Gap per shop (domainGap) | RAM limit |
  |---|---|---|---|---|---|
  | gentle (Ήπια) | 0.25 | 2 | 1 | 3,000 ms | 70% |
  | normal (Κανονική) | 0.5 | 6 | 2 | 1,500 ms | 80% |
  | boost (Ενίσχυση) | 1 | 24 | 3 | 1,000 ms | 88% |

  - Slots are also capped by RAM: `(total − 2500 − 5500 if Ollama) / 450 MB`.
  - It steps down one level when RAM is over the limit, when CPU ≥ 90%, or when the user is active (boost → normal). RAM ≥ 95% means 1 slot.
  - The profile **never** changes search-engine pace.
  — [app/lib/perf.js:15-62](app/lib/perf.js)
- **Evaluation inputs.** The supervisor loop runs every 15 s: hello → profile → `perf.policy` with `ramUsedPct`, `cpuPct` (smoothed 0.7/0.3) and `presence.active()`. — [app/worker.js:617-641](app/worker.js); [app/worker.js:553](app/worker.js)
- **Event-loop lag.** It is measured only on the server, for display (`lags`, 500 ms ticker), not used for concurrency. — [app/server.js:2071-2074](app/server.js)
- **Shared rate (IPC permits).**
  - Each runner asks the supervisor for a `permit` per search engine, and per shop (`site:<host>`).
  - The supervisor schedules permits with per-key `lastBy + gap` timers. Quick-lane permits jump the line.
  - `maxWait` lets a search skip an engine whose turn is far away.
  — [app/worker.js:440-466](app/worker.js); [app/worker.js:499-512](app/worker.js); [app/lib/supplierfind.js:302-322](app/lib/supplierfind.js)
- **Engine gaps (per PC, all runners combined).**
  - `MIN_GAP` 1,200 ms, `START_GAP` 1,500, `MAX_GAP` 6,000.
  - Floors: DDG 8,000 ms (ceiling 30,000), Skroutz/BestPrice 3,000, SearXNG 2,500.
  - After 3 minutes without refusals, gaps shrink ×0.85.
  - After a refusal: a 10-minute pause and the gap doubles. Consent wall: 6 h. Repeated 5xx: 1/3/6 h.
  — [app/worker.js:411-420](app/worker.js); [app/worker.js:480-498](app/worker.js); [app/worker.js:507-512](app/worker.js)
- **`cloudRamMB`.**
  - Used only for the "cloud" pseudo-worker (the server itself): `SFK_CLOUD_RAM_MB`, else 90% of `constrainedMemory`/`totalmem`.
  - A job type may set `cloudRamMB` (`codes.web` = 250 MB, `needs.ramMB` 500).
  — [app/lib/coord.js:70-86](app/lib/coord.js); [app/lib/jobtypes.js:267-270](app/lib/jobtypes.js)
- **Sequential pipeline inside a job.**
  - `for (const it of items)` runs `await cf.lookUp(it, io)` one product after another.
  - Inside `lookUp`, the `for (const step of steps)` loop runs searches sequentially. Only the pages of one step run in parallel (`io.parallel` = `SFK_PAGES_PARALLEL` = profile pages 1–3, max 6).
  - The brand's own shops are searched 4 at a time (`SHOPS_AT_ONCE`).
  — [app/lib/jobtypes.js:310-337](app/lib/jobtypes.js); [app/lib/codefind.js:715-745](app/lib/codefind.js); [app/lib/codefind.js:841](app/lib/codefind.js); [app/lib/codefind.js:47](app/lib/codefind.js)
- **Blocked engines hold a slot.** When all engines say "pause", a runner **sleeps 60 s and retries, up to 15 times**, while holding its job and slot. — [app/lib/jobtypes.js:320-333](app/lib/jobtypes.js)

### Inferences
- Parallelism comes only from more OS processes (~110 MB each). This is the opposite of Crawlee/Colly/Scrapy, which run many async requests per process under per-domain limits. More runners mostly means more processes waiting for a permit (see §4).
- Because steps are serial, per-product latency adds up: search wait + page batch + next search…
- Throughput per runner is limited by the global engine pace. The docs say the same: "Με 12 εργάτες οι περισσότεροι περιμένουν άδεια αναζήτησης. Περισσότεροι εργάτες δεν δίνουν περισσότερα προϊόντα/ώρα· δίνουν περισσότερη RAM." — [docs/DEEP_RESEARCH.md:42-44](docs/DEEP_RESEARCH.md)

### Gaps
- Per-runner RSS at idle (paused) has not been measured separately from active runners.
- There is no adaptive concurrency based on response times or errors. The exception is the sitemap crawler (§5).

## 3. HTTP layer (lib/http.js)

### Takeaway
`http.js` uses Node's built-in `fetch` (undici) with:
- a single "guarded" dispatcher per process: keep-alive with defaults, no tuned pool, no HTTP/2;
- a DNS lookup at every new connection, plus a 60-s cached pre-check;
- per-host pacing only inside the process (cross-process pacing comes from the permits);
- manual redirect handling (assertPublic per hop), a hard deadline (25 s default, 15 s for research pages, 20 s for engines), and small retry counts.

There are **no conditional requests (ETag/If-Modified-Since) and no response/page cache**, except a 3-day query cache for search engines. Bodies are buffered whole, except where `maxBytes` is set.

### Cited Findings
- **Fetch and dispatcher.** Requests go through `fetch(at, {dispatcher, redirect:'manual', signal, headers})`. The dispatcher is built once per process as `new G.constructor({ connect: { lookup: guardLookup } })` from the global undici dispatcher (an Agent with default options). — [app/lib/http.js:67-80](app/lib/http.js); [app/lib/http.js:153-163](app/lib/http.js)
- **Keep-alive (local check).** I checked locally with Node 22.23.5:
  - fetch sends `connection: keep-alive` and `accept-encoding: gzip, deflate` (no `br`) by default;
  - an idle socket was reused for a second request 50 ms later;
  - an immediate back-to-back request opened a new TCP connection.

  http.js does not override Accept-Encoding, so gzip/deflate are negotiated and decoded automatically. — local test script (scratchpad `hdr.js`); [app/lib/http.js:157-161](app/lib/http.js)
- **DNS.**
  - `assertPublic` does `dns.lookup(host, {all:true})` once per host per 60 s (`okHosts`).
  - `guardLookup` does **another** `dns.lookup` inside every new connection (DNS-rebinding defence).
  - There is no in-process DNS cache; `dns.lookup` runs on the libuv threadpool.
  — [app/lib/http.js:33-52](app/lib/http.js); [app/lib/http.js:60-67](app/lib/http.js)
- **Per-host pacing.** `pace(host, gap)` uses a module-level `lastHit` Map, so it is per process only. Across runners, the supervisor's `site:` permits enforce `P.domainGap`. — [app/lib/http.js:83-92](app/lib/http.js); [app/lib/jobtypes.js:293-295](app/lib/jobtypes.js)
- **Timeouts and retries.**
  - Default `timeout 25000, retries 2`, with backoff `1500*(attempt+1)` ms.
  - 429/503: honours `Retry-After` up to 30 s, but Cloudflare answers are fatal (no quick retry).
  - Research pages: `timeout 15000, retries 0`. Engines: `retries 0, timeout 20000`.
  - Woo/Shopify enrichment: a second request (`/wp-json/wc/store/v1/products?slug=` or `/products/x.js`), `retries 0, timeout 15000`.
  — [app/lib/http.js:139](app/lib/http.js); [app/lib/http.js:215-224](app/lib/http.js); [app/lib/http.js:245-246](app/lib/http.js); [app/lib/jobtypes.js:295](app/lib/jobtypes.js); [app/lib/supplierfind.js:415](app/lib/supplierfind.js); [app/lib/extract.js:177](app/lib/extract.js); [app/lib/extract.js:231](app/lib/extract.js)
- **Body handling.**
  - `Buffer.from(await r.arrayBuffer())`, then `buf.toString('utf8')`: the whole body is in memory twice.
  - `maxBytes` streaming is used only for images.
  - An earlier leak ("0,3 MB a page") from abort listeners was fixed.
  — [app/lib/http.js:184-192](app/lib/http.js); [app/lib/http.js:197-201](app/lib/http.js)
- **No conditional requests.** grep finds no `If-Modified-Since`/`If-None-Match`/`ETag` handling for shop pages in http.js, extract.js or sitemapcat.js. ETag is only used between the worker and its own server for competitor catalogs (`/api/worker/comp`, `have=`). — [app/lib/http.js](app/lib/http.js); [app/worker.js:255-264](app/worker.js); [app/server.js:1315-1320](app/server.js)
- **Search-query cache.** 3 days, on disk per runner (`search-cache/*.jsonl`); every runner loads all files at start (pruned above 20 MB). Only answers with results are cached. — [app/lib/supplierfind.js:334-370](app/lib/supplierfind.js)

### Inferences
- Pool behaviour across processes. Each of the 12–14 runner processes has its own pool, and engine searches for one engine are spread across runners at 1.2–8 s intervals. A given runner therefore often reconnects to the same engine host after undici's default keep-alive window, which means extra TCP+TLS handshakes per search. This is inference from the defaults, not measured.
- Redundant DNS. Two lookups per new host connection; minor on Windows, where the OS caches DNS.
- What conditional GETs would save. For recurring re-reads (sitemap pages every 3–6 days, the daily competitor catalogs), ETag/Last-Modified would let unchanged pages return 304. That saves bandwidth and parse CPU, though not round-trips.

### Gaps
- No measured TLS handshake count or connection reuse ratio on the PC.

## 4. Research pipeline (codefind, supplierfind, shopsearch, extract, market, sitemapcat)

### Takeaway
Per product, the pipeline is:
1. Known competitor pages.
2. The brand's shops' own search (4 at once).
3. Up to 12 (auto) / 20 (manual) / 30 (local full) search queries, **sequentially**. Each query is a fan-out to all engines, where one "anchor" engine is waited for and the others are used only if their permit comes within 1.5–4 s.
4. Up to 8–10 pages per query, 2–3 in parallel, each page possibly with a second API request.
5. Optional AI judging.

The hard ceiling is the per-PC engine permit rate. Measured throughput is 114–390 products/hour with ~24.5 engine requests per product, and about 60% of opened pages wasted (1/12 sample).

### Cited Findings
- **Limits.**
  - `DEFAULT_LIMITS = { maxQueries 12, pagesPerQuery 8, perHost 4, maxPages 60, minQueries 4, minShops 4, fullQueries 20, fullPages 120, stale 3 }`.
  - `LOCAL_FULL = { maxQueries 20, pagesPerQuery 10, perHost 5, maxPages 100, fullQueries 30, fullPages 200, shopsPerBrand 8 }`.
  - Early stops: `enough` (needs met by enough shops), `stale` (3 dry queries after `minQueries`), `engines` (3 dead searches in a row), `pages`, `time`.
  — [app/lib/codefind.js:47-52](app/lib/codefind.js); [app/lib/codefind.js:80](app/lib/codefind.js); [app/lib/codefind.js:722-736](app/lib/codefind.js)
- **Engine fan-out (`searchWide0`).**
  - All engines are tried with `Promise.all`.
  - The anchor is the first of `['bing','searxng','yahoo','ddg']` whose permit comes within `ANCHOR_SOON_MS` (1.8–3 s).
  - Other engines wait at most `OPTIONAL_WAIT_MS` 1,500 ms (comparison sites 4,000 ms), else they are skipped.
  - 3 consecutive 5xx/network errors make an engine "down" for 1/3/6 h.
  — [app/lib/supplierfind.js:380-460](app/lib/supplierfind.js); [app/lib/supplierfind.js:99](app/lib/supplierfind.js); [app/lib/supplierfind.js:200-226](app/lib/supplierfind.js)
- **Real numbers.**

  | Date | What | Value |
  |---|---|---|
  | 23/11 | Research rate (STUDIODESKTOP) | "168 προϊόντα/ώρα (DDG σε παύση κατά διαστήματα)" |
  | 28/11 | Products per hour | "προϊόντα/ώρα … 132" |
  | 28/11 | Engine requests per hour | "αναζητήσεις/ώρα … 3.240" (requests to engines, not useful searches) |
  | 28/11 | Requests per product | "3.240/ώρα ÷ 132 προϊόντα ≈ 24,5 αιτήματα ανά προϊόν (≈ 8 ερωτήματα × 3 μηχανές)" |
  | 28/11 20:50 | Research rate | "114 προϊόντα/ώρα, 2.000 στη σειρά" |
  | 28/11 20:50 | Engines in 24 h | "Bing 5.939 ok · Yahoo 0 ok / 5.788 σφάλματα · DuckDuckGo 47 ok / 274 δίκτυο / 5.618 παύσεις" |
  | 30/11 | Cause of ~390 products/hour | "κάθε αναζήτηση περίμενε το Bing … (~2.400–3.000/ώρα) όσους εργάτες κι αν είχε" |
  | 30/11 | Effect of anchor spreading | simulation only: ×1.55 with 6 runners, ×1.7–2.6 with 12; ">12 εργάτες: κανένα κέρδος" |
  | 1/12 | Opened pages, last 40 researches | "285 σελίδες → 20 ίδιο προϊόν, 89 όχι σελίδα προϊόντος, 79 δεν διαβάστηκαν" (60% wasted) |
  | (B103) | Products per day | "147–247 προϊόντα/μέρα, κενά ωρών ενώ 9.507 περιμένουν" |

  — [docs/STATE.md (23/11 pack)](docs/STATE.md); [docs/IMPLEMENTATION_ROADMAP.md:9-14](docs/IMPLEMENTATION_ROADMAP.md); [docs/DEEP_RESEARCH.md:38-40](docs/DEEP_RESEARCH.md); [docs/IMPLEMENTATION_ROADMAP.md:75-77](docs/IMPLEMENTATION_ROADMAP.md); [docs/STATE.md (30/11 δ)](docs/STATE.md); [docs/STATE.md (1/12 β)](docs/STATE.md); [docs/BUGS.md:110](docs/BUGS.md)
- **Time breakdown per product.** `sum.time` = search / shops / pages / ai, shown as "Χρόνος ανά προϊόν" (`efficiency().secondsPerProduct`). It was added 3/12 and is "Όχι μετρημένο στο PC". — [app/lib/codefind.js:699-700](app/lib/codefind.js); [app/lib/codefind.js:1313-1333](app/lib/codefind.js); [docs/STATE.md (3/12 B115)](docs/STATE.md)
- **What is cached, and for how long.**
  - Search answers: 3 days on the PC.
  - Hits: valid 120 days (`HIT_DAYS`). Internet prices are re-looked after 14 days (`PRICE_DAYS`).
  - Re-research schedule (`dueAt`):
    - complete with price: 14 days; complete without price: 60; other complete: 21;
    - failed: 6 h × 2^(fails−1), capped at 3 days;
    - light partial: 2 days;
    - not_found / no_results / family_only: 7/14/30 days;
    - partial: 10 days.
  - `pullable` lets idle PCs take items early (partial ≥3 days, empty ≥5).
  - Field-level `openNeeds` limits what counts as still missing.
  — [app/lib/codefind.js:31-34](app/lib/codefind.js); [app/lib/codefind.js:113-143](app/lib/codefind.js); [app/lib/codefind.js:213-220](app/lib/codefind.js)
- **Per-run re-reading.** A re-research replans every query from scratch; only the 3-day query cache prevents asking the engines again. Pages already known as hits are not skipped. The exception is competitor-catalog pages, passed as `it.known` and read first. — [app/lib/codefind.js:711-718](app/lib/codefind.js); [app/lib/codefind.js:967-975](app/lib/codefind.js)
- **The frontier is recomputed, not maintained.**
  - `candidates()` scans the whole catalog (sf then st) on every feed (every 30 s + after each completion).
  - It computes `needsOf` / `openNeeds` / `dueAt` per product, breaks after `limit*4`, then sorts.
  - It is called up to 3× per feed (`ahead`, `pull`).
  — [app/lib/codefind.js:221-257](app/lib/codefind.js); [app/server.js:1735-1750](app/server.js)
- **"Learned host skip".** A host that never gave a product page (≥5) or blocks (≥3) is skipped for 14 days. URL patterns (`NOT_PRODUCT`, `listingUrl`) are filtered out before opening. — [app/lib/codefind.js:481-530](app/lib/codefind.js); [app/lib/codefind.js:808-818](app/lib/codefind.js)
- **HTML parsing.**
  - `extract.fromHtml` builds a full node-html-parser DOM, runs several regexes over the whole HTML, and does `querySelectorAll('meta')`, JSON-LD and microdata queries.
  - Synthetic measurement here (fixture inflated):

    | Page size | Parse time |
    |---|---|
    | 30 KB | 4.7 ms |
    | 109 KB | 38 ms |
    | 373 KB | 140 ms |

    That is roughly 0.37 ms/KB.
  - A second request follows for Woo/Shopify platform data, unless `worth()` says the page is another product.
  — [app/lib/extract.js:48-100](app/lib/extract.js); local benchmark `pbench.js` (scratchpad)
- **Competitor catalogs (`market.shop`).**
  - One worker per shop.
  - The sitemap is streamed (45 s idle limit, 4 min per map).
  - Pages are read in this order: new → lastmod changed → older than 6 days (with lastmod) or 3 days (without).
  - Budget up to 2,500 pages / 45 min per shop on the PC.
  - Adaptive lanes: after 25 fast clean pages, 2 then 3 in flight with the gap shrinking to ≥0.6 s; back to 1 lane on 429/503/slow.
  - "84.102 σελίδες" were pending on 1/12.
  — [app/lib/sitemapcat.js:39-80](app/lib/sitemapcat.js); [app/lib/sitemapcat.js:241-302](app/lib/sitemapcat.js); [docs/STATE.md (1/12 β, 1/12 δ, 1/12 στ)](docs/STATE.md)
- **Older (synthetic) measurements.**
  - LIGHT mode measured "−46% αναζητήσεις, −55% σελίδες, ~2× γρηγορότερα". — [docs/BACKLOG.md:114](docs/BACKLOG.md)
  - B33 fix: correct shops 56% → 60.9%. — [docs/BUGS.md:44](docs/BUGS.md)

### Inferences
- Theoretical ceiling. With ~8 queries per product and per-PC engine rates (Bing ~2,400–3,000/h, SearXNG ≤1,440/h at its 2.5 s floor, DDG ≤450/h at 8 s, Yahoo often consent-blocked or down), the ceiling is roughly 500–600 products/h if every engine answers. Real figures (114–390/h) are below that because queries within a product are serial, and because of anchor waits, pauses and wasted page opens.
- Crawler-style gains. The biggest wins would come from:
  - cross-product request scheduling: an async frontier where any runner's free slot can issue any product's next query or page;
  - incremental, persistent page state per URL (fingerprint/ETag), so pages are not re-opened;
  - cheaper parsing: a regex or stream pre-check for JSON-LD before building the full DOM.

### Gaps
- No live measurement of `secondsPerProduct` (search vs pages vs AI) exists yet.
- The real average HTML size of opened shop pages is not recorded.

## 5. AI calls (localai, aimodels, aipool, airesearch)

### Takeaway
All Ollama calls from a PC's runners are **serialized by one supervisor lock** (`aiQueue`, `aiBusy`), so `OLLAMA_NUM_PARALLEL` is never used by the research. Server-side batches use `aipool` with 2 in parallel. Settings: `keep_alive: '15m'`, `num_ctx` 4,096 (8,192 with images), `stream:false`, JSON Schema `format`, and timeouts of 90 s (research judge) or 300 s (general). The queue prefers the loaded model for up to 15 s. Research waits for the AI only when the answer can change the result; otherwise it waits ≤1.5 s, ≤2 times per product.

### Cited Findings
- **Single AI lock per PC.** `aiQueue` / `aiBusy` / `nextAi` grant one `ailock` at a time; `nextIndex` prefers the loaded model unless the head has waited 15 s. — [app/worker.js:424-438](app/worker.js); [app/lib/aimodels.js:119-125](app/lib/aimodels.js)
- **Research AI call.**
  - Direct to local Ollama: `/api/generate`, `stream:false`, `keep_alive:'15m'`, `format` schema, `num_ctx: localai.NUM_CTX`, `num_predict` 300 (doubled up to 1,200 if cut), `timeout: 90000`.
  - The lock wait is `AI_WAIT_MS` 45 s by default, or `SOON_MS` 1.5 s when the answer does not matter (B115).
  — [app/lib/airesearch.js:134](app/lib/airesearch.js); [app/lib/airesearch.js:163](app/lib/airesearch.js); [app/lib/airesearch.js:205-224](app/lib/airesearch.js)
- **General `ask`.**
  - `GEN_TIMEOUT` 300 s, `keep_alive '15m'`, `NUM_CTX = SFK_AI_CTX || 4096` (≥8,192 with images), `num_predict` default 1,200.
  - Structured retry: schema → `json` → no format.
  — [app/lib/localai.js:17](app/lib/localai.js); [app/lib/localai.js:22](app/lib/localai.js); [app/lib/localai.js:268-270](app/lib/localai.js); [app/lib/localai.js:348-360](app/lib/localai.js)
- **Batches.**
  - `aipool.pool` runs questions with `SFK_AI_PARALLEL` (default 2, max 4) and dedups identical prompts within a batch (`sharer`).
  - Batches yield, in steps of 1.5 s up to 120 s, while research waits for the AI.
  - The backlog still lists "AI σε δέσμες (πολλές σελίδες σε μία ερώτηση)" as not done.
  — [app/lib/aipool.js:16-60](app/lib/aipool.js); [docs/BACKLOG.md:135](docs/BACKLOG.md); [docs/BACKLOG.md:138](docs/BACKLOG.md)
- **History.**
  - 12 runners waited in one line for one Ollama "χωρίς όριο χρόνου", until the 45 s cap was added.
  - A CUDA crash now falls back to CPU (`num_gpu:0`) for 6 h.
  - The old rate of 24–48 products/h was attributed partly to "6 ερωτήσεις AI ανά προϊόν πίσω από ένα Ollama".
  — [docs/DEEP_RESEARCH.md:31-37](docs/DEEP_RESEARCH.md); [docs/IMPLEMENTATION_ROADMAP.md:15-17](docs/IMPLEMENTATION_ROADMAP.md)
- **Open issue.** "τα πολλά Ollama timeouts παραμένουν ΥΠΟΘΕΣΗ για φόρτο/μοντέλο/χρόνο". — [docs/BUGS.md:130](docs/BUGS.md)

### Inferences
- On a GPU with spare VRAM, allowing 2 concurrent requests (matching `OLLAMA_NUM_PARALLEL`) could cut wait times. With models of different roles (3b/7b/vision), every switch costs an unload and reload.
- Batching several pages per prompt is not implemented.

### Gaps
- No measured tokens/s, load time or swap count on the PC. The fields exist (`aiSwaps`, `aiStats`), but the numbers are not in the docs.

## 6. Server side: JSON store, catalogs, polling, heavy recomputes

### Takeaway
`store.write` is **synchronous and whole-file**: `JSON.stringify` + `writeFileSync` + `rename`, on the main event loop. Each researched product delivered to the server triggers several whole-file rewrites, including the big `web-codes` map and often `market`, inside the heartbeat request.

Big files reach PostgreSQL as whole gzip blobs every 5–15 min. Fixes rebuilds are debounced to 10 min. Screen preparation takes ~13 s on the real catalog. UI polling was cut after B42.

### Cited Findings
- **`store.write`.**
  - Cache set, then `JSON.stringify(value)` (or a streamed generator if a top-level array ≥500), then `writeFileSync(tmp)` and `renameSync`.
  - `isBig` only detects arrays of ≥500, so keyed object maps such as `web-codes.products`, `market` and trace shards are stringified in one go.
  - `writeAsync` (sliced, 12 ms rests) exists but is used only for selected big saves.
  — [app/lib/store.js:128-137](app/lib/store.js); [app/lib/store.js:147-171](app/lib/store.js); [app/lib/store.js:173-178](app/lib/store.js)
- **Per-product server work** (`codefind.save`, called from `applyPartial` for every product):
  - `store.update('web-codes')`: a full rewrite;
  - `engineStats`;
  - `aiescalate`;
  - `aiactivity.fromTraces`;
  - `learnHosts`: writes `research-hosts`;
  - a trace-shard `store.update`;
  - `market.mergeWeb`: `store.write('market', all)` when offers exist;
  - `fixes.invalidateSoon` (10 min).
  — [app/lib/codefind.js:979-1085](app/lib/codefind.js); [app/lib/market.js:989-1028](app/lib/market.js); [app/lib/fixes.js:499-512](app/lib/fixes.js)
- **Synthetic cost of a whole-file rewrite** (this container, Node 22.23.5; entries shaped like `web-codes`):

  | Entries | File size | `JSON.stringify` | Write + rename | Parse |
  |---|---|---|---|---|
  | 9,500 | 11.6 MB | 88 ms | 15 ms | 48 ms |
  | 17,000 | 27.1 MB | 160 ms | 51 ms | — |

  The real `web-codes` size is unknown. — local benchmark `jbench.js` (scratchpad)
- **Sync to PostgreSQL** (`pgsave`).
  - Every 30 s, changed files are re-read whole, gzipped and uploaded as one `documents` row with optimistic versioning.
  - Files ≥2 MB go at most every 15 min, ≥300 KB every 5 min.
  — [app/lib/pgsave.js:20](app/lib/pgsave.js); [app/lib/pgsave.js:139-190](app/lib/pgsave.js); [app/lib/db.js:142-170](app/lib/db.js)
- **History of start-up and save problems.**
  - At start, all ~100 MB were downloaded from the DB, which caused "statement timeout" with no saves for hours (B111/B113). It now downloads only changed files (`.pg-known`).
  - DB: "Βάση 63/500 MB".
  — [docs/BUGS.md:118-120](docs/BUGS.md); [docs/IMPLEMENTATION_ROADMAP.md:78](docs/IMPLEMENTATION_ROADMAP.md)
- **Heavy recomputes.**
  - Fixes rebuild: "κάθε χτίσιμο 344–346″" on the 0.1-CPU cloud (B20), now ≤ every 10 min for automatic research.
  - Category proposals had an O(n²) loop: "10k × 10k … 21″ → 11,5″ για 17.309 προϊόντα" (B61).
  - Screen preparation: "~13″ στον πραγματικό κατάλογο (9.900 + 7.412) … (πριν: >10 λεπτά)". The earlier >10 min was a deadlock (B8).
  - Since 4/12, engine `LAYERS`/`planOf` rebuild only what is needed: 12,654 → 6,327 `learnAccents` calls (counts, not seconds).
  — [docs/BUGS.md:21](docs/BUGS.md); [docs/BUGS.md:32](docs/BUGS.md); [docs/BUGS.md:68](docs/BUGS.md); [docs/STATE.md (30/11 δ, 4/12)](docs/STATE.md)
- **Memory** (from the earlier small-box measurements):

  | Situation | Value |
  |---|---|
  | Heap at idle | 121 MB |
  | Peak RSS, full read of both sites (1.4.0) | 426 MB |
  | Peak RSS, day with 10 competitors (1.5.0) | 452 MB |
  | Spelling dictionary, before → after compact form | Set ~156 MB → ~52 MB |
  | Typical day, before → after | 353 → 246 MB |

  — [app/test/perf/README.md](app/test/perf/README.md); [docs/ANALYSI-KAI-AXIOLOGISI.md:19](docs/ANALYSI-KAI-AXIOLOGISI.md)
- **UI polling and push.**
  - Pulse every 8 s while something runs, 30 s otherwise, 60 s after failures; it stops when the tab is hidden.
  - Work center redraw every 15 s.
  - SSE "jobs changed" debounced to 10 s (30 s in economy).
  - liveview freshness windows: beat 45 s, move 3 min, load 20 s.
  — [app/public/js/pulse.js:87-95](app/public/js/pulse.js); [app/public/js/v-work.js:120](app/public/js/v-work.js); [app/server.js:1105](app/server.js); [app/lib/liveview.js:26-28](app/lib/liveview.js)
- **Worker load report.** Every 3 s, in memory only (`workerLoad` Map); `hwProbe` (nvidia-smi, statfs, Ollama ping) is cached 60 s. — [app/worker.js:583](app/worker.js); [app/worker.js:196-212](app/worker.js); [app/server.js:1344](app/server.js)

### Inferences
- Event-loop stalls. Under 12 runners delivering partials, the server's event loop handles several 100–300 ms synchronous stringify/write bursts per product, for `web-codes`, `market` and the shards. That competes with the claims and heartbeats of the same server and with screens.
- Better storage options:
  - append-only result logs (JSONL);
  - per-product keyed storage (SQLite, or PG rows instead of whole-document blobs);
  - moving the save off the request path (enqueue, then debounce).

  These are the standard alternatives.

### Gaps
- I did not audit `fixes.compute`, `families` or `variantaudit` line by line for remaining O(n²) loops. Only B61 is documented.
- Real file sizes of `web-codes`, `market` and `web-trace-*` on the PC are not documented.

## 7. Existing measurement tools and recorded numbers

### Takeaway
There is decent instrumentation:
- worker load (`perHour` products/pages/searches/byEngine, CPU, RAM, `procMB`, AI busy/swaps);
- per-product time split (`sum.time`) and `efficiency()`;
- `/api/workers/live` with `progressAt`;
- events and a diagnostics pack;
- `reqtime` (per-route ms, `SLOW_REQUEST`);
- server event-loop lag;
- bandwidth meter;
- benches (`recall-bench`, `research-bench`, `live-research`, `decision-bench`, `knowledge-bench`, `realdata`);
- `worker.js measure N`;
- small-box perf scripts.

But the docs repeatedly say there is no real-PC baseline: "Δεν υπάρχει ακόμη baseline από 200 πραγματικά προϊόντα ούτε μέτρηση CPU/RAM, μηχανών, Ollama, Supabase ή UI responsiveness."

### Cited Findings
- Worker report fields. — [app/worker.js:553-583](app/worker.js)
- `efficiency()` and `secondsPerProduct`. — [app/lib/codefind.js:1313-1333](app/lib/codefind.js)
- `reqtime`: `SLOW_MS` 2,000. — [app/lib/reqtime.js:1-20](app/lib/reqtime.js)
- `measure.run`: N real sf products, one at a time, the real engines. — [app/lib/measure.js:1-30](app/lib/measure.js)
- Perf scripts (`box.sh`, `routes.js`, `watch.js`, `phone.js`, `pc-load-sim.js`). — [app/test/perf/README.md](app/test/perf/README.md)
- "Κανένα αποτέλεσμα δεν δηλώνεται VERIFIED στο PC". — [docs/STATE.md (3/12 master engineering)](docs/STATE.md)
- Milestones 1–9 "απαιτούν δεδομένα/εκτέλεση στο πραγματικό PC". — [docs/BACKLOG.md:7](docs/BACKLOG.md)
- Real throughput numbers: see the table in §4. Measured 1.448 GB for the runner processes. Recall-bench: "0 απώλειες σε 9.517 προϊόντα". Bandwidth: 149 MB/month locally.
- Missing metrics: "προϊόντα/ώρα με εύρημα · αναζητήσεις με αποτέλεσμα · μοναδικά καταστήματα ανά μηχανή · δευτερόλεπτα AI ανά προϊόν". — [docs/IMPLEMENTATION_ROADMAP.md:19-25](docs/IMPLEMENTATION_ROADMAP.md)

### Inferences
- The tooling to produce a baseline exists. What is missing is a recorded run on the shop PC: `secondsPerProduct`, `perHour`, reqtime for claim/heartbeat, and DB latency.

### Gaps
- No time series of `perHour` was found in the repo.

## 8. Top 10 likely bottlenecks (ranked), plus slowness bugs

### Takeaway
The dominant ceiling is the per-PC search-engine rate, combined with serial per-product query steps and low-yield page opens. After that come:
- a chatty, WAN-hosted job queue;
- process-per-slot concurrency (RAM-heavy, little extra throughput);
- whole-file synchronous JSON persistence on the server's event loop;
- one serialized Ollama;
- a scheduler built on polling.

### Cited Findings (ranked)

1. **Search-engine permit pace = hard ceiling.**
   - One permit per engine per PC (Bing ≥1.2 s, SearXNG 2.5 s, DDG 8 s; Yahoo mostly blocked).
   - ~24.5 engine requests per product. Measured 114–168 products/h (and ~390 before anchor spreading); no gain beyond 12 runners.
   — [app/worker.js:411-420](app/worker.js); [docs/DEEP_RESEARCH.md:38-44](docs/DEEP_RESEARCH.md); [docs/STATE.md (30/11 δ)](docs/STATE.md)
2. **Serial pipeline per product, one product at a time per job, one job per runner.**
   - Queries wait for each other; pages are only 2–3 in flight.
   — [app/lib/codefind.js:715-745](app/lib/codefind.js); [app/lib/codefind.js:841](app/lib/codefind.js); [app/lib/jobtypes.js:310-337](app/lib/jobtypes.js)
3. **Low-yield page opens.**
   - 60% of opened pages wasted (285 → 20 same product).
   - Each Woo/Shopify page costs a second API request.
   — [docs/STATE.md (1/12 β)](docs/STATE.md); [app/lib/extract.js:60-66](app/lib/extract.js)
4. **Queue on remote Supabase with ~5–6 round-trips per claim/heartbeat.**
   - `takeNext` reads 100 full rows; the measured 1,066 ms SELECT 1 and pool timeouts.
   — [app/lib/db.js:95-128](app/lib/db.js); [app/lib/coord.js:87-169](app/lib/coord.js); [docs/BACKLOG.md:171](docs/BACKLOG.md)
5. **Polling and lease timing.**
   - 15 s idle poll, 30 s feeder, 15 s sweep, 90 s lease (up to 10 min alive-grace).
   - A full catalog scan (`candidates`) on every feed.
   — [app/worker.js:29](app/worker.js); [app/server.js:2101-2106](app/server.js); [app/lib/codefind.js:221-257](app/lib/codefind.js)
6. **Blocked or paused engines tie up runners.**
   - 60 s sleeps up to 15× per product while holding the job; engine pauses of 10 min to 6 h.
   — [app/lib/jobtypes.js:320-333](app/lib/jobtypes.js); [app/worker.js:480-498](app/worker.js)
7. **Synchronous whole-file JSON rewrites on the server per researched product.**
   - `web-codes`, `market`, shards, `engine-stats`, `research-hosts`, inside the heartbeat request.
   - Synthetic: 88–160 ms stringify per write at 12–27 MB.
   — [app/lib/store.js:128-137](app/lib/store.js); [app/lib/codefind.js:979-1085](app/lib/codefind.js)
8. **Single serialized Ollama per PC.**
   - Up to 45 s waits; a 90 s timeout; model swaps; "πολλά Ollama timeouts" unexplained.
   — [app/worker.js:424-438](app/worker.js); [app/lib/airesearch.js:134](app/lib/airesearch.js); [docs/BUGS.md:130](docs/BUGS.md)
9. **Process-per-slot memory.**
   - ~110 MB per runner; 1,448 MB for 12. All K forked even when paused.
   - This competes with Ollama (5.5 GB reserved) and the user's apps; the profile steps down on RAM pressure.
   — [docs/IMPLEMENTATION_ROADMAP.md:8](docs/IMPLEMENTATION_ROADMAP.md); [app/lib/perf.js:20-62](app/lib/perf.js); [app/worker.js:539](app/worker.js)
10. **No HTTP revalidation or page cache, and per-process connection pools.**
    - Re-reads of competitor pages every 3–6 days and full sitemap re-downloads.
    - Full-DOM parse at ~0.37 ms/KB (synthetic).
    — [app/lib/http.js](app/lib/http.js); [app/lib/sitemapcat.js:260-266](app/lib/sitemapcat.js); [app/lib/extract.js:81](app/lib/extract.js)

**Slowness, hanging and "κολλάει" bugs in docs/BUGS.md:**

| Bug | What happened | Status |
|---|---|---|
| B8 | Screen preparation >10 min (request deadlock) → 12.9 s | fixed |
| B19 | Runners killed when the UI was idle → LEASE_EXPIRED ×12, "έρευνα 0/ώρα" | fixed |
| B20 | Fixes rebuild 344–346 s per partial result, cloud 87% busy | fixed |
| B33 | Pages over the per-query limit were lost | fixed |
| B42 | Bandwidth blow-up from whole-job heartbeats and 1.3 s polling | fixed |
| B51 | "Στην πράξη ψάχνει μόνο το Bing" | fixed |
| B60 | Render "Service Suspended" | fixed |
| B61 | O(n²) category list, 21 s | fixed |
| B100 | AI jobs one-by-one, research behind AI batches | fixed |
| B102 | Blocked shop re-queued every 10 min, 179 failures | fixed |
| B103 | PC idle while 9,507 products pending | fixed |
| B111 / B113 | 100 MB DB download at start, statement timeout | fixed |
| B114 | Endless catalog continuation (optics-trade) | fixed |
| B115 | Research waiting in the AI line; brand shops asked serially | fixed, not measured |
| B116 | "Φορτώνει…" from a 3-connection DB pool | fixed, not measured |
| B39 | Timing-dependent test | open |
| — | "AI timeouts" and "PAGES_FAILED και API timeouts" | still ΥΠΟΘΕΣΗ (hypothesis) |

— [docs/BUGS.md](docs/BUGS.md)

### Inferences
- Crawler and queue patterns that map onto these bottlenecks:
  - Frontera/Heritrix-style persistent frontier with per-host politeness queues, replacing the full scan and per-product serial steps.
  - Scrapy/Crawlee autothrottle and AutoscaledPool, using latency/error-driven concurrency in one process instead of process-per-slot.
  - HTTP caching middleware with ETag/If-Modified-Since.
  - A local job queue (e.g. a SQLite/PG-local `SKIP LOCKED`, or BullMQ-style) with push or long-poll instead of 15 s polling.
  - Batched result writes: an append-only log, compacted later.

### Gaps
- Without a real-PC trace, the ranking between #2/#3 and #4/#7 is inference from code and partial measurements.
