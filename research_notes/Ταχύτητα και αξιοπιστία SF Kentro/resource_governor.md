# Adaptive concurrency / resource governance mechanisms a Node.js 22 "Resource Governor" could borrow

Research date: 2026-12-07. Method: primary sources first. Crawlee and Netflix concurrency-limits were cloned and read directly (Crawlee `master` @ 825c4fc, 2026-12-07; tags `v4.0.0` released 2026-12-03 and `v3.18.1` 2026-08-12; Netflix concurrency-limits `main` @ 78a74b9, latest tag v0.5.4). npm metadata was queried live. Node/libuv docs were read from the v22.x sources. Note: www.envoyproxy.io was blocked by the session network; the Envoy docs were read from the envoyproxy/envoy GitHub sources instead.

## 1. Crawlee: AutoscaledPool, Snapshotter, SystemStatus, and the v4 ConcurrencySystem

### Takeaway
GPT's claim is **confirmed, with a caveat about the version**. Crawlee **v4.0.0 (released 2026-12-03)** adds a real, public `ConcurrencySystem` class. You can inject one instance into several crawlers or pools, and it caps their *combined* concurrency against one budget. It has **no per-consumer fairness**: whoever asks first gets the slot, and the docs say a late pool can be starved. In v3.x (≤3.18.1) no such class exists; each `AutoscaledPool` scales on its own. The algorithm is a simple, conservative feedback loop. Signals are boolean "overloaded" snapshots per resource, averaged over time. The limit changes by ±5% every 10 s. A 5-second "current" window gates each dispatch. Apache-2.0, so we may copy it with attribution.

### Cited Findings
**Versions, licence, location**
- Crawlee is licensed Apache License 2.0 (LICENSE.md in the repo root) — [LICENSE.md](https://github.com/apify/crawlee/blob/master/LICENSE.md)
- v4.0.0 was released 2026-12-03 (CHANGELOG). The same release contains the related fix "**basic:** adapt per-domain concurrency after HTTP 429 responses (#4474)" — [CHANGELOG v4.0.0](https://github.com/apify/crawlee/blob/v4.0.0/CHANGELOG.md)
- In v4.0.0 the autoscaling code lives in `packages/basic-crawler/src/internals/autoscaling/`: `autoscaled-pool.ts`, `concurrency-system.ts`, `cpu-load-signal.ts`, `event-loop-load-signal.ts`, `memory-load-signal.ts`, `storage-backend-load-signal.ts`, `load-signal.ts`, `snapshotter.ts`, `system-status.ts`, `weighted-avg.ts` (verified with `git ls-tree v4.0.0`) — [v4.0.0 autoscaling dir](https://github.com/apify/crawlee/tree/v4.0.0/packages/basic-crawler/src/internals/autoscaling)
- In v3.18.1 the code is in `packages/core/src/autoscaling/` (`autoscaled_pool.ts`, `snapshotter.ts`, `system_status.ts`, `client_load_signal.ts`, `cpu_load_signal.ts`, `event_loop_load_signal.ts`, `memory_load_signal.ts`, `load_signal.ts`). There is **no** concurrency-system file there — [v3.18.1 autoscaling dir](https://github.com/apify/crawlee/tree/v3.18.1/packages/core/src/autoscaling)

**ConcurrencySystem (v4): defaults and algorithm** (`concurrency-system.ts`)
- Defaults: `maxConcurrency` 200, `minConcurrency` 1, `desiredConcurrency` = minConcurrency, `desiredConcurrencyRatio` 0.9, `scaleUpStepRatio` 0.05, `scaleDownStepRatio` 0.05, `autoscaleIntervalSecs` 10 (docs: "We suggest using a value from 5 to 20"; below 1 "might have a severe impact on performance"), `loggingIntervalSecs` 60, `maxTasksPerMinute` Infinity — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- Two windows: `currentHistorySecs` default **5** gates task dispatch ("so that dispatch reacts to spikes quickly while scaling stays stable"), and `snapshotHistorySecs` default **30** drives autoscaling. These are `DEFAULT_CURRENT_HISTORY_SECS = 5` and `DEFAULT_SNAPSHOT_HISTORY_SECS = 30` — [system-status.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/system-status.ts)
- **Dispatch gate** `hasCapacityForTask()`:
  - It returns false if `currentConcurrency >= desiredConcurrency`.
  - It also returns false if the *current* (5 s) status is not idle **and** `currentConcurrency >= minConcurrency`. Below minConcurrency, tasks always start.
  - `tryRegisterTaskStart()` repeats the check, also checks the per-minute cap, and increments the count in one synchronous step. The doc comment: "Must be an atomic (synchronous) check-and-book … a check separated from the booking by an await lets two of them claim the last free slot at once."
  — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- **Autoscale tick** (every 10 s), evaluated on the *historical* (30 s) status:
  - Scale up when the system is idle AND `desired < max` AND `current >= floor(desired × 0.9)`. The last condition stops the limit from growing when it isn't being used. Step = `ceil(desired × 0.05)`, so always at least 1.
  - Scale down when the system is overloaded AND `desired > min`. Step = `ceil(desired × 0.05)`.
  - A tick does nothing while the per-minute cap is reached.
  — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- `maxTasksPerMinute` is enforced with a 60-slot array of per-second counts, shifted every 1000 ms. The cap is checked only in `tryRegisterTaskStart`, "so that an empty queue never blocks the pool for a whole extra minute" — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- **Sharing semantics:**
  - "Sharing one instance between several pools (and therefore several crawlers) caps their combined compute, instead of letting each scale independently and oversubscribe the machine."
  - Fairness caveat: "ConcurrencySystem does not [allocate per consumer]: it serves whoever asks first, which can starve a pool that joins a saturated system late."
  - The `IConcurrencySystem` interface (`desiredConcurrency`, `currentConcurrency`, `isRunning`, `hasCapacityForTask(consumer)`, `tryRegisterTaskStart(consumer, taskId)`, `registerTaskEnd(consumer, taskId)`) lets you substitute your own governor, for example a per-consumer one.
  — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- Upgrade guide: "Everything that decides whether there is free compute for one more task … moved out of AutoscaledPool into a new ConcurrencySystem … The point is sharing: inject one instance into several crawlers to cap their combined concurrency against a single budget." `AutoscaledPool` is now `@internal`. Whoever builds a ConcurrencySystem owns `start()`/`stop()`. `maxConcurrency` can be changed at runtime, e.g. lowered to 10 on a 429 in `errorHandler` — [Upgrading to v4: autoscaling](https://github.com/apify/crawlee/blob/master/docs/upgrading/upgrading-v4/autoscaling.md)
- The "Running multiple crawlers" guide confirms: "Inject the same ConcurrencySystem into several crawlers to cap their combined concurrency" — [multiple-crawlers.mdx](https://github.com/apify/crawlee/blob/master/docs/guides/multiple-crawlers.mdx)
- The v4 AutoscaledPool task loop still has `maybeRunIntervalSecs` default **0.5** (it polls for ready tasks every 500 ms, and also after each task finishes) and `taskTimeoutSecs` default 0 (off) — [autoscaled-pool.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/autoscaled-pool.ts)

**Load signals: exact semantics and thresholds (v4)**
- **Shared evaluation:** each signal stores boolean snapshots `{createdAt, isOverloaded}`. For a window it computes a time-weighted average: each snapshot's weight is the time since the previous snapshot, with a 0 ms gap counted as 1. The signal is overloaded when `wAvg > overloadedRatio`. The system is overloaded if **any** signal is overloaded — [load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/load-signal.ts), [system-status.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/system-status.ts)
- **Event loop:** a timer every **0.5 s**. Delay = `now − prevSnapshot − 500ms`. A snapshot is overloaded if delay > `maxBlockedMillis` **50 ms**. The signal is overloaded when > **60 %** of the window's snapshots are (`overloadedRatio` 0.6) — [event-loop-load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/event-loop-load-signal.ts)
- **CPU:** fed by `SYSTEM_INFO` events. A snapshot is overloaded when used-CPU ratio > `maxUsedCpuRatio` **0.95**. The signal is overloaded when > **40 %** of snapshots are (`overloadedRatio` 0.4). `systemInfoIntervalMillis` default **1000 ms** — [cpu-load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/cpu-load-signal.ts), [configuration.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/configuration.ts), [local-event-manager.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/events/local-event-manager.ts)
- **CPU measurement without a cgroup:** `getCurrentCpuTicks()` sums `os.cpus()` times across all cores and returns `1 − Δidle/Δtotal` since the previous call. With a cgroup it reads `cpu.max`/`cpu.stat` — [cpu-info.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/system-info/cpu-info.ts)
- **Memory:**
  - Budget = `availableMemoryRatio` (**0.25** of total RAM by default, env `CRAWLEE_AVAILABLE_MEMORY_RATIO`) or `CRAWLEE_MEMORY_MBYTES`.
  - A snapshot is overloaded when `(main RSS + all child-process RSS) / budget > maxUsedRatio` **0.9**. The signal is overloaded when > **20 %** of snapshots are (`overloadedRatio` 0.2).
  - A "critical" warning (rate-limited to once per 10 s) fires above `0.9·budget + 0.5·0.1·budget`, i.e. 95 % of budget.
  — [memory-load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/memory-load-signal.ts), [configuration.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/configuration.ts)
- **Memory on Windows:** child RSS comes from `psTree`, which on win32 spawns `powershell -NoProfile -Command "Get-CimInstance Win32_Process | Format-Table ProcessId,ParentProcessId,WorkingSetSize,Name"` (on Unix: `ps -A -o ppid,pid,stat,rss,comm`). The value is the process tree's WorkingSetSize, not system free memory — [ps-tree.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/system-info/ps-tree.ts), [memory-info.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/core/src/system-info/memory-info.ts)
- **Storage backend / client (429) signal:** polls every **1 s**. A snapshot is overloaded if the number of rate-limit errors (those that reached retry #2) grew by > **3** since the previous snapshot. The signal is overloaded when > **30 %** of snapshots are. In v3 this was called the "client" signal (`maxClientErrors` 3, `maxClientOverloadedRatio` 0.3) and tracked Apify API 429s, *not* target-site 429s — [storage-backend-load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/storage-backend-load-signal.ts), [v3 snapshotter.ts](https://github.com/apify/crawlee/blob/v3.18.1/packages/core/src/autoscaling/snapshotter.ts)
- **Custom signals:** implement `LoadSignal {name, overloadedRatio, start(ctx), stop(), getSample(ms)}` and pass it in `loadSignals.custom`. Each built-in can be switched off (`cpu: false`, …). `SnapshotStore` prunes history to the longest window queried — [load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/load-signal.ts), [snapshotter.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/snapshotter.ts)
- **v3.18.1 defaults (same numbers, older option names):**
  - Snapshotter: `eventLoopSnapshotIntervalSecs` 0.5, `clientSnapshotIntervalSecs` 1, `snapshotHistorySecs` 30, `maxBlockedMillis` 50, `maxUsedMemoryRatio` 0.9, `maxClientErrors` 3.
  - SystemStatus: `currentHistorySecs` 5, `maxMemoryOverloadedRatio` 0.2, `maxEventLoopOverloadedRatio` 0.6, `maxCpuOverloadedRatio` 0.4, `maxClientOverloadedRatio` 0.3.
  - AutoscaledPool: max 200, min 1, `desiredConcurrencyRatio` 0.9, up/down step 0.05, `maybeRunIntervalSecs` 0.5, `autoscaleIntervalSecs` 10, `loggingIntervalSecs` 60.
  - Configuration: `maxUsedCpuRatio` 0.95, `availableMemoryRatio` 0.25, `systemInfoIntervalMillis` 1000.
  — [v3 snapshotter.ts](https://github.com/apify/crawlee/blob/v3.18.1/packages/core/src/autoscaling/snapshotter.ts), [v3 system_status.ts](https://github.com/apify/crawlee/blob/v3.18.1/packages/core/src/autoscaling/system_status.ts), [v3 autoscaled_pool.ts](https://github.com/apify/crawlee/blob/v3.18.1/packages/core/src/autoscaling/autoscaled_pool.ts), [v3 configuration.ts](https://github.com/apify/crawlee/blob/v3.18.1/packages/core/src/configuration.ts)

**Per-domain 429 handling (v4, ThrottlingRequestManager)**
- On a 429 from a domain:
  - Backoff = `Retry-After` if given, else `baseDelaySecs` (**2 s**) × 2^(consecutive429−1), capped at `maxDelaySecs` (**60 s**).
  - The per-domain concurrency cap becomes `max(1, floor(inFlight/2))` (multiplicative decrease).
  - Other in-flight requests that come back 429 during the active backoff are treated as the same event, so they don't double the backoff again.
  - An epoch counter stops stragglers from raising a cap that was just halved.
  - After `maxDomainStallSecs` (**900 s**) without a single success, the crawl throws `PersistentRateLimitError`.
  — [throttling-request-manager.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/throttling-request-manager.ts)
- On each success the cap grows by `1/cap` (additive increase of about +1 per "window" of `cap` successes, TCP-style), and the 429 streak counter resets — [throttling-request-manager.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/throttling-request-manager.ts)

### Inferences
- The Crawlee model maps directly onto our design. One global `ConcurrencySystem`-like object lives in the **supervisor**. Workers ask it for a slot over IPC. Because "check and book" must be atomic, the booking must happen in one place (the supervisor's single event loop), not in each child process.
- Crawlee's signals are *binary per snapshot, ratio over a window*. This is robust to noise and easy to explain ("CPU was over 95 % in more than 40 % of the last 30 s"). It suits a user-facing status line well.
- On Windows, Crawlee's memory measurement (spawning PowerShell + CIM every second) is costly. A Windows app should measure memory more cheaply: the children report `process.memoryUsage().rss` over IPC, and the supervisor sums them.
- The scale-down step is only 5 % per 10 s, which is slow for LLM calls that each use GBs of RAM. Crawlee relies on the 5 s dispatch gate for fast reaction, and so should we: stop *starting* tasks immediately, and only change the long-term target slowly.
- Crawlee explicitly has no fair sharing. For our two-lane (fast / bulk) design, Netflix-style partitions (section 2) should sit on top.
- Crawlee's CPU path when no cgroup is found uses `os.cpus()` tick deltas. That works on Windows (no cgroups), but this is an inference from the code path; it was not tested on Windows here.

### Gaps
- I did not run Crawlee v4 on Windows to confirm that `getCgroupController` returns null cleanly there.
- I found no published benchmarks on how Crawlee's thresholds were tuned. The defaults appear to be heuristics carried over from the Apify SDK.

## 2. Netflix concurrency-limits (Vegas, Gradient2, AIMD) and ports (Node, Envoy)

### Takeaway
Netflix's library treats concurrency like a TCP congestion window and adapts it from **latency (RTT) and drops**.
- **AIMD** is the simplest: +1 when busy and healthy, ×0.9 on a drop or timeout.
- **Vegas** estimates queue length as `L·(1−minRTT/RTT)`.
- **Gradient2** compares long vs. short EMA latency.

Its "Percentage" partitioned limiter gives guaranteed shares while letting partitions borrow idle capacity. That is exactly what we need for "fast lane vs. bulk". Apache-2.0. The Node port `adaptive-concurrency` (v0.14.0, Sept 2026) is active but **ships with no licence field**, so it should not be copied. The Envoy gradient controller is a well-documented alternative.

### Cited Findings
- README: "implements … concepts from TCP congestion control to auto-detect concurrency limits"; "Little's Law where `Limit = Average RPS * Average Latency`"; "We can use latency measurements to determine when queuing happens. We can use timeouts and rejected requests to aggressively back off." — [Netflix README](https://github.com/Netflix/concurrency-limits/blob/main/README.md)
- Licence Apache 2.0. Latest tag v0.5.4 — [LICENSE](https://github.com/Netflix/concurrency-limits/blob/main/LICENSE)
- **AIMDLimit** defaults: `initialLimit` 20, `minLimit` 20, `maxLimit` 200, `backoffRatio` 0.9 (allowed range [0.5, 1.0)), `timeout` 5 s. Update rule: `if (didDrop || rtt > timeout) limit = limit*backoffRatio; else if (inflight*2 >= limit) limit = limit+1;` — the limit grows only when at least half of it is in use — [AIMDLimit.java](https://github.com/Netflix/concurrency-limits/blob/main/concurrency-limits-core/src/main/java/com/netflix/concurrency/limits/limit/AIMDLimit.java)
- **VegasLimit** defaults: `initialLimit` 20, `maxConcurrency` 1000, `smoothing` 1.0, alpha = 3·log10(limit), beta = 6·log10(limit), threshold = log10(limit), increase = limit+log10(limit), decrease = limit−log10(limit), `probeMultiplier` 30 (it probes for a new no-load RTT every ~30×limit samples, with jitter 0.5–1). Algorithm:
  - `queueSize = ceil(L·(1 − rtt_noload/rtt))`.
  - On a drop → decrease.
  - If `inflight*2 < L` → no change (app-limited).
  - Otherwise: queue ≤ threshold → +beta; queue < alpha → increase; queue > beta → decrease.
  - Result clamped to [1, max], then smoothed.
  — [VegasLimit.java](https://github.com/Netflix/concurrency-limits/blob/main/concurrency-limits-core/src/main/java/com/netflix/concurrency/limits/limit/VegasLimit.java)
- **Gradient2Limit** defaults: `initialLimit` 20, `minLimit` 20, `maxConcurrency` 200, `smoothing` 0.2, `queueSize` 4, `longWindow` 600, `rttTolerance` 1.5. Algorithm:
  - `gradient = clamp(0.5, 1.0, tolerance·longRtt/shortRtt)`
  - `newLimit = L·gradient + queueSize`
  - `newLimit = L·(1−smoothing) + newLimit·smoothing`
  - If longRtt/shortRtt > 2, longRtt is decayed ×0.95.
  - No growth when `inflight < L/2`.
  — [Gradient2Limit.java](https://github.com/Netflix/concurrency-limits/blob/main/concurrency-limits-core/src/main/java/com/netflix/concurrency/limits/limit/Gradient2Limit.java)
- **Partitioned ("Percentage") enforcement:** `partition(name, percent)` reserves a share of the limit, `ceil(totalLimit·percent)`, at least 1. A partition limit applies *only when the global limit is exceeded*: below the global limit anyone may acquire, which lets partitions burst into spare capacity. An optional `partitionRejectDelay` adds backoff for rejected callers. README example: `live` 0.9 / `batch` 0.1 — [AbstractPartitionedLimiter.java](https://github.com/Netflix/concurrency-limits/blob/main/concurrency-limits-core/src/main/java/com/netflix/concurrency/limits/limiter/AbstractPartitionedLimiter.java), [README](https://github.com/Netflix/concurrency-limits/blob/main/README.md)
- **Node port `adaptive-concurrency`:**
  - Version 0.14.0, published 2026-09-17, described as "A TypeScript adaptation of Netflix's concurrency-limits library".
  - Ships AIMD, Vegas, Gradient, Windowed, Fixed, Settable, GroupAware, Streaming limits.
  - Its package.json has **no `license` and no `repository` field** (checked in the published tarball).
  — [npm: adaptive-concurrency](https://www.npmjs.com/package/adaptive-concurrency)
- **Envoy adaptive concurrency filter, gradient controller:**
  - `gradient = (minRTT + B)/sampleRTT`, where `B = minRTT·buffer_pct`.
  - `limit_new = gradient·limit_old + headroom`, where headroom is fixed at `sqrt(limit)`.
  - minRTT is re-measured periodically by pinning concurrency to `min_concurrency`. It is also re-measured after 5 consecutive windows at the minimum.
  — [Envoy adaptive_concurrency_filter.rst](https://github.com/envoyproxy/envoy/blob/main/docs/root/configuration/http/http_filters/adaptive_concurrency_filter.rst)
- Envoy proto defaults: max limit 1000; minRTT `request_count` 50; `jitter` 15 %; `min_concurrency` 3; `buffer` 25 %; `sample_aggregate_percentile` p50. Rejected requests get 503 by default — [adaptive_concurrency.proto](https://github.com/envoyproxy/envoy/blob/main/api/envoy/extensions/filters/http/adaptive_concurrency/v3/adaptive_concurrency.proto)
- Envoy limitation: "the filter must operate in conditions where it has full control over request concurrency" — [Envoy docs](https://github.com/envoyproxy/envoy/blob/main/docs/root/configuration/http/http_filters/adaptive_concurrency_filter.rst)

### Inferences
- Latency-based limits (Vegas/Gradient) assume one homogeneous downstream. Our web research fetches from *many different sites*, each with its own latency, so a global latency gradient would be noisy. Per-host AIMD driven by 429/403/timeouts (as Crawlee v4 does) is a better fit for HTTP. A Gradient2-style limit makes sense for **Ollama**: one local server, homogeneous calls, and latency rises clearly when it is saturated. Measure tokens/s or time-to-first-token as the "RTT".
- Netflix's "partitions only apply when the global limit is hit" rule is a good fit for sharing: a fast lane (`codes.one`, `ai.call`) with a guaranteed share of e.g. 0.3, and bulk (`market.shop`, `codes.web`) with 0.7. Either can borrow when the other is idle.
- Because `adaptive-concurrency` has no declared licence, the safe path is to re-implement the small update formulas (about 20 lines each) from the Apache-2.0 Java source, with attribution in a NOTICE/comment.

### Gaps
- I could not reach the npm/GitHub page of `adaptive-concurrency` to see if a LICENSE file exists in its repository; the published package declares none.
- I found no published evaluation of Gradient2 for local LLM inference servers. The fit to Ollama is my inference.

## 3. Node.js-specific measurement primitives and pool choices (Windows focus)

### Takeaway
On Windows:
- `os.loadavg()` is useless (always `[0,0,0]`).
- CPU must come from `os.cpus()` tick deltas or `process.cpuUsage()`.
- `os.freemem()` = `MEMORYSTATUSEX.ullAvailPhys`. This counts standby/cache as available, so it is the *right* figure for "can I start another task".
- `process.constrainedMemory()` returns 0, and `process.availableMemory()` simply equals freemem.

For event-loop health, use `monitorEventLoopDelay` (histogram, ns, default 10 ms resolution) and `performance.eventLoopUtilization()` deltas, in each process. HTML parsing is CPU-bound JS and belongs in worker threads or child processes (Node docs: workers help CPU-intensive, not I/O work). Piscina 5.4.0 is the mature thread pool (defaults: max = 1.5×availableParallelism).

### Cited Findings
- `os.loadavg()`: "The load average is a Unix-specific concept. On Windows, the return value is always `[0, 0, 0]`." — [Node 22 os docs](https://nodejs.org/docs/latest-v22.x/api/os.html)
- `os.cpus()` times are `user/nice/sys/idle/irq` in ms. "`nice` values are POSIX-only. On Windows, the nice values of all processors are always 0." Also: "`os.cpus().length` should not be used to calculate the amount of parallelism … Use `os.availableParallelism()`" — [Node 22 os docs](https://nodejs.org/docs/latest-v22.x/api/os.html)
- libuv on Windows: `uv_get_free_memory()` returns `GlobalMemoryStatusEx(...).ullAvailPhys`. `uv_get_constrained_memory()` returns 0 ("Memory constraints are unknown"). `uv_get_available_memory()` returns `uv_get_free_memory()` — [libuv src/win/util.c](https://github.com/libuv/libuv/blob/v1.x/src/win/util.c)
- `process.availableMemory()` was added in v22.0.0 and marked Stable in v22.16.0: "Gets the amount of free memory that is still available to the process (in bytes)". `process.constrainedMemory()` also became Stable in v22.16.0 — [Node v22 process.md](https://github.com/nodejs/node/blob/v22.x/doc/api/process.md)
- `perf_hooks.monitorEventLoopDelay({resolution})`: "The sampling rate in milliseconds … Default: 10". It "samples and reports the event loop delay over time. The delays will be reported in nanoseconds". The histogram has `min, max, mean, stddev, percentile(p), percentiles, reset()`. Timers are used because "a delay in the loop will cause a delay in the execution of the timer" — [Node 22 perf_hooks docs](https://nodejs.org/docs/latest-v22.x/api/perf_hooks.html)
- `performance.eventLoopUtilization([u1[, u2]])` returns `{idle, active, utilization}`. Passing the previous result gives the delta over the interval. "The ELU is immediately available on Worker threads". A blocking `spawnSync` shows utilization 1 even when the CPU is idle — [Node 22 perf_hooks docs](https://nodejs.org/docs/latest-v22.x/api/perf_hooks.html)
- Worker threads: "Workers (threads) are useful for performing CPU-intensive JavaScript operations. They do not help much with I/O-intensive work." `resourceLimits` supports `maxOldGenerationSizeMb`, `maxYoungGenerationSizeMb`, `codeRangeSizeMb`, `stackSizeMb` per worker — [Node v22 worker_threads.md](https://github.com/nodejs/node/blob/v22.x/doc/api/worker_threads.md)
- `process.resourceUsage().maxRSS` (from `ru_maxrss`) gives peak RSS — [Node v22 process.md](https://github.com/nodejs/node/blob/v22.x/doc/api/process.md)
- **Piscina 5.4.0** (MIT, published 2026-12-04):
  - `minThreads` default = half of `os.availableParallelism()` (rounded down, at least 1); `maxThreads` default = `availableParallelism × 1.5`.
  - `idleTimeout` default immediate ("can lead to some performance loss").
  - `maxQueue` default unlimited; `'auto'` = maxThreads². "Our testing has shown that a maxQueue size of approximately the square of the maximum number of threads is generally sufficient".
  - `concurrentTasksPerWorker` default 1; `resourceLimits` is passed through to Worker.
  — [piscina README](https://github.com/piscinajs/piscina/blob/current/README.md), [npm piscina](https://www.npmjs.com/package/piscina)
- **Tinypool 2.2.0** (MIT): "a fork of piscina, but with fewer features" — [npm tinypool](https://www.npmjs.com/package/tinypool)
- Crawlee's own event-loop signal does not use `monitorEventLoopDelay`. It uses a plain 500 ms `setInterval` lateness check with a 50 ms threshold — [event-loop-load-signal.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/event-loop-load-signal.ts)
- Local measurement in this session (Linux, Node v22.23.5): `os.availableParallelism()`=4, `v8.getHeapStatistics().heap_size_limit` ≈ 8.6 GB, and `process.availableMemory()` ≈ `os.freemem()`. This is not Windows; it is shown only to illustrate that the APIs exist in Node 22 (local run).

### Inferences
- **Recommended per-process signals for a Windows PC:**
  1. Event-loop p99 delay from `monitorEventLoopDelay({resolution:20})`, read and `reset()` every 1–2 s. Overloaded if p99 > ~50–100 ms, matching Crawlee's 50 ms.
  2. ELU delta. Overloaded if > 0.9 sustained.
  3. Machine CPU = `1 − Δidle/Δtotal` from `os.cpus()`, as in Crawlee. Overloaded if > 0.90–0.95.
  4. Memory headroom = `os.freemem()/os.totalmem()`. Overloaded if available < ~15 % or < a fixed MB floor sized for the next Ollama model.
  5. Per-child RSS reported over IPC, which avoids PowerShell polling.
- Child processes (the current architecture: supervisor + 1 worker per core) already isolate crashes and heaps. Worker threads (Piscina) would add a cheaper way to offload HTML parsing *inside* a worker, but are optional. The governor matters more than the pool type.
- `ELU = 1` during sync blocking (e.g. huge `JSON.parse` or sync HTML parsing) is a direct, cheap indicator that parsing should move off the main loop.

### Gaps
- I found no authoritative Microsoft doc linked from Node about whether `ullAvailPhys` includes standby pages. The Win32 `MEMORYSTATUSEX` documentation was not fetched (I used the libuv source only). The claim "includes standby/cache" is from general knowledge and should be verified against the Microsoft docs before relying on it.
- I did not measure the cost of `os.cpus()` on Windows at a 1 s interval.

## 4. Libraries: p-limit, p-queue, Bottleneck vs. an adaptive pool

### Takeaway
None of these adapts on its own. They are **actuators** that an adaptive governor can drive:
- p-limit 7.3.3 and p-queue 10.0.0 both allow changing `concurrency` at runtime.
- p-queue adds priorities, `setPriority(id)`, fixed or sliding-window rate limits (`interval`/`intervalCap`/`strict`), and timeouts with AbortSignal.
- Bottleneck 2.19.5 (last published Feb 2023, effectively unmaintained) offers a reservoir (token bucket), weights, `highWater` load-shedding strategies, per-key `Group`s and Redis clustering.

All are MIT.

### Cited Findings
- p-limit 7.3.3, MIT: "`limit.concurrency` — Get or set the concurrency limit". It also has `clearQueue()` with `rejectOnClear` — [npm p-limit](https://www.npmjs.com/package/p-limit)
- **p-queue 10.0.0**, MIT, published 2026-10-12:
  - `concurrency` default Infinity.
  - `interval` (ms, 0 = off) + `intervalCap` (tasks per interval).
  - `strict: true` for a sliding window. The default fixed windows can let 2×intervalCap tasks start within 1 ms at a window edge.
  - `carryoverIntervalCount`.
  - `timeout` aborts the task's `signal`; the slot is freed but the task keeps running unless it honours the signal.
  - `priority` (higher first) and `.setPriority(id, p)`.
  - `idle` event.
  — [npm p-queue](https://www.npmjs.com/package/p-queue)
- **Bottleneck 2.19.5**, MIT, last modified 2023-02-22:
  - `maxConcurrent`, `minTime`, `highWater` + `strategy` (LEAK default, also OVERFLOW/BLOCK with `penalty` = 15×minTime or 5000 ms).
  - `reservoir` with `reservoirRefreshInterval`/`Amount` or `reservoirIncreaseInterval`/`Amount`/`Maximum` (multiples of 250 ms, 5000 ms when clustering).
  - Job `priority` 0–9 (default 5) and `weight` (default 1; consumes both concurrency and reservoir).
  - `datastore: "redis"|"ioredis"` for clustering.
  - `Bottleneck.Group` creates one limiter per key.
  — [npm bottleneck](https://www.npmjs.com/package/bottleneck)
- Crawlee v4 itself recommends a p-limit-style helper over its internal pool when you only need bounded parallelism — [Upgrading to v4: autoscaling](https://github.com/apify/crawlee/blob/master/docs/upgrading/upgrading-v4/autoscaling.md)

### Inferences
- **Composition for our app:** the supervisor runs the governor. It computes `desired` per lane and pushes it to the workers, or grants permits over IPC, as the existing "IPC permits" for search rate already do. Inside each worker, a `p-queue` with `concurrency = granted`, priorities, and per-host `Bottleneck.Group`-like keyed limits (or our own small map) handles execution.
- Bottleneck's `weight` maps directly to "an LLM call costs more than a fetch". Implement the same idea in our own governor (budget units rather than task counts) instead of depending on an unmaintained library.
- Bottleneck's Redis clustering is irrelevant for a single PC. For cross-PC workers the existing `coord.js` leases already play that role.

### Gaps
- I did not verify whether Bottleneck has any 2024–2026 forks with active maintenance.

## 5. Backpressure / load-shedding patterns with concrete formulas

### Takeaway
Little's Law (`L = λ·W`) gives the target number in flight. AIMD (+1 per "window" of successes, ×β on congestion, β = 0.5 for 429s in Crawlee and 0.9 for latency/timeouts in Netflix) adjusts it safely. A token bucket (Bottleneck reservoir, p-queue interval) caps the *rate* separately from *concurrency*. A bounded queue with a high-water mark (Piscina `maxQueue ≈ maxThreads²`, Bottleneck `highWater`) sheds or defers load instead of growing memory without limit.

### Cited Findings
- Little's Law as used for concurrency limits: `Limit = Average RPS × Average Latency` — [Netflix README](https://github.com/Netflix/concurrency-limits/blob/main/README.md)
- AIMD variants found in source:
  - Netflix: `limit+1` if `inflight·2 ≥ limit`; `limit·0.9` on drop/timeout — [AIMDLimit.java](https://github.com/Netflix/concurrency-limits/blob/main/concurrency-limits-core/src/main/java/com/netflix/concurrency/limits/limit/AIMDLimit.java)
  - Crawlee per-domain: `cap = max(1, floor(inFlight/2))` on a 429; `cap += 1/cap` per success; exponential time backoff of 2 s·2^(n−1) up to 60 s — [throttling-request-manager.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/throttling-request-manager.ts)
- Proportional step scaling: Crawlee's `±ceil(desired·0.05)` per 10 s, with a scale-up only if utilisation ≥ 90 % of desired — [concurrency-system.ts](https://github.com/apify/crawlee/blob/v4.0.0/packages/basic-crawler/src/internals/autoscaling/concurrency-system.ts)
- Token bucket in practice: Bottleneck `reservoir` decremented per job (by `weight`), refilled to a fixed amount or incremented every N ms up to a maximum — [npm bottleneck](https://www.npmjs.com/package/bottleneck)
- Sliding-window vs. fixed-window rate limits and the burst at window edges: p-queue `strict` — [npm p-queue](https://www.npmjs.com/package/p-queue)
- Bounded queues: Piscina `maxQueue: 'auto'` = maxThreads² — [piscina README](https://github.com/piscinajs/piscina/blob/current/README.md). Bottleneck `highWater` + LEAK/OVERFLOW/BLOCK — [npm bottleneck](https://www.npmjs.com/package/bottleneck)
- Gradient with headroom: Envoy `limit_new = ((minRTT·(1+buffer))/sampleRTT)·limit_old + sqrt(limit_old)` — [Envoy docs](https://github.com/envoyproxy/envoy/blob/main/docs/root/configuration/http/http_filters/adaptive_concurrency_filter.rst)

### Inferences
- **A concrete governor design synthesised from the above** (my proposal, not from a single source):
  1. **Budget in units.** Each job type has a cost vector `{cpu, ramMB, net}`. For example, HTML fetch + parse = {cpu 1, ram 80, net 1}; Ollama 3B call = {cpu 0 (Ollama is a separate process), ram per model, llm 1}. The global budget = `min(cpuSlots, ramSlots, netSlots)`, where `ramSlots = (freeMem − reserve)/ramMB`.
  2. **Fast gate** (Crawlee-style, 5 s window): refuse new starts if any signal is overloaded in more than X % of snapshots. Thresholds: event loop p99 > 50 ms in > 60 % of snapshots; CPU > 95 % in > 40 %; free RAM < reserve in > 20 %.
  3. **Slow target** (every 10 s over 30 s): ±max(1, 5–10 %) Crawlee steps, growing only if utilisation ≥ 90 % of target.
  4. **Lanes** (Netflix partitions): guaranteed shares that apply only when the global budget is full.
  5. **Per-host AIMD** for 429/403/timeouts (Crawlee v4 ThrottlingRequestManager).
  6. **Ollama:** a separate limit = number of models that fit in RAM/VRAM × `OLLAMA_NUM_PARALLEL`. Optionally Gradient2 on latency.
  7. **Little's Law check:** target in-flight fetches ≈ desired fetches/s × mean fetch latency. With ~1 search/s permitted and ~3 s pages, that is ≈3–4 concurrent pages per search permit, which bounds `maxConcurrency`.
- All the formulas above are short enough to re-implement. The Apache-2.0 sources (Crawlee, Netflix) allow copying with a licence notice. The MIT libraries can be used as dependencies.

### Gaps
- I found no primary source giving recommended Ollama concurrency settings (e.g. `OLLAMA_NUM_PARALLEL`, `OLLAMA_MAX_LOADED_MODELS` defaults). This is outside this note's sources and should be checked in the Ollama docs.
- I did not find an independent benchmark that compares binary-snapshot-ratio governors (Crawlee) with latency-gradient governors (Netflix/Envoy) for crawler workloads.
