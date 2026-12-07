# Job queues, crawl frontiers and smart scheduling for SF Kentro (bounded RAM, priorities, no repeated work)

Context for the writer: SF Kentro's coordinator is `app/lib/coord.js` (650 lines). It already has leases with heartbeat, `dedupKey` (one live job per key), idempotency key on `complete()`, `priority` (higher first, human before auto, then oldest), `maxAttempts`, `release()` with `notBefore` delay, and storage in JSON files (`coord-store.js`) or PostgreSQL (`db.js`). Job types: `market.shop`, `codes.web`, `codes.one`, `ai.call` (see `app/lib/jobtypes.js`). The notes below say which outside ideas fit that design.

Research limits for this session: `docs.scrapy.org`, `docs.bullmq.io` and the GitHub REST API (`gh api`) were blocked by the session network policy, so maintenance dates (last commit, latest release) could NOT be checked live for most projects. Source code was read from `raw.githubusercontent.com`. Where a fact comes from general knowledge rather than a fetched source, it is put under "Inferences" or "Gaps", not under "Cited Findings".

## 1. Heritrix3 frontier (BdbFrontier / WorkQueueFrontier): per-host queues, queue states, budgets, bounded RAM

### Takeaway
Heritrix keeps one work queue per host ("class key"). Each queue moves through a small set of states: inactive (sorted by precedence), ready, in-process, snoozed (politeness delay), retired (total budget spent). RAM stays bounded because only queue *keys* and a limited number of queue objects live in memory. Everything else (all queues, snoozed overflow, future URIs) sits in disk-backed sorted maps (BDB-JE `StoredSortedMap`). The "session budget" (`balanceReplenishAmount` = 3000) plus a cost policy makes queues take turns, so one big host cannot hog the crawl. SF Kentro can use the same "per-shop queue + session budget + snooze until politeness delay" model for `market.shop`/`codes.web`.

### Cited Findings
- The frontier holds discovered but not-yet-crawled URLs in multiple queues in priority order. It "controls the crawl-delay politeness settings on a per-queue basis". BdbFrontier rotates queues so every queue gets visited even when there are more queues than threads. Queues have session budgets and the crawl has overall quotas. Heritrix 3.0/3.1 ship only BdbFrontier. Two separate duplicate systems exist: `UriUniqFilter` (drops already-seen URIs before they enter the frontier) and payload-digest deduplication against previous crawls. — [Heritrix wiki: Frontier](https://github.com/internetarchive/heritrix3/wiki/Frontier)
- Data structures in `WorkQueueFrontier.java`:
  - `allQueues` (`ObjectIdentityCache<WorkQueue>`): in memory only when the number of keys is ≤ `MAX_QUEUES_TO_HOLD_ALLQUEUES_IN_MEMORY` = 3000; otherwise a disk-backed cache.
  - `readyClassQueues` (`BlockingQueue<String>`, keys only).
  - `inactiveQueuesByPrecedence` (`SortedMap<Integer, Queue<String>>`).
  - `retiredQueues`.
  - `snoozedClassQueues` (`DelayQueue` sorted by wake time), with `snoozedOverflow` (`StoredSortedMap<Long,…>` on disk) once more than `MAX_SNOOZED_IN_MEMORY` = 10000 are snoozed.
  - `inProcessQueues`.
  - `futureUris` (`StoredSortedMap<Long, CrawlURI>` on disk, for URIs scheduled at a future time).

  Defaults: `balanceReplenishAmount = 3000`, `errorPenaltyAmount = 100`, `queueTotalBudget = -1` (no limit), `precedenceFloor = 255`, `snoozeLongMs` = 5 min. — [WorkQueueFrontier.java (raw source)](https://raw.githubusercontent.com/internetarchive/heritrix3/master/engine/src/main/java/org/archive/crawler/frontier/WorkQueueFrontier.java)
- State transitions in the same file:
  1. Enqueue puts the queue into inactive-by-precedence.
  2. When the ready set is empty, `activateInactiveQueue` moves the best inactive queue to ready (only if its precedence is below `precedenceFloor`).
  3. On dispatch the queue joins `inProcessQueues` and gets a session budget. Over session budget, it is deactivated. Over total budget, it is retired.
  4. On finish, `handleQueue` snoozes the queue if a politeness delay is due (wake time → `DelayQueue` or the disk overflow). Otherwise it re-enqueues the queue.
  5. `wakeQueues` returns queues whose delay has passed.
  6. A queue with zero items is marked exhausted. — [WorkQueueFrontier.java](https://raw.githubusercontent.com/internetarchive/heritrix3/master/engine/src/main/java/org/archive/crawler/frontier/WorkQueueFrontier.java)
- Budgets: each URI attempted from an active queue draws down the queue's "activity balance". At ≤ 0 the queue is deactivated and goes to the back of a FIFO of inactive queues. On reactivation it is replenished by `balance-replenish-amount`. If no other inactive queue exists, it is reactivated immediately. `queue-total-budget` (default -1) is a lifetime cap: when exceeded, the queue is *retired*. A retired queue keeps its URIs, still accepts new ones, does not count as pending work, and comes back only when settings change. Cost policies:
  - `ZeroCostAssignmentPolicy` (the default; budgets then have no effect; the page says the default "should probably be UnitCostAssignmentPolicy").
  - `UnitCostAssignmentPolicy` (each URI costs 1).
  - `WagCostAssignmentPolicy` (costs more for URIs that differ from their parent only in the query string).

  `hold-queues` makes new queues start inactive. — [Heritrix wiki: Frontier queue budgets](https://github.com/internetarchive/heritrix3/wiki/Frontier%20queue%20budgets)
- License: Heritrix3 is Apache-2.0 (source headers). Maintenance status in late 2026 could not be verified (GitHub API blocked). — [WorkQueueFrontier.java](https://raw.githubusercontent.com/internetarchive/heritrix3/master/engine/src/main/java/org/archive/crawler/frontier/WorkQueueFrontier.java)

### Inferences
- **Pattern to borrow (keys in RAM, bodies on disk/PG):** keep in memory only `{shopKey → nextAllowedAt, balance, precedence}` plus a small ready list of keys. Job bodies (payloads, results, traces) stay in PostgreSQL/JSON and are loaded only when a job is dispatched. That bounds RAM by the number of shops (tens to hundreds), not by the number of jobs (~17k products × shops).
- **Session budget for fairness:** give each shop a balance of N jobs per turn (for example 20–50). When it is used up, the shop goes to the back of the inactive FIFO. This stops one large competitor catalogue from starving the others. It is a direct copy of `balanceReplenishAmount` + `UnitCostAssignmentPolicy`. A "cost" can be higher for expensive jobs (Chromium page, AI call).
- **Snooze rather than poll:** a shop that answered 429/blocked goes to "snoozed until T" (DelayQueue / a `notBefore` column). SF Kentro already has `notBefore` and the B102 backoff (`market.shop.after`). The extra step from Heritrix is a *per-shop* (not per-job) snooze, so 500 jobs for a blocked shop are not each re-checked.
- **Retire:** a shop that keeps failing (budget of errors spent, `errorPenaltyAmount`-style) is retired: its jobs are kept but not counted as pending. Later a person or a settings change can un-retire it. This matches the existing "doubtShops"/blocked-shop ideas.

### Gaps
- Exact BDB-JE cache sizing defaults (`bdbCachePercent` etc.) were not fetched.
- Heritrix maintenance/release status as of Dec 2026 was not verified (GitHub API blocked).

## 2. Scrapy scheduler: memory vs disk queues, priority queues, dupefilter / request fingerprint

### Takeaway
Scrapy combines three pieces:
- a priority queue made of one FIFO/LIFO sub-queue per integer priority value;
- an optional disk copy of each sub-queue (enabled by `JOBDIR`) so a crawl can pause and resume;
- a "seen" set of SHA-1 request fingerprints.

`DownloaderAwarePriorityQueue` adds one priority queue per download slot (domain) and always pops from the slot with the fewest active downloads. This is a cheap and effective balancing rule that SF Kentro could use when assigning jobs to shops/PCs.

### Cited Findings
- `ScrapyPriorityQueue` negates the priority (`return -request.priority`) and keeps one downstream queue per distinct priority value. It tracks `curprio` (the lowest internal value that has requests). When a sub-queue empties, the queue is closed and `curprio` is recomputed. On disk, each priority gets its own subdirectory. `close()` returns the active priorities so they can be reopened on resume (`startprios`). — [scrapy/pqueues.py](https://raw.githubusercontent.com/scrapy/scrapy/master/scrapy/pqueues.py)
- `DownloaderAwarePriorityQueue` keeps one `ScrapyPriorityQueue` per download slot (domain). On `pop()` it asks the downloader for the number of active requests per slot and picks `min(stats)`. Ties are broken round-robin. Empty slot queues and their directories are removed. It refuses to run when `CONCURRENT_REQUESTS_PER_IP` ≠ 0. — [scrapy/pqueues.py](https://raw.githubusercontent.com/scrapy/scrapy/master/scrapy/pqueues.py)
- Scheduler:
  - It always has a memory queue (`SCHEDULER_MEMORY_QUEUE`). It adds a disk queue (`SCHEDULER_DISK_QUEUE`) only when `JOBDIR` is set. Both are wrapped by `SCHEDULER_PRIORITY_QUEUE`.
  - On enqueue, the dupefilter runs first unless `dont_filter` is set. Then the scheduler tries the disk queue and falls back to memory.
  - A request that cannot be serialized for disk is logged once, counted in `scheduler/unserializable`, and kept in memory.
  - On dequeue, memory is used first unless the disk queue's next priority is strictly better.
  - `JOBDIR_SYNC_EVERY` controls how often queue state is written. — [scrapy/core/scheduler.py](https://raw.githubusercontent.com/scrapy/scrapy/master/scrapy/core/scheduler.py)
- Request fingerprint: a JSON document with sorted keys made of `method`, the canonicalized URL (`canonicalize_url`, fragments dropped by default unless `keep_fragments`), `body` as hex, and optionally selected headers (`include_headers`). It is hashed with SHA-1 and cached per request. — [scrapy/utils/request.py](https://raw.githubusercontent.com/scrapy/scrapy/master/scrapy/utils/request.py)
- License: Scrapy is BSD-3-Clause (general knowledge; the GitHub API could not be queried to confirm).

### Inferences
- **"Fewest active downloads" slot choice** is the simplest way to keep shops/engines balanced without a full Heritrix budget system. When a worker asks for N jobs, pick from the shop/engine with the fewest leased jobs right now. With priority inside each shop, this is about 30 lines on top of `coord.claim()`.
- **Fingerprint = canonical, sorted JSON → hash** is directly reusable as SF Kentro's `dedupKey` for research jobs. Use something like `sha1(JSON.stringify({type, shop, productId, field, matchVersion}))`. Include `MATCH_VERSION` and the `workerrev` (when results depend on code) so a logic change correctly makes old work "not seen".
- **Memory-first, disk-fallback** mirrors SF Kentro's JSON + PG split: keep a small in-memory ready list and let PG hold the rest.

### Gaps
- The Scrapy docs site was blocked, so the default values of `SCHEDULER_PRIORITY_QUEUE` / `SCHEDULER_DISK_QUEUE` and `RFPDupeFilter` file details (`requests.seen` in JOBDIR) were not confirmed from docs in this session. From general knowledge, the default priority queue is `ScrapyPriorityQueue` and `RFPDupeFilter` writes hex fingerprints to `JOBDIR/requests.seen` (unverified here).
- The seen-set in Scrapy is an unbounded in-memory Python `set`. Scrapy itself has no bloom filter (third-party packages exist; not researched).

## 3. Frontera: backends, strategy workers, scoring, revisiting; maintenance status

### Takeaway
Frontera (Scrapinghub/Zyte) separates storage backends (SQLAlchemy, Redis, HBase) from the crawl *strategy* (which scores and prioritizes URLs) and connects distributed spiders, strategy workers and DB workers over a message bus (Kafka/ZeroMQ). It is BSD-3-Clause. All evidence points to it being effectively unmaintained (latest PyPI release about five years before late 2026, no recent pushes). Borrow the architecture idea ("strategy worker scores, DB worker stores, fetchers only fetch"), not the code.

### Cited Findings
- Frontera features: single-process or distributed run modes. Low-level backend access is separated from the crawling strategy. Built-in backends: SQLAlchemy, Redis, HBase. Message buses: Kafka and ZeroMQ. Strategies: breadth-first, depth-first, and Discovery (robots.txt + sitemaps). Optional use of Scrapy for fetching. License "3-clause BSD license, allowing to use in any commercial product". The repo shows 925 commits on master, 59 open issues, 14 open PRs, and no releases listed on GitHub. — [scrapinghub/frontera (GitHub)](https://github.com/scrapinghub/frontera)
- ecosyste.ms lists 20 PyPI versions with the latest release "about 5 years ago" and the repo last pushed "over 1 year ago" (relative dates, as of that page's crawl). — [ecosyste.ms: frontera](https://repos.ecosyste.ms/usage/pypi/frontera); latest version seen as 0.8.1 — [PyPI frontera](https://pypi.python.org/pypi/frontera)
- No explicit "unmaintained/archived" notice was found on the GitHub page. — [scrapinghub/frontera](https://github.com/scrapinghub/frontera)

### Inferences
- Frontera should be treated as **unmaintained** (no release for ~5 years, Python-only, depends on Kafka/HBase for distributed mode). It is not a dependency candidate for a Node 22 app.
- The idea worth keeping: **the scoring step is a separate component from the queue.** In SF Kentro, a "strategy" function would compute each product's priority score (section 7) and write it to the job row. `coord.js` only orders by that score and never re-scores during claim.

### Gaps
- Frontera's revisiting/re-crawl strategy details and the exact scoring API (`page_crawled`, `links_extracted`, `request_error` hooks) were not fetched. The exact date of the last commit was not verifiable (GitHub API blocked).

## 4. Apache Nutch AdaptiveFetchSchedule + academic theory of revisit intervals (Cho & Garcia-Molina, Poisson change rate)

### Takeaway
Nutch's adaptive rule is simple multiplicative feedback:
- changed → interval × (1 − 0.2);
- unchanged → interval × (1 + 0.2);
- optionally pull the next fetch toward the last modification ("sync delta");
- clamp to [60 s, 365 d].

The theory says page changes are roughly a Poisson process with rate λ. The naive estimate (changes / time) is biased when you check rarely, and Cho & Garcia-Molina's corrected estimator fixes that. Also, refreshing proportionally to change rate is *worse* than uniform for average freshness: pages that change too often should not be chased. For SF Kentro (prices/stock at competitor shops), a per-(shop, product) multiplicative interval à la Nutch, with clamps and a value weight, is the pragmatic choice.

### Cited Findings
- Nutch `AdaptiveFetchSchedule` defaults: `db.fetch.schedule.adaptive.inc_rate` = 0.2, `dec_rate` = 0.2, `min_interval` = 60 s, `max_interval` = 365 days, `sync_delta` = true, `sync_delta_rate` = 0.2. Host-specific min/max come from `adaptive-host-specific-intervals.txt`. A fixed interval in the record's metadata overrides everything. — [AdaptiveFetchSchedule.java](https://raw.githubusercontent.com/apache/nutch/master/src/java/org/apache/nutch/crawl/AdaptiveFetchSchedule.java)
- The algorithm, quoted from the source:
  - `STATUS_MODIFIED`: `interval *= (1.0f - DEC_RATE); modifiedTime = fetchTime;`
  - `STATUS_NOTMODIFIED`: `interval *= (1.0f + INC_RATE);`
  - `STATUS_UNKNOWN`: unchanged.
  - Sync delta: `delta = fetchTime - modifiedTime; if (delta > interval*1000) interval = delta/1000; offset = round(delta * SYNC_DELTA_RATE)` (capped against max interval); `refTime = fetchTime - offset`.
  - Clamp to `[minInterval, maxInterval]`; `nextFetch = refTime + interval*1000`.

  License: Apache-2.0. — [AdaptiveFetchSchedule.java](https://raw.githubusercontent.com/apache/nutch/master/src/java/org/apache/nutch/crawl/AdaptiveFetchSchedule.java)
- Change-rate estimation: the simple estimator of mean time between changes is ∆̂ = T/X (T = total time observed, X = number of changes). When the crawl interval C is similar to ∆ it is asymptotically biased, because several changes inside one interval look like one. Cho & Garcia-Molina (section 4.2) give a bias-corrected estimator ∆̂* = −1 / log((T − X + 0.5)/(T + 0.5)), with T counted in crawl intervals. It has "significantly better bias, even for small (N < 50) observations, especially when C/∆ is in the neighborhood of 0.5–2.0". Google's measurements found up to 25% of a fast-changing sample changing ≤ hourly and > 50% in < 4 h. Non-Poisson (regular, scheduled) updates break the asymptotics. — [Grimes & O'Brien (Google), "Microscale Evolution of Web Pages"](https://storage.googleapis.com/gweb-research2023-media/pubtools/pdf/34427.pdf); original: Cho & Garcia-Molina, "Estimating frequency of change", ACM TOIT 3(3):256–290, 2003 (cited in the same paper).
- Refresh policies: in "Synchronizing a Database to Improve Freshness" / "Effective page refresh policies", uniform refresh (same frequency for all pages) beats proportional refresh (frequency ∝ change rate) on average freshness, under Poisson changes. The optimal policy (non-uniform) beats both. Some intuitive policies do worse than the naive one. Validated on 270 websites over 4+ months. — [Cho & Garcia-Molina 1999/2000 (UW course copy)](https://courses.cs.washington.edu/courses/cse591d/00sp/cho.pdf); [Duke lecture slides](https://courses.cs.duke.edu/spring02/cps296.1/lectures/04-web-search.pdf); [arXiv 1310.4774 summary](https://arxiv.org/pdf/1310.4774)
- A 2026 paper notes uniform refresh is often optimal for a pure freshness objective, but this depends on the objective and on a homogeneous population. With different importance weights per item, per-item allocation is better. — [arXiv 2610.09519](https://arxiv.org/pdf/2610.09519)

### Inferences
- **Formula to adopt for price/stock re-checks (per shop × product):**
  - next interval `I ← clamp(I × 0.8 if price/stock changed else I × 1.2, Imin, Imax)`.
  - Suggested bounds: `Imin` = 1 day, `Imax` = 60–90 days. These are starting values, not measured.
  - When a change is seen after a long gap, apply the Nutch sync-delta idea: since the last modification time is unknown for shop pages, use "first time we saw the new value".
- **Estimate λ from history** once ≥ 5–10 observations exist: n = number of checks at roughly regular interval C, X = number of checks that saw a change. Then λ̂ = −ln((n − X + 0.5)/(n + 0.5)) / C. This is the same formula as above, rearranged to rate per unit time. Use it for the "Prices" dashboard ("this shop changes price every ~N days").
- **Don't chase fast changers:** per Cho & Garcia-Molina, do *not* give the most volatile shops proportionally more checks. Give extra checks to *important* products (stock items, high margin, ads on st), not to volatile ones. Weight by importance, cap by budget.
- Product *identity* data (SKU, EAN, brand, photos from `codes.web`) changes very rarely. Use long intervals plus per-field `openNeeds/dueAt` (already in SF Kentro) with multiplicative backoff on "nothing found", e.g. 7 → 14 → 28 → 56 days.

### Gaps
- The exact closed-form optimal refresh frequencies (Lagrangian solution from Cho & Garcia-Molina 2003 TODS "Effective page refresh policies") were not retrieved. Only the qualitative result is cited.
- Nutch generator top-N scoring (`generate.topN`, `ScoringFilter.generatorSortValue`, OPIC) was not fetched in this session.

## 5. PostgreSQL-backed job queues (pg-boss, Graphile Worker, River, Oban) vs Redis (BullMQ); throughput

### Takeaway
For SF Kentro's volumes (thousands to tens of thousands of jobs/day, a handful of workers), a PostgreSQL queue using `SELECT … FOR UPDATE SKIP LOCKED` is more than enough. Graphile Worker measured about 15.6k jobs/s without batching and about 184k jobs/s with batching on one desktop. Redis/BullMQ adds a service without adding needed capacity. The useful ideas to copy are the uniqueness *policies* (pg-boss `short`/`singleton`/`stately`) and BullMQ's "rate-limit error puts the job back without spending an attempt".

### Cited Findings
- **Graphile Worker** (MIT, Node.js job queue for PostgreSQL, ~2.5k stars) — [graphile/worker](https://github.com/graphile/worker).
  - Performance: ~183k jobs/s executed, avg latency `add_job`→start 4.16 ms (max 13.84 ms), ~202k jobs/s queued via one `add_jobs` batch.
  - perfTest: ~184k jobs/s *with* batching vs ~15.6k jobs/s *without* (latency ≈ 4.3–4.5 ms). ~196k jobs/s across 4 workers at concurrency 24.
  - Hardware: i9-14900K desktop, DB local ("not realistic", RDS/EC2 test is a TODO).
  - `localQueue` pre-fetches jobs per pool (risk: more jobs locked if a worker dies; `localQueue.ttl` bounds it). `completeJobBatchDelay`/`failJobBatchDelay` batch the releases (250 ms suggested). — [graphile/worker performance.md](https://raw.githubusercontent.com/graphile/worker/main/website/docs/performance.md)
- **pg-boss** (MIT: "pg-boss is MIT licensed and always will be"):
  - Requires Node 22.12+ (or Bun) and PostgreSQL 13+.
  - Uses SKIP LOCKED so concurrent workers don't block each other.
  - Priority queues; retries with exponential backoff; cron and RRULE scheduling and deferral; dead-letter queues with redrive; queue policies for rate limiting/debouncing/concurrency.
  - Job dependency workflows, pub/sub fan-out, transactional job creation (Drizzle/Knex/Kysely/Prisma adapters), LISTEN/NOTIFY delivery, OpenTelemetry, multi-master.
  - No throughput numbers published. — [timgit/pg-boss](https://github.com/timgit/pg-boss)
- pg-boss queue policies:
  - `standard` (default, no uniqueness).
  - `short`: only one *queued* (created) job per `singletonKey`. A unique index is on (name, singletonKey) WHERE state='created'. Further `send()` returns `null`.
  - `singleton`: only one *active* job per key, others may wait.
  - `stately`: at most one job per state (created/retry/active) per key, i.e. short + singleton.
  - Pitfall: a rejected enqueue returns `null` rather than throwing.

  Sources: [pg-boss API docs: queues](https://timgit.github.io/pg-boss/api/queues); [DeepWiki: queue policies (auto-generated, unofficial)](https://deepwiki.com/timgit/pg-boss/7.2-queue-policies); [Basedash: what we learned running background jobs on postgres](https://www.basedash.com/blog/what-we-learned-running-background-jobs-on-postgres)
- **BullMQ** (Redis):
  - Worker option `limiter: {max, duration}` is *global* across all workers of a queue (10 workers with `max: 10` still run only 10 per interval). Rate-limited jobs stay in waiting.
  - Manual limit for external 429s: `worker.rateLimit(ms)` then throw `Worker.RateLimitError()`. The job returns to wait "without being marked failed or consuming an attempt".
  - Group keys (per-customer rate limits) were *removed* in BullMQ 3.0 from the open-source package.
  - `getRateLimitTtl` / `removeRateLimitKey` helpers. — [bullmq docs/gitbook/guide/rate-limiting.md](https://raw.githubusercontent.com/taskforcesh/bullmq/master/docs/gitbook/guide/rate-limiting.md)

### Inferences
- **DB queue vs Redis:** SF Kentro's coordinator already persists to PG/Supabase. Its real throughput need is at most a few jobs per second (each `market.shop`/`codes.web` job takes seconds to minutes of network I/O). That is 3–4 orders of magnitude below what a PG SKIP LOCKED queue does in Graphile's test. Redis would add a second stateful service on the central PC with no benefit. Recommendation: stay on PostgreSQL.
- **Claim query shape to use when the PG backend is primary** (standard SKIP LOCKED pattern; general knowledge, Postgres ≥ 9.5):
  ```sql
  UPDATE jobs SET status='assigned', worker_id=$1, lease_until=now()+interval '90 s', attempts=attempts+1
  WHERE id IN (SELECT id FROM jobs WHERE status='queued' AND not_before<=now() AND type = ANY($2)
               ORDER BY priority DESC, human DESC, created_at
               LIMIT $3 FOR UPDATE SKIP LOCKED)
  RETURNING *;
  ```
  plus a partial index `ON jobs(priority DESC, created_at) WHERE status='queued'`. Supabase pooling (PgBouncer transaction mode) does not support LISTEN/NOTIFY, so polling every 1–2 s (or the existing HTTP long-poll from workers) is the safe choice.
- **Uniqueness:** SF Kentro's `dedupKey` behaves like pg-boss `stately`: one live (queued or running) job per key, and a re-request returns the existing job. In PG this is enforceable with a partial unique index `UNIQUE(dedup_key) WHERE status IN ('queued','assigned')`. That gives race-free dedup across processes, which a JSON file store cannot give.
- **Rate-limit ≠ failure:** copy BullMQ's semantics. When a shop answers 429/captcha, the job goes back with `notBefore`, does *not* consume an attempt, and the *shop* is snoozed. SF Kentro's `release()` partly does this already (first 5 releases refund the attempt).
- **Prefetch trade-off:** Graphile's `localQueue` shows that prefetching boosts throughput but locks more jobs if a worker dies. SF Kentro's 90 s lease already bounds that loss. Keep the prefetch per worker small (≈ cores).

### Gaps
- **River (Go):** the README raw URL returned 404 (repo layout changed or the path is wrong). Features (unique jobs by args/period/state, priorities 1–4, snooze, periodic jobs, MPL-2.0 license) are from general knowledge only and were NOT verified in this session.
- **Oban (Elixir):** not fetched. Unique jobs (period/fields/states), per-queue concurrency, rate limiting and global limits are, from general knowledge, partly Oban Pro (commercial). Unverified.
- Latest versions/release dates of pg-boss, graphile-worker, BullMQ in late 2026 could not be checked (GitHub API blocked; the GitHub pages showed no Releases section).
- No independent benchmark of pg-boss throughput was found.

## 6. Dedup: bloom/cuckoo filters, simhash content hashing, idempotency keys

### Takeaway
At SF Kentro's scale (~17k products × ~tens of shops, i.e. hundreds of thousands of (shop, URL) keys at most), an exact set of SHA-1/xxhash fingerprints in PG (or a Map in RAM: ~20 bytes × 500k ≈ 10 MB) is cheaper and more correct than a bloom filter. Use content hashing to skip re-parsing unchanged pages, and simhash only for "almost the same page". Heritrix's two-level dedup (URI-seen filter before queueing + payload-digest dedup after fetch) is the model.

### Cited Findings
- Heritrix uses two separate systems: `UriUniqFilter` (filter before entering the frontier) and deduplication by payload digest against previous crawls. — [Heritrix wiki: Frontier](https://github.com/internetarchive/heritrix3/wiki/Frontier)
- Scrapy's request fingerprint = SHA-1 of sorted-key JSON {method, canonical URL without fragment, body hex, selected headers}. — [scrapy/utils/request.py](https://raw.githubusercontent.com/scrapy/scrapy/master/scrapy/utils/request.py)
- Google's page-change study used simhash and counted a page as changed when ≥ N simhash bits differed. Only a small (< 5%) part of the sample changed by 6+ bits on every access. — [Grimes & O'Brien, Microscale Evolution of Web Pages](https://storage.googleapis.com/gweb-research2023-media/pubtools/pdf/34427.pdf)
- SF Kentro's coordinator already applies `dedupKey` (one live job per key) and an idempotency key per result (a second delivery answered "ok", not re-applied). — local code `app/lib/coord.js` lines 10–12, 44–65, 183–203.

### Inferences
- **Three dedup layers for SF Kentro:**
  1. **Request dedup** (before queueing): `dedupKey = hash(type, shop, product, field, MATCH_VERSION)`. Already present. Add a DB-level partial unique index in PG.
  2. **Fetch dedup** (after download): store `sha1(normalized HTML/JSON-LD)` per (shop, URL) with `fetchedAt`. If the hash is equal to last time, skip parsing/AI and record "unchanged" (feeds the Nutch interval rule as `NOTMODIFIED`). Also send HTTP `If-None-Match`/`If-Modified-Since` where shops support ETag/Last-Modified.
  3. **Result idempotency** (already present).
- **Normalize before hashing:** strip scripts, CSRF tokens, timestamps and "recently viewed" blocks. Better still, hash only the extracted facts (price, stock, SKU, EAN, title, image URLs). A "fact hash" never gives false "changed" signals from page noise. That makes simhash unnecessary for the price use case.
- **Bloom filter math** (standard formula, for reference only): for n items and false-positive rate p, the bits needed are m = −n·ln p / (ln 2)², with k = (m/n)·ln 2 hashes. For n = 1M and p = 1%, that is ≈ 9.6 bits/item ≈ 1.2 MB. A bloom filter can say "seen" for a never-seen item. In SF Kentro's accuracy-first rules, a false "seen" would silently skip research. So prefer exact sets unless RAM becomes a proven problem.

### Gaps
- No primary source fetched for cuckoo filters (Fan et al. 2014) or simhash (Charikar 2002 / Manku et al. 2007). Formulas above are standard textbook math, marked as inference.

## 7. Priority scoring for "which product to research next": value of information, staleness × importance, bandits for choosing sources/shops/engines

### Takeaway
Use one explicit score per pending job: **priority = importance × expected gain × staleness factor / cost**, with hard lanes for humans (`codes.one`, already a fast lane). For choosing *which shop / search engine / host* to query, a Beta-Bernoulli Thompson sampler per host ("did this host yield an accepted fact?") is simple, self-correcting and fits the existing `codefind.learnHosts/hostAdvice`. The academic refresh results argue for weighting by importance rather than by volatility.

### Cited Findings
- Re-crawling preferentially by rate of content update is "one of the most efficient ways to maintain an up-to-date corpus" (Google). — [Grimes & O'Brien](https://storage.googleapis.com/gweb-research2023-media/pubtools/pdf/34427.pdf)
- Uniform refresh beats proportional-to-change-rate refresh for average freshness. The optimal policy is non-uniform, and intuitive policies can be worse than naive ones. — [Cho & Garcia-Molina (UW copy)](https://courses.cs.washington.edu/courses/cse591d/00sp/cho.pdf); [Duke slides](https://courses.cs.duke.edu/spring02/cps296.1/lectures/04-web-search.pdf)
- With heterogeneous importance across items, the per-item allocation matters more than uniformity. — [arXiv 2610.09519](https://arxiv.org/pdf/2610.09519)
- Heritrix orders queues by precedence and stops crawling queues at or above `precedenceFloor` (255). Budgets rotate attention across hosts. — [WorkQueueFrontier.java](https://raw.githubusercontent.com/internetarchive/heritrix3/master/engine/src/main/java/org/archive/crawler/frontier/WorkQueueFrontier.java)
- Order of work in Cho, Garcia-Molina & Page, "Efficient crawling through URL ordering" (1998): importance-ordered crawling. — cited in [Grimes & O'Brien references](https://storage.googleapis.com/gweb-research2023-media/pubtools/pdf/34427.pdf)

### Inferences (proposed formulas — design suggestions, not sourced results)
- **Product research score** (computed by a "strategy" step, stored on the job, à la Frontera):
  `score = W_imp × W_gap × P_success × S_stale / C_cost`
  - `W_imp` (importance, 1–5): in stock / sold recently / on st ads / sf before st (existing `researchOrder`) / high price.
  - `W_gap`: number and weight of missing fields (SKU 3, EAN 3, photo 2, brand 2, price 1). This is the value of information: a field that would unlock an approval is worth more.
  - `P_success`: estimated chance this round finds something new, e.g. `(found+1)/(tries+2)` for this product class/brand. It decays with each fruitless attempt, so dead products sink naturally instead of being retried forever.
  - `S_stale = 1 − exp(−λ̂·age)`: the probability the stored value has changed since the last check (Poisson). Use λ̂ from section 4, or a prior per shop. For identity fields with no expected change, S_stale ≈ 1 if never checked, else small.
  - `C_cost`: expected seconds/requests (Chromium page = 5, plain HTTP = 1, AI call = 3).
- **Lanes, not just numbers:** keep strict precedence classes (like Heritrix precedence):
  0. human request (`codes.one`, `ai.call` asked by a person);
  1. blocking an approval in Διορθώσεις;
  2. scheduled refresh due;
  3. background discovery.

  Within a class, sort by score. This preserves the existing "human first" rule.
- **Bandit for hosts / engines / shops** (Thompson sampling, Beta-Bernoulli):
  - For each host h keep `α_h = 1 + successes`, `β_h = 1 + failures`. A success means the host gave a fact later accepted (same EAN/SKU, approved). Using *accepted* rather than merely *found* avoids rewarding noisy hosts.
  - To choose the next k hosts/queries, sample `θ_h ~ Beta(α_h, β_h)` and take the top-k by `θ_h / cost_h`.
  - Apply a discount (e.g. multiply α, β by 0.99 per day) so the system adapts when a shop changes layout or starts blocking.
  - UCB1 alternative: `mean_h + sqrt(2 ln N / n_h)`. It is deterministic and easier to explain, but explores more rigidly.
  - Thompson works well with small counts and needs no tuning. It fits a per-brand or per-category context: keep separate (α, β) per (host, brand) when n is large enough, otherwise back off to per-host.
- **Avoid redoing work:** a job is only created when `score > threshold` and `now ≥ dueAt` for that field. A failed search sets `dueAt = now + I`, where I grows ×2 per fruitless attempt (cap 90 days). A product-level change (new title/brand/EAN, new MATCH_VERSION) resets I. This is the Nutch rule applied to "nothing found".
- **Bounded RAM:** compute scores in SQL or in a streaming pass. Keep only the top-K (e.g. 500) jobs per type in the in-memory ready list (a binary heap). Refill when it drops below K/2. All other candidates live in PG/JSON. This is the Heritrix "keys in RAM, rest on disk" idea applied to scoring.

### Gaps
- No primary source fetched on Thompson sampling / UCB (Russo et al. "A Tutorial on Thompson Sampling" 2018; Auer et al. 2002 for UCB1) or on value-of-information in crawling. Formulas above are standard and marked as inferences.
- No published crawler was found that uses bandits for search-engine/host selection in a comparable "product identity" setting. The proposal is a design suggestion that would need measuring with `test/bench/` before adoption.
- The weights (importance tiers, field weights, cost units, interval bounds) are placeholders and need calibration from SF Kentro's own decision log (`lib/decisionlog.js`) and `web-trace` data.
