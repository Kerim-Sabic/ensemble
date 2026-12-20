# Restarting a review after an unexpected exit

20 December 2026, Windows, local scripted returns. Methods registered in [the fault test](live-review-design.md) (eb865c7a) and [cost test](live-review-speed.md) before the respective checks. The candidate was frozen at b014c78b. The switch **Keep progress during review** starts off.

## What the fault test measured

Two fresh subprocesses write the same synthetic returns with the switch off and on. A new reader opens each saved chat. A pair of independently placed omissions, one video frame and one audio sample, must remain in the restart plan. The reader converts each proposed interval to integer frame and sample indices and checks the omissions and all remaining material. It also rejects stored permissions, raw blocks, cursors or paths in the checkpoint and a stale busy state after reopening.

| Actual session, scripted transport | Save off | Save on |
| --- | ---: | ---: |
| Development exit before first save, receipts | 0 | 0 |
| Development exit after a save, receipts | 0 | 1 |
| Development exit following the ordinary 10 s timer, repeat frames | 199 | 38 |
| Same timer, repeat audio seconds | 10.00 | 1.60 |
| Explicit Stop and normal completion, receipts per run | 1 | 1 |
| 18 paired confirmation cuts, repeat frames | 29,394 | 1,082 |
| Same cuts, repeat audio seconds | 774.00 | 28.80 |
| One 16-source exit, repeat frames | 2,672 | 592 |
| Same 16 sources, repeat audio seconds | 80.00 | 25.60 |

All 18 predetermined pairs had lower repetition on both streams, and all omissions remained in the plan. The 16-source trial was separate. Some repeat work is deliberate to join sound and picture. Figures for the 18 cuts are exact sums over a constructed grid, rounded to two decimals for seconds. They do not estimate expected time savings in real accounts. The grid uses an acknowledged save followed by abrupt process exit. The timer pair uses neither a forced write nor a completion callback. The development run without checkpoint support failed the receipt count check.

## Cost and attempted falsification

The first implementation repeatedly sorted every prior label, taking 217.17 ms median additional CPU wall time for 200 saves. Compacting the four span lists separately just before projecting the checkpoint reduced that to 2.69 ms on this workload (9 alternating pairs, 2,000 pages, 24,000 frame labels). Median total times were 29.74 ms for final-only and 32.31 ms with intermediate saves. Slowest individual projection was 1.91 ms. This microbenchmark excludes disk and provider calls. It is sensitive to other programs and CPU scheduling. Highly fragmented or reversed streams can still take longer.

Across 240 synthetic sequences, the compact version reproduced all 4,037 original intermediate snapshots and all 240 final receipts exactly. Increasing the join threshold to 100 microseconds in a disposable copy caused the check to fail on a missing sample. The renderer test passed six steps, including changing the setting and stopping a real demo reply with scripted labels. Both themes were inspected.

## Rerun

```sh
pnpm proof:checkpoints
pnpm proof:checkpoints --timer
pnpm proof:checkpoints --compare
pnpm proof:checkpoints --timing
pnpm proof:checkpoints --confirm
node scripts/visual/live-review8.mjs
```

The local test uses a real AgentSession, Saver and CodexRuntime with synthetic metadata and a replacement transport. The UI does not grant access to a clip. A receipt records labelled delivery, with gaps and uncertainty, and says nothing about actual perception. An exit before the next completed save can still lose the newest work. No test here measures provider latency, money spent, or uninterrupted playback. Reapproval stays necessary even with a valid checkpoint.
