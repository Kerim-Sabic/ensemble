# Test of precise restarts

20 December 2026. This is an extension beyond the development case of a fast picture stream running behind its sound. All trial media and labels are invented locally. No connector requests are permitted in this test.

## Hypothesis

Each stream needs its own record of intervals with timestamped media. Retaining the prefix alone discards later work when one earlier page is missing. That can make resuming much slower than starting at a known hole. A correction must never credit a missing label or a request, or promote count totals to proof of playback.

## Comparison before measurements

Compare the existing prefix-only restart against a bounded list of confirmed stretches on the same synthetic records. Exercise the real timeline adapter over 24, 25, 30, 60 and 30000/1001 fps. Construct paired streams for durations 60, 180 and 600 seconds. Omit one, two or three disjoint sections. Include separate streams, different hole sites, a stall before any successful page, unlabelled and shortened output, complete silence, and an absent track. The development example at 30 fps with a 2.4 second interruption does not count. Hold back independent omission locations and a mutation that turns requests into false coverage.

1. The primary outcome is the number of generated cases with any missing picture timestamp or audio sample that the suggested restart would skip. One missed omission blocks this design. Never round a hole away to improve this score.
2. Measure the total number of additional picture frames and audio seconds the restart requests. For both policies allow 0.5 seconds of overlap at each join. Show a sensitivity table for full pages of 6, 12 and 24 frames, and a separate 30-second window cost for audio. These are conditional workload estimates. No claims about provider latency, cost or playback can be made from them.
3. Count frames returned twice separately. An overlap for alignment is deliberate. Keep gaps visible when there is no duration, uncertain timing or a partial tool record. A file without an audio track needs no sound. A short opening must not be treated as full coverage. A stale pagination handle with no holes is distinguishable from an unexplained missing time range.
4. Require isolation across chat, account, stop, file replacement and order, including a replacement with the same length and modification time. No approval survives. Reuse is advisory and restricted to the user's explicit request to resume. A new full review must be possible.
5. Keep fewer than 32 intervals per track. No video, sound, file paths, connector ids or raw model output in checkpoint timing data. Detect overflows and fall back conservatively. Bound wall-clock work on a simulated three-hour source and the serialized size of a 16-clip checkpoint. Report pre/post on the same local system.

Easy consecutive pages, a stalled connection and no named timing labels can have little or no speedup. A faster schedule may still lose context. Alignment and user-requested full inspection take precedence over speed. If the measured gain only exists on interrupted reorders, keep the change specific to that action.

The first three-hour structured-cursor trial gave 782 and 839 ms before and after. This is development data. Expect no scheduling benefit when every page is already delivered exactly once. Time twelve fresh paired processes per adapter format in alternating order after one warmup pair, using the same synthetic three-hour recording and the same instrument for both versions. Examine structured cursors and a cursor encoded in the final text field separately. Report both medians and the range of paired changes. No claim of a general speedup. Require the same returned timestamp frontier, page and overlap counts, at most 16 turns under these assumptions and a 16-clip checkpoint under 64 KiB. The 90 confirmation omissions remain sealed until the implementation commit. The baseline for this adapter comparison is 59bf697e.
