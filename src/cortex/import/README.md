# Cortex import (src/cortex/import)

Copies an Obsidian vault into a Cortex library, losslessly, and proves it. The original vault is never written to.

Run: `pnpm cortex:import <command>`. The app calls it through `src/main/cortex-import.ts`.

```
cortex-import detect                      # Obsidian's vault list (+ a scan for .obsidian folders)
cortex-import preview <vault>             # counts, Dataview/Templater use, plugins, unresolved links, bad names, time
cortex-import run <vault> [<library>]     # copy + verify (default library: ~/Cortex/<vault name>)  [--update]
cortex-import verify <vault> <library>    # SHA-1 of both sides, file by file, plus link-resolution parity
```

API: `detectObsidianVaults()`, `previewImport(src)`, `runImport(src, dest, { onProgress, signal, mode })`, `verifyImport(src, dest)`.

## What a library looks like

Plain Markdown at the same relative paths, byte for byte (nothing is rewritten, so `[[links]]`, `![[embeds]]`,
callouts, properties, `.canvas` and `.base` files keep working). Skipped: `.obsidian/` (its JSON and CSS go to
`.cortex/obsidian-settings/`), `.trash/`, `.git/`, OS junk (`.DS_Store`, `Thumbs.db`, ...), symlinks and junctions
(reported). Hidden folders such as `.claude/` are copied.

`.cortex/` holds `manifest.jsonl` (path, size, SHA-1), `import.json` (parsed Obsidian settings), `import-report.json`
and `.txt`, `obsidian-settings/`, `import-state.json`, and while running `import-journal.jsonl`.

## Guarantees and how they are kept

- Source is read only; refuses a library inside the vault or the vault inside the library (junctions resolved).
- A file gets its final name only after all bytes are written (`*.cortex-part`, then rename).
- Every finished file is journalled; a crash or cancel resumes from the journal (`run` again).
- After copying, every file is read back and compared with the SHA-1 taken while reading the source.
- Link resolution (the engine's `Resolver`) is computed on the source and on the library; the digests must match.
- `--update` copies only changed files, never deletes, and keeps a Cortex-side edit when both sides changed
  (the Obsidian version goes to `.cortex/import-conflicts/`).
- Names the destination cannot hold (Windows reserved names, illegal characters, trailing dots, case or Unicode
  clashes) get a safe name and are listed in the report; paths over 260 characters work through `\\?\`.

Exit codes: 0 ok, 1 finished with problems, 2 refused or bad usage.

## Tests

`pnpm cortex:test` (vitest, with the engine's tests). Fixture vaults are built on disk by `test/fixtures.ts`. Set `CORTEX_BIG_MB=1024` for a 1 GB file.
