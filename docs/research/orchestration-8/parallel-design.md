# Does doing the work concurrently improve the result?

Registered on 20 December 2026, during the main BFCL run, before opening its held-out scores. The decision rule in [protocol.md](protocol.md) stands. The opponent is a capable single model allowed to retry and to sample independently with exactly the same checks, not a weak one-shot model. Adding workers could simply buy more copies of the same answer. Even correct copies might slow the user down on a shared machine.

## New observations

Use the first 32 cases per family in the reserved interleaved replication split of [BFCL v4](inference.md), 128 paired cases. The conversation exclusion script scored only a short-message predicate on this split, with zero matches. No task texts were inspected to select cases or tune the model. Never pass labels to the local server. No account, application session, user material, clips or online inference. Keep the same pinned Qwen3 8B Q6_K thinking settings, four slots, one device and fixed seeds. Leave the first device alone. Check resource reserves between arms, run below normal priority and stop on thermal pressure. Exclude one synthetic warm-up from comparisons. Report its cost separately. Model weights, server and pool stay warm. Disable prompt caching. All task-arm trials in the main timing run are fresh executions, including repeat seeds.

Shuffle the order of arms within each case with a fixed hash. No other trial shares a slot. A worker is an independent request to the same model, not another model family. Force all arms to join, charge every generation, retain their original order for tie-breaking and record completion times. A verified task requires the pinned Python checker. A locally valid schema alone is not proof.

| Arm | Workers |
| --- | --- |
| one | One proposal |
| solo | Best solo from development, retry on visible failure, at most two samples |
| adaptive | Best adaptive from development, one specialist at a time after a visible failure, at most five total |
| two, three, four | Concurrent prefixes of the role pool, in order |
| samples | Four concurrent independent repetitions of the unmodified worker |
| serial | Exactly the same four repetitions, one after another |

Each arm receives the same 20,480-token ceiling per task, including all input and thinking tokens. Reserve 5,120 before each request. No padded completions to simulate cost equality. The solo and adaptive stopping rules are fixed in frozen.json. Compare four versus three, four versus solo, four versus samples, adaptive versus solo and samples versus serial. Compare the last two scheduling alternatives on both output equality and timing. Equality of prompt and seed does not guarantee equal GPU output. Also report every arm against one. A speedup for four equivalent calls against serial execution cannot establish a speedup against solving the task once.

## Timing, work and failure

Start the clock before constructing requests, stop after selection and blind validation, before recording the row. Record time to first conforming answer separately. Validate hidden correctness only in a second process after all arms finish. Count a miss or a duration over 120 seconds as failure and 120 seconds to a passing answer. This penalty is an accounting horizon, not observed user time. Report measured selection latency including misses alongside the penalized endpoint. Use 10,000 within-family paired bootstrap resamples with seed 81220. Count identical extra proposals, cost spent on them, discarded correct minority answers, all-miss cases and delivered success. Additional attempts can be informative even if identical. Duplicated worker outputs do not prove duplicated edits.

For the same total budget, replay requests in the committed case order with a common wallet of 128 × 1,280 tokens, then 128 × 2,560 and 128 × 5,120 as sensitivity checks. Admit an arm only when its first wave fits, then pay the observed cost and continue the task only when its next wave can be fully reserved. Keep the best legal prefix if it must stop between waves. Count all unserved tasks as failures and report unused balance. This is a cap on an ordered workload, not equal actual spending at every task boundary. No post-hoc choice of the preferable budget.

A trial interrupted by the OS or lost connection remains recorded. Do not retry its unknown effects automatically. An interruption invalidates clean time and cost claims for that run. Synthetic failure tests use a separate temporary database. The scoring script must refuse malformed, duplicate or incomplete rows. Publish only aggregates and scripts here. Hold a second, disjoint set in reserve for design changes.

## Scoring amendment before opening answers

The second validation pass caught a clock precision mismatch, also before scoring. On this Windows machine, Python 3.12.10 reported a 0.015625 s GetTickCount64 resolution for monotonic and 0.0000001 s for the performance counter. An independent 0.75 s loop saw 48 ticks of 15 or 16 ms. All 2,562 inner request durations were whole milliseconds. Against the high resolution outer clock 1,023 exceeded the original 6 microsecond tolerance, by up to 15.069 ms total overage. For these Windows ledgers only, explicitly permit one tick in the redundant inner call duration check with ENS_LAB_TICKCOUNT64=1. Require integer milliseconds. Use this check for both this experiment and the historical contracts. Leave selection, check order, all timing endpoints, trial ordering and all costs unchanged. The outer wall times use the performance counter. The frozen runtime is unchanged.

Two independent reserve stops occurred strictly **between** arms, after 328 and 538 completed trials. The driver made one synthetic warm-up on each process start. The initial reader at cc735068 required one warm-up overall and refused the ledger before reading the labels. A read-only check of the keys found exactly the 1,024 expected trials in the frozen order, with synthetic rows at positions 1, 330 and 541. All were committed. Accept extra warm-ups only at explicitly supplied boundaries and count all three separately from trial cost. Preserve the original analysis and show a sensitivity excluding the first case touched by each of the three processes (zero-based cases 0, 41, 67). This excludes the case split across two processes. Do not describe this as an uninterrupted timing run. No outcome or trial will be repeated.
