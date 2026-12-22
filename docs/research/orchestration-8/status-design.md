# Can a person repair a stale run display?

20 December 2026. The local status lookup returns null after the worker ends. Its Yes or No answer is separate from the sidebar, chat and team counts. A renderer that missed only the terminal event could show "ended" and count one running agent indefinitely. This is a hypothesis about an inconsistent view. It does not establish the cause of any original incident.

First reproduce with the real disposable demo hub by retaining a pre-Stop view in the renderer, then inspect the real local lookup. Accept a purely manual correction only if the ordinary check and opening the panel still never affect the provider, and only the source of truth sends the correction. Do not synthesize an idle state in the window. Verify once with the chat still idle and once after a new run has started. Check an unanswered question, queued work, a missing account, a nonmatching chat and a stale action in the session tests. Reject if any sends, wakeups, altered timestamps, dropped questions, lost replacement runs or cross-chat changes appear. No background polling, new permissions or default changes. Keep state and the proof local.

## Result

The baseline could show both “ended” and one worker and had no action to reconcile them. A manual refresh reads the actual state of that one session. If a newer event arrived in the meantime, the read is discarded. The ordinary check remains read-only. A removed session or a timeout cannot manufacture an idle reply.

On Windows, `node scripts/visual/refresh-status8.mjs` failed on the missing action before the fix. After the change all five steps passed, including a replacement run that could still be stopped. The combined `Live run activity` and `Stop all ends` sections passed 80 checks. The screenshots exercise the actual local demo after artificially reinstating an older display. Real IPC loss and its frequency remain unmeasured.
