// What the empty box says when the one it writes to has used up its allowance. It has to be what Send does.

/**
 * `standIn`: who could answer instead. `handsOver`: a message to a lead that is out goes to a teammate by itself
 * (Settings, hand over when the lead runs out; Failover.beforeSend). Otherwise it waits for the allowance.
 */
export function outWords(o: { name: string; standIn?: string; handsOver: boolean }): string {
  if (!o.standIn) return `${o.name} is out for now and answers when its allowance is back…`
  return o.handsOver ? `${o.name} is out for now. A teammate will answer…` : `${o.name} is out for now. ${o.standIn} can answer instead…`
}
