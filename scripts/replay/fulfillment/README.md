# Fulfillment benchmark

The fixture in `brief.txt` asks for four SQLite queries that have to work together under an existing dashboard. The five checks per database cover the four exact view shapes and a dashboard join. Fifty databases include a store without orders, cancellations, late corrections, invalidated charges, overpayments, tied snapshots and shortages. The Python reference calculates expected rows independently of the submitted SQL. The checker also inspects the sources SQLite reads, so an answer must use each required upstream view.

## Offline

Run `pnpm replay:fulfillment --inspect ../inspect-run` to generate the prompts in a new folder. Both use a fresh demo Hub with one account, spawning off and the temporary workspace name replaced with an invented path. Inspect the captured prompts before using a subscription.

Run `python -B scripts/replay/fulfillment/test_check.py` to test the grader offline.

Run `python scripts/replay/fulfillment/check.py PATH_TO_ANSWERS` with Python 3.11 or newer. Supply one or more folders containing payments.sql, revenue.sql, inventory.sql and dispatch.sql. The checker uses in-memory SQLite with a limited function set, read-only queries and an instruction limit. Missing files, wrong columns, wrong row multiplicities, extra statements or failing tests produce a nonzero exit. It is for bounded benchmark submissions from the local harness.

## Live clients

Live runs spend signed-in account allowance. Set `BENCH_CODEX` and `BENCH_CLAUDE` if the native binaries are outside PATH. With both subscriptions signed in, run `pnpm replay:fulfillment --use-allowance ../live-run` in a clean shell. The command runs each client with and without the captured Ensemble instructions, alternating order across providers. Each call uses medium effort, one answer and a 90-second limit. Add `--auto-only` to rerun just the two Auto variants. Run the offline checker on the resulting folders. Each contains the model output, token counts, elapsed time and generated files.

For a separate team comparison, give two independent contributors the same brief, one responsible for payments and revenue and one for inventory and dispatch. Each sees the same interfaces, with no access to the competing answers or the checker. Have them write raw SQL in one fresh folder and run the same checker on the assembled files. Report separate account and time budgets. A two-person run and a single model have different costs.

This measures code produced from a fixed contract. One task with 250 assertions is still one task. It cannot establish a general model ranking, or measure the speed of the installed application.
