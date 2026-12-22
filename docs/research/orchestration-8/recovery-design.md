# Crash experiment

20 December 2026. This extends the frozen fault criteria in [the protocol](protocol.md) before the first process kills.

## Boundaries

Drive a real Hub in an isolated temporary demo profile. The parent waits for a specified observation, then terminates only that test process. Stop the child synchronously at that observation so a debounce timer cannot make a missing commit pass. Start a new process on that directory and recover twice. Separate the durability of an accepted result from whether the consumer sees another notification.

1. Cold and already saved chats. Kill on first visible acceptance and immediately after the assignment call returns.
2. A running owner, a second item waiting on it and helpers lost together. No automatic execution after restart. Accepted unfinished work should be identifiable and available to reconcile.
3. A saved running item followed by a success, error or cancellation. Cut before the next flush and at visible completion. Compare the final status, owner, id, result and count after two restarts. Include a dependency.
4. Stop with queued and running work. A later start must never resurrect stopped work. Another chat remains independent.
5. Make persistence fail. An unrecorded item must not start, a lost completion must not release a dependent and a storage error must be visible. Repeated assignment with the same operation key must not double start or silently accept a different request.
6. Issue stale owner results, late events, a lost acknowledgement, a dead provider and allowance loss. Test interrupted and ambiguous work. Remote execution requires a provider receipt or explicit reconciliation before retry.
7. Measure the overhead of the safeguard relative to the original queue at several task counts. Do not extrapolate a local timing to provider latency. Withhold additional kill points and orderings for confirmation.

A single violated safety assertion blocks promotion. Use existing unprotected behavior as a control and deliberately bypass a persistence boundary once to check the harness. Keep any new behavior opt-in. These are process kills. A power cut, unsynced controller cache and the fate of an external service call cannot be inferred from them.
