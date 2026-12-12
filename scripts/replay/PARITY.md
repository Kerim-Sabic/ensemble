# Single-turn parity checks

This runner compares two prompts on the same signed-in client. The native arm gets the
user's text. The Auto arm adds Ensemble's instructions for a fresh, self-contained
JSON request with no tools. The score requires exactly the requested JSON type and values.
The release case applies the patch to a copy of an invented configuration.

## Read existing results offline

    pnpm replay:parity --report ../original.jsonl
    pnpm replay:parity --report ../additional.jsonl studio depot seats credits returns delivery

Each file must have one native and one Auto answer for every requested task on both
providers. Missing answers, duplicates and unmatched reasoning effort invalidate the
comparison. Older files without effort use the original medium setting. Keep repeats
in separate files. Count failures even when a later attempt succeeds.

## Run a new comparison

Live runs use signed-in allowance. Use a clean shell with subscription logins for both
clients and no API keys. Set BENCH_CODEX and BENCH_CLAUDE if the executables are outside
PATH. Choose new filenames. A full run makes four calls per task.

    pnpm replay:parity --use-allowance ../original.jsonl --adaptive
    pnpm replay:parity --use-allowance ../additional.jsonl --adaptive studio depot seats credits returns delivery

Without a switch, Luna and Sonnet use medium effort throughout. With `--adaptive`, the
runner models a Luna account with automatic effort, smart model selection and standard
economy. It uses the production calculation check to choose high or medium effort for
**both** Luna arms. Sonnet stays at medium. Use `--strong` instead for Astra and Opus
at medium. The additional tasks are opt-in so existing commands keep the same scope.

## Interpret a result

Review rejected answers in the log. A correct number inside the wrong JSON structure
still fails. Separate those errors from arithmetic errors in any summary. Input counts
include cached tokens. Compare input within each model. Timing includes client startup
and network delays. This measures prompt behavior on a small set of invented tasks.
It excludes desktop startup, tool use, ongoing conversations and delegation.
