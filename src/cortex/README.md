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
| `rerank.ts` | the cross-encoder that reorders the best ten results |
| `context.ts` | `context()`: the passages that answer a question, packed into a token budget |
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

## Reranking

After the fused first stage, a cross-encoder (`ms-marco-MiniLM-L-6`, Apache-2.0 per its model card on Hugging Face,
read 2026-12-10; 8-bit, about 23 MB, downloaded into the model folder on first use) reads the question with each of
the ten best results' matching passage, and its order is blended with the first stage's by rank fusion (weight 1,
k 20). Chosen on eval.json's train split, 2026-12-10, through the vault_search tool on a copy of a real index:

| | recall@5 held-out (10) | recall@5 all (50) | paraphrased (20) | MRR all | MRR held-out | p95 |
|---|---|---|---|---|---|---|
| first stage (before) | 1.00 | 0.86 | 0.75 | 0.77 | 0.81 | 32 ms |
| with the reranker | 1.00 | 0.91 | 0.90 | 0.85 | 0.93 | 106 ms |

On the second eval (`test/agent-eval.ts`: 40 questions an agent asks mid-task, over the invented library, worded
unlike the titles), with the real model: words only R@5 0.89 / MRR 0.85, words and meaning 0.94 / 0.86, with the
reranker 0.96 / 0.90. So the gain is not one vault's titles.

Tried and not kept: `mxbai-rerank-xsmall` (weaker, 366 ms p95); blend weights 0.5 and 2 (worse on train); the
reranker alone without the blend (R@5 0.88 all); retuning the fusion weights (at best one more train query, noise).
The reranker learned English only: a query that is plainly another language (Bosnian, German letters or words)
keeps the first-stage order. It is on whenever a built-in embedding model is named; `CORTEX_RERANKER=off` turns it
off, and until it is loaded, or when it cannot be (offline), search answers in the first-stage order.

Not settled: the model is Apache-2.0, but MS MARCO, the data it was trained on, has terms of its own (from
memory: non-commercial research). Check before a commercial release.

## Context

`vault.context(question, { budget, folder, limit })` gives an agent the passages that answer a question, not whole
notes: the matching section of each of the best notes and other sections of the very best ones, read by the
reranker with the question, near-duplicates and overlapping lines out, a long section cut to its lines that hold
the question, within the token budget. Each passage is the note's own lines with its path, heading and exact line
numbers. `formatContext()` prints the answer (the MCP `context` tool and Ensemble print the same text). A passage
the reranker scores more than 11 below the best one stays out (`Tuning.contextGap`).

| budget 2000 | a target passage in the answer | first passage from a target | tokens | three best whole notes |
|---|---|---|---|---|
| eval.json, held-out (10) | 1.00 | 0.90 | about 1,640 | about 14,900 |
| eval.json, all (50) | 0.91 | 0.78 | about 1,540 | about 22,000 |
| agent eval (40, small notes) | 0.96 | 0.85 | about 770 | about 480 |

The gap was chosen on both evals: 7 halved the tokens again but lost targets on the real eval (0.86).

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
node out/test/cortex-tune.mjs <eval.json> <vault> --index-dir <dir> --model-dir <dir> [--combos | --rerank <repo> | --context]   # scripts/cortex-tune.ts, train split only
node out/test/cortex-agent-eval.mjs --model-dir <dir>   # scripts/cortex-agent-eval.ts: the 40 agent questions with the real model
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
