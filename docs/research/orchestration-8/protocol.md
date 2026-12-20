# Can a team beat a strong worker?

Prospective protocol, 20 December 2026. This file is written before inspecting the outcome data. Its first Git commit is the reference. Later corrections carry their own dates and commits. Earlier app development and the reported clip failures are development examples. They cannot be used as unseen tests.

## Bet and opposing bet

The bet is that additional workers help when a task has separable parts or several plausible solutions and there is a cheap way to reject a wrong contribution. Preserve any validated result. Spend the next unit where new evidence could still change a decision. Use one worker when verification or independence is absent.

The opposing bet is that the useful effect is entirely extra samples or more time for one model. A cheap check plus a single worker, allowed to try again with the same check, will match a team. Correlated errors, conflicting edits and integration cost make larger groups worse. This is the baseline to beat. A majority vote has no special standing.

## What could change a decision

1. The primary endpoint is a passing, externally run check on the final answer per assigned task. Count timeouts, invalid answers, abandoned cases and missing responses as failures. Freeze the test list including failures. A correct answer somewhere in the pool is an upper bound. A judge's opinion, a completed task flag and a passing check that already passed before an edit are insufficient.
2. Compare on paired cases with the same resource ceiling, and report actual consumption separately. A ceiling alone cannot establish equal spending. Log prompts, completions, repeated context, retries, steering, checking and waiting separately where observable. Count every failed worker. Unknown costs remain unknown. Never translate local tokens or replayed time into subscription charges.
3. The primary challenge is a frozen adaptive policy against the best development-selected single worker, including iterative correction. A win needs a positive lower 95% bound on the held-out paired pass difference and a measured gain of at least 3 percentage points. Also compare to the best observed single worker in hindsight and the fixed small team. A win against a weak first attempt does not qualify.
4. For a claim of no material harm, require simultaneous lower bounds above minus 5 percentage points for **each** prespecified family. Also report exact losses. Lack of power means inconclusive. A reproducible regression blocks a general switch. Never infer a guarantee for unseen families.
5. For a cheaper result require the lower 95% bound on pass difference above minus 2 percentage points **and** the upper 95% bound on the resource ratio below 0.90. Require measured wall time and a lower bound above zero for paired time saved for a speed claim. Include elapsed time on failures up to the deadline. Simulated critical paths, archived costs and local resource proxies are separate analyses.
6. A candidate that passes the acceptance checks must survive losing alternatives. Count the share of tasks where a successful candidate existed but the selected answer failed. A single instance refutes the unconditional best-member guarantee. Check selection with a hidden verifier as well as with a visible check. Treat an oracle policy as diagnostic only.
7. A single missing committed local item, duplicated local effect, stale owner write, recovery after a stop that should forbid it, or replay of an ambiguous external action is a blocker. With a remote side effect and a crash before acknowledgement, require a stable idempotency key plus a way to reconcile, or stop with an explicit unknown outcome. Unconditional exactly-once remote execution is outside this claim.

## Tests and separation

### Public, executable

Use the [Berkeley Function Calling Leaderboard v4](https://gorilla.cs.berkeley.edu/leaderboard.html) single-turn Python tasks at [6ea57973](https://github.com/ShishirPatil/gorilla/tree/6ea57973c7a6097fd7c5915698c54c17c5b1b6c8/berkeley-function-call-leaderboard/bfcl_eval/data), accessed 20 December 2026. Use simple_python, multiple, parallel and parallel_multiple as separate families. These span one or many tools and one or many calls. Run the pinned AST checker offline. Do not invoke any proposed tool. This is a subset with a fixed local prompting adapter, not a leaderboard submission.

Order task IDs within family by ascending SHA-256 of the UTF-8 string `ensemble-v8/bfcl/1|` followed by the ID. Reserve the first 20 for development, the next 80 for confirmation and everything else for replication. If a family has fewer than 100 tasks, report the shortage. Research code may see the inputs. Only the scoring process can read private answers to benchmark questions. The worker, merger and selection policy never see passing labels. Keep the evaluation set sealed until the prompts, router, accounting and scoring code are committed. If a bug invalidates a run, report it and never treat that run as a new holdout.

Use a local, account-free inference server with public model weights. Proposed pool is Qwen3 8B with thinking enabled and Qwen3 4B Instruct 2507, both Q6_K. Use the strongest exposed mode. Freeze the runtime, generation settings, budgets and seeds in a second manifest after a hardware and syntax smoke test on invented inputs. Select the strongest standalone baseline on development data, first by success, then by lower resource use. Include a single answer, sequential repair with visible errors, repeated independent attempts with a blind selector, fixed pair, larger pool and adaptive stopping. Plot widths 1 through 5 or the largest feasible prefix for each budget. Measure duplicate proposals, redundant cost, verifier disagreement, correlated failures, time to first accepted result and time to final selection. Hold worker prompts and random seeds fixed across policies that use the same pool. Separate replay of prefixes from actually timed executions.

The same model within a budget is the cleanest test of coordination. Cross-model comparisons are descriptive unless paid cost or measured compute is matched. Local models cannot establish superiority to a frontier product. A live comparison requires separate permission, a hard budget, a matched strongest effort solo arm and isolated workspaces. No user history goes to any model.

### Additional public evidence

Look for independently published raw trial results on a current software benchmark and author-released data from the scaling literature. First reproduce published arithmetic. Distinguish an independent run, recomputing a statistic from recorded outcomes and an illustrative simulation. Never select a worker with a hidden benchmark reward. If there are only labels, report the measured first-attempt and oracle curves and their difference. Report incomplete trials and outcome-dependent exclusions. No untrusted code is executed from trial records.

### Local history

Use a read-only local aggregate over pre-existing Ensemble records with the tools in this checkout. Cut off at 00:00 UTC on 20 December 2026. Split at **chat** level using the first byte of SHA-256 of `ensemble-v8/history/1|` plus the local chat key, below 128 for discovery, the rest for confirmation. Keep briefs, filenames, identifiers, dates of individual events, examples, commands and transcripts out of output and version control. Suppress small cells below ten. No historical command is executed. No external process receives a brief. Test the pipeline first on synthetic traces.

Before treating history as a benchmark, count missing outcomes, failed or cancelled attempts, verified checks, unknown cost, concurrency and repeated attempts on the same work. Measure repeated edit or check signals separately from proven waste. Compare the existing eligibility rule with an all-attempt denominator. This is an observational audit. Easy and hard tasks were assigned differently, so no causal win can come from it. Try to replay the verification logic over historical records with a fresh reader. A real task rerun requires an isolated pre-task state and an independent check which fails before and passes after.

### Faults and load

Trace production assignment, stop, handoff, persistence and restart paths. Inject failures before and after persisting, leasing, starting work, handling results, merging, cancelling, and signalling completion. Kill a child process at write boundaries, reopen from disk, then repeat recovery. Test duplicate events, stale owners, out-of-order completions, budget exhaustion, mixed chats, all workers lost at once, overlapping files and ambiguous side effects. Include a positive control that deliberately violates safety. A finite fault matrix measures only the named cases.

Separate width from degrees of freedom. With generated independent, chained, shared-resource and correlated-error workloads, compare the same input at several widths including one. Count time, dispatched work, useful distinct accepted units, retries, discarded work, and peak resource reservations. Higher simulated width must never raise actual machine load. Keep a local reserve and a stop path. The stress space is for implementation checks, never evidence of model intelligence.

## Inference and release

Use per-task paired differences, task-cluster resampling with 10,000 draws and seed 81220 for 95% intervals, stratified by family on the balanced benchmark. Repeated seeds stay in the same cluster. Give wins, losses and ties, an exact two-sided paired sign test and Wilson intervals on individual rates. Sparse or zero discordance also needs a conservative bound on harm, since the ordinary bootstrap then gives false certainty. Use Bonferroni-adjusted bounds for family claims. Other comparisons are exploratory. Give denominators and exclusions and report unsuccessful experiments.

Keep a decision log, an opposing interpretation and a reproducible command for every material finding. Ask an independent reviewer to re-run checks without private data. Record missing review explicitly. The work stays local and new orchestration behavior stays disabled pending permission. No account tests, default changes, uploads of media or publication are part of these experiments.
