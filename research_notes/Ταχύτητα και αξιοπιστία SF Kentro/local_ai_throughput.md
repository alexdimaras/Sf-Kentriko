# Local LLM throughput/latency with Ollama on ordinary Windows PCs (short classification / JSON extraction)

Research date: 2026-12-07. Network note: in this session only github.com / raw.githubusercontent.com and web search were reachable. ollama.com, docs.ollama.com, localscore.ai, arxiv.org, glukhov.org and mgroeber.de could not be fetched (DNS blocked), so some findings rely on search-result summaries and are flagged as such. Version context: GitHub releases page shows Ollama **v0.40.21 (Latest, 4 Dec 2026)** and v0.40.22-rc0 (5 Dec 2026).

Current SF Kentro settings (read from the repo, for context): `lib/localai.js` sends `keep_alive: '15m'`, `num_ctx` default 4096 (`SFK_AI_CTX`), `temperature` 0.3, `num_predict` 120 (40–300 elsewhere), `format` = JSON schema; `lib/aipool.js` sends 2 requests at a time (`SFK_AI_PARALLEL`, 1–4) and dedups identical prompts within a batch; `worker.js` judge calls use `num_predict` 40–60.

## 1. Ollama server settings (NUM_PARALLEL, MAX_LOADED_MODELS, KEEP_ALIVE, FLASH_ATTENTION, KV_CACHE_TYPE, num_ctx, num_thread, num_batch, model switching, 2025–2026 changes)

### Takeaway
On CPU/non-Apple backends Ollama defaults to 1 parallel request per model, 3 loaded models, 5-minute keep-alive, 4096-token context and f16 KV cache. Each parallel slot multiplies the context (memory), flash attention is now automatic where supported, and q8_0 KV cache halves KV memory (needs flash attention). Keeping one model resident with a fixed `num_ctx` and avoiding model swaps matters more than any other server knob for short tasks.

### Cited Findings
- `OLLAMA_NUM_PARALLEL`: when unset/0, MLX on Metal picks a conservative value automatically; **other backends default to 1**. "More parallel requests require more memory"; "a 2K context with 4 parallel requests will result in an 8K context." — [Ollama FAQ (GitHub docs/faq.mdx)](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- `OLLAMA_MAX_LOADED_MODELS`: "The default is 3 * the number of GPUs or 3 for CPU inference." Windows with Radeon GPUs "currently default to 1 model maximum." With GPU inference a new model must fit entirely in VRAM to load concurrently. — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- `OLLAMA_MAX_QUEUE` default 512; when full the server returns HTTP 503. When memory is insufficient, new requests queue, idle models are unloaded to make room, and "Queued requests will be processed in order." — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- Keep-alive: models stay loaded 5 minutes by default; accepts duration ("10m"), seconds, negative = keep loaded forever, 0 = unload immediately; per-request `keep_alive` overrides `OLLAMA_KEEP_ALIVE`. — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- Preload/unload: an empty prompt (or empty `messages`) loads the model; empty prompt + `keep_alive: 0` unloads it. Responses report `load_duration`, `prompt_eval_count`, `prompt_eval_duration` ("time spent … evaluating uncached prompt tokens"), `prompt_eval_cached_count` ("number of prompt tokens read from the cache"), `eval_count`, `eval_duration` (all ns). — [Ollama API docs](https://github.com/ollama/ollama/blob/main/docs/api.md)
- `OLLAMA_FLASH_ATTENTION`: used automatically when backend/devices support it; `1` forces on, `0` off; "can significantly reduce memory usage as the context size grows." — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- `OLLAMA_KV_CACHE_TYPE`: default `f16`, global for all models, requires flash attention. `q8_0` ≈ 1/2 the memory of f16 with "very small" quality loss; `q4_0` ≈ 1/4 with small-to-medium loss, more visible at large contexts. Models with high GQA counts (e.g. **Qwen2**) may lose more precision. — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- Context: default 4096 tokens; override with `OLLAMA_CONTEXT_LENGTH` or per-request `num_ctx`. — [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)
- API options accepted per request include `num_ctx`, `num_thread`, `num_batch`, `num_predict`, `temperature`, `seed`, `num_keep`; the api.md page does not define them individually. — [Ollama API docs](https://github.com/ollama/ollama/blob/main/docs/api.md)
- Prefix cache only holds while the model is loaded and the request uses the same `num_ctx` ("Must match across requests"); a secondary source (book chapter) — [Leanpub "Ollama" – Prompt Caching](https://leanpub.com/read/ollama/prompt-caching) (search summary only; not fetched).
- 2025–2026 engine/scheduling: Ollama blog "New model scheduling" (Sept 2025) — new engine measures exact memory requirement before running instead of estimating (search summary of [ollama.com/blog/new-model-scheduling](https://ollama.com/blog/new-model-scheduling); page itself not reachable). A third-party write-up claims 0.17 (Feb 2026) replaced the legacy llama.cpp server mode with an integrated engine, "up to 40% on NVIDIA" — [insiderllm.com](https://insiderllm.com/guides/ollama-0-17-new-features/) (secondary, unverified).
- Recent releases (GitHub): v0.40.15 (3 Nov 2026) "Recurrent and vision GGUF models can serve more than one request at a time"; v0.40.17 (10 Nov 2026) Apple silicon parallel requests, Vulkan uses mmap for integrated GPUs (fixes "Failed to allocate pinned memory"), Windows iGPU partial offload no longer fails to allocate KV cache, changing context-shift setting no longer reloads the model; v0.40.21 (4 Dec 2026) bumps llama.cpp to b12973. — [Ollama GitHub releases](https://github.com/ollama/ollama/releases)
- A user report (via search summary) says setting `OLLAMA_NUM_THREADS` via systemd did not cap CPU use (~560% CPU with Gemma 3 27B); per-request `num_thread` was the tested alternative. — [glukhov.org test summary](https://www.glukhov.org/post/2025/05/ollama-cpu-cores-usage/) (not fetched; secondary)

### Inferences
- For SF Kentro on a CPU-only PC, `NUM_PARALLEL=1` (default) is likely right; parallel slots on CPU share the same cores/memory bandwidth, so they raise per-request latency without much aggregate gain on generation-bound work (see §4 mechanism). Two client-side concurrent requests (`SFK_AI_PARALLEL=2`) to a server with NUM_PARALLEL=1 just queue — harmless, as the code comment says.
- Never vary `num_ctx` between calls to the same model (e.g. a larger ctx for image calls on the same model): different ctx forces a reload and discards the prefix cache. Pick one ctx per model (e.g. 2048 for text judge if prompts fit, 4096 for vision) and keep it fixed.
- `keep_alive: '15m'` is fine during a batch; for an AI "shift" use `-1` (forever) during night/idle and send `keep_alive: 0` when the user returns, to free RAM immediately.
- Fast(3B) + strong(7B) + vision(4B) can all be resident (default max 3 on CPU) but costs roughly 2 + 4.7 + 3.3 GB of weights plus KV; on a 16 GB office PC that will page. Prefer ordering the queue by model (already done via `aimodels.nextIndex`) so swaps happen rarely.
- `OLLAMA_KV_CACHE_TYPE=q8_0` + flash attention mainly saves RAM at large ctx; at 2–4K ctx for a 3B model the KV cache is small, so benefit is minor and the FAQ warns Qwen2-family loses more precision — not worth it for the accuracy-first policy.

### Gaps
- Exact Ollama default `num_thread` on hybrid Intel CPUs and whether 2026 builds detect P-cores: no primary source found.
- Whether Ollama (v0.40.x) keeps more than one prefix cache per slot, and whether the new engine changed cache behavior on CPU: not documented on reachable pages.
- Model load time numbers (cold load of 2–5 GB GGUF from SSD) were not found in a primary source; measure via `load_duration`.

## 2. Measured tokens/sec for 3B/4B/7B Q4 models on typical CPUs and modest GPUs; prompt processing vs generation

### Takeaway
On CPUs, generation for a 3B Q4 model is roughly 10–25 tok/s and for 7–8B roughly 5–26 tok/s depending on CPU class, while prompt processing (pp) on CPU is only ~2–10× faster than generation. Modest discrete GPUs process prompts 10–100× faster than CPUs. For classification (long input, ~20–60 output tokens), prompt processing dominates on CPU.

### Cited Findings
- llama3.2:3b generation (Ollama, CPU): Framework 13 Ryzen AI 5 340 **23.81 tok/s**; Intel N150 **9.06 tok/s**; Core2Quad Q8400 1.09 tok/s. Modest GPUs: RTX A2000 71.36, RX 7600 (Vulkan) 48.47, Arc B580 (Vulkan) 47.38, RX 6500 XT 39.82, Nvidia A400 35.51, Intel Core 5 320 iGPU (Vulkan) 23.88 tok/s. — [geerlingguy/ai-benchmarks README](https://raw.githubusercontent.com/geerlingguy/ai-benchmarks/master/README.md)
- Qwen3 8B Q4_K_M on Ryzen 9 7950X (16 cores): **pp512 210.3 t/s, tg128 26.4 t/s**; RTX 3070 ≈ 3× faster generation. — [markaicode benchmark](https://markaicode.com/benchmarks/llamacpp-tokens-per-second-benchmark/) (search summary; secondary)
- 7B Q4_0 on i7-8550U laptop, 8 threads: pp512 16.29, tg128 6.37 t/s; another machine pp512 35.84, tg128 10.27. — [Marcus Gröber, legacy hardware benchmark](https://www.mgroeber.de/benchmarking-llamacpp-on-legacy-hardware-2.html) (search summary; not fetched)
- i7-1185G7 CPU (Llama 2 7B Q4_0): 30.51 pp512 / 9.87 tg128 (OpenBLAS, 4 threads); with Vulkan iGPU doing prompt processing: 73.26 pp512 / 5.24 tg128. — [llama.cpp Vulkan discussion #10879](https://github.com/ggml-org/llama.cpp/discussions/10879)
- Llama 2 7B Q4_0, Vulkan, no FA (pp512 / tg128 t/s): GTX 1050 Ti 136/21; GTX 1070 322/41; GTX 1660 Ti Mobile 512/57; RTX 3060 1816/76; RTX 4060 Mobile 2136/60; RX 580 258/39; RX 6600 759/51; RX 7600 1167/58; Arc A750 1076/43; Arc B580 621/70. iGPUs: Ryzen 6000-series 241/21; Ryzen 7000-series 282/20; Ryzen 8000-series 267/20; Ryzen AI 300 479/22; Intel Core Ultra 100 186/8.2; Core Ultra 200 865/24; Core Ultra 300 1380/24; Intel N150 29/2.9; Iris Xe (i7-1185G7) 51–106 / 6–8. — [llama.cpp discussion #10879](https://github.com/ggml-org/llama.cpp/discussions/10879)
- Hybrid Intel: i7-12700H, 7B q4_0 — default all cores ≈ 2.07 tok/s vs P-cores only (`-t 6`) ≈ 4.95 tok/s (**~2.4×**); 65B ~3×. Other users: E-cores gave no gain and caused pauses (i7-13600KF), 2–3× slower eval with E-cores busy (i7-12700F). Explanation offered: ggml splits work evenly across threads, so slow E-cores hold back P-cores. One thread per physical P-core (no HT) worked best in several reports. — [llama.cpp discussion #572](https://github.com/ggml-org/llama.cpp/discussions/572) (reports mostly 2023–2025 builds)
- AMD: llama.cpp recommends threads = number of physical cores; Ryzen AI 9 HX 375 reaches 50.7 tok/s on Llama 3.2 1B Q4. — [AMD blog](https://www.amd.com/en/blogs/2024/accelerating-llama-cpp-performance-in-consumer-llm.html) (search summary)
- Intel oneMKL guidance: when P-cores are much fewer than E-cores, all cores may beat P-cores only. — [Intel oneMKL developer guide](https://www.intel.com/content/www/us/en/docs/onemkl/developer-guide-windows/2025-2/managing-performance-with-heterogeneous-cores.html) (search summary)

### Inferences
- Worked example (estimate, not measured): a 900-token "same product?" prompt + 40 output tokens with a 3B Q4 model on a desktop i5/Ryzen 5 at ~80–150 pp t/s and ~15–20 tg t/s ≈ 6–11 s prompt + ~2–3 s generation → **prompt ≈ 75–80% of latency** ⇒ ~300–500 judgements/hour/PC. The same on a 7B model roughly halves throughput. With an RTX 3060-class GPU the prompt costs <1 s and generation ~0.5 s → several thousand/hour.
- Therefore the biggest CPU levers are: fewer input tokens (strip HTML/boilerplate, send only title, brand, codes, price, key attributes), prefix caching of the static part, and short outputs (`num_predict` 40–60 is already right).
- On hybrid Intel (12th–14th gen), test `num_thread` = number of P-cores vs default; reported gains up to 2.4× on older builds, but verify on current Ollama since thread handling may have changed.
- An iGPU through Vulkan can help prompt processing substantially (Iris Xe: 30 → 73 pp t/s) even if generation is slower; worth an A/B test on Intel/AMD laptops.

### Gaps
- No primary, measured numbers found specifically for qwen2.5:3b / qwen2.5:7b / gemma3:4b on 12th–14th gen i5/i7 or Ryzen 5/7 desktop CPUs; localscore.ai (which has exactly this kind of data) was unreachable. Recommend measuring on the real PCs with `llama-bench -p 512 -n 128 -t <P-cores>` or from Ollama's `prompt_eval_duration`/`eval_duration` fields.
- Gemma3:4b vision: image tokens cost (≈256 tokens per image for Gemma 3 per model card, not verified here) and CPU time for the vision encoder were not found.

## 3. Prompt/KV prefix caching and structured-output (JSON schema) cost

### Takeaway
Both Ollama and llama-server reuse the KV cache for a shared prompt prefix while the model stays loaded; Ollama exposes `prompt_eval_cached_count` so hits can be measured. Put the static instructions/schema/examples first and the variable product data last. Schema-constrained output is documented as slower per token, but with ~20–60 output tokens the overhead is small compared to prompt processing and it removes retries.

### Cited Findings
- Ollama response field `prompt_eval_cached_count` = "number of prompt tokens read from the cache"; `prompt_eval_duration` counts only uncached tokens. — [Ollama API docs](https://github.com/ollama/ollama/blob/main/docs/api.md)
- Ollama caches the prompt's KV state implicitly and reuses the shared prefix if the model is still loaded; `num_ctx` must match across requests. — [Leanpub chapter](https://leanpub.com/read/ollama/prompt-caching) (search summary; secondary)
- llama-server: `--cache-prompt` on by default; request `cache_prompt` default true (logits may not be bit-identical across batch sizes → slight nondeterminism); `--cache-reuse N` (KV shifting reuse, default 0 = off); `--cache-ram` default 8192 MiB; `--cache-idle-slots` saves idle slots to the prompt cache; `-sps` slot-prompt-similarity default 0.10 picks the slot whose cached prompt best matches. — [llama.cpp server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- llama-server slot selection picks "a sufficient match based on LCP similarity rather than the optimal one" (user report). — [llama.cpp discussion #13606 KV cache reuse tutorial](https://github.com/ggml-org/llama.cpp/discussions/13606) (search summary)
- Ollama `format` accepts `json` or a JSON schema; docs warn to also instruct the model to use JSON in the prompt. — [Ollama API docs](https://github.com/ollama/ollama/blob/main/docs/api.md)
- Ollama structured-outputs docs list being slower than regular completions as a known limitation; community guide: "slower decode, fewest retries." — [docs.ollama.com structured outputs](https://docs.ollama.com/capabilities/structured-outputs) (search summary), [DEV guide](https://dev.to/jangwook_kim_e31e7291ad98/ollama-structured-outputs-in-practice-getting-type-safe-json-from-local-llms-with-pydantic-m38) (search summary). No Ollama-specific overhead numbers found.

### Inferences
- Prompt layout for cache hits: [fixed system instructions + rules + JSON schema description + few-shot examples] → [page A fields] → [page B fields] → [question]. Do not put timestamps, IDs, or per-product text in the system prompt. Using `/api/chat` with a constant `system` message or `/api/generate` with a constant prefix both work as long as the token sequence is identical.
- With NUM_PARALLEL=1 there is one slot, so alternating between task types (title check, then match judgement, then category) evicts the prefix each time; grouping the queue by task type (like grouping by model) preserves cache hits. Monitor `prompt_eval_cached_count / prompt_eval_count`.
- Keep the schema tiny (e.g. `{same: enum["yes","no","unsure"], reason_code: enum[...], conf: integer}`), avoid free-text `reason` fields that inflate output tokens; enums also make grammar checking cheap.
- Use `temperature: 0` (and a fixed `seed`) for judgements so cached answers are reproducible; the current 0.3 adds variance without benefit for classification.

### Gaps
- Whether Ollama's newer engine (2025–2026) caches across different slots or keeps multiple prefixes on CPU was not confirmed from primary docs.
- No measured per-token overhead of grammar-constrained decoding in Ollama.

## 4. Faster alternatives for batch classification on CPU (llama.cpp server, llamafile, embeddings/cross-encoders, rule pre-filters, smaller models)

### Takeaway
llama-server gives more control (continuous batching, slot cache, `--cache-reuse`, `-t`/`-tb`, JSON schema), but on CPU parallel slots mostly trade latency for a modest aggregate gain because generation is memory-bandwidth bound. The bigger wins are avoiding LLM calls: rules/EAN/code exact match first, then cheap similarity, and only ambiguous pairs to the LLM. Small dedicated matchers can come close to GPT-4-class accuracy on entity matching; very small general LLMs (1–1.5B) are not reliable enough to be the final judge.

### Cited Findings
- llama-server: `-np/--parallel` default -1 (auto); continuous batching on by default; `--kv-unified` shared KV buffer default when slots are auto; `--kv-unified-per-slot N` sizes pool to n_parallel×N; `-t` default -1, `-tb` same as `-t`; `-b` 2048, `-ub` 512; `--json-schema`/`--grammar` supported, also per request. — [llama.cpp server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- Mechanism: continuous batching gains come from merging decode steps of different requests into one forward pass; raising `--parallel` without giving prefill more tokens per pass spreads the same throughput over more queues (latency up, aggregate flat). Context is divided across slots (32768 ctx / 8 slots = 4096 each). — [Tuning llama-server on Apple Silicon (Medium)](https://medium.com/@michael.hannecke/tuning-llama-server-on-apple-silicon-9b3e778ab100) (search summary; Apple-focused). Guide recommends 2–4 threads per request for server use — [Mintlify llama.cpp performance tuning](https://mintlify.com/ggml-org/llama.cpp/advanced/performance-tuning) (search summary, unofficial mirror).
- llama.cpp `scripts/server-bench.py` measures aggregate generation speed (total tokens / elapsed) vs per-slot — usable to measure real gain at different `--parallel`. — [llama.cpp server-bench mirror](https://huggingface.co/kaisser/LLM-Maroc/blob/main/llama.cpp/scripts/server-bench.py) (search summary)
- Entity matching research: zero-shot GPT-4 beat fine-tuned PLMs on 3 of 5 datasets by ~4% F1; open LLMs reach similar F1 to hosted ones when given a small amount of task-specific training data or matching rules. — [Peeters & Bizer, arXiv 2310.11244](https://arxiv.org/html/2310.11244v4) (search summary)
- Fine-tuned LLMs for entity matching generalize in-domain but fall short of the zero-shot baseline cross-domain in most cases (WDC Products). — [Steiner, Peeters & Bizer, arXiv 2409.08185](https://arxiv.org/html/2409.08185v2) (search summary)
- AnyMatch, a small language model for zero-shot entity matching, averages 81.96 F1 vs 86.36 for MatchGPT/GPT-4. — [AnyMatch, arXiv 2409.04073](https://arxiv.org/pdf/2409.04073) (search summary; cost/size figures not retrieved)
- Llama 3.2 1B Q4 reaches ~50 tok/s generation on a Ryzen AI 9 HX 375. — [AMD blog](https://www.amd.com/en/blogs/2024/accelerating-llama-cpp-performance-in-consumer-llm.html) (search summary)

### Inferences
- Switching Ollama → raw llama-server is unlikely to give large gains on a single-user CPU box (both run llama.cpp kernels; Ollama v0.40.21 bundles llama.cpp b12973). The gains would come from explicit `-t` = P-cores, `--cache-reuse`, and multiple cached slots for different task prefixes (`-np 2–4` with `--cache-ram`). Only worth it if measurements on the real PCs show Ollama leaving performance on the table; it also adds a second runtime to install/update on Windows.
- Best ROI: a pre-filter cascade before any LLM: (1) exact EAN/MPN/code equality or conflict → decide without LLM; (2) brand mismatch via `brands.distinct` → "no"; (3) colour/size/quantity conflict → "no"; (4) only ambiguous pairs → 3B; (5) 3B "same" or low-confidence → 7B. This matches the project's existing "AI never proof alone" policy.
- A small embedding model (e.g. a multilingual MiniLM/bge-small class model, ~100 MB) can rank/shortlist candidates at thousands of pairs/minute on CPU; it should only filter candidates, never be evidence of "same product" (consistent with D-30q "similarity ≠ proof"). Not measured here.
- 1–1.5B models (qwen2.5:1.5b, gemma3:1b) are ~2× faster than 3B but expected to be noticeably less accurate on subtle variant distinctions; at most usable as a "definitely different" pre-screen, and only after measurement on the project's labelled decisions (`test/bench/decision-bench.js`).

### Gaps
- No primary benchmark found of llama-server `--parallel` aggregate throughput on x86 CPU-only machines.
- No published accuracy comparison of qwen2.5:1.5b vs 3b vs 7b (or qwen3 small models) on product matching; must be measured on the project's own approved decisions.
- llamafile: no current (2026) performance data found in this session.

## 5. Patterns: cascades, answer caching, multi-question batching, thread limiting, idle detection

### Takeaway
Cascade (cheap first, strong only when needed), cache answers by a hash of the exact normalized input+model+prompt version, keep one question per prompt for judgements (batching saves prompt tokens but degrades accuracy as batch size grows), and limit threads / run at low priority unless the user is idle.

### Cited Findings
- Batch prompting: accuracy falls as batch size and input length grow; steepest drops on long-input tasks; shorter contexts are steadier. — [Cheng et al., Batch Prompting, arXiv 2301.08721](https://arxiv.org/pdf/2301.08721) (search summary)
- BatchPrompt: aggregate accuracy drops with batch size; voting recovered near single-item accuracy after >5 voting rounds. — [arXiv 2309.00384](https://arxiv.org/pdf/2309.00384v2.pdf) (search summary)
- Zero-shot multi-problem prompting on classification (up to 5 problems per prompt on SST-2) found LLMs "competent" multi-problem solvers. — [arXiv 2406.10786](https://arxiv.org/html/2406.10786v2) (search summary)
- ACL 2026 multi-instance study: slight degradation at ~20–100 instances, collapse at larger counts; instance count matters more than context length. — [ACL 2026 long.1470](https://aclanthology.org/2026.acl-long.1470.pdf) (search summary)
- Threads: one thread per physical P-core worked best in several reports; one commenter suggested reserving one P-core for the main thread. — [llama.cpp discussion #572](https://github.com/ggml-org/llama.cpp/discussions/572)
- Per-request `num_thread` is an accepted Ollama option; a user found the env-var route did not cap CPU usage. — [Ollama API docs](https://github.com/ollama/ollama/blob/main/docs/api.md); [glukhov.org summary](https://www.glukhov.org/post/2025/05/ollama-cpu-cores-usage/) (secondary)

### Inferences
- Cascade economics: if rules settle ~50% of pairs and the 3B settles most of the rest with only ~10–20% escalated to 7B, average cost per judgement approaches the 3B cost (~2× cheaper than all-7B). The project already does fast→strong on "same" changes (`airesearch.forWorker.judge`); keep it and add the rule pre-filter in front.
- Answer cache key = sha256(model + model digest + prompt-template version + normalized inputs). The project already dedups identical prompts in a batch (`aipool`); a persistent cache across batches (with the template version) avoids repeating work after restarts. Invalidate when the model digest or template changes.
- Multi-question batching (2 pairs per prompt) saves the static-prefix cost, but prefix caching already gives most of that saving without the accuracy risk. Prefer 1 pair/prompt for match judgements; batching (≤5) is acceptable only for very simple, independent checks (e.g. "is this title all caps / contains a code") and should be validated against single-item answers.
- Keeping the PC responsive while the user works: per-request `num_thread` = P-cores − 1 (or ≈ half of physical cores) during work hours, full P-cores at night/idle; run Ollama at Below Normal priority on Windows (e.g. `start /belownormal` in the launcher, or `wmic process ... setpriority`); unload with `keep_alive: 0` when the user returns so RAM is freed. Idle detection is already in `lib/userpresence.js` ("Πότε στο φουλ": night / idle / always).
- Expected throughput target per CPU-only office PC (estimate): 300–600 short 3B judgements/hour with trimmed prompts and prefix caching; 100–250/hour on 7B; a GTX 1660/RTX 3060-class GPU raises this by an order of magnitude. Verify with the app's own timing fields before promising numbers to the user.

### Gaps
- No primary study isolating 2–5-pair batching accuracy for binary product matching with 3B–7B models.
- No measured data on Windows process priority / thread caps effect on Ollama throughput vs desktop responsiveness; must be measured on the user's PCs.
