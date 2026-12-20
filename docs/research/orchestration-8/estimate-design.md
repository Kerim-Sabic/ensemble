# How much work is in a full review?

20 December 2026, before testing the planner.

The composer warns about upload size and large batches. Bytes alone cannot tell a short, high-bitrate take from an hour of low-bitrate footage. The proposed control is an **optional, local** estimate of the scale of a full source-rate review. It never authorizes a file or chooses a reviewer. It should work in an offline draft.

Hypothesis: a person with a small file can see when the existing reply limits would interrupt a full pass. Compare the current size and count warning with explicit limits on the **same** inputs. This measures useful information before Send. It cannot measure service speed or model comprehension.

- Explore on eight generated, single-clip pairs. Give each pair equal file sizes but different numbers of pictures.
- Hold out 512 deterministic task sets seeded with 81063. Vary the number of files, rates, recording lengths, audio availability and bit rates independently. Use an independent page enumerator for truth in this scenario. Test both a shared picture + sound page and separate pages.
- For illustration, assume at most 12 pictures or 30 seconds of sound per page. These sizes are drawn from local replay fixtures. They are not official service limits. Sweep smaller and larger picture batches. Declare an expected interruption if **any** file requires more than its own budget or the total exceeds the reply budget. Edge cases at equality must say when all the room is used up. A provider can still stop earlier. Do not translate page counts into prices, minutes or a promise of full playback.
- Keep the control only if it improves detection of replies that would need to continue by at least ten percentage points under this illustration and has no accounting errors, including at equality. Publish the baseline warning's false positives too. Report Wilson intervals on task proportions where helpful. No tuning on those 512 inputs.
- Test missing tools, bad headers, unsafe paths, interrupted and superseded jobs and unknown frame counts separately. Inspect a real desktop draft with local synthetic files, in both themes, on a small window, and verify the controls preserve draft, account, approval and send count. No customer files, network media, remote model, account access, or new default.
