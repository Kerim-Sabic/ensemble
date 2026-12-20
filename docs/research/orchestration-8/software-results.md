# What would perfect selection buy on actual bug fixes?

20 December 2026. [Selection plan](software-design.md), [cost extension](software-cost.md), [frozen routes and order](../../../scripts/replay/lab8/sw-order.json) (17af0d17). Use only the per-instance flags and costs in the [public SWE-bench Verified results of 17 February 2026](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified). This is a reanalysis of 5,500 recorded outcomes in eleven mini-v2.0.0 entries. No models, patches or test environments were run again. A resolution is the submitted harness result.

## One worker per issue

105 cases for discovery, 395 held out, grouped by project. Select a worker **before** seeing the attempt, based on development scores, prices and the project alone. Results include all failures. The fixed router resolved 294 of 395. The discovery leader (Opus 4.6) resolved 292. The hindsight leader (Opus 4.5 high) resolved 299. Both controls matter.

| Compared with | Wins / losses / ties | Difference in percentage points, paired 95% interval | Two-sided exact sign p | Relative reported cost, paired 95% interval |
|---|---:|---:|---:|---:|
| Discovery leader | 22 / 20 / 353 | +0.51 [−2.78, +3.54] | 0.878 | 0.517 [0.468, 0.568] |
| Hindsight leader | 15 / 20 / 360 | −1.27 [−4.05, +1.52] | 0.500 | 0.385 [0.343, 0.430] |

Cost fell in this archive. Equivalent accuracy was **not established**. No superiority, non-inferiority or per-project safety claim passed the [criteria](protocol.md). The hindsight comparison is selected on test and therefore descriptive. Several projects have tiny counts. Intervals use 10,000 resamples within project. They exclude uncertainty across possible future models, projects and grading harnesses.

## A ceiling on returns from extra attempts

Assume a selector can see the hidden score of every patch and always keep any passing one. Fixed orders use only discovery outcomes. The novelty order maximizes added coverage on that split. The rank order sorts standalone success. Random is the exact expected count for a uniformly random subset. The individual and unique columns refer to the member added in novelty order. Unique means no other entry in the eleven solved the issue. The interval in the last column covers improvement in percentage points over the first member. It is descriptive at each width.

| Width | Added, in novelty order | Individual | Added passes | Unique | Novelty union | Rank union | Random mean | Novelty lift 95% |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | claude-4-6-opus | 292 | 292 | 2 | 292 | 292 | 278.7 | 0 |
| 2 | claude-4-5-opus-high | 299 | 25 | 1 | 317 | 317 | 307.3 | 4.1–8.9 |
| 3 | gemini-3-flash-high | 296 | 11 | 2 | 328 | 328 | 318.6 | 6.3–11.9 |
| 4 | glm-5-high | 286 | 5 | 2 | 333 | 334 | 325.7 | 7.6–13.4 |
| 5 | claude-4-5-haiku-high | 261 | 0 | 0 | 333 | 338 | 330.9 | 7.6–13.4 |
| 6 | claude-4-5-sonnet-high | 281 | 2 | 1 | 335 | 340 | 334.8 | 7.8–13.9 |
| 7 | deepseek-3-2-high | 273 | 3 | 2 | 338 | 342 | 338.0 | 8.6–14.9 |
| 8 | gpt-5-2-high | 286 | 2 | 2 | 340 | 344 | 340.5 | 9.1–15.4 |
| 9 | gpt-5-mini | 220 | 1 | 1 | 341 | 345 | 342.7 | 9.4–15.7 |
| 10 | kimi-k2-5-high | 276 | 2 | 1 | 343 | 345 | 344.5 | 9.9–16.2 |
| 11 | minimax-2-5-high | 296 | 3 | 3 | 346 | 346 | 346.0 | 10.6–17.0 |

The preselected novelty heuristic never beat plain ranking on this test. Twenty-five of the 54 possible additional issues were already recoverable by the second attempt. The last eight added 18. Forty-nine issues remained unresolved by all eleven. Individual model rankings cannot predict which member will uniquely solve an unseen issue.

Average over distinct pairs and held-out instances. Both failed **22.20%** of the time. The arithmetic using independent failure probabilities predicts **8.64%**. Observed joint failure exceeded this baseline in 10 of the 11 represented projects. Shared problem difficulty alone can create this dependence. The result cannot isolate training overlap or errors passed between workers. A plan that multiplies independent success probabilities would be dangerously optimistic here.

The discovery leader's recorded cost was 227.06 units. Both of the first two cost 531.98 together. Even a perfect signal allowing the second attempt only after the first failed would cost 338.90. Two missing or nonpositive prices for the third entry prevent interpreting total cost for width three onward. The one-worker router cost 117.31. These are historical price fields, unrelated to a user's current allowance or billing.

## Reproduce

Set `ENS_LAB` to a scratch directory outside the repository. Use the versions in `scripts/replay/lab8/requirements.txt` and Node 22. The Python report checks the original hashes and the frozen policy. A second implementation in stock Node recomputes the partitions, order, joint failures, winners and observed price ratios from the public files.

```sh
python scripts/replay/lab8/software.py report
node scripts/replay/lab8/crosscheck-software.mjs
```

This reduces the risk of a calculation error in one implementation. Both were run by the same investigator. Another person should repeat the audit before promoting the policy. There is no evidence here for turning parallel speculative patch generation on by default.
