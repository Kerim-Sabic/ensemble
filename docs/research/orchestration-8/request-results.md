# Let the person correct the task

20 December 2026. [Criteria set first](request-design.md) in 5ce5639e. **Reject the proposed automatic routing change.** Leave Auto alone. Let the person override the intended result for one message.

## Why the inference failed

Run `pnpm proof:scope`. It executes the [original rules and synthetic contrast set](../../../scripts/replay/request-scope.ts) and scores the [discarded candidate's recorded decisions](../../../scripts/replay/request-rejected.json). There are 168 cases including English and Bosnian, with and without attachments. These are deliberate stress tests. The templates share wording and the cases are correlated. These rates cannot estimate the probability of a mistake in ordinary use. No real account or real media is involved.

| Output | Existing inference | Rejected prototype |
| --- | ---: | ---: |
| Film instructions on the 114 non-film cases | 93 | 58 |
| Right kind of film instruction on 54 film requests | 48 | 48 |
| Edit or create on 84 cases marked no production | 40 | 26 |
| Split suggestions on six tightly coupled requests | 6 | 2 |
| Split suggestions on six independent requests | 6 | 5 |
| Named the specific requested test in six software prompts | 0 | 1 |
| Total method characters for the 24 software prompts | 11,480 | 10,931 |

The prototype cut false film triggers by 37.6%, below the required 50%. It still proposed production when the task was explanation or review. The no-production label includes implicit restrictions such as translating a label or requesting a review. Both variants added the same four restriction reminders on six explanation or planning cases and no note on the remaining two. The measurements concern the instructions sent to the agent. We did not observe whether it followed them. The prototype's full discarded code is outside the repository. The decisions can be rescored independently. Only the existing and current paths can be run from this tree.

## New choice

The [message controls](../../../src/renderer/src/components/chat/composer/RequestResult.tsx) let a person specify the result, optionally request software checks and keep the work with one owner. The preview runs locally. The [hub](../../../src/main/hub.ts) accepts a fixed vocabulary from the local composer, never a freeform second prompt. The selected task displaces inferred work and film guidance. It cannot confer upload, publication or spending authority. The app's own tools and connectors are omitted for Answer only. The selected provider still receives the message. This feature does not replace provider-level permissions or sandboxing.

The first implementation was frozen in 6a9a6b53. The shared function passed 840 explicit combinations of five choices and the 168 prompts and all 128 combinations of six checks and a single-owner flag. These are exhaustive branch checks with a supplied choice. They measure no increase in model accuracy. The [new dispatch scenarios](../../../scripts/checks/request8.ts) passed 70 checks through the real Hub and scripted ChatGPT, Gemini and Claude adapters, including conflicting modes, commands, busy sessions, privacy, incompatible grants and unchanged next sends.

Run `node scripts/visual/request8.mjs` on Windows. The first [desktop check](../../../scripts/visual/request8.mjs) caught lost check selections on two immediate clicks. Switching to functional state updates fixed it. One fixture also expected Auto to add film instructions when its own rules correctly abstained. Keep this negative control and add a second prompt with a real false positive. The script covers both, verifies reset after changing accounts, text or attachments, and verifies successful and failed sends in an isolated demo. A simulated renderer send failure covers draft restoration. A successful send goes to the real demo hub. Light, dark and narrow layouts were inspected.

No direct evidence yet on how often people find the override, how long it takes them to use, or whether fewer irrelevant instructions improve real outcomes. Keep the original default.
