# Second process-cut trial

20 December 2026. The rejection rule in [the confirmation plan](recovery-confirmation.md) blocked promotion. The production revision was `100d23f4`. The first run of `scripts/replay/recovery-trials.ts --measure` used fourteen scenarios. Nine passed. Five failed. Each of these five is now a development regression. Running them again can show a repair but cannot be a fresh confirmation.

| Boundary | First observation | Required behavior |
| --- | --- | --- |
| Helper result committed just before the report | Correct result on disk, zero visible result cards | Exactly one result card through repeated restarts, without awakening the lead |
| First cancellation visible during Stop all | Two interrupted parents and one cancelled child, with a recovery offer | All three cancellations committed by the first visible cancellation |
| Dismissed offer | The old task appeared again on restart | A recorded dismissal survives |
| Switching protection off after acceptance | A retry was admitted as a new operation and a key conflict was missed | Preserve old keys across a settings change |
| Admission write refused | A directory at the expected temporary path made cleanup fail on restart | No launch, no false recovery, no removal of the directory |

The passing cases exercised a missing acknowledgement, two chats with a shared task number, a cold old chat, a partially settled dependency set, another death during recovery, a death on first manual re-dispatch, refusal of a completion write, a synthetic receiver that committed before the worker replied, and a result whose transcript was already flushed. Each used two subsequent reads. All fixtures were isolated from real accounts and services.

## Further confirmation, recorded before the next changes

Use a distinct third set of boundaries with the same rejection rule. Kill after the first of two independent result notifications has reached the transcript. Kill again while replaying the other one. Put a second process crash immediately after a Stop when an earlier unrelated recovery is deliberately left open. Block a write of the chat index when a protected chat already exists. Check stale and forged generation numbers after a new task starts. Try a same-key request from a separate caller. Exercise an explicit acknowledgement collision after a helper request. Turn protection off and back on around a crash. Confirm a physically obstructed temporary path survives. Prohibit extra worker starts or duplicate report cards under these faults.

These experiments cannot certify the fate of unobservable external actions. A service with no operation key or reconciliation support can have acted before its caller disappeared. Keep uncertain outcomes visible for a person to resolve.
