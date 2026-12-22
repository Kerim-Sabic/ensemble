# What local history could tell us

20 December 2026. [Reader fixed before discovery](history-design.md). Only aggregates are reported. The program replays the current check-verdict logic over retained evidence. It never runs historical commands or sends data anywhere. These are counts of local records. No private transcript, file list, task identifier, model trace or brief is part of the repository.

| Measure | Discovery | Confirmation |
|---|---:|---:|
| Chats | 33 | 24 |
| Assigned tasks | 1,903 | 803 |
| Marked done | 1,636 | 702 |
| Timed assignment intervals | 1,802 | 768 |
| Overlap with a different owner | 1,551 | 634 |
| Assignments with a complete recorded price estimate | 511 | 227 |
| Assignments with a recognized check in their own time span | 255 | 169 |
| Completed, nonempty brief, passing run eligible by command shape | 132 | 103 |
| Previously recorded passing check rows | 1,822 | 2,026 |
| Of these, reclassified as failed by the current reader | 93 | 321 |
| Of these, no longer clearly passing for other reasons | 1,075 | 1,114 |
| Started turns, including direct conversations | 2,533 | 1,705 |
| Started turns for tasks | 860 | 629 |
| Started turns on the signed-in Gemini provider | <10 | 17 |
| Task turns on that provider | <10 | <10 |

**Decision.** Do not use completed assignments or a saved green check as automatic success labels. Over 90% of the command-eligible assignments lost positive proof on each split. In aggregate 222 of 235 no longer carried a current unambiguous pass under the stricter evidence reader. That includes missing evidence and obsolete checks after edits. It does not establish that 222 tasks failed. The narrower set remaining would still need an independent verification and a pre-change baseline. No claims of a causal improvement, or of saving money, are supported by this history.

Across both splits 2,185 of 2,570 timed assignments overlapped another owner in their chat. A second implementation independently counted the same overlap using a pairwise scan. Fewer than ten assignments per split had the same captured edit path as an overlapping assignment. Fewer than ten per split repeated a captured check exactly across owners. Many traces are missing and equivalent work may use different paths or commands. This cannot certify near-zero waste. A complete recorded price was available for only 738 of 2,706 assignments. The app cannot reconstruct a provider's available allowance from a historic usage record.

The confirmation half showed 17 Gemini starts among 1,705 recorded turns. This rules out literal nonuse in the retained sample. Whether an account was ready or eligible on each decision is unknown. [The controlled demo](gemini-results.md) reproduces one mechanism that can bypass Gemini.

## Reproduce on this computer or your own data

Run only in a local checkout. Put the bundled reader outside the repository. These examples require Node 22 and a profile you control. Change the profile base for other installations. The commands only print counts. Node is denied filesystem writes, child processes and worker threads. The second reader (Python) checks assignment, price-independent, turn, run and timing denominators independently. Neither reader can reconstruct an older snapshot after files roll off. Each implements the same UTC cutoff.

```powershell
$env:ENS_AUDIT_ROOT = Join-Path $env:APPDATA 'Ensemble/data'
$f = Join-Path $env:TEMP 'local-audit.mjs'
pnpm exec rolldown scripts/replay/local-audit.ts --platform node --format esm --file "$f"
node --permission --allow-fs-read="$f" "$f" test
node --permission --allow-fs-read="$f" --allow-fs-read="$env:ENS_AUDIT_ROOT" "$f" discovery
node --permission --allow-fs-read="$f" --allow-fs-read="$env:ENS_AUDIT_ROOT" "$f" confirmation
python -I -B scripts/replay/lab8/census.py
```

The synthetic test covers overlapping tasks, a contradictory success marker, a later edit, the cutoff and suppression. The Python count reproduced the assignment, completion, timing, check and provider totals independently. It does not implement the app's shell parser. The privacy restriction prevents external replication of the original private sample. Public benchmark evidence and repository regression tests are reported separately.