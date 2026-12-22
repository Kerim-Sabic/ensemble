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

## Compact record results

The tested implementation keeps the original snapshot and an atomically replaced file of absolute changed rows during a burst. One epoch and random snapshot id fence older records. The existing delayed writer checkpoints it into the ordinary format on its timer or at close. A complete snapshot is also required on the first edit, when an ordinary update is pending, or beyond 48 rows or 512 KiB in the replacement. An older client which ignores this file can miss recent changes after an abnormal termination. Recover with this version first. An unreadable replacement blocks handoffs and recovery until inspected. Losing the whole directory, externally removing an auxiliary file or restoring an old backup is outside the test.

- All 38 hub cases still passed including the two real write refusals. The deliberately missing save still failed. The storage reader saw the previous transaction for each of 608 prefixes of an unswapped test record and rejected every one of 607 truncated replacements marked as committed. It rejected a different chat and a different base with an equal epoch. Reopening and updating, mixing ordinary changes, exceeding each cap and replacing an old epoch passed.
- A previous green focused test did not cover a new key when protection was off. The first whole-suite run exposed a stale test that sent a key even to the unprotected control. The corrected control checks that a keyed operation cannot silently downgrade, then sends an ordinary assignment. A new removal test also exposed a delayed activity write racing deletion. Waiting for an in-flight append and ignoring late results removed the error. The targeted trace and handoff suite passed 167 checks.
- In the first paired disk trial, all 16 paired bursts of 36 writes improved in total time and met the p95 budget. In the second, with concurrent tests, all 16 again improved in total time but two exceeded 16.67 ms. At 1,024 records the four pairs in that run took 335 / 1,577, 154 / 533, 96 / 523 and 102 / 518 ms including checkpoints, compact first. The slowest observed first write took 88 ms and its final flush took 89 ms. No guarantee of uninterrupted UI rendering.
- In the instrumented Hub, protected p95 values were 7.25, 7.39, 6.99 and 9.98 ms with the compact record in the second run. At 1,024 rows the full burst took 169 ms including a 39 ms final checkpoint, compared with 28 ms when ordinary writes could be grouped without a durability guarantee. These measurements concern a task transition. They exclude adding an account or saving the initial roster.

The faster design remains opt-in. Storage pressure still matters. The evidence supports a smaller synchronous acknowledgement on bursts. It does not justify increasing concurrency, assuming remote operations succeeded, or hiding ambiguous outcomes.
