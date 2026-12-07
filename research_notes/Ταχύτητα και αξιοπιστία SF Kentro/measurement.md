# Honest performance measurement for SF Kentro (coordinator + Windows worker PCs, Node 22)

Research date: 2026-12-07. Access note: in this session the hosts crawlee.dev, docs.scrapy.org, brendangregg.com and sre.google could not be reached (DNS blocked by the session's network policy). Where possible I read the primary source code or docs instead, from raw.githubusercontent.com, the npm registry, nodejs.org and a local clone of apify/crawlee (commit 825c4fc, 2026-12-07). Facts about the USE method, the four golden signals, Heritrix and progress-bar studies come from search-result summaries, not from reading the full pages. They are marked as such.

Grounding in the current code (read on branch `local-first-no-render`):
- `app/lib/coord.js` already stores `createdAt` (enqueued), `startedAt` (leased or started), `completedAt`, `beatAt`, `progressAt`, `attempts` and `restarts` for each job. Workers also carry `done` and `failed` counters.
- `app/worker.js` (around lines 548–572) reports every 3 s: CPU smoothed with an EWMA (`lastCpu*0.7 + cpu*0.3`), RAM, `slots`, `busy`, and `perHour: {products, pages, searches, jobs, byEngine, spanMin}`. The `perHour` values are event counts over a sliding window of up to 10 minutes, scaled to one hour. A comment dated 30/11 records an earlier bug: the window was always multiplied by 6, so the rate looked low during the first 10 minutes.
- `app/lib/measure.js` (`node worker.js measure N`) is a live benchmark on N real products of specialforces.gr.
- I found no percentile computation in `app/lib` (searched for `percentile`, `p95`, `p50`).

---

## 1. Core metrics for queues and crawlers (USE, RED, golden signals, Little's Law)

### Takeaway
Three things should be measured and shown separately: throughput (finished products per hour), the time a job waits in the queue versus the time it is actually being worked on, and how busy each PC is against how much work is waiting for it. Durations should be shown as percentiles (p50/p90/p95), not only as averages. Little's Law is a free cross-check: if the numbers do not satisfy it, one of them is wrong.

### Cited Findings
- **USE method (Brendan Gregg).** "For every resource, check utilization, saturation, and errors." The definitions in his FISL13 slides: utilization is the "time resource was busy, or degree used"; saturation is the "degree of queued extra work"; errors are "any errors". His example saturation measures are CPU run-queue length and disk I/O wait-queue length. Gregg intends the method for early in an investigation, to find systemic bottlenecks. — [The USE Method](https://www.brendangregg.com/usemethod.html); [FISL13 USE Method slides](https://www.brendangregg.com/Slides/FISL13_USE_Method.pdf). These are search-result excerpts; the page itself was blocked here.
- **RED method (Tom Wilkie, Grafana).** For every service: Rate, Errors, Duration. It is service-oriented and has no explicit saturation signal. — [Grafana: The RED Method](https://grafana.com/blog/the-red-method-how-to-instrument-your-services/); [brandur: RED and USE](https://www.brandur.org/fragments/red-and-use) (search summary).
- **Four golden signals (Google SRE book, chapter "Monitoring Distributed Systems").** The signals are latency, traffic, errors and saturation. Secondary sources say the book recommends separating the latency of successful requests from that of failed ones. They also describe its error taxonomy: explicit errors, implicit errors (success status but wrong content), and errors by policy (a success that misses a latency target). — [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) (blocked here); details via [ClickHouse: golden signals](https://clickhouse.com/resources/engineering/golden-signals) and [Better Stack guide](https://betterstack.com/community/guides/monitoring/sre-golden-signals/). I could not verify the book's exact wording.
- **Little's Law.** L = λW: the average number of items in the system equals the average arrival rate times the average time each item spends in the system. Sample-path proofs show it holds "subject to the existence and convergence of the three LL parameters". Little's 2011 paper also proves the law for a system that starts and ends empty, which fits a finite batch or a single day. — [Little, "Little's Law as Viewed on Its 50th Anniversary", Operations Research 59(3):536–549, 2011](https://people.cs.umass.edu/~emery/classes/cmpsci691st/readings/OS/Littles-Law-50-Years-Later.pdf); [RePEc record](https://ideas.repec.org/a/inm/oropre/v59y2011i3p536-549.html) (search summary).
- **Mature crawlers count successes and failures separately.** Crawlee keeps `requestsSucceeded`, `requestsFailed` and `requestsRetries`, with separate average durations for succeeded and failed requests, and a `requestsWithStatusCode` map. Scrapy counts `item_dropped_reasons_count/<Reason>`. — [crawlee statistics.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/crawlers/statistics.ts); [scrapy corestats.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/corestats.py)

### Inferences (a measurement design for SF Kentro)
- **Unit of work.** Define the headline unit as one product finishing one research job (`codes.web` / `codes.one` / `market.shop`), not pages, searches or "tasks". Keep pages and searches as secondary rates; the worker already reports these.
- **Goodput versus throughput.** "Products researched per hour" should count completed research. Show next to it "of which with a usable finding" (code, EAN, price or photo), and keep failed, stale and cancelled jobs out of both numbers. This follows the golden-signals advice to keep errors separate from latency and traffic, and the "implicit error" idea: a job that completed but found nothing.
- **Per-job times, from timestamps the coordinator already stores:**
  - wait = `startedAt − createdAt` ("Περιμένει")
  - service = `completedAt − startedAt` ("Δουλεύει")
  - total = `completedAt − createdAt`
  - For retried jobs, also store `firstStartedAt` and the sum of attempt durations. A lease expiry or retry otherwise resets `startedAt` and hides the time lost to it.
- **USE per PC.**
  - Utilization = busy slots / slots, averaged over the window. `busy` and `slots` already exist in `worker.js`.
  - Saturation = jobs queued that this PC is able to take, plus the age of the oldest queued job.
  - Errors = failures per hour by reason. Report search-engine blocks or pauses (`engines: paused`) separately from page errors.
  - Optional: `ai.waiting` as saturation of the AI resource.
- **RED per job type.** Rate (finished per hour), errors (failed per hour and % of finished), and duration (p50/p90/p95 of service time).
- **Little's Law sanity check over the last hour.**
  - avg running jobs ≈ throughput (jobs/h) × avg service time (h)
  - avg queued jobs ≈ dequeue rate × avg wait
  - If either side is off by more than about 20–30%, a timestamp or counter is wrong. Typical causes: jobs that finish without `completedAt`, duplicate counting across retries, or clock skew between PCs.
- **Use the coordinator's clock.** Compute all durations from timestamps taken on the coordinator, or from intervals the worker measured locally with a monotonic clock. Do not subtract timestamps taken on two different PCs: Windows clocks can drift.

### Gaps
- I could not read the SRE chapter, Gregg's page or Little's paper in full (blocked or not fetched). The quotes above are search excerpts.
- I found no published "standard" threshold for when a Little's Law mismatch indicates a measurement bug. The 20–30% figure is my judgement.

---

## 2. How mature crawlers report statistics (Scrapy, Crawlee, Heritrix)

### Takeaway
Scrapy logs, once a minute, the rate over the last interval (pages/min and items/min) plus a rich JSON of deltas and totals. Crawlee logs cumulative counters, average success and failure durations, rates averaged since the crawl started, and a retry histogram. Neither shows percentiles by default. SF Kentro can copy the good parts (interval deltas, success/failure split, retry histogram, error reasons) and add percentiles and wait-versus-work.

### Cited Findings
- **Scrapy LogStats.**
  - It logs "Crawled %(pages)d pages (at %(pagerate)d pages/min), scraped %(items)d items (at %(itemrate)d items/min)".
  - The rate is the delta since the previous log times `60/interval`. The interval is the `LOGSTATS_INTERVAL` setting; the constructor defaults to 60.0 s.
  - When the spider closes, it stores `responses_per_minute` and `items_per_minute` = total / minutes elapsed.
  - Source: [scrapy/extensions/logstats.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/logstats.py)
- **Scrapy CoreStats.**
  - Sets `start_time` and `finish_time` (UTC wall clock), `elapsed_time_seconds` (from `time.monotonic()`), `finish_reason`, `finish_reason_error`, `item_scraped_count`, `response_received_count`, `item_dropped_count` and `item_dropped_reasons_count/<ExceptionName>`.
  - Source: [scrapy/extensions/corestats.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/corestats.py)
- **Scrapy PeriodicLog.**
  - Logs a JSON object with three sections: `delta` (change in numeric stats since the last log), `stats` (current values) and `time` (`elapsed`, `log_interval`, `log_interval_real`, `start_time`, `utcnow`). It logs at start, every `LOGSTATS_INTERVAL`, and at the end.
  - The documented sample includes `scheduler/enqueued` (1050) versus `scheduler/dequeued` (992), which gives the backlog, and `downloader/response_status_count/200`.
  - Settings: `PERIODIC_LOG_DELTA`, `PERIODIC_LOG_STATS`, `PERIODIC_LOG_TIMING_ENABLED`.
  - Source: [scrapy docs/topics/extensions.rst](https://github.com/scrapy/scrapy/blob/master/docs/topics/extensions.rst)
- **Crawlee Statistics (current master, 2026-12).**
  - Persisted state fields: `requestsSucceeded`, `requestsFailed`, `requestsRetries`, `requestsFailedPerMinute`, `requestsSucceededPerMinute`, `requestMinDurationMillis`, `requestMaxDurationMillis`, `requestTotalFailedDurationMillis`, `requestTotalSucceededDurationMillis`, `crawlerStartedAt`, `crawlerFinishedAt`, `crawlerRuntimeMillis`, `requestRetryHistogram`, `requestAvgFailedDurationMillis`, `requestAvgSucceededDurationMillis`, `requestTotalDurationMillis`, `requestsTotal`, `requestsWithStatusCode`, plus `errors` and `retryErrors` from the error tracker.
  - `logIntervalSecs` defaults to 60. Each periodic log line is `calculate()` plus `retryHistogram`.
  - At the end the crawler logs "Final request statistics:".
  - Source: [crawlee statistics.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/crawlers/statistics.ts); [basic-crawler.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/basic-crawler.ts)
- **How Crawlee computes its rates.** `calculate()` sets `totalMinutes = (Date.now() − instanceStart)/60000`. Then `requestsSucceededPerMinute = round(requestsSucceeded / totalMinutes)`, and the averages are total duration / count (`Infinity` when the count is 0). Its rates are therefore lifetime averages, not recent windows. — [crawlee statistics.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/crawlers/statistics.ts)
- **Naming change in Crawlee.** Older Crawlee and Apify SDK docs name the rate `requestsFinishedPerMinute` and describe `requestRetryHistogram` as "Index 0 means 0 retries, index 2, 2 retries". Current master uses `requestsSucceededPerMinute`. — [crawlee.dev Statistics API](https://crawlee.dev/js/api/core/class/Statistics) and [Apify SDK 1.3 docs](https://docs.apify.com/sdk/js/docs/1.3/api/statistics) (search summary); [current source](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/crawlers/statistics.ts)
- **Crawlee persistence and tracing.** Statistics are persisted to the key-value store under `CRAWLEE_CRAWLER_STATISTICS_*` and survive migration, abort and resume. A separate `@crawlee/otel` package traces the request-handling pipeline into OpenTelemetry backends (Jaeger, Zipkin, SigNoz) and offers `wrapWithSpan` for user code. — [crawlee.dev Statistics](https://crawlee.dev/js/api/core/class/Statistics) (search summary); [packages/otel/README.md](https://github.com/apify/crawlee/tree/master/packages/otel)
- **Heritrix.** Its `StatisticsTracker` writes `crawl-report.txt` at the end of a crawl, with a bandwidth figure in KB/s. There is also `frontier-summary-report.txt` (discovered and queued counts; "can be unwieldy" on large crawls), a processors report, and a "Statistics Tracking" wiki page. I could not confirm the exact field list. — [Heritrix Output wiki (mirror)](https://github-wiki-see.page/m/internetarchive/heritrix3/wiki/Heritrix-Output); [Heritrix3 Statistics Tracking wiki](https://github.com/internetarchive/heritrix3/wiki/Statistics%20Tracking); [Job Page Data Elements](https://github.com/internetarchive/heritrix3/wiki/Job%20Page%20Data%20Elements) (search summaries only)

### Inferences
- **Interval rate versus lifetime rate.** Scrapy's live rate is a per-interval delta; Crawlee's is a lifetime average. A lifetime average reacts slowly and hides stalls; an interval rate is noisy. For the owner, show both, labelled plainly:
  - "τελευταία 15′: X/ώρα" (last 15 minutes)
  - "σήμερα: Y/ώρα από την ώρα που άνοιξε" (today, since the program started)

  The worker's current 10-minute window is a reasonable "recent" figure.
- **Copy Crawlee's success/failure split.** A failed product usually takes far less (fast error) or far more (timeout) time than a successful one, so mixing them distorts the averages.
- **Keep a retry histogram per job type** (0, 1, 2, 3+ attempts) and a table of failure reasons by count, like Scrapy's `item_dropped_reasons_count/<Reason>` and Crawlee's error tracker.
- **Copy Scrapy's enqueued − dequeued backlog**, per job type and per site (sf first).
- **Possible Scrapy bug (my reading, not reported anywhere I found).** `calculate_final_stats` uses `(finish_time - start_time).seconds`. In Python, `timedelta.seconds` excludes whole days, so a run longer than 24 h would get a wrong final rate. This is a reminder to compute elapsed time from a monotonic clock in milliseconds.

### Gaps
- The exact Heritrix `crawl-report.txt` and `hosts-report` field lists could not be verified (the wiki and readthedocs were reached only through search snippets).
- I did not verify the current default of `LOGSTATS_INTERVAL` in Scrapy's `default_settings.py`. The 60.0 above is the constructor default in `logstats.py`.

---

## 3. Lightweight implementation in Node 22 (histograms, metrics libraries, profiling)

### Takeaway
At SF Kentro's scale (about 10–20 thousand products and well under 100 thousand jobs a day), the simplest honest approach needs no library at all. Store each job's durations (in ms) on the job record, and compute exact percentiles on the coordinator by sorting a windowed array. Node 22's built-in `perf_hooks.createHistogram()` is the free option for in-process histograms. HDR, t-digest, prom-client and OpenTelemetry are optional extras.

### Cited Findings
- **`perf_hooks.createHistogram()` exists in Node 22.**
  - Added in v15.9.0. Options: `lowest` (default 1), `highest`, `figures` (1–5, default 3).
  - `RecordableHistogram` has `record(val)` (integers; recording 0 only became possible in v26.11), `add(other)` (added v17.4.0), `percentile(p)`, `percentiles`, `min`, `max`, `mean`, `stddev`, `count`, `reset()`.
  - Source: [Node.js perf_hooks docs (v26.14 page)](https://nodejs.org/api/perf_hooks.html)
  - Local check on Node v22.23.5: `add`, `percentile` and `percentiles` exist and work.
- **Newer histogram features need Node 26, not Node 22.**
  - Node 26 docs list `createSlidingWindowHistogram` (v26.10.0), `mannWhitneyTest` (v26.8.0), `meanCI`/`percentileCI` (v26.9.0), `recordCorrected` (coordinated-omission correction, v26.8.0), `subtract`, `welchTest`, `ksTest`, `cliffsD` and `burnRate`.
  - On Node 22.23.5, `typeof createSlidingWindowHistogram` and `typeof h.mannWhitneyTest` are both `undefined`.
  - Source: [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html); local test.
- **Event-loop health.**
  - `monitorEventLoopDelay({resolution})` (added v11.10.0; default resolution 10 ms) returns a histogram of event-loop delays in nanoseconds.
  - `performance.eventLoopUtilization()` (added v14.10.0) returns cumulative `idle`, `active` and `utilization` (ELU), and can diff two earlier readings.
  - `performance.timerify(fn)` (added v8.5.0; async support and histogram option since v16) times function calls.
  - Source: [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html)
- **hdr-histogram-js** (latest 3.0.1, 2025-06-15).
  - Features "latency recording with coordinated omissions correction" (`recordValueWithExpectedInterval`, `copyCorrectedForCoordinatedOmission`) and "memory optimized packed histograms". The packed mode has "very low memory footprint but … way slower".
  - The optional WebAssembly build gives a boost "as high as twice as fast" but "is not enabled by default".
  - Sources: [HdrHistogramJS README](https://github.com/HdrHistogram/HdrHistogramJS/blob/master/README.md); [npm registry](https://registry.npmjs.org/hdr-histogram-js)
- **tdigest (npm)** (latest 0.1.3, 2026-08-26). A JS implementation of Dunning's t-digest for streaming quantiles. "The algorithm makes no guarantees, but behaves well enough in practice." — [npm tdigest](https://registry.npmjs.org/tdigest)
- **prom-client** (latest 15.1.3, 2024-06-27).
  - `collectDefaultMetrics()` adds process and event-loop metrics, with `eventLoopMonitoringPrecision` defaulting to 10 ms.
  - `AggregatorRegistry` merges metrics from `cluster` workers.
  - It needs a Prometheus server (or similar) to scrape it and keep history.
  - Source: [npm prom-client](https://registry.npmjs.org/prom-client)
- **@opentelemetry/sdk-metrics** (latest 3.1.2, 2026-12-02).
  - `PeriodicExportingMetricReader` has `cardinalityLimits` (default 2000 time series per instrument) and `maxExportBatchSize`.
  - It needs an exporter and a backend to be useful beyond the console.
  - Source: [npm @opentelemetry/sdk-metrics](https://registry.npmjs.org/@opentelemetry/sdk-metrics)
- **Profilers.** `clinic` latest is 13.0.0 (2023-06-28) and `0x` latest is 6.0.0 (2025-07-07). Clinic.js has had no npm release for about 3.5 years. — [npm clinic](https://registry.npmjs.org/clinic); [npm 0x](https://registry.npmjs.org/0x)

### Inferences
- **Recommended layering for SF Kentro (cheapest first):**
  1. **Job-level durations, exact.**
     - On completion the worker sends `{queuedMs, serviceMs, stages:{search, fetch, parse, match, ai, save}, pages, searches, outcome}`.
     - The coordinator appends one compact line per job to a daily JSONL file, or a PG table `job_timing`.
     - Percentiles come from sorting the last N values (for example, the last 24 h). Sorting 20 k numbers takes milliseconds.
     - Exact values avoid any bucket-approximation argument.
  2. **In-process histograms (optional), using Node 22's `createHistogram()`.** No dependency is needed. Values are integers, so record ms and start at ≥1. HDR precision means a recorded 3000 can read back as 3001 (seen in the local test).
  3. **Event-loop health of the coordinator and of each worker supervisor.** `monitorEventLoopDelay` p99 plus ELU, reported in the existing 3 s load report. A high ELU or delay means the PC process itself is the bottleneck, not the network.
  4. **Profiling only on demand.** Use `node --cpu-prof` (built into Node) to produce a `.cpuprofile` that Chrome DevTools opens. Prefer it over clinic, given clinic's release inactivity.
  5. **Prometheus, Grafana or OpenTelemetry only if a second developer or a hosted backend appears.** They add servers and cardinality management that a single developer does not need.
- **Merging across PCs.** Do not average per-PC percentiles; the result is meaningless. Either send raw durations to the coordinator (recommended) or merge histograms (`h.add(other)` within one process).
- **Overhead.** Per-job timestamps and one log line per job are negligible next to network fetches lasting seconds. I found no published overhead figures for prom-client or OTel in this setting.

### Gaps
- No primary benchmark of the CPU and memory overhead of prom-client, OTel JS metrics or hdr-histogram-js versus native `createHistogram` was found.
- Clinic.js's official maintenance status (archived or not) was not confirmed; only the last npm release date.

---

## 4. Tracing one job end to end ("where did the time go")

### Takeaway
SF Kentro does not need OpenTelemetry for this. A tiny in-house span recorder works: an array of `{stage, startMs, durMs, n, ok}` per job, measured with `performance.now()` on the worker and attached to the job result. The coordinator adds the queued and leased boundaries from its own clock. The UI then shows a per-product timeline and a daily "time split by stage" bar.

### Cited Findings
- Crawlee's own approach is OpenTelemetry spans around request handling (`@crawlee/otel`), with `wrapWithSpan` for user handlers, exported to Jaeger, Zipkin or SigNoz. With ESM it requires a module hook (`register('@opentelemetry/instrumentation/hook.mjs', ...)`); "Without the hook the crawler runs normally but no spans are produced." — [crawlee packages/otel/README.md](https://github.com/apify/crawlee/tree/master/packages/otel)
- `performance.mark()` and `performance.measure()` create `PerformanceMeasure` entries with `name`, `startTime`, `duration` and `detail`. `timerify` can time async functions (since v16). — [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html)
- The current coordinator stores `createdAt`, `startedAt`, `completedAt`, `beatAt` and `progressAt`, and a job `log` (last 30 entries). — `app/lib/coord.js` lines 67, 114, 158, 599 (local code)

### Inferences
- **Stages for SF Kentro:**
  - Set on the coordinator: `queued` (createdAt→startedAt), `leased→first heartbeat` (startup cost), `completed→saved` (the save to PG or JSON).
  - Set on the worker: `search` (per engine: ddg/bing/yahoo/searxng), `shopsearch`, `fetch` (per host; count, bytes, status), `parse/extract`, `match` (market.compare), `ai` (split into AI queue wait and generation, since the worker has an AI queue), `merge`, and `rate-limit wait` (time blocked on the shared IPC permits).
- **Record rate-limit and polite-pause waits as their own stage.** Otherwise "slow" gets blamed on the network when the real cause is deliberate throttling. This matters for an honest "waiting vs working" display.
- **Helper shape** (about 20 lines, no dependency): `const t = trace(); await t.span('search', () => ...); t.toJSON()`. Keep at most about 50 spans per job (aggregate repeated fetches per host) so job records stay small.
- **UI:**
  - Per product (the existing web-trace screen): a horizontal bar of stage durations plus a "Γιατί άργησε;" line naming the largest stage.
  - Daily: a stacked bar "Χρόνος ανά βήμα" (share of total service time by stage) and p50/p95 per stage.
- **Optional later.** The same span records could be exported to OTel by mapping them, if ever needed.

### Gaps
- No primary source compares the overhead of a hand-rolled span recorder against OTel tracing in Node. The "negligible" judgement is my inference from fetch durations measured in seconds.

---

## 5. Benchmarking methodology (replay fixtures, repetitions, statistics, capacity)

### Takeaway
Use two kinds of benchmark. An **offline replay benchmark** runs on recorded HTTP responses, so the code change is the only variable: deterministic, about 10+ repetitions, compare medians with a rank test. A **live benchmark** (the existing `worker.js measure N`) shows real-world effect, but it is noisy, so always report the spread and run A/B interleaved on the same products.

### Cited Findings
- **undici SnapshotAgent** (added in undici v7.13.0; "Stability: 1 – Experimental"). It "records real HTTP responses and replays them" in three modes: `record`, `playback` (no network) and `update` (replay known requests, record new ones). It works with all undici APIs, including `fetch`, and options include `snapshotPath`, `matchHeaders` and `autoFlush`. undici's latest version is 8.14.1 (2026-12-04). — [undici docs/api/SnapshotAgent.md](https://github.com/nodejs/undici/blob/main/docs/docs/api/SnapshotAgent.md); [npm undici](https://registry.npmjs.org/undici)
- **undici MockAgent** for hand-written intercepts. — [undici docs/api/MockAgent.md](https://github.com/nodejs/undici/blob/main/docs/docs/api/MockAgent.md); [best-practices/mocking-request.md](https://github.com/nodejs/undici/blob/main/docs/docs/best-practices/mocking-request.md)
- **nock** (latest 15.0.7, 2026-11-28) has `nock.recorder.rec()` / `play()` and "Nock Back" for record and replay. — [npm nock](https://registry.npmjs.org/nock)
- **Polly.js** ("Record, Replay, and Stub HTTP Interactions"). The last `@pollyjs/core` release was 6.0.6 (2023-07-20), so it appears inactive. — [npm @pollyjs/core](https://registry.npmjs.org/@pollyjs/core)
- **hyperfine's method.**
  - "at least 10 benchmarking runs", targeting about 3 seconds in total.
  - `--warmup N` for warm-cache runs; `--prepare` before each run for cold-cache runs.
  - "Statistical outlier detection to detect interference from other programs and caching effects."
  - A `scripts/welch_ttest.py` compares two benchmarks (`scipy.stats.ttest_ind(..., equal_var=False)`).
  - Sources: [hyperfine README](https://github.com/sharkdp/hyperfine/blob/master/README.md); [welch_ttest.py](https://github.com/sharkdp/hyperfine/blob/master/scripts/welch_ttest.py)
- **Rank test available in Node 26 only.** Node 26 added `histogram.mannWhitneyTest(other)`, a non-parametric test "that makes no assumptions about the shape of the distributions" with tie correction. It is not available in Node 22. — [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html)
- **Coordinated omission.** Recording latency only when a request completes underestimates latency during stalls. HDR offers `recordValueWithExpectedInterval` and Node 26 offers `recordCorrected` to compensate. — [HdrHistogramJS README](https://github.com/HdrHistogram/HdrHistogramJS/blob/master/README.md); [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html)

### Inferences (proposed benchmark protocol for SF Kentro)
1. **Fixed dataset.**
   - A frozen list of about 100 sf products: a stratified sample by kind and brand, plus hard cases (colour variants, missing EAN). Version it in `test/fixtures`.
   - The project already has `test/bench/*` and real catalogues in the scratchpad.
2. **Record once, replay many.**
   - Record search-engine result pages and shop pages with undici `SnapshotAgent` (`mode: 'record'`, then `'playback'`).
   - The project's `lib/http` would need to route through undici's dispatcher, which needs checking. The alternative is local mock servers, which the tests already use (`SFK_ALLOW_PRIVATE=1`).
   - Replay removes network variance, so only CPU, parse, match and AI time remain. This is the benchmark for code changes.
   - Store snapshots outside the repo if they contain third-party HTML at scale.
3. **Two kinds of metric.**
   - Speed: wall time per product, p50 and p95.
   - Correctness: products with an exact match found, wrong-colour matches (must be 0), and codes/EAN found.
   - A speed win that changes correctness is not a win. The project rule "ακρίβεια πάνω από ταχύτητα" (accuracy over speed) applies.
4. **Repetitions and warmup.**
   - At least 10 runs per variant (hyperfine's floor), plus 1–3 warmup runs discarded so JIT, disk cache and Ollama model load do not count.
   - Report "cold" separately when it matters, for example the first AI call that loads the model.
5. **Interleave A and B** (ABAB…) in the same session on the same PC, so drift (thermal, background Windows updates, other load) hits both equally.
6. **Statistics.**
   - Compare medians and report the spread (IQR or min–max).
   - For significance use Mann-Whitney U (rank based, robust to the long tails of network times). In Node 22 it takes about 30 lines of code; Node 26 has `histogram.mannWhitneyTest`.
   - Treat a change as real only if p < 0.05 and the median difference exceeds the run-to-run noise, for example 5%.
7. **Live benchmark** (`worker.js measure N`).
   - Run A and B on the same product list, interleaved per product, at the same time of day.
   - Report found-rate together with per-product time.
   - Never compare a live run with a replay run.
8. **Capacity test.**
   - In replay mode, step concurrency (1, 2, 4, … runners per PC) and plot throughput against p95 service time.
   - Capacity is the knee, where throughput stops rising and p95 rises sharply. Little's Law (in-flight ≈ throughput × service time) should hold at each step.
   - In live mode the limit is usually search-engine politeness, not CPU. The "rate-limit wait" stage from section 4 shows this directly.

### Gaps
- I did not verify whether the project's `lib/http.js` uses undici's global dispatcher (needed for `SnapshotAgent`). The developer should check.
- No primary source gives a recommended repetition count specifically for network-bound crawl benchmarks. The "≥10" is borrowed from hyperfine's default for CLI commands.

---

## 6. Showing ETA honestly

### Takeaway
Estimate the time remaining as items left ÷ recent throughput, and show it as a range rather than a single number. Recompute it from real completions only, and say when there is not enough data yet. Progress-bar research shows that perceived speed can be manipulated (accelerating bars feel faster), which is exactly what an honest owner dashboard should avoid.

### Cited Findings
- **Perceived duration can be manipulated.** Harrison, Amento, Kuznetsov and Bell, "Rethinking the progress bar" (UIST '07, pp. 115–118), studied how progress-bar behaviour changes perceived duration. The authors say the findings can be used to make a process "seem faster without any change to the actual duration". Secondary reports say pauses early in a process are more tolerated than late ones, and that bars speeding up toward the end feel faster. — [UIST archive](https://uist.acm.org/archive/html/keywords/kwbar.html); [Chris Harrison project page](https://www.chrisharrison.net/index.php/Research/ProgressBars); [OII summary](https://www.oii.ox.ac.uk/?p=15275); [CORE PDF](https://core.ac.uk/download/357386233.pdf) (I did not read the full text)
- **Smoothed rates in the current code.** The worker smooths CPU with an EWMA, and its rate uses a window of up to 10 minutes scaled to the time actually run. That fix was made because the earlier "×6" scaling under-reported rates in the first 10 minutes. — `app/worker.js` lines ~548–572 (local code)
- **Node 26 histograms support EWMA** (`halfLife` option, `ewmaMean`/`ewmaStddev`). This is not in Node 22. — [Node.js perf_hooks docs](https://nodejs.org/api/perf_hooks.html)

### Inferences (an ETA recipe for SF Kentro)
- **Remaining work.** `N_left` = products still queued or in progress for the current goal, for example "all sf products without understanding". Use the same definition as the "κατανόηση %" bar.
- **Rate.** Use the products completed in the last 30–60 minutes across all PCs, counted on the coordinator from `completedAt`. Do not sum the per-PC `perHour` figures: they use different windows.
- **Range.**
  - Split the window into k = 6 sub-windows of 5–10 minutes, compute the throughput of each, and take the lowest and highest (or the 20th/80th percentiles).
  - ETA_range = `[N_left / rate_high, N_left / rate_low]`.
  - Display it as "περίπου 3–5 ώρες με τον σημερινό ρυθμό" ("about 3–5 hours at today's pace").
- **Honesty rules:**
  1. With fewer than about 20 completions in the window, show "Δεν υπάρχουν αρκετά στοιχεία ακόμα" ("not enough data yet") rather than a number.
  2. If throughput is 0 because PCs are off or it is outside the "Πότε στο φουλ" hours, say why ("Σταματημένο: οι υπολογιστές είναι κλειστοί") instead of showing ∞ or a stale ETA.
  3. Always add the condition "με τους υπολογιστές που δουλεύουν τώρα" ("with the PCs working now"), because throughput depends on how many PCs are on.
  4. The progress bar moves only on real completions, never on time passing or fake easing.
  5. Show "τελευταία ενημέρωση: πριν από Χ′" ("last update: X minutes ago") so a frozen number is visible.
- **Owner-facing card** (Greek UI labels, plain words), replacing "tasks running":
  - "Έρευνα προϊόντων: **42 / ώρα** (τελευταία ώρα) · σήμερα 310"
  - "Χρόνος ανά προϊόν: **συνήθως 1′20″** (μισά πιο γρήγορα) · **τα αργά 4′10″** (95%)" — that is p50 and p95
  - "Περιμένουν στη σειρά: **1.240** · το παλιότερο περιμένει 2 ώρες"
  - "Από τον χρόνο: **Δουλεύει 35% · Περιμένει μηχανή αναζήτησης 50% · AI 15%**" — share by stage
  - "Λάθη: **3%** (κυρίως: μπλοκάρισμα Bing)"
  - "Τελειώνει: **περίπου 25–35 ώρες** με 2 υπολογιστές"
  - Per PC (USE): "Γεμάτος 80% · 12 δουλειές τον περιμένουν · 0 λάθη"

### Gaps
- I found no primary, peer-reviewed source specifically on confidence-interval ETAs for batch jobs. The sub-window min/max method is a practical heuristic I propose, not a cited standard.
- I could not read the full text of Harrison et al. 2007; effect sizes are unverified.
