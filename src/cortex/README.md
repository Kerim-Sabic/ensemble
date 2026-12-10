# Cortex

Ensemble's knowledge engine: an index of a folder of Markdown notes (an Obsidian vault, later a Cortex
library), search by words and by meaning, links resolved the way Obsidian resolves them, writes under a
lock, and an index of the chat transcripts. Plain Markdown stays the source of truth; every index here
can be deleted and rebuilt.

## Where it lives, and why here

`src/cortex/` is a library inside the app's source tree, not a workspace package (decided 2026-12-07,
when it moved in from a standalone package):

- One build. electron-vite bundles the main process and the worker from `src/`, rolldown bundles the
  CLI, the MCP server and the scripts the same way `scripts/engine-test.ts` is bundled, and one
  `tsconfig.node.json` checks it all. A package would need its own build or project references, and a
  pnpm workspace changes how electron-builder collects `node_modules`.
- A clean boundary all the same. Nothing in `src/cortex` imports from `src/main`, `src/shared` or
  Electron: only `node:` modules and `@huggingface/transformers`. It can still become a package later
  without changing a line of its code.
- What follows fits beside it: the Obsidian importer (a standalone package at first) goes to
  `src/cortex/import/` (Node side, same boundary); the graph view (also built standalone, React and
  WebGL) goes to `src/renderer/src/components/cortex/graph/` and reads its data through the engine API
  (`vault.graph()`, backlinks, outlinks), never the SQLite file.

## Files

| File | What it does |
|---|---|
| `vault.ts` | `openVault()`, the engine's public API: search, read, resolve, backlinks, outlinks, graph, write |
| `indexer.ts`, `parse.ts`, `links.ts` | reading notes into heading chunks, properties and links |
| `store.ts`, `sqlite.ts` | the schema, on `node:sqlite` (no native module to rebuild per Electron version) |
| `search.ts`, `vectors.ts`, `embed.ts` | BM25 over FTS5, dense vectors, the fused ranking, the local embedding model |
| `chats.ts` | the FTS5 index of chat transcripts |
| `worker.ts`, `service.ts` | the worker thread for the slow work, and the app-thread side that talks to it |
| `cli.ts`, `mcp.ts`, `eval.ts` | `pnpm cortex …` (index, search, eval, mcp) |
| `organize.ts` | Rewire: every note placed in a lobe, topics, better connections, the wiring search uses, links written and taken back |

Ensemble uses it through `src/main/vault.ts` (the vault tools) and `src/main/recall.ts` (chat search).

## The model

`multilingual-e5-small` at full precision: 470 MB downloaded once into `<data>/cortex/models`. The 8-bit build
of the same model (`multilingual-e5-small-q8`, 118 MB) is used instead when the data drive has under 3 GB
free (`modelFor` in `src/main/vault.ts`). On eval.json (50 queries, a real vault of about 1.5k notes),
through the vault_search tool, 2026-12-07:

| | recall@5 held-out (10) | recall@5 all (50) | paraphrased (20) | MRR all |
|---|---|---|---|---|
| full precision | 1.00 | 0.87 | 0.80 | 0.76 |
| 8-bit | 1.00 | 0.82 | 0.70 | 0.74 |
| words only (BM25) | 0.70 | — | — | — |

The 8-bit model holds the held-out gate; on all 50 it loses two paraphrased queries, which is why full
precision is the default (decided 2026-12-07). The fusion weights were tuned on the full-precision vectors.

## Commands

```
pnpm cortex index <vault> --embed          # bring an index up to date, with vectors
pnpm cortex search "<query>" --vault <dir>
pnpm cortex eval <eval.json> --vault <dir> --index-dir <dir> --split heldout
pnpm cortex:eval <eval.json> <vault> --index-dir <dir> --model-dir <dir>   # the same, through vault_search
pnpm cortex:chat-bench [dataDir] [indexDir]   # chat search on a real data folder, read-only
pnpm cortex:rewire-bench <library> --index-dir <dir> [--model-dir <dir>] [--eval <eval.json>]   # one Rewire, read-only, with timings
pnpm cortex:rewire-bench --fixture --model-dir <dir>   # the invented test library with the real model: precision by lobe
pnpm cortex:test                            # the engine's own tests (vitest)
```

## Rewire

`organize.ts` goes through every note and never edits one (only `acceptLinks` and `undoLinks` write, after a yes).
The window reaches it through `src/main/cortex/resort-ipc.ts`; it runs in a worker thread of its own.

- **Lobes.** Ten general ones the brain view already draws (plans, knowledge, data, writing, journals, people,
  design, how-tos, admin, everything else). A note's own `brain_region` always wins, under the name the note
  gave it. Otherwise each note is scored per lobe from: how close its vector is to what notes of that lobe
  sound like (the lobe's phrases, embedded once with the same model, after taking out what the note's closest
  notes share, which is its subject and not its kind); words of the lobe in the note; its folder name, `type`,
  tags and title; then what the notes it links to, its closest notes and its folder mates lean towards. Every
  note also leans a little towards "everything else", so a note with no clear kind stays there. Confidence is
  the share of the score the winning lobe holds.
- **Topics.** Communities (Louvain, always the same answer for the same notes) of the graph of each note's
  eight closest notes plus its written links. Named from the words the topic's titles and tags carry and other
  topics do not. A topic that keeps most of its notes keeps its id and colour; colours have the same hex in
  light and dark (more than 3:1 against both) and topics tied to each other get hues far apart.
- **Connections.** For each note its closest notes it does not link to, scored by closeness (with the library's
  shared direction taken out of the vectors first, and set against the closest pairs the library has), a little
  more when each is among the other's closest, when they share a topic or link to the same notes. Twins are
  pairs with the same words (four fifths or more); missing notes are link targets that resolve to nothing.
- **Search.** The kept wiring (`wiring.json` beside the index) lets a best match lift the notes it is strongly
  wired to, among the notes the query already found, never past itself (`Tuning.wire`, `spread` in `vault.ts`).

Measured 2026-12-10, CPU only:

| | |
|---|---|
| lobes, invented library of 136 notes labelled by hand (`test/rewire-fixture.ts`), real model | 105 of 123 right (0.85); 60 of 60 where the folder or type says it; 45 of 63 where only the words do |
| the same by words only (no vectors) | 96 of 123 (0.78); 60 of 60; 36 of 63 |
| a real library, 1,509 notes, vectors ready | 5.6 s in all: 1.1 s reading notes, 2.1 s reading vectors, 2.4 s organising |
| search recall@5, held-out (10), before → after the wiring | 1.00 → 1.00 (MRR@10 0.800 → 0.808) |
| search recall@5, all 50, before → after | 0.85 → 0.86 (MRR@10 0.759 → 0.772); recall@1 unchanged at 0.62 |

The boost is gentle on purpose: at four times the weight recall@5 on the train split fell from 0.81 to 0.75,
and without the "never past the match that lifted it" rule recall@1 fell from 0.63 to 0.35.
