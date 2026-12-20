# Interrupted and closed checkouts

Locked before running the close cases on c8b1f430, 20 December 2026. The planning gate has passed five constructed counterexamples after repairs. These next cases target the seam between approval, Git and the task ledger. No account calls or customer projects.

1. Introduce ignored output in the original after a new file is approved. Git must leave the original intact. Introduce ignored data in an otherwise clean worker checkout. Neither an abandoned stage nor post-merge cleanup may erase the data.
2. Replace a worker's directory with a different project before requesting changes. The unrelated project must stay unmodified, and no worker may start. Deliver a stale callback with the wrong owner after work is finished. The finished result and recovery queue must stay unchanged.
3. Age an interrupted job and request cleanup. Bulk cleanup must leave protected work alone. An explicit choice to close an unsuccessful branch should release its claims and preserve its recoverable work. A second request must be safe. Mix rework, close and merge on one branch and allow at most one outcome at once.
4. Keep the ordinary unprotected path unchanged. Check a good merge and inspect both parents and the changed blobs. Check a correct rework request. Include an untracked conflict and a changed file on the original.
5. Independently construct a second project with siblings, a case change and nested outputs. After repair, check a different closure order and interrupt during review. Count both false acceptances and false refusals.

Any wrong-project dispatch, loss of data, false claim of success or stale decision is a failure. This tests the desktop's own operations, with other processes changing files between the modeled boundaries. It cannot establish mutual exclusion with arbitrary other programs on this machine.
