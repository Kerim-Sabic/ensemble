# Did the reviewed change actually arrive?

20 December 2026, Windows. [Plan](acceptance-design.md) frozen at b11e1a3f. The local-only feature lives behind **Review parallel work**. The result supports checking Git objects across an interrupted handoff. There is no evidence here that the resulting software behaves correctly or that a team outperforms an individual.

## Where the previous gate failed

The first development run of the 92 integration checks passed 84 and failed eight, including downstream assertions. The old gate refused to merge when a branch changed, yet a later file click could show the changed branch under the earlier review. Git could finish before the application got a durable decision. Refusing the write then left an active task on disk, without evidence to close it from a fresh session. A test for a write refusal before merging caught that Git had already moved. See [the cases](../../../scripts/checks/waves8.ts).

In b432f3d9 the [Git checks](../../../src/main/parallel-git.ts) and [file reads](../../../src/main/parallel-review.ts) use immutable commit and tree identifiers. Compare the branch's net raw diff with the difference between the current project and the proposed combined tree, including modes, file names and entire blob identities. Read the actual literal file selected on screen. Save the exact proposal before starting a merge. A changed approval gives no permission to accept a new version. A fresh decision after a failure can record a prior result if the two parents in order and the entire tree agree on the target branch's first-parent history. Recovery leaves the other checkout alone. There is no automatic second merge.

All 92 integration checks passed. The demo on a real desktop exercised eight actions in light and dark, at 1360×840 and 960×680, covering a normal approval, a missing acknowledgement and an uncertain result. The first capture revealed an empty first page when a binary file came first. The viewer now opens the first textual change when available. The second capture also tested the exact file for a name containing square brackets, the recheck action and a disabled retry.

## Attempt to disprove recovery

The process harness at 2f0dd2ce holds its four development cases apart. The first fixture correction creates a nested directory that Git had omitted because it was empty. The [parent](../../../scripts/replay/acceptance-check.mjs) uses separate Node processes, inspects file modes and contents with ls-tree and the raw merge parents with cat-file, and compares the project before and after decisions. The [child](../../../scripts/replay/acceptance.ts) uses the desktop Hub, an isolated demo chat with a completed task, the real handoff store and a disposable Git project. No model runs.

* In 16 additional projects there were 15 forced exits and one clean completion. Ten produced an actual merge. Three had already saved a final record, six missing acknowledgements were confirmed and the one on the wrong checked-out branch was held. Four confirmed cases had an additional project commit.
* The other six stopped before Git. All six stayed blocked, including a wrong tree under both right parents, a single-parent copy, reversed parents, a different direct ancestor, and a match only on another branch. No wrong acknowledgement, automatic retry, duplicate merge or loss of a test draft was observed. These are selected failure points. They cannot bound the frequency of failures on real projects.
* Ten alternating matched projects, two openings per version per project, measured the duration to the first loaded diff against b11e1a3f. Rounded pairs in ms were (677,715), (647,571), (481,567), (468,406), (385,373), (441,390), (455,393), (461,381), (437,409), (460,457). Median 460.5 to 407.5, median paired improvement 39.5 ms. Eight faster, two slower, two-sided paired sign p = 0.1094. Fewer repeated live reads can offset additional content checks. This is too small a test to claim faster reviews.

## Limits and repetition

Only disposable projects on this machine were tested. Assume a trusted Git installation, configuration and hooks and a human controlling the original checkout. A hook or competing writer can still alter files during a merge. The check refuses to acknowledge an unexpected result. It cannot undo arbitrary side effects, cover loss of the host disk or safely retry an action with an unknown outcome. Inspection stops after 4,096 mainline commits. Human checks of business logic are separate.

```sh
pnpm proof:acceptance --smoke
pnpm proof:acceptance
pnpm proof:acceptance --timing
node scripts/visual/acceptance8.mjs
```

Use a full clone with b11e1a3f for the timing control. The visual run requires Windows and uses the isolated demo launcher.
