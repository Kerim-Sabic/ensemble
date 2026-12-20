# Decisions before scoring the held-out cases

20 December 2026. Written during development collection, after seeing the 4B development scores. No confirmation items have been run. This extends the [registered protocol](protocol.md) and the [inference contract](inference.md).

## What counts as a valid attempt

The task asks for independent function calls in JSON. Accept one list, with or without an enclosing JSON code fence. Reject duplicate keys, non-finite values, unfinished output, extra prose and multiple operations inside one list item. Never invoke the proposed tools. A proposal has a visible schema check for the name, required arguments, declared types, allowed arguments and enumerations. This cannot tell whether a plausible price, place or name is correct.

Only the scorer can use the pinned [BFCL reference checker](https://github.com/ShishirPatil/gorilla/blob/6ea57973c7a6097fd7c5915698c54c17c5b1b6c8/berkeley-function-call-leaderboard/bfcl_eval/eval_checker/ast_eval/ast_checker.py). It loads the unmodified Python scoring functions from a hash-verified file, supplying the language and dotted-name settings. It checks membership and values against the corresponding hidden answers. This is stricter than counting successful JSON parses. Correctness is scoped to the checker and the fixed adapter. A wrong real-world outcome could pass a faulty reference.

## How teams choose and stop

A legal answer outranks an illegal one. Count exact votes among equally eligible answers, ignoring order of independent calls and object keys, retaining duplicate calls. Earliest answer wins ties. An invalid generation never outranks a parsed one except in the explicit unconditional rewrite control. With two different legal answers this rule deliberately keeps the first. That makes the second attempt expensive unless it corrects a visible defect. Record correct minority answers discarded by this rule.

For each model independently try these single-worker candidates on the 80 development tasks. A first answer, the final rewrite, the latest equally or better structured answer, a rewrite only on visible failure, and 2 through 5 separate samples from the original worker. The samples and roles use the same stopping choices.

* Fixed width up to the cap.
* Stop at the first conforming schema.
* Stop after two matching conforming answers.
* If only one tool is available, stop on a conforming first answer. Otherwise apply the matching-pair rule.

The challenger uses distinct roles and the last three stopping rules, widths 2 through 5. Among the single-worker alternatives pick the most correct, then the fewest tokens, then the first policy name in lexical order. Pick the model the same way. Fit the role alternative on that model. Keep the other model's curve descriptive. Freeze model, choices and source digests in `scripts/replay/lab8/frozen.json`. Report the repeated-sample control with the identical stopping policy as well as the best development-selected single worker, fixed three proposals, and the best solo score in hindsight. No winner is chosen from the holdout.

A policy consumes only a prefix that it can fully reserve. The unbounded plot uses a 25,600-token ceiling, enough for five whole slots. The counterfactual price of each policy is the sum of its input and generated tokens. The full collection charges every alternative. Neither amount is a subscription price. Responses generated concurrently are reused across policy replays. A duplicate proposal is an identical validly parsed call list. High repetition may confirm an answer, so do not equate it with measurable waste.

## Errors, precision and interpretation

Use the task as the unit. Stratified percentile intervals use 10,000 paired resamples. Exact one-sided lower limits use a Clopper–Pearson lower bound on wins minus an upper bound on losses, splitting 0.05 over two tails and again over families for simultaneous comparisons. With fewer than five wins or losses use the lower of the paired bootstrap and this conservative overall bound. Additionally require the paired two-sided exact sign test below 0.05 for an accuracy claim. A successful family test needs all four simultaneous lower limits above −0.05. With 80 cases and zero observed discordances that limit is still below −0.05. Reporting insufficient precision is essential.

One important negative control is a wrong answer on which every role agrees. A second is a majority that replaces a correct first answer. The release cannot promise to inherit the best member's result unless a trusted, sufficiently complete check can distinguish it. A hidden reference used in the audit is never that check in the product.

The lack of a disjoint verification signal, consistent wins by one strong sampler, threshold failure, or recovery faults are reasons to keep new automatic routing disabled. Additional research after confirmation must use the unused replication split or fresh data.
