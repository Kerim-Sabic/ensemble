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
pnpm cortex:test                            # the engine's own tests (vitest)
```
