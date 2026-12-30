# Contributing to Ensemble

**Show what gets better and what still works.** This standard applies to maintainers, new contributors and coding agents. If you submit a change, you own the entire diff, including generated code.

## Before editing

1. Name one user outcome and one behavior that must survive. Reproduce a bug or describe how to tell a new feature works. Include a case where it should stay out of the way.
2. Branch from current `main`. Check local edits, coordinate overlapping work and preserve other people's changes. Never force-push shared history.
3. Trace the request through the app and its tests. Fix the cause in one focused pull request. Never remove a working feature to make the change easier. Keep unrelated rewrites, formatting and dependency upgrades separate.

## Protect agent judgment

When touching prompts, routing, models, tools, memory or reviews, run the **same tasks before and after**. Hold the starting data, permissions and model settings fixed except for the change under test. Compare decisions, actions and results.

| Try | Evidence to bring |
| --- | --- |
| The intended task, then a fresh paraphrase | The right work finishes. Inspect the output, file or tool trace. |
| A neighboring task that already works | It still succeeds without unnecessary questions, extra agents or weaker checks. |
| A small change of intent | “Why did this fail?” leaves files alone. “Fix it and test it” reaches a fix and runs the checks. |
| A refusal or interruption | The denied action never runs. After a restart the user's work survives and nothing runs twice. |

**Example.** If you shorten handoffs, put a failed check in the middle of a long report. Does the next agent still see it? Does work requiring approval stay blocked? Try an accepted version too. [See the scheduler tests](scripts/checks/agent-quality-integration.ts).

Repeat variable cases and report misses. Measure time, calls or cost when claiming savings. Reject a speedup that loses a valid result, silently downgrades a model or teaches a test-specific answer.

## Protect existing features

- **Agents.** Respect the user's scope, model and effort. Keep private context in its project. Completion alone cannot unlock work requiring approval. Keep reviewers independent and invalidate approval when the reviewed content changes.
- **Files and permissions.** Test allowed and denied paths. Check the actual effect. For storage, Stop, Undo or merge changes, try an older record, a concurrent save and an interrupted restart. Preserve the newer save and a safe way back.
- **Providers.** Check real protocol versions and error responses. Use sanitized, versioned fixtures. Try a fresh profile and an upgrade. Label simulated sign-in and replies. A mock cannot prove live account access.
- **Interface.** Reuse the [controls](src/renderer/src/components/ui.tsx), Lucide icons and [color tokens](src/renderer/src/styles/index.css). Write short labels in sentence case. Check keyboard and pointer, loading, empty and error states. Show the changed flow in light and dark at narrow and wide sizes. Remove personal data from screenshots.

## Run the checks

Use Git, Node.js 22 and pnpm 10. Windows 10 or 11 is the primary desktop target. [Mac support](docs/GUIDE.md#on-a-mac-new-lightly-tested) has less coverage.

```sh
git clone https://github.com/Kerim-Sabic/ensemble.git
cd ensemble
git switch -c fix/describe-the-change
pnpm install --frozen-lockfile
```

For a bug, show the regression test failing before the fix and passing after. Start with the closest [test sections](scripts/checks/index.ts). This PowerShell example runs the common checks and the review sections.

```powershell
$env:ENSEMBLE_ONLY = 'Review scheduling,Review contracts,Explicit review verdicts'
try { pnpm auto-test } finally { Remove-Item Env:ENSEMBLE_ONLY }
```

Run the full checks on the combined change with `ENSEMBLE_ONLY` unset. Use [CI](.github/workflows/ci.yml) for platforms you cannot run locally.

```sh
pnpm typecheck
pnpm auto-test
```

Also run `pnpm cortex:test` for Cortex changes and `pnpm build` for app changes. To try the desktop with a scripted team, use a fresh PowerShell terminal and disposable data.

```powershell
$env:ENSEMBLE_DEMO = '1'
$env:ENSEMBLE_DATA = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
pnpm dev
```

Leave the installed app and personal profiles alone. `pnpm engine <scenario>` uses real accounts and allowance. It is optional and needs explicit permission. Keep credentials, private prompts and personal logs out of commits and pull requests. [Report security issues privately](docs/SECURITY.md).

## Merge only with evidence

- Fill in the [pull request template](.github/pull_request_template.md). Claim only what you checked, in the interface, code comments and release notes too. For documentation, check links, examples and rendering. Provide a safe rollback for changes to user data or behavior.
- Get an independent human review of the latest changes. The reviewer should try one counterexample, inspect the tests and resolve objections with the author.
- Require passing Windows CI. Inspect the advisory macOS results too. A cancelled job proves nothing. Preserve first failures, compare with the base and explain retries. Block new regressions, unexplained failures on affected paths and unproven improvements.
- Never weaken a test, permission check, quality target or performance budget to get a pass. If behavior changes intentionally, explain why and test the remaining guarantees.

The [GitHub ruleset](.github/rulesets/main.json) specifies one approval, fresh review after code changes, resolved discussions and up-to-date Windows checks. It also blocks force pushes to `main` and deletion of that branch. Committing this file alone does not enable it. [Check live rules](https://github.com/Kerim-Sabic/ensemble/rules).

A merge never authorizes a release. Only a maintainer with explicit owner approval for that version may [publish](docs/RELEASING.md).

## Where things are

[Main process](src/main) handles agents, sessions, providers and tools. [Preload](src/preload) connects it to the [renderer](src/renderer). [Shared code](src/shared) defines common types and behavior. [Cortex](src/cortex) handles memory and search.

By contributing you agree that your work is released under the [MIT license](LICENSE).
