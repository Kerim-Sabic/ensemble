# What the V8 evidence supports

20 December 2026. Start with [the protocol](protocol.md) and [the primary sources and competing explanations](source-audit.md).

**Keep the solo path and make extra workers a choice.** A faster result on independent jobs does not establish higher model accuracy. An answer that looks right still has to pass its task’s check. The trials below do not establish a universal advantage, equal quality at lower cost across families, or exactly-once execution of arbitrary actions.

| Decision | Evidence and limits |
| --- | --- |
| Avoid automatic majority voting | [Public tool tasks](bfcl-results.md), [timed concurrency and shared budgets](parallel-timing.md) and [historical SWE-bench predictions](software-results.md) |
| Ask before starting parallel work | [Placement and admission](parallel-admission.md), [simulated scheduling](waves-results.md), [group tests](parallel-results.md) |
| Save a handoff and stop on ambiguous state | [Recovery and timings](recovery-results.md), [failure cases](recovery-failures.md), [real Git merge recovery](acceptance-results.md) |
| Keep lightweight replies optional | [Conversation and progress](conversation-results.md), [request choices](request-results.md), [Gemini transport](gemini-results.md) |
| Show separate picture and sound evidence | [Local estimate](estimate-results.md), [resume](native-resume-results.md), [checkpoint tests](live-review-results.md), [shortened records](shortened-results.md) |
| Link studies to sources | [Cortex checks and responsiveness](cortex-results.md) |
| Leave private conversations on the original machine | [Aggregate history results](history-results.md) |

## Reproduce checks

Use a full clone with Git history, Node 22 and pnpm 10. Install with `pnpm install --frozen-lockfile`. Run `pnpm typecheck`, `pnpm auto-test` and `pnpm cortex:test`. The demo does not need an account. The package checks and local transport checks run in [CI](../../../.github/workflows/ci.yml).

- `pnpm proof:bfcl` checks recorded public case decisions. See [recording scope](../../../scripts/replay/observations/README.md) and the linked reports for model inference, data and hardware requirements.
- `pnpm proof:estimate` checks the local workload estimate. `pnpm proof:labels --fresh` checks partial activity records. `pnpm av:loopback --labelled` tests the actual Windows client with synthetic media and a localhost endpoint.
- `pnpm proof:acceptance` exercises Git interruption scenarios in temporary projects. These are real processes. No user's project is merged.
- Follow the individual protocols for additional experiments. Local model experiments require separate public weights and a local inference server. The private history analysis cannot be reproduced publicly with the same inputs. [Historical code challenge](archive-design.md) describes a separate run whose results were still pending at the release cut.

Checks on separate code paths help catch implementation errors. They cannot stand in for independent human review, live-provider evaluation or private billing records.
