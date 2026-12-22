# Concurrency helped one expensive control and lost to the cheaper one

20 December 2026. **Keep width one available throughout.** On a fresh set of 128 public BFCL v4 tasks a four-role group earned two more passes than the selected solo and spent 4.09 times as many tokens. Repeating one unchanged role four times sequentially produced the most passes. Parallelizing those four repeats reduced elapsed time, but also changed two wins to losses. These results are specific to a local model and a short task, with one shared GPU. They do not establish a ranking of products.

[Locked protocol and amendments](parallel-design.md) · [Raw source, pins and checker in the first study](bfcl-results.md) · [Recorded aggregates](../../../scripts/replay/observations/parallel-aggregate.json)

## A measured curve

There were 32 questions per family, all distinct from the earlier development and confirmation sets. Each of eight policies actually ran once on each task, in seeded order within case. There were 1,024 trials and 2,562 worker requests. Qwen3 8B Q6_K, thinking on. No customer data. All inputs and generated tokens counted, including rejected, thinking and truncated output. The selector received no reference values. A pass requires the pinned reference checker. The generous common ceiling was 20,480 tokens per task. No filler tokens. A common ceiling is only a resource constraint, so actual usage and a tighter total-budget comparison follow.

| Policy | Passed /128 | Calls | Tokens | Mean elapsed s | Mean with failures at 120 s | Best available /128 | Repeated outputs |
|---|---:|---:|---:|---:|---:|---:|---:|
| Single proposal | 116 | 128 | 93,458 | 4.21 | 14.81 | 116 | 0 |
| Selected solo, one retry on schema failure | 117 | 129 | 94,791 | 4.30 | 14.05 | 117 | 0 |
| Sequential specialists on schema failure | 117 | 129 | 95,208 | 4.33 | 14.12 | 117 | 0 |
| Two roles together | 118 | 256 | 188,808 | 6.66 | 15.31 | 121 | 111 |
| Three roles together | 117 | 384 | 282,918 | 7.69 | 16.72 | 121 | 219 |
| Four roles together | 119 | 512 | 387,879 | 8.48 | 15.83 | 120 | 336 |
| Four copies together | 119 | 512 | 387,870 | 8.88 | 16.18 | 123 | 336 |
| Same copies sequentially | 121 | 512 | 381,776 | 17.50 | 22.71 | 121 | 340 |

The best available column counts tasks with at least one correct candidate, known only at scoring. In the four-role group one available success was lost in selection. Eight tasks had no correct member. 336 of the 512 proposals were exact extra repetitions of valid parsed answers, accounting for 248,718 tokens. Repeating an answer can provide evidence. This is not a measure of duplicated file edits.

## Tests that would change the decision

* Four roles versus the selected solo gave two wins, zero losses and 126 ties. The difference was +1.56 percentage points, below the three-point threshold. The stratified paired 95% interval was 0 to +3.91 points. The conservative lower bound was −2.65 points and the exact two-sided sign-test p was 0.50. Both gains were in the parallel-call family. None of the four family bounds ruled out five points of harm. Token ratio 4.09, interval 3.87–4.31. Mean time **lost** 4.18 s, interval 3.32–5.20. With the failure penalty the time difference was inconclusive.
* The adaptive policy tied the solo on every case. Each admitted a second worker only once. The adaptive variant used 417 more tokens. A schema check can catch malformed input and still miss the wrong answer.
* Four roles versus three gained two passes at 37.1% greater token use. Four roles and four copies passed exactly the same cases. All the above comparisons are paired. The design used 10,000 stratified draws and retained the conservative bound for sparse disagreements.
* Four identical strategies together versus sequentially saved 8.62 s on average (7.85–9.44), or 6.53 s (4.40–8.11) under the penalty. Correctness had two losses and no gains. Of 512 matched calls, 466 had identical final text. Exactly 95 of 128 cases reproduced all four candidate texts. Holding seeds constant does not transport every result across batching schedules. This comparison cannot isolate the cost of scheduling from all model changes.
* Omitting the three first cases touched on server start leaves 125. The four-role gain remains two passes over solo, at 4.06 times the tokens and 3.96 extra seconds. The adaptive tie remains. The four-copy parallel comparison still loses two, saving 8.58 seconds.

## Same wallet across the 128 tasks

A policy must reserve every call of the next wave at its full limit before starting it. Unserved jobs fail. This replays actual trial prefixes. The wall clock for these prefixes was not separately measured.

| Wallet in tokens | Solo | Adaptive | Two roles | Three roles | Four roles | Four copies | Sequential copies |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 163,840 | 117 | 117 | 98 | 63 | 49 | 50 | 55 |
| 327,680 | 117 | 117 | 118 | 117 | 97 | 99 | 104 |
| 655,360 | 117 | 117 | 118 | 117 | 119 | 119 | 121 |

At the primary wallet the four-role group served 54 tasks, spent 143,758 tokens and left 74 unserved. Solo served all 128 and spent 94,791. A scheduler that spends the reserve on the earliest tasks can lose even if those answers improve.

## Reliability checks and rerun

Two reserve stops occurred between complete trials. The initial validator rejected extra warm-ups and then detected a timing precision mismatch before reference scoring. See [the recorded changes](parallel-design.md). No in-flight operation was retried and no observation was edited. The three synthetic starts added 429 tokens and 4.422 seconds outside the comparisons. Concurrent desktop activity, thermal throttling and reserve changes limit transfer of absolute times. A separate JS implementation recomputed the 1,024 selections, all 24 wallets, the paired point estimates and the 125-case sensitivity using the local certificate. It shares the original checker verdicts. This is a cross-check in another language by the same author.

Use the [local runtime](inference.md) and the public assets at the repository pins. Keep ENS_LAB outside the checkout. Run these commands only on the local benchmark.

```sh
python -B scripts/replay/lab8/test_parallel.py
python -B scripts/replay/lab8/test_parallel_score.py
node --test scripts/replay/lab8/crosscheck-timing.test.mjs
python -B scripts/replay/lab8/parallel.py
python -B scripts/replay/lab8/parallel_score.py
node scripts/replay/lab8/crosscheck-timing.mjs
```

On Windows Python with GetTickCount64 set ENS_LAB_TICKCOUNT64=1 for the scorer. For the recorded ledger only, the scoring invocation also had `--restarts-after 328 538`. Omit for a clean run. A fresh inference run can differ. The recorded input digest and aggregates are included. Private answers, transcripts and local database files are excluded. An independent person has yet to repeat the experiment.
