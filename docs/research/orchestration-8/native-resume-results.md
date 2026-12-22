# What a resumed review can safely skip

20 December 2026. [Protocol](native-resume-design.md) at 59bf697e. Candidate at 100d23f4. Reproduce locally with `pnpm proof:media --confirm --timing` in a checkout with both commits. For the smaller deterministic comparison omit `--timing`. The checked code is the native timeline adapter, receipt parser and scheduler in this repository. All observations here use generated timestamps and stand-in media blocks. No uploaded footage, accounts or services.

## Missing sections

The primary test failed if the proposed windows left **any** omitted timestamp or sample outside the request. The 90 confirmation schedules crossed 5 rates (24, 25, 30, 60 and 30000/1001 fps), 3 durations (60, 180 and 600 seconds), 1–3 gaps and 2 held-back offsets. Sound holes were at different positions from the picture holes. The first hole was one picture or 89 samples, with each subsequent one five units longer. The oracle used integer indices. All returned labels went through the app and JSON round trip before choosing a restart.

| Requests across 90 interrupted reviews | First missing point through end | Independent missing sections |
|---|---:|---:|
| Schedules skipping any omission | 0 | 0 |
| Pictures requested | 627,691 | 7,432 |
| Already returned pictures requested again | 626,911 | 6,652 |
| Samples requested at 44,100 Hz | 728,752,500 | 8,731,800 |
| Already returned samples requested again | 728,735,880 | 8,715,180 |
| Picture pages assuming 6 / 12 / 24 per page | 104,641 / 52,339 / 26,194 | 1,300 / 699 / 402 |
| Sound pages assuming 30 seconds each | 600 | 180 |

Both included all 780 missing pictures and 16,620 missing samples. The high overlap relative to those tiny omissions is deliberate. Joins keep half a second and round outwards. Restart guidance covers a bounded set of sections, with a conservative tail when fragmented. Removing the picture requests on purpose failed all 90 cases. The largest single serialized test receipt was 450 bytes. Zero failures on this grid cannot estimate a failure rate on other files.

These differences concern the **requests we suggest** on an explicit resume after a gap with useful work beyond it. The agent can diverge. A new pass, a purely consecutive review, no labelled pictures, a long stall or an unconfirmed result can get no savings. Counts of blocks and requested time ranges alone never establish a complete review.

## Long consecutive run

Twelve paired local adapter timings per representation, alternating order, 324,000 synthetic picture labels at 30 fps. Each schedule required 27,017 pages, 14 simulated approvals and 195 repeated pictures at joins. The 16-clip receipt serialized to 6,187 bytes. The reported time excludes playback, inference, provider and user delays.

| Cursor representation | Previous median ms | Revised median ms | Median paired saving ms | Observed paired range ms |
|---|---:|---:|---:|---:|
| Structured | 842.29 | 782.16 | 55.86 | 21.83 to 130.29 |
| Embedded in text | 5,050.34 | 694.28 | 4,354.88 | 3,953.65 to 5,237.98 |

An earlier development pair regressed from 782 to 839 ms on structured cursors. Do not extrapolate a stable percentage improvement to another computer. The number of pages is the more important constraint. Requiring every picture on a long source is still expensive. A short native sample and audio are insufficient evidence for every frame or continuous synchronized playback.

## Limits that matter in use

- The user selects files for each send. Resume restores choices for inspection without granting consent. A new full review remains possible. An attachment stamp helps catch replacements and duplicates. A short content sample is not whole-file identity.
- For audio, check the last playable packet rather than adding an untrimmed header duration to the first displayed timestamp. For example, skipping 5,058 samples at 44,100 Hz accounts for about 114.69 ms. This does not explain every apparent discrepancy. If the end is uncertain, leave it unknown.
- `node scripts/visual/stress189.mjs` exercises 16 synthetic sources, reordering, same names, older records, drafts and fresh selection in the isolated app. `pnpm av:loopback` exercises the local transport. Neither establishes that a remote model understood a clip.
- The [OpenAI help article](https://help.openai.com/en/articles/20001708-analyze-uploaded-videos-with-video-understanding) checked 20 December 2026 describes analysis of uploads. Product support for analysis does not promise frame-for-frame real-time replay in the installed connector. Separate labels and intervals for picture and sound are intentional.
