# Intelligence Lab: compare saved parity runs

One report over results that `pnpm replay:parity --use-allowance` already saved
(see `../PARITY.md`). It reads files only: no model is called and nothing is spent.

    npx rolldown scripts/replay/lab57/cli.ts --external electron --platform node --format esm --no-codeSplitting --file out/lab57.mjs
    node out/lab57.mjs run1.jsonl run2.jsonl run3.jsonl
    node out/lab57.mjs run1.jsonl run2.jsonl --tasks studio,depot,seats --json lab.json

Give each repeat as its own file. The CLI rejects unreadable or identical inputs and requires a new file for `--json`. Without `--tasks` the original five tasks are read,
so reports stay comparable with `--report`.

## What counts

- **A pair** is one task on one model in one run: exactly one Native and one Auto
  answer at the same reasoning effort, scored by `parity.ts` when it ran. Only
  complete pairs are counted.
- **Wins** are pairs where only that arm passed. Ties are pairs where both passed
  or both missed. A missing, duplicate or mismatched pair is listed under
  "Missing or left out" and never counted as anything.
- **Time and tokens** are medians of Auto minus Native over the scored pairs. Input
  counts include cached tokens, so compare them within one model only. Times
  include client start-up and network.
- **Uncertainty:** each arm's pass rate has a Wilson 95% interval. A lead is called
  only when a two-sided sign test over the pairs where one arm alone passed gives
  p < 0.05. Otherwise the report says "too few pairs to call it".

## What is never printed

File paths (runs are "run 1", "run 2"), answers, and any field beyond the task id,
model, provider, arm, effort, time, token counts and the pass mark.

## Limits

Small invented tasks, one turn each, no tools or teams. A file with other content is
skipped and named. A run with one provider only is flagged. Pairs at different
efforts in different runs are pooled in the per-model row; its column says how many
ran at high effort.
