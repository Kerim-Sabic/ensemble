# What the learning map can show

Tested on Windows on 20 December 2026. The [design](cortex-design.md) covers saved methods, named sources and links that can be inspected. A method may omit a source, misread a paper or change without improving results. The graph makes none of those decisions. A person can open it from a saved proposal in chat, step through the connections, compare saved versions, and preview a linked copy before creating a Markdown note. It works without a vault. The existing folder stays in place.

## Tests that changed the implementation

* The first eight examples covered citations, saved versions, graph edges, collisions, export text and large selections. All passed on the first implementation. A fresh [44-case set](../../../src/cortex/test/study-links.test.ts) at `2b9ac04b` found **13 failures**. Hidden text, example code, wiki syntax and reference labels connected unrelated items. Emphasis and final punctuation hid or changed meaningful addresses. A saved copy could disappear behind the first 500 matches.
* Reading Markdown with the editor's parser resolved 12 of those. Stable pages with explicit copies first fixed the last case. A new test changed the library during an outstanding request. That request returned no stale data. A preview has the same contents on each page. Selection follows a note by path when other notes change.
* The second [challenge](../../../src/cortex/test/study-confirm.test.ts) at `8efd77af` crossed eight distractions and six link forms. In the first run, **42 of 48** had exactly the expected address and first line. All six failures shared one cause. A heading inside a multi-line HTML comment could terminate the parser's paragraph, and an example URL became a link. The separate check of changed source counts passed. After fixing comment masking, all 102 study tests passed. These are regression tests now. The combinations share syntax and are not independent draws from real libraries.
* The full Cortex run passed 514 tests. In the demo app, a scripted study reached the real learning and note APIs. We checked a second study, version switching, selection of a source, the last of 520 related notes, export, backlinks, graph edges, a change of folder, and the no-folder case. A first keyboard run failed. Reproduction on a plain HTML button showed the scripted Enter generated keydown and keyup without the return character. The demo driver now sends the character too. The final run passed all 13 assertions including Enter and Space, at 700 through 1480 pixels, in light and dark themes. This exercises the interaction, not the truth of a learned method.

## Time and responsiveness

The scale fixture builds 5,000 synthetic notes and 200 methods from scratch. It checks the exact set of matching notes for 31 methods and 744 selections on the canvas. The first text scanner needed 58.57 ms for the first study but missed the cases above. The complete Markdown scan could occupy the main thread for over a third of a second. The current version yields between batches of notes and shares the preparation between simultaneous requests.

A final pair of runs at `ddb15bf8`, with other local work in progress, measured the following. The cold index is the existing directory scan before the study request. A slice covers elapsed time between opportunities for the event loop to serve other work, including scheduling delays.

| Measure | Yield between batches | Synchronous control |
|---|---:|---:|
| Cold folder index | 583.56 ms | 600.28 ms |
| First study including source scan | 343.98 ms | 374.48 ms |
| Slices | 51 | 1 |
| Longest slice | 30.86 ms | 374.48 ms |
| Median of 30 further lookups | 10.87 ms | 10.67 ms |
| 95th percentile of further lookups | 13.20 ms | 12.94 ms |

These are observations on one machine. A prior pair measured maxima of 35.07 and 376.51 ms and slightly worse total time when yielding. There is no claim of a total speedup. Initial folder indexing, an exceptionally large single note and the final lookup can still take longer than a frame. No private library or real model was used. Equivalent support for every Obsidian extension, every Markdown dialect and reliable learning from unverified writing remain unproved.

## Reproduce

Run from the repository root with the pinned dependencies. The last command uses the Windows demo profile.

```sh
pnpm typecheck
pnpm cortex:test
pnpm exec rolldown scripts/replay/study-scale.ts --platform node --format esm --file out/test/study-scale.mjs
node out/test/study-scale.mjs
node out/test/study-scale.mjs --sync
node scripts/visual/studies8.mjs
```
