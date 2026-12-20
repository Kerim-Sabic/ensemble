# Can Gemini actually take a task?

20 December 2026. [Design](gemini-protocol.md) and [executable check](../../../scripts/checks/placement8.ts).

**Decision.** Offer a local opt-in under **Settings → Team → Use idle accounts**. Keep the previous selection rule by default. The new option previews the sign-ins the lead can use for an automatic assignment and the reason each other one is held back. It starts no work. A model request still narrows the choice. A named account is honored. The Gemini sign-in and the paid media connector are separate.

The two original automatic paths were different. An ordinary assignment to anyone could use the signed-in Gemini account. A new agent without a named model tried a Claude sign-in first even when it already had work. The spare-allowance reminder could only credit measured accounts. The local reproduction sent four consecutive helpers to a busy Claude profile with an idle Gemini profile alongside it.

In the paired test, the real Hub had three scripted sign-ins, one of each provider. For each possible lead, each other occupied sign-in and both account orders, the lead and a second worker were active and exactly one sign-in was idle. Identical starting conditions were used with the switch off and on.

| Decision over 12 layouts | Original | Optional |
|---|---:|---:|
| Agent started on the idle sign-in | 4 | 12 |
| Agent started on a sign-in already working | 8 | 0 |
| Idle Gemini used when it was the only free sign-in | 0 of 4 | 4 of 4 |

These are exhaustive cases for the specified layout, not 12 random user tasks. They measure placement only. They do not establish which provider would solve the work, a cost improvement or a live sign-in. The test also exhausts 512 pairs of eligibility and ordering inputs, repeats them with no machine room, and exercises expired readings, disabled accounts, signed-out status, cross-chat reservations, explicit choices, memory pressure and Stop all. No real account was used.

A sign-in with a busy turn or open task is held back. A new agent without a brief reserves its sign-in for up to a minute. Stop clears that hold. Eligible sign-ins rotate on accepted automatic choices within this process. There is no invented allowance for Gemini. The lead's sign-in remains in reserve for these automatic decisions. Manually chosen agents, reassignments after an account runs dry and ordinary direct messages remain separate actions. This setting is not a system-wide spending limit.

Use `pnpm auto-test` for the integrated suite and `node scripts/visual/placement8.mjs` for the Windows demo. The latter checks preview, search, switching both directions, narrow width and one signed-in demo Gemini profile. All choices remain off on an existing installation unless the person turns them on.
