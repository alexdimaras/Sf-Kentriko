# Per-domain politeness and HTTP fetch efficiency for SF Kentro (Node 22 + undici; DDG/Bing/Yahoo/SearXNG; small WooCommerce/Shopify/OpenCart shops)

Research date: 2026-12-07. Network note: this session could reach only GitHub (raw.githubusercontent.com) plus web search. docs.scrapy.org, crawlee.dev and blog.platformatic.dev were **blocked** (DNS refused by the sandbox), so Scrapy and undici facts come from the **source code on GitHub** (primary, arguably better than the docs), and Crawlee facts come from its source file only. Local measurements were made on this machine: `node -p process.versions` → Node **22.23.5**, bundled undici **6.29.1**.

Current app state (for context, read from the repo): `app/lib/http.js` uses global `fetch` with a guarded undici `Agent` (custom `connect.lookup` for the private-IP check), a fixed per-host minimum gap (`pace(host, gap)` over a `lastHit` Map), manual redirects, retries 2 with `Retry-After`/linear backoff on 429/503, Cloudflare classification (1015/1020/challenge). `codefind.js` calls `extract.fromUrl(url, { gap: 1500 })`. Store API (`/wp-json/wc/store`), Shopify `/products.json?limit=250&page=N` and sitemap `lastmod` are already used in `compcat.js`, `market.js`, `sitemapcat.js`, `supplierinfo.js`. No conditional requests (ETag / If-None-Match / If-Modified-Since) and no HTTP cache anywhere in `lib/`.

## Colly (gocolly/colly): LimitRule, caching, queue, license

### Takeaway
Colly's politeness is a per-domain semaphore (`Parallelism`) where each slot is held for `Delay + rand(0..RandomDelay)` **after** the response finishes. The effect is "at most N in flight per domain, with a gap after each one". It is simple, and you can copy it into Node as a per-host semaphore plus a post-request hold. Its disk cache is a plain SHA-1(URL) file cache for GET requests with status < 500. It does no revalidation.

### Cited Findings
- `LimitRule` fields: `DomainRegexp`, `DomainGlob` (pattern match on the host), `Delay` ("duration to wait before creating a new request to the matching domains"), `RandomDelay` ("extra randomized duration … added to Delay"), `Parallelism` ("maximum allowed concurrent requests of the matching domains"). — [colly http_backend.go](https://github.com/gocolly/colly/blob/master/http_backend.go)
- Mechanism: each rule has a buffered `waitChan` of size `max(Parallelism,1)`. A request puts a token in before running and blocks if the channel is full. A deferred function runs after the request and response handling. It sleeps `Delay + random(0..RandomDelay)` and only then removes the token, so the slot stays busy during the delay. The struct comment says Delay implies parallelism 1, but the code sizes the channel from `Parallelism`. — [colly http_backend.go](https://github.com/gocolly/colly/blob/master/http_backend.go)
- Cache (`CacheDir`): only GET requests without `Cache-Control: no-cache` are cached. The key is hex SHA-1 of the URL, with the first 2 hex characters as a subdirectory. Entries are dropped when older than `cacheExpiration`. Only responses with no error and status < 500 are stored, written to a temp file `~` and then renamed (atomic). A cached entry is returned if its status is < 500. — [colly http_backend.go](https://github.com/gocolly/colly/blob/master/http_backend.go)
- License: Apache License 2.0 (header of the source file). — [colly http_backend.go](https://github.com/gocolly/colly/blob/master/http_backend.go)

### Inferences
- The app's current `pace()` enforces only a minimum gap between request **starts** per host, with unlimited parallelism. If several workers or tasks hit the same shop at once, they can still overlap. A Colly-style per-host semaphore (parallelism 1–2 for small shops) plus a post-response hold would make the per-shop load predictable, and the global concurrency could rise across many different shops.
- Colly's write-temp-then-rename pattern suits the app's Windows PC (the repo already handles locked files on Windows).

### Gaps
- Colly's `queue` package (in-memory or storage-backed request queue with N consumer threads) was not fetched. Its details are unverified here.

## Scrapy: AutoThrottle, concurrency/delay, HttpCache (RFC2616 policy), Retry, DNS cache

### Takeaway
Scrapy's AutoThrottle uses one formula per download slot (domain): `target = latency / TARGET_CONCURRENCY`, with the new delay set to the average of the old delay and the target. The delay rises at once, falls by halves, and never falls on non-200 responses. It is clamped to [DOWNLOAD_DELAY, AUTOTHROTTLE_MAX_DELAY]. Its RFC2616 cache policy gives a ready-made rulebook for conditional revalidation, including a heuristic freshness of 10% of the time since Last-Modified. Both are BSD-licensed and small enough to port.

### Cited Findings
- AutoThrottle `_adjust_delay` ("Define delay adjustment policy"):
  - `target_delay = latency / self.target_concurrency`
  - `new_delay = (slot.delay + target_delay) / 2.0`
  - `new_delay = max(target_delay, new_delay)`
  - `new_delay = min(max(self.mindelay, new_delay), self.maxdelay)`
  - `if response.status != 200 and new_delay <= slot.delay: return`. Error and redirect pages are small and fast and would fake a low latency, so a non-200 response can only raise the delay.

  — [scrapy/extensions/throttle.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/throttle.py)
- The start delay is `max(DOWNLOAD_DELAY, AUTOTHROTTLE_START_DELAY)`. `mindelay` = `DOWNLOAD_DELAY`. `maxdelay` = `AUTOTHROTTLE_MAX_DELAY`. A request can opt out with meta `autothrottle_dont_adjust_delay`. No adjustment happens without `download_latency` or a slot. — [throttle.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/throttle.py)
- Defaults: `AUTOTHROTTLE_ENABLED=False`, `AUTOTHROTTLE_START_DELAY=5.0`, `AUTOTHROTTLE_MAX_DELAY=60.0`, `AUTOTHROTTLE_TARGET_CONCURRENCY=1.0`, `CONCURRENT_REQUESTS=16`, `CONCURRENT_REQUESTS_PER_DOMAIN=8`, `CONCURRENT_REQUESTS_PER_IP` deprecated (returns 0, with a warning), `DOWNLOAD_DELAY=0`, `RANDOMIZE_DOWNLOAD_DELAY=True`, `DOWNLOAD_DELAY_JITTER=0.5`, `DOWNLOAD_SLOTS={}` (per-domain overrides of concurrency, delay and randomize), `DOWNLOAD_TIMEOUT=180`, `DOWNLOAD_MAXSIZE=1 GiB`, `DOWNLOAD_WARNSIZE=32 MiB`, `ROBOTSTXT_OBEY=False` (default_settings; the project template sets it True). — [scrapy/settings/default_settings.py](https://github.com/scrapy/scrapy/blob/master/scrapy/settings/default_settings.py)
- DNS: `DNSCACHE_ENABLED=True`, `DNSCACHE_SIZE=10000`, `DNS_TIMEOUT=60`. — [default_settings.py](https://github.com/scrapy/scrapy/blob/master/scrapy/settings/default_settings.py)
- Retry: `RETRY_ENABLED=True`, `RETRY_TIMES=2`, `RETRY_HTTP_CODES=[408, 429, 500, 502, 503, 504, 522, 524]`, `RETRY_PRIORITY_ADJUST=-1`. A retried request goes back to the scheduler at lower priority instead of sleeping, so no explicit backoff exists in the defaults shown. — [default_settings.py](https://github.com/scrapy/scrapy/blob/master/scrapy/settings/default_settings.py)
- HttpCache defaults: `HTTPCACHE_ENABLED=False`, `HTTPCACHE_POLICY=DummyPolicy`, `HTTPCACHE_STORAGE=FilesystemCacheStorage`, `HTTPCACHE_EXPIRATION_SECS=0` (never expire), `HTTPCACHE_IGNORE_HTTP_CODES=[]`, `HTTPCACHE_ALWAYS_STORE=False`, `HTTPCACHE_IGNORE_RESPONSE_CACHE_CONTROLS=[]`, `HTTPCACHE_IGNORE_MISSING=False`, `HTTPCACHE_GZIP=False`. — [default_settings.py](https://github.com/scrapy/scrapy/blob/master/scrapy/settings/default_settings.py)
- `RFC2616Policy`:
  - **Storing:** never stores `no-store` or 304 responses. It stores a response if `ALWAYS_STORE` is set, if the response has `max-age` or `Expires`, or if the status is 300/301/308. A 200/203/401 response is stored **only when it has `Last-Modified` or `ETag`**.
  - **Freshness:** `max-age`, else `Expires − Date`, else the heuristic `(Date − Last-Modified)/10`, else 1 year for 300/301/308.
  - **Stale entries:** the policy copies `Last-Modified` → `If-Modified-Since` and `ETag` → `If-None-Match` into the request. A 304 keeps the cached copy. A 5xx response keeps the cached copy unless the entry has `must-revalidate`. A 200 replaces the entry.
  - **DummyPolicy:** stores everything (except ignored codes), always fresh, ignores Cache-Control entirely.

  — [scrapy/extensions/httpcache.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/httpcache.py)
- Scrapy license: BSD-3-Clause (repository LICENSE). — [scrapy repo](https://github.com/scrapy/scrapy)

### Inferences
- **Port AutoThrottle per shop.** The app knows each fetch's latency. A per-host `delay` with the 4 lines above, `mindelay` ≈ 0.5–1 s, `maxdelay` 60 s and target concurrency 1, would replace the fixed `gap: 1500`. Fast shops (200 ms TTFB) would drop to the floor, and slow or struggling shops would back off automatically. On 429 or a Cloudflare 1015, jump to `maxdelay` (or to `Retry-After`) for that host, which is Heritrix's "snooze" (below).
- **Port the RFC2616 store rule as a conditional-GET cache for product pages that are re-checked** (price and availability rechecks). Store `ETag`/`Last-Modified` per URL, send validators, and a 304 costs about one RTT with no body. Under Scrapy's rule, 200 pages without either validator are not cached, which is a cheap, safe default.
- Scrapy's retry list includes 522/524 (Cloudflare origin timeouts), which the app could treat as retryable-later rather than fatal.

### Gaps
- Scrapy docs (docs.scrapy.org) were unreachable. Defaults come from current `master` source and may differ slightly from the latest release. The release number was not confirmed.
- The `DOWNLOAD_SLOTS` per-slot keys (`concurrency`, `delay`, `randomize_delay`) come from training knowledge and were not verified in the fetched text.

## Crawlee (apify/crawlee): SessionPool, per-domain limits, 429 handling, got-scraping, HTTP/2

### Takeaway
Crawlee's `BasicCrawler` defaults are conservative and observable: `maxRequestRetries=3`, `sameDomainDelaySecs=0`, `maxRequestsPerMinute=Infinity`, `blockedStatusCodes=[401,403,429]` (which retire the session), and a robots.txt LRU of 1000. Current master paces per **registrable domain**. It is the closest Node-native reference design, but crawlee.dev was blocked, so SessionPool and got-scraping details are unverified.

### Cited Findings
- `maxRequestsPerMinute` defaults to `Infinity` (shortcut for the ConcurrencySystem `maxTasksPerMinute`). `minConcurrency` requests are kept in flight even when overloaded. `initialConcurrency` defaults to `minConcurrency`. — [basic-crawler.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/basic-crawler.ts)
- `sameDomainDelaySecs` defaults to 0. When > 0, it is applied as a pacing floor scoped to the **registrable domain** (`throttleBy: 'registrableDomain'`, `ThrottlingRequestManager` with `minCrawlDelaySecs`). A 429 from a throttled domain "is handled as a rate limit before" the blocked-status list is consulted. — [basic-crawler.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/basic-crawler.ts)
- `maxRequestRetries` default 3. `blockedStatusCodes` default `[401, 403, 429]` ("session should be retired"). `retryOnBlocked` default false (attempts to bypass Cloudflare/AWS WAF challenges, no effect in plain BasicCrawler). `requestHandlerTimeoutSecs` default 60. `respectRobotsTxtFile` default false, with robots.txt cached in an LRU of max 1000. — [basic-crawler.ts](https://github.com/apify/crawlee/blob/master/packages/basic-crawler/src/internals/basic-crawler.ts)

### Inferences
- Pacing per **registrable domain** (eTLD+1), not per hostname, matters for shops that serve `www.` plus `cdn.`/`img.` subdomains from the same small server. The app already has `util.siteOf`/`shopOf`, which can serve as the pacing key.
- Crawlee keeps "rate-limited (429)" separate from "blocked (401/403)", and the app should do the same. A 429 means slow down that domain and retry later. A 403 or challenge means stop the domain for a long time and do not retry quickly. The app's existing Cloudflare classifier fits this split.

### Gaps
- Not verified (crawlee.dev blocked; rest of source truncated): SessionPool defaults (training knowledge only, unverified: `maxPoolSize` 1000, session `maxUsageCount` 50, `maxErrorScore` 3), `maxSessionRotations` default (10 per the task brief, not seen in the source), retry backoff, got-scraping header generation (`header-generator` fingerprints), HTTP/2 default in `HttpCrawler`, Crawlee's JSON-LD helpers. Crawlee license (Apache-2.0) is also from training knowledge and unverified here.

## Heritrix 3: delayFactor / minDelayMs / maxDelayMs, per-host queues, snoozing

### Takeaway
Heritrix's politeness rule is latency-proportional. After each fetch, a host's queue snoozes for `delayFactor × fetchDuration`, clamped to [minDelayMs, maxDelayMs]. It is raised to honour robots `Crawl-delay` (up to a cap) and an optional per-host bandwidth cap. Combined with one queue per host and long retry delays for failures, this suits a crawler that reads many small shops.

### Cited Findings
- `DispositionProcessor.politenessDelayFor()`:
  1. `durationToWait = delayFactor * durationTaken` (time the last fetch took).
  2. If `minDelayMs > durationToWait`, use `minDelayMs`.
  3. If it exceeds `maxDelayMs`, use `maxDelayMs`.
  4. If below `respectCrawlDelayUpToSeconds`, honour robots `Crawl-delay` when larger.
  5. If `maxPerHostBandwidthUsageKbSec > 0`, wait at least long enough to keep the host under that bandwidth.
  6. The result is set as the CrawlURI's politeness delay, during which the host's queue snoozes.

  — [DispositionProcessor.java](https://github.com/internetarchive/heritrix3/blob/master/engine/src/main/java/org/archive/crawler/postprocessor/DispositionProcessor.java)
- Defaults shown in the stock job profile: `delayFactor=5.0`, `minDelayMs=3000`, `respectCrawlDelayUpToSeconds=300`, `maxDelayMs=30000`, `maxPerHostBandwidthUsageKbSec=0`. Frontier: `snoozeLongMs=300000` (5 min), `retryDelaySeconds=900`, `maxRetries=30`, `balanceReplenishAmount=3000`, `errorPenaltyAmount=100`, `queueTotalBudget=-1`. `maxToeThreads=25`. A "veryPolite" sheet example uses `delayFactor=10`, `minDelayMs=10000`, `maxDelayMs=1000000`, `respectCrawlDelayUpToSeconds=3600`. — [profile-crawler-beans.cxml](https://github.com/internetarchive/heritrix3/blob/master/engine/src/main/resources/org/archive/crawler/restlet/profile-crawler-beans.cxml)
- Heritrix 3 license: Apache-2.0 (repository LICENSE, training knowledge; not fetched). — [heritrix3 repo](https://github.com/internetarchive/heritrix3)

### Inferences
- Heritrix's archival defaults (5× latency, minimum 3 s) are much more polite than needed for reading a few product pages per shop per job. A practical middle ground for small Greek shops is `delayFactor` 1–2, `minDelayMs` 500–1500, `maxDelayMs` 30–60 s, with the AutoThrottle-style smoothing above. Throughput then comes from **many shops in parallel** (per-host queues), not from hammering one shop.
- Heritrix-style `retryDelaySeconds` (15 min) and long snoozes on errors map directly to the app's per-shop "αναμονή από κάθε αποτυχία" (B102): keep it per host and make it grow with consecutive failures.

### Gaps
- The exact frontier snooze logic for connection errors (versus the politeness delay) was not read.

## Node HTTP: undici Agent/Pool, keep-alive, pipelining, HTTP/2, DNS caching, cache interceptor (Node 22 availability)

### Takeaway
On Node 22 the built-in `fetch` runs on **bundled undici 6.x** (6.29.1 measured here). Keep-alive is on by default (4 s idle timeout). The global dispatcher has `.compose()`, but Node does **not** expose undici's ready-made `interceptors.dns` or `interceptors.cache`. To use them, add the npm `undici` package (MIT) and pass its `Agent` as `dispatcher`. Node 24 bundles undici 7 and Node 26 bundles undici 8. The biggest cheap wins are: always consume or cancel bodies (or connections leak or stall), a longer `keepAliveTimeout` for shops that are revisited within seconds, DNS caching, and request dedup.

### Cited Findings
- Bundled versions: Node 18 → undici 5.x, Node 20/22 → 6.x, Node 24 → 7.x, Node 26 → 8.x. Check with `process.versions.undici`. — [undici README](https://github.com/nodejs/undici/blob/main/README.md)
- Measured locally: Node 22.23.5 / undici 6.29.1. The global dispatcher (`globalThis[Symbol.for('undici.globalDispatcher.1')]`) is an `Agent` with methods `compose`, `dispatch`, `close`, `destroy`, but the `interceptors` factory functions are not exposed by Node core. (Local probe, this session.)
- "You should always consume or cancel the response body" for fetch. Relying on GC "can cause excessive connection use, lower performance, and even stalls or deadlocks". Use `HEAD` if only headers are needed. — [undici README](https://github.com/nodejs/undici/blob/main/README.md)
- Benchmark (Node 24.14.1, 50 connections, pipelining 10, local server, req/s): undici fetch 5438; node http **no keepalive 5911** vs **keepalive 9343** (≈1.58×); undici request 16851; stream 18489; dispatch 20786; axios 5448; got 6048. — [undici README](https://github.com/nodejs/undici/blob/main/README.md)
- `Client` defaults (current main docs): `keepAliveTimeout=4000 ms` (server `Keep-Alive` hints can override it), `keepAliveMaxTimeout=600000`, `keepAliveTimeoutThreshold=2000`, `pipelining=1` (>1 only for trusted servers, no effect on HTTP/2), `headersTimeout=300000`, `bodyTimeout=300000`, `allowH2=true`, `h2Options.maxConcurrentStreams=100`, `connect.timeout=10000`, `connect.maxCachedSessions=100` (TLS session resumption cache), `connect.keepAlive=true`. — [undici Client.md](https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md)
- Interceptors (current main): `dns({maxTTL, maxItems=Infinity, dualStack=true, affinity=null, lookup, pick, storage})`, `cache({store=MemoryCacheStore, methods=['GET'], cacheByDefault, type='shared'|'private', origins})` per **RFC 9111**, which must be composed after `redirect`. Also `retry`, `redirect`, `decompress` (gzip/br/deflate/zstd), `responseError`, `dump` (reads and discards a body up to 1 MiB to keep the connection reusable), and `deduplicate` (merges concurrent identical GETs). — [undici Interceptors.md](https://github.com/nodejs/undici/blob/main/docs/docs/api/Interceptors.md)
- `dns` `maxTTL` default is stated as `10000` ms in the fetched current doc. A search snippet claims the current docs say 0 (use the record TTL), and the DNS interceptor was reportedly backported to the v6 line. These conflict, so verify against the installed version. — [Interceptors.md](https://github.com/nodejs/undici/blob/main/docs/docs/api/Interceptors.md); [undici.nodejs.org Interceptors (search snippet)](https://undici.nodejs.org/api/Interceptors); [Undici v7 announcement (search snippet)](https://blog.platformatic.dev/undici-v7-is-here)
- undici license: MIT. — [undici README](https://github.com/nodejs/undici/blob/main/README.md)

### Inferences
- **Keep-alive:** the app reads up to 3 pages per shop with a 1.5 s gap, which is shorter than the 4 s default idle timeout, so connections are probably already reused. With AutoThrottle delays of up to several seconds, raise `keepAliveTimeout` to ~15–30 s on the app's own `Agent` (it already constructs one for the private-IP guard). Reusing a TLS connection saves the TCP and TLS handshakes (≈2 RTT on a fresh connection), which for EU shops from Greece is roughly 60–150 ms per request. That latency figure is an estimate, not measured.
- **DNS:** the app does its own `dns.lookup` in `assertPublic` and again in `guardLookup`. A small TTL map (60 s), shared by both and keyed by host, removes duplicate lookups without a new dependency. `dns.lookup` goes through libuv's threadpool (default 4 threads), which can bottleneck many parallel new hosts. That is training knowledge, so verify it.
- **HTTP/2:** worth enabling on the app's Agent (`allowH2: true`) because many shop CDNs (Cloudflare) negotiate h2. Under undici 6 the default is believed to be `false` (the `true` default in current docs is for 7/8; unverified for 6.29). Test before rollout.
- **Pipelining > 1:** not advised for third-party shops (the docs warn).
- **Body discipline:** every early exit (`r.body?.cancel()`) matters. The app already cancels redirect bodies. Do the same on every error path.
- Options for **RFC 9111 caching / dedup on Node 22**: (a) add the npm `undici@7` package and compose `interceptors.dns()`, `interceptors.cache()` and `interceptors.deduplicate()` on a dedicated `Agent`, or (b) implement a tiny ETag/Last-Modified store in the app (preferred given the `pkg` single-exe build and the zero-extra-dependency style).

### Gaps
- The exact undici version in which `interceptors.dns` and `deduplicate` first shipped, and their availability in 6.29.x, were not verified (the platformatic blog was blocked).
- `Agent`/`Pool` `connections` default (unlimited per origin) is from training knowledge; Pool.md was not fetched.
- No published measurement of keep-alive speedup over real WAN TLS was found. The 1.58× README figure is loopback HTTP/1.1.

## Conditional requests, Store API / products.json / sitemaps to avoid HTML

### Takeaway
The cheapest request is the one never made. WooCommerce's Store API supports `?sku=`, `?search=`, `?slug=`, `per_page≤100` and `X-WP-Total(Pages)` headers. Unauthenticated GET requests are **not rate-limited** by WooCommerce itself (only POST requests, and only if a shop enables it). A single API call can therefore replace a search-engine query plus 1–3 HTML page fetches for WooCommerce shops. Shopify's public `/products.json` caps `limit` at 250. Sitemaps with `lastmod` enable incremental recrawls. I found **no data** on how often small shops honour ETag or If-Modified-Since.

### Cited Findings
- Store API `GET /wp-json/wc/store/v1/products` supports `search`, `slug` (comma list), `sku` (comma list: "Limit result set to products with specific SKU(s)"), `include`, `category`, `brand`, `after/before` with `date_column` = `date|date_gmt|modified|modified_gmt`, and `orderby` = `date|modified|id|…|price`. Only published products are returned. — [Store API products.md](https://github.com/woocommerce/woocommerce/blob/trunk/docs/apis/store-api/resources-endpoints/products.md)
- Pagination: `per_page` "Defaults to `10`. Maximum `100`". Response headers `X-WP-Total`, `X-WP-TotalPages`, `Link` (next/prev). — [Store API docs README](https://github.com/woocommerce/woocommerce/blob/trunk/docs/apis/store-api/README.md)
- Store API rate limiting is "optional and disabled by default". When enabled, the default is 25 requests per 10 s, keyed by user ID or IP. "Only `POST` requests are rate limited." — [Store API rate-limiting.md](https://github.com/woocommerce/woocommerce/blob/trunk/docs/apis/store-api/rate-limiting.md)
- Shopify public `/products.json`: default 30 products, `limit` max 250. A Shopify Community expert says it "does not support pagination", **but** the app already pages it with `&page=N` (`compcat.js`), so the claim conflicts with observed use. In Admin REST, page-based pagination is deprecated (2019-07) and an offset above 100,000 returns 429. — [Shopify Community thread](https://community.shopify.com/t/how-to-paginate-or-get-a-list-of-all-products-using-domain-com-products-json/99991); [Shopify REST rate limits](https://shopify.dev/docs/api/admin-rest/usage/rate-limits)
- Scrapy's RFC2616 policy caches 200 responses only when they carry `ETag` or `Last-Modified`, and revalidates with `If-None-Match` / `If-Modified-Since` (see the Scrapy section). — [httpcache.py](https://github.com/scrapy/scrapy/blob/master/scrapy/extensions/httpcache.py)

### Inferences
- **Store API `?sku=`/`?search=` as a first step per WooCommerce shop.** `codefind` currently uses search engines to find a product page and then fetches the HTML. For shops already known to be WooCommerce (the app keeps site profiles), `GET /wp-json/wc/store/v1/products?sku=<code>` (or `?search=<model>&per_page=20`) returns price, stock, images, SKU and categories as JSON in one request, with no search-engine query and no HTML parse. This is probably the single largest saving in pages/minute. Treat a result as evidence only under the existing rules (same code, same variant).
- **Shopify:** `/search/suggest.json?q=…&resources[type]=product` and `/products/<handle>.js` / `.json` are common lightweight endpoints (training knowledge, unverified) and worth testing like the Store API.
- **Sitemaps:** keep a per-URL `lastmod` and refetch only pages whose `lastmod` changed. `sitemapcat.js` already parses `lastmod` as a stream.
- **Conditional GETs:** measure support on the app's own competitor list. Log the share of responses with `ETag`/`Last-Modified` and the share of 304 replies on revalidation. WordPress page-cache plugins and Cloudflare often add validators, but that is unverified and should be measured, not assumed.

### Gaps
- No primary source quantifies ETag/Last-Modified support on WooCommerce/Shopify/OpenCart storefront pages or Store API JSON (WP REST responses typically have no ETag; unverified).
- OpenCart has no comparable public JSON product API in core (training knowledge; not verified). Fall back to sitemap + HTML + JSON-LD.

## Search engine scraping (DDG / Bing / Yahoo), SearXNG settings, paid alternatives

### Takeaway
DDG's no-JS endpoints (`html.duckduckgo.com/html`, `lite.duckduckgo.com/lite`) are POST forms with a `vqd` token. DDG blocks by **IP**, with no session, and changed its bot-blocker in Q3/Q4 2025. SearXNG handles these quirks and suspends an engine for minutes to days after 403/429/CAPTCHA, so the app should use those same suspension times and never retry a CAPTCHA'd engine quickly. Brave's API is now credit-based (~$5 per 1,000 requests with ~$5/month free credit).

### Cited Findings
- DDG no-JS endpoints: `https://html.duckduckgo.com/html` and `https://lite.duckduckgo.com/lite`, both "HTTP POST no-JS / form data". Queries over 499 characters are rejected. `vqd` ("Validation query digest") is needed to pass bot protection. It is not needed for the first page, but requesting page 2 without it "would lead to an immediate blocking". The User-Agent takes part in forming `vqd`, and curl-like UAs may be filtered. `Referer: https://html.duckduckgo.com/` mimics a browser. The bot blocker "will block the IP (DDG does not have a client session!)". It used to be a sliding window (unblocked after about 1 hour with no requests), with "changes to the bot blocker in the period of Q3/Q4 2025". — [searx/engines/duckduckgo.py](https://github.com/searxng/searxng/blob/master/searx/engines/duckduckgo.py)
- SearXNG caches DDG `vqd` per query+impersonation in SQLite for 3600 s. DDG CAPTCHA detection = presence of `//form[@id='challenge-form']`. A 303 response yields empty results. — [duckduckgo.py](https://github.com/searxng/searxng/blob/master/searx/engines/duckduckgo.py)
- SearXNG defaults: `outgoing.request_timeout: 3.0` s (`max_request_timeout` commented at 10.0), `pool_connections: 100`, `enable_http2: true`, `ban_time_on_fail: 5`, `max_ban_time_on_fail: 120`. `suspended_times`: AccessDenied (402/403) 180 s, CAPTCHA 3600 s, TooManyRequests (429) 180 s, Cloudflare CAPTCHA 1,296,000 s (15 days), Cloudflare AccessDenied 86,400 s, reCAPTCHA 604,800 s (7 days). `server.limiter: false`, bind `127.0.0.1:8888`, `formats: [html]` only (JSON must be enabled for API use). In the default settings, `duckduckgo` is enabled, while `bing` and `yahoo` are `disabled: true`. — [searx/settings.yml](https://github.com/searxng/searxng/blob/master/searx/settings.yml)
- SearXNG Bing engine: `base_url = https://www.bing.com`, `/search?…` with `mkt` = `<lang>-<country>`. Paging and time-range are limited per the engine docstring. — [searx/engines/bing.py](https://github.com/searxng/searxng/blob/master/searx/engines/bing.py)
- Brave Search API: official dashboard pages (search snippets) show the Search plan at **$5.00 per 1,000 requests**, "free $5 in credits every month", 50 requests/s capacity. The old 2,000 queries/month free plan has been retired. Third-party sources disagree slightly ($4–5/1k). — [Brave API dashboard pricing](https://api-dashboard.search.brave.com/documentation/pricing); [CostBench](https://www.costbench.com/software/ai-search-apis/brave-search-api/); [apiserpent](https://apiserpent.com/blog/free-brave-search-api)
- SearXNG license: AGPL-3.0 (training knowledge; repository LICENSE not fetched). Copying its code into the app would carry AGPL obligations. Running it as a separate local service, as the app does now, does not. — [searxng repo](https://github.com/searxng/searxng)

### Inferences
- The app should copy SearXNG's **suspension ladder** per search engine: 429 → 3 min, 403 → 3 min, CAPTCHA → 1 h, Cloudflare/reCAPTCHA challenge → days, growing with repeats. It should never retry the same engine in the same job after a CAPTCHA. Because DDG blocks the IP, all worker PCs behind one office IP share one budget, so the DDG rate limit must be coordinated centrally (the queue), not per worker.
- **Cache search results** (query → result URLs) for hours to days. Product codes do not change, and a repeated `codes.web` job for the same SKU should not hit DDG/Bing again. SearXNG itself only caches the `vqd`, not result pages.
- Paid fallback cost estimate: 6–8 queries per product × ~9,900 products ≈ 60–80k queries ≈ **$300–400 for one full pass** at $5/1k (rough arithmetic from the cited price). Viable only for a "hard cases only" lane.

### Gaps
- Bing and Yahoo HTML scraping rate thresholds: no primary source found. They are undocumented and empirical.
- Other APIs (Mojeek, Google Programmable Search, SerpAPI) were not priced in this pass.

## Fast HTML parsing in Node; extracting only JSON-LD/meta; aborting after `<head>`

### Takeaway
On the standard htmlparser-benchmark (2026-06-20), htmlparser2 (~0.71 ms/file) and node-html-parser (~0.97 ms/file, the parser the app uses) are in the same class. cheerio (3.3 ms) and parse5 (2.4 ms) are 3–4× slower. Parsing is rarely the bottleneck compared with network time. The bigger win is extracting JSON-LD, OpenGraph and product meta with targeted regex or streaming, and stopping the download once the needed data is seen.

### Cited Findings
- htmlparser-benchmark results (ms/file, mean ± sd, dated 2026-06-20): htmljs-parser 0.233; htmlparser2 0.712; html5parser 0.825; node-html-parser 0.972; html-dom-parser 1.074; high5 1.640; parse5 2.439; cheerio 3.274; htmlparser 10.53; html-parser 12.57. — [node-html-parser README](https://github.com/taoqf/node-html-parser/blob/main/README.md) (benchmark: [AndreasMadsen/htmlparser-benchmark](https://github.com/AndreasMadsen/htmlparser-benchmark))
- node-html-parser states "performance is the top priority. For this reason, some malformatted HTML may not be able to parse correctly". — [node-html-parser README](https://github.com/taoqf/node-html-parser/blob/main/README.md)
- `fetch` bodies can be cancelled early (`body.cancel()`), and the app already streams with `for await (const ch of r.body)` plus abort for `maxBytes`. — [undici README](https://github.com/nodejs/undici/blob/main/README.md); app `lib/http.js`

### Inferences
- **Early abort:** for product pages, the useful data (title, `og:*`, `product:price:*`, canonical, and in WooCommerce/Yoast/RankMath usually the `application/ld+json` Product block) is often in `<head>` or the first ~100–200 KB. Streaming and stopping once `</head>` plus a complete Product JSON-LD block has been seen (with a byte cap such as 512 KB) saves bandwidth and time on 1–3 MB WooCommerce pages. Fall back to the full body only when no structured data is found. Where JSON-LD sits in the page (head versus footer) is theme-dependent and was not measured.
- **Regex-first JSON-LD:** `/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi` followed by `JSON.parse` avoids building a DOM for the common case. Keep node-html-parser for fallback extraction. Switching parsers (to htmlparser2) would save under 1 ms per page, which is negligible next to network latency.
- linkedom is not in the benchmark list; no comparable figures were found.

### Gaps
- No benchmark found for linkedom, or for a streaming SAX extraction of JSON-LD versus full DOM on real WooCommerce pages.
- No data on the fraction of Greek WooCommerce/Shopify/OpenCart shops that emit Product JSON-LD with `sku`/`gtin13`/`offers.price`. This could be measured on the app's own fetched pages.
