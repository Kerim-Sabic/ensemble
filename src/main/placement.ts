import type { Account, Placement, Supply } from '@shared/types'

/** Cached facts only. Neither previewing a decision nor making one refreshes a sign-in. */
export interface Seat {
  account: Pick<Account, 'id' | 'provider' | 'enabled'>
  ready: boolean
  lead: boolean
  allowed: boolean
  compatible: boolean
  stale: boolean
  supply: Supply['state']
  metered: boolean
  occupied: boolean
  last: number
}

function blocked(s: Seat): string | undefined {
  if (!s.account.enabled) return 'Turned off'
  if (s.account.provider === 'operator') return 'Named errands only'
  if (!s.allowed) return 'Attended chats only'
  if (!s.ready) return 'Sign-in not ready'
  if (!s.compatible) return 'Different model or effort'
  if (s.supply === 'out') return 'Allowance exhausted'
  if (s.supply === 'low') return 'Saving the remaining allowance'
  if (s.stale) return 'Allowance reading is old'
  if (s.lead) return 'Reserved for the lead'
  if (s.occupied) return 'Already has work'
  return undefined
}

/**
 * Opt-in placement for one automatic assignment. Never use one account twice
 * concurrently, including when a provider supplies no comparable usage numbers.
 * Rotate equally eligible sign-ins on accepted assignments, never on a preview.
 */
export function placement(seats: Seat[], room: boolean): Placement {
  const rows = seats.map(s => {
    const hold = blocked(s)
    return {
      id: s.account.id, last: s.last, open: !hold && room,
      reason: hold || (!room ? 'Computer at capacity' : s.metered ? 'Available' : 'Available · allowance unknown')
    }
  })
  rows.sort((a, b) => Number(b.open) - Number(a.open) || a.last - b.last)
  return { next: rows.find(r => r.open)?.id, rows: rows.map(({ id, reason, open }) => ({ id, reason, open })) }
}
