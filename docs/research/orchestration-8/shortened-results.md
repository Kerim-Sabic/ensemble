# A report can be cut while the model input arrives intact

**Keep paired edges under the new progress switch.** This is an optional full-review feature for a private, attended ChatGPT turn. Repeated or missing cursors can still report fresh, intact time labels. We reproduced an avoidable pause on such a stream and verified the fix in a bundled Windows client. No customer media, real accounts, paid inference, sign-in, production service or network destination beyond loopback was used.

## Why there are two records

We inspected OpenAI's source for the bundled client version on 20 December 2026. The [Codex notification path](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/core/src/mcp_tool_call.rs#L834-L860) shortens the result for the event, then uses the original result to finish the call. [The helper](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/core/src/mcp_tool_call.rs#L1207-L1219) uses a [one MiB limit](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/utils/pty/src/lib.rs#L25). A [similar upstream report](https://github.com/openai/codex/issues/44126) was opened on 9 September 2026. Changing from the command-line SDK to a different presentation of the same event would not recover bytes already removed by this code.

In the [local transport test](../../../scripts/av-loopback.ts), six actual tool responses from an in-memory substitute contained 72 distinct synthetic PNGs and six distinct 400 ms WAVs. A loopback endpoint received exact bytes in order as input images and audio, plus a separate picture from a simulated player. Five of the activity records were shortened. The baseline transport and the deliberately missing-cursor test both passed. The latter retained a final picture label of 2.367 s, with continuous labels only to 0.566666 s, five further labelled stretches, and sound labels to 2.4 s. The receipt remained open. No frames, audio bytes, handles or cursors appeared in the recorded app activity. This checks a local handoff to an endpoint. It cannot tell us how a remote model would interpret the material.

## What failed, and what survived confirmation

* [First design](shortened-design.md), d5f9f9fb. The development fixture supplied distinct advancing labels with repeated outer arguments. The baseline accepted one of seven pages and paused. The enabled candidate accepted seven. For sound at 0–10 and 20–30 seconds the proposed follow-up became 9.5–20.5 seconds. A returned count alone could not extend a label. Stale, unplaced, cut, outside-window, failed and wrong-stream labels still failed the guard. A real cursor loop still stopped. Reversed distinct cursors agreed with forward order. The 238-test integration selection included the actual CodexRuntime on scripted events.
* **Rejected the first candidate** for the registered zero-gain group at 60 fps. See the [second design](shortened-second.md), d7408f25. It also corrects the accounting to count integer source indices in half-open intervals. The first sample is now regression coverage only.
* **New confirmation** at 064bb40c. Eight frame rates, two sound rates and 128 locations per combination per stream produced 4,096 independent test constructions. They share code and are not independent draws from real users. All 18,875 retained picture labels and 19,008 retained sound labels had intact matching pairs in the original byte layout. No plan skipped unknown material and none requested more units. The negative control overclaim was detected. Each group improved. Of 2,048 picture cases, 2,007 requested fewer units and 41 tied. All 2,048 audio cases requested fewer samples. Across the constructed cases, picture requests went from 2,248,814 to 2,238,460 (0.46% fewer) and sound requests from 3,803,033,600 to 1,544,912,000 samples (59.4% fewer, weighted by sample count). These are sums over a fixed grid. No inference about field prevalence is available. The picture improvement mainly concerns avoiding a false pause. A fraction of a frame request window can have no effect on the number of calls.
* Only intact, time-paired blocks inside the requested bounds carry progress. Neither the missing middle nor a raw count can establish coverage. The original half-second overlap stays. Shortened reports stay uncertain. Other sources, unapproved turns and quick reviews receive no extra authority. A provider that really stops returning evidence, repeats a cursor, refuses a file or reaches a limit can still pause. No tests here demonstrate continuous playback.

## Rerun

```sh
pnpm proof:labels
pnpm proof:labels --confirm
pnpm proof:labels --fresh
pnpm av:loopback
pnpm av:loopback --labelled
```

The last two require the bundled Windows x64 Codex binary. Both use an empty local profile. The first three use only stand-in data. The reason to retain the explicit new switch is to leave older review behavior and allowance decisions alone.
