# Recovery evidence and its boundary

20 December 2026. [Initial cases](recovery-design.md), [confirmation protocol](recovery-confirmation.md), [five failures and new cases](recovery-failures.md). Reproduce with `pnpm proof:recovery --include-control --timing`. No real profiles, provider accounts or external actions. The parent process terminates its own demo Hub at controlled observations and checks the files on subsequent starts. Some tests additionally obstruct a write or simulate a receiver that has acted.

| Phase | Passed | Failed | Interpretation |
|---|---:|---:|---|
| Original queue, initial adversarial cuts | 1 | 16 | Only the flushed control passed. Worst-case interruptions, not a production incidence estimate. |
| Protected snapshot, same cuts | 17 | 0 | Regression checks |
| First confirmation on protected handoffs | 9 | 5 | Rejected |
| Corrected implementation, repeated first confirmation | 14 | 0 | Regression checks |
| Seven further cases after fixes | 7 | 0 | Only these were new at this stage |

The combined 38 checks passed at adca12cc with the runner in the commit containing this report. They also detected a deliberately skipped save at visible acknowledgement. The runner expects that particular failed assertion and rejects unrelated errors. This measures process recovery on one filesystem. It cannot establish behavior under sudden power loss, a controller that lies about persistence, a rollback of the whole profile or a provider call with an unknown outcome.

Protected handoffs are opt-in. An interrupted worker can have changed something before its result was recorded. The app holds the work for inspection instead of dispatching it again on startup. The same operation key can identify a lost acknowledgement. Reusing a key for another request is refused. Unkeyed retries carry no promise about the person's intent. Stop persists the batch before the first cancellation is shown. An undelivered report has a stable id so the next start can put it back without waking a model.

## The price of a complete synchronous snapshot

36 changes at each size, in a Hub with synthetic 2 KiB task records, alternating method order. A timer groups ordinary writes. A protected change waits for its save. The 95th percentile is the 35th sorted observation. Each row is an observed pair of runs, on the same machine but under different loads.

| Rows | First p95 ms | Concurrent run p95 ms |
|---:|---:|---:|
| 1 | 4.610 | 16.882 |
| 64 | 5.042 | 17.638 |
| 256 | 8.857 | 22.694 |
| 1,024 | 14.028 | 34.708 |

At 1,024 rows the first set of 36 transitions took 422.36 ms synchronously versus 13.88 ms grouped, including the final flush. Under concurrent tests these figures were 855.36 and 34.78 ms. The median ratio of large to small protected saves stayed below four. The predeclared 16.67 ms p95 budget failed on the second run. This measures main-process blocking time. It does not measure dropped UI frames.

## Next test, recorded before trying compact storage

Keep the original full snapshot as the control. Try one bounded per-chat record of just changed tasks, with stable batch identity and explicit recovery on a complete checkpoint. Keep ordinary chats and the existing snapshot format readable. Count the initial save and final flush, measure changes in at least two orders, include repeated changes to a single row and a mixture of rows, and report cold/warm times separately. Require intact accepted records after any process cut, whole cancellation batches, no duplicate report, no stale record after a new checkpoint, no write after deletion, no false acknowledgement on a failed write and no execution after a corrupt record. Check interrupted writes at every byte of a compact synthetic record. A corrupt middle record or a mismatched generation must not silently authorize a retry. Preserve the original timing target. Even if an experiment passes locally this feature stays off by default.
