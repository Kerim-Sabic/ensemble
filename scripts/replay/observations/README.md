# Public, account-free experiment

These are numerical observations from the [public function-calling test](../../../docs/research/orchestration-8/bfcl-results.md), collected on 20 December 2026. Each JSONL row contains the public task ID, family, number of tools and ten attempt records. They include no conversations, account names, model reasoning, completions or prompts. The companion JSON files are the exact aggregate results saved by the analysis script. The ledger hash uses UTF-8, LF and a final newline.

Records follow the order in [cases.py](../lab8/cases.py). Initial, four samples, coverage, contracts, grounding, counter, revision. The columns within each attempt are

1. Pass bit from the external AST checker.
2. Visible schema pass bit.
3. Answer group number within this task. Zero means unparseable.
4. Prompt tokens.
5. Completion tokens, including thinking.
6. Fixed seed.
7. Natural stop bit.
8. Presence of a thinking field.
9. Milliseconds of service time under overlapping load. Do not sum this column for wall time.

Run `pnpm proof:bfcl` to test the arithmetic independently with stock Node. It verifies counts, paired gains and losses, token sums, repeated work, selection policies, seeds and exact paired significance. It takes the first two bits and answer grouping as measurements. Reproduce those separately with the local model instructions in the report. Machine and engine differences can change sampled completions. Never compare seeds alone as proof of output identity.
