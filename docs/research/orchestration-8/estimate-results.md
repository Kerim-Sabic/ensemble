# Planning a full review before Send

20 December 2026. [Design and decision threshold](estimate-design.md). Run `pnpm proof:estimate --dev` for the eight equal-size pairs, then `pnpm proof:estimate` for the reserved generator. The first and second clips in each pair had the same byte count. Only the second needed another reply under every tested scenario.

For each of 512 new synthetic batches, a separate loop consumed pictures and sound until exhaustion. Compare its total and its cap decision with the planner. The previous comparator is deliberately generous. Count *any* existing oversize or large-batch warning as a prediction that another reply would be required. This is a test of workload information. File size warnings remain useful for other purposes.

| Pictures per page | Sound delivery | Batches exceeding limits | Missed by size and count | Size and count warnings below limits | Planner disagreements |
| ---: | --- | ---: | ---: | ---: | ---: |
| 12 | together | 370 | 121 | 9 | 0 |
| 12 | separate | 370 | 121 | 9 | 0 |
| 6 | either | 413 | 158 | 3 | 0 |
| 24 | together | 260 | 50 | 48 | 0 |
| 24 | separate | 261 | 50 | 47 | 0 |

In the primary 12-picture illustration the estimate detected 121 additional cases out of 370, up 32.7 percentage points (95% Wilson interval for the missed share 28.1–37.6%). This exceeds the specified ten-point threshold. **Keep it optional.** The same 512 inputs recur across all six comparisons. The 3,072 comparisons share the same assumptions and are dependent. None hit equality. The demo checks exercise equality at both caps separately. The generated case mix cannot establish how often this happens to users.

Run `node scripts/visual/review-estimate8.mjs` on Windows with FFmpeg and ffprobe for the desktop checks. The seven interactions cover an actual short synthetic MP4 with sound, a longer silent MP4, an invalid header, an offline draft, page sizes, timing details, preserving selections, close and reopen. The local checks also force cancellation, timeout, missing tooling and invalid inputs.

A page represents one response from the connector. The length of a real page is variable. Frames and sound may arrive separately. These comparisons do not measure a real provider, prove playback, price an upload or predict elapsed time.
