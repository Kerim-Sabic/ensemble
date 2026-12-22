# A reviewed group of changes

**Keep the feature optional.** The [schedule experiment](waves-results.md) identified a class of work that can benefit. The model trials have yet to show a general accuracy advantage. The change we can justify today is letting the person review a limited group of different jobs, with the same visible tasks, people, stop button and review dialog used elsewhere in Ensemble.

These checks ran on 20 December 2026 in disposable Git repositories with scripted sign-ins. Git, the desktop task dispatcher and the on-disk task records are real. No remote request ran.

## What changed

Under **Settings → Team → Review parallel work**, the lead can propose an independent group in an attended Git chat using worktrees. The switch starts off. A preview explains which tasks can start, who would use allowance, the files and the requested checks. Expand a row for its brief, inputs and account. An unmeasured allowance is displayed as unknown. Reduce the group, approve the displayed group, or keep the job together. Other tasks stay paused.

The forecast shows when extra workers would stop paying off **if** task sizes and dependencies were right and idle workers could pick up the next task immediately. The execution feature releases only the reviewed first group. It never promises the forecast, automatic follow-on work, or free use of workers.

Each worker runs in its own checkout. An explicit decision on the desktop is required for a merge. A change outside the claim, including a new file removed by a subsequent commit, blocks the merge. Input drift, unknown file conflicts, stale approval, an unexpected branch or an uncertain result also block it. **Ask for changes** reuses the owner and checkout. **Set aside** closes the review, releases its claims and leaves the branch and files on disk. Check the recorded path for work to salvage and for space to reclaim. Bulk cleanup excludes protected work.

## Evidence and failure log

* [Admission design](parallel-admission.md), e1c70787. The ordinary path sent both jobs directed at the same file into the original checkout. On the same collision, the preview required sequential work and dispatched zero. When the worktree root was a file, the ordinary worktree request fell back to the original folder. This path dispatched zero. When jobs had independent outputs, two workers on different profiles ran from two separate directories. The dependent job never ran. One of the available workers was the demo Gemini sign-in. The original 48 checks passed.
* [Second round](parallel-stress.md), e417c17e. Five of the expanded 64 checks failed at cf3fffeb. Two labels on one sign-in could defeat reservation including the lead's reserve. An ordinary assignment could escape a decline or reuse a reserved worker. An undeclared path in history escaped a net-diff check. After c8b1f430 all 64 passed. A fixture also had to isolate Git newline conversion on Windows.
* [Third round](parallel-close-design.md), 779ce91c. Seven of 73 failed at 5397601a. Bulk cleanup could select a stopped job, a late start changed a finished job, rework could target a changed checkout, two assertions exposed destructive close or recovery, and two exposed ignored files. After 71eb1c95 all 73 passed.
* In a new sibling project, 79 of 80 passed on the first try. The app would present an output under a directory using a different case. The fix in 289a5aa0 checks the whole path. Three further tests mixed new, existing and consistently spelled parents. All 83 checks passed. A requested revision used the same checkout, one fresh attempt and the right owner. A merge racing a second merge, revision and close succeeded once. The sibling's death during review left its own files unmerged. The merge had the two expected Git parents and the agreed content.
* The [desktop run](../../../scripts/visual/parallel-work8.mjs) passed ten interactions, from the disabled switch through refusal, narrowing the plan, starting, stopping, closing and reopening for inspection. The original HEAD and status were unchanged. Both themes and two sizes were inspected. The [automated checks](../../../scripts/checks/waves8.ts) also compare 400 pairs of path claims and enumerate 163,840 small scheduling states.

These are constructed acceptance checks. They measure prevention in these cases, without providing a field failure rate. Each successive challenge had different inputs. Only the new cases count as prospective challenges. Previously failed cases are regression tests.

## Limits

A worktree separates tracked files. It is not an operating system sandbox. Agents can still share external resources under their existing permissions. A declared check is a request for evidence and the app does not execute arbitrary proposed tests. A person must inspect the report, diff, commits and checks. A missing dependency can pass every filename test. An unfamiliar sign-in cannot always be matched to a known alias.

The app serializes its reviewed merge actions, revalidates the commits, disallows overwriting ignored output, and inspects the merge's parents. Other programs, Git hooks and failures between external effects and their acknowledgements can still create uncertainty. A failed Git command can require manual inspection. A workspace can remain behind when its contents cannot safely be classified. No automatic merge or claim of exactly-once external execution is justified.

Run `pnpm auto-test` and, on Windows, `node scripts/visual/parallel-work8.mjs` at the repository root. The latter records real desktop screenshots in a new folder under `.shots`. No provider, credentials or private project is needed.
