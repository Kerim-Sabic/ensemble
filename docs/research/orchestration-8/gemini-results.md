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

## What happens to a correction while Gemini is working?

20 December 2026. The [conversation protocol](conversation-design.md) fixes the acceptance criteria. Google documents a second prompt on the same active session as the way to steer [Antigravity](https://antigravity.google/docs/ide/extensions/acp/). [ACP's turn protocol](https://agentclientprotocol.com/protocol/v1/prompt-turn) defines stop reasons. Both sources checked on 20 December. This behavior is provider-specific. A successful response cannot prove that the model followed the correction.

The old adapter failed the first busy-prompt test. It exposed no steer method. The composer could offer Steer while the engine queued the message. The new choice is explicit for plain words. A second prompt carries no new briefing, files, audio or media permissions. The consumer tracks each outstanding row separately and finishes the original reply even when a receipt disappears. A 15 second grace period starts **after** the primary prompt returns. A refusal or transport loss is uncertain. An explicit Stop cancels the session. A late reply cannot change the next turn. An ambiguous correction cannot trigger automatic repeat, handover or model escalation.

The [in-memory transport test](../../../scripts/checks/gemini8.ts) runs the installed ACP SDK 2.15.0 with both peers and a real demo Hub. It covers resumed sessions, uppercase effort values, order reversal, missing and rejected receipts, stop during a correction, persisted uncertainty, quota exhaustion after a partial response and a fresh message after failure. The [window check](../../../scripts/visual/gemini-followups8.mjs) exercises five interactions across two sizes and themes. It captures the send before IPC and uses demo rows to test the display.

The clock measures local state transitions. No real sign-in, provider conversation, service quota, Google bill, reasoning quality or remote time to first token was measured. Antigravity versions or account restrictions may differ. The broader sign-in and permission tests are in [gemini65.ts](../../../scripts/checks/gemini65.ts).
