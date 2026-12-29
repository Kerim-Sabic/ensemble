import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { MemoryStore } from '../../src/main/memory'
import { expired, freshness, freshnessLine, projectCounts, projectNotes } from '../../src/shared/project-memory'

// Project memory over time: notes age with their evidence, an unconfirmed note that is out of date
// stops going into prompts, retired notes never come back in recall, and the window's view of one
// project is searchable by state. Invented content only.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const DAY = 86_400_000
  const now = Date.UTC(2026, 11, 12)
  const note = (o: Partial<Parameters<typeof freshness>[0]> & { days: number }) => ({ title: 't', body: 'b', createdAt: now - o.days * DAY, updatedAt: now - o.days * DAY, ...o })

  // ----- freshness and expiry, pure -----
  same('a preference never ages', freshness(note({ kind: 'preference', trust: 'inferred', days: 900 }), now).state, 'fresh')
  same('a fact ages at 45 days and is stale at 120; one the person confirmed lasts twice as long', [freshness(note({ kind: 'fact', days: 30 }), now).state, freshness(note({ kind: 'fact', days: 60 }), now).state, freshness(note({ kind: 'fact', days: 130 }), now).state, freshness(note({ kind: 'fact', trust: 'user', days: 130 }), now).state], ['fresh', 'aging', 'stale', 'aging'])
  same('only an unconfirmed active note expires; what the person said or a check proved never does', [expired(note({ kind: 'fact', trust: 'inferred', days: 200 }), now), expired(note({ kind: 'fact', trust: 'user', days: 900 }), now), expired(note({ kind: 'fact', trust: 'proven', days: 900 }), now), expired(note({ kind: 'fact', trust: 'inferred', status: 'replaced', days: 200 }), now), expired(note({ kind: 'decision', trust: 'inferred', days: 200 }), now)], [true, false, false, false, false])
  same('the age of a note is the age of its evidence', freshness(note({ kind: 'fact', days: 300, source: { at: now - 10 * DAY } }), now), { state: 'fresh', days: 10 })
  same('the card says it plainly', [freshnessLine(note({ kind: 'fact', trust: 'inferred', days: 200 }), now), freshnessLine(note({ kind: 'fact', trust: 'user', days: 100 }), now), freshnessLine(note({ kind: 'fact', days: 3 }), now)], ['Out of date: recalled last until confirmed', '3 months old', ''])

  // ----- the window's view of one project -----
  const shop = 'C:/work/northwind-shop'
  const site = 'C:/work/harbor-audio-site'
  const ns = [
    { ...note({ days: 1 }), title: 'Checkout uses Stripe', body: 'Payments go through the hosted checkout.', scope: 'c:/work/northwind-shop', status: 'active' as const, kind: 'decision' as const },
    { ...note({ days: 2 }), title: 'Old payment provider', body: 'Payments went through the legacy gateway.', scope: 'c:/work/northwind-shop', status: 'replaced' as const, kind: 'fact' as const },
    { ...note({ days: 2 }), title: 'Prefer pnpm', body: 'Always pnpm, never npm.', scope: null, status: 'active' as const, kind: 'preference' as const },
    { ...note({ days: 3 }), title: 'Hero image size', body: '1600 by 900.', scope: 'c:/work/harbor-audio-site', status: 'active' as const, kind: 'fact' as const },
    { ...note({ days: 4 }), title: 'Ship on Fridays?', body: 'Releases go out on Fridays.', scope: 'c:/work/northwind-shop', status: 'waiting' as const, kind: 'decision' as const, source: { quote: 'we ship fridays' } },
  ]
  const titles = (o: Parameters<typeof projectNotes>[1]): string[] => projectNotes(ns, o).map((n) => n.title)
  same("this project: its own notes and the general ones, not another project's, not retired", titles({ project: shop, show: 'current' }), ['Checkout uses Stripe', 'Prefer pnpm', 'Ship on Fridays?'])
  same('retired notes are listed only when asked for', titles({ project: shop, show: 'retired' }), ['Old payment provider'])
  same('search matches every word, in the title, the body or the words it rests on', [titles({ project: 'all', show: 'current', query: 'payments hosted' }), titles({ project: shop, show: 'all', query: 'fridays' }), titles({ project: site, show: 'current', query: 'payments' })], [['Checkout uses Stripe'], ['Ship on Fridays?'], []])
  same('the summary counts', projectCounts(ns, shop, now), { inUse: 2, waiting: 1, retired: 1, outOfDate: 0 })
  same('even a forgotten marker stays in its own project', projectNotes([{ ...ns[0], status: 'forgotten' }], { project: site, show: 'all' }), [])

  // ----- the store: what prompts and recall get -----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-project57-'))
  try {
    const store = new MemoryStore(dir, () => {})
    const fresh = store.save({ title: 'Checkout uses Stripe', body: 'Payments go through the hosted checkout.', kind: 'decision', scope: shop, trust: 'user', source: { by: 'you', at: Date.now() } }, 'you')
    const stale = store.save({ title: 'Staging server', body: 'Payments are tested on the staging server at port 8080.', kind: 'fact', scope: shop, trust: 'inferred', source: { by: 'review', at: Date.now() - 200 * DAY, quote: 'staging is on 8080' } }, 'review')
    const later = store.save({ title: 'Legacy gateway', body: 'Payments use the legacy gateway.', kind: 'fact', scope: shop, trust: 'user', source: { by: 'you', at: Date.now() } }, 'you')
    const ids = (): string[] => store.core({ scope: shop, about: 'payments checkout' }).picked.map((n) => n.id)
    check('prompts carry the confirmed decision and never an unconfirmed note (unchanged rule)', ids().includes(fresh.id) && !ids().includes(stale.id), JSON.stringify(ids()))
    const hits = store.search('payments', 8, { scope: shop }).map((n) => n.id)
    const current = store.save({ title: 'Test accounts', body: 'Staging server', kind: 'fact', scope: shop, trust: 'inferred', source: { by: 'review', at: Date.now() } }, 'review')
    same('a fresh body match outranks an expired exact title before limiting results', store.search('Staging server', 1, { scope: shop }).map(n => n.id), [current.id])
    const agentOne = store.searchText('Staging server', { limit: 1, scope: shop })
    const agentAll = store.searchText('Staging server', { limit: 8, scope: shop })
    check('agent searchText returns current first before slicing and omits expired from limit 1', agentOne.startsWith(`${current.id} · `) && !agentOne.includes(stale.id), agentOne)
    check('agent searchText labels uncertainty and expiry clearly', agentAll.indexOf(current.id) >= 0 && agentAll.indexOf(current.id) < agentAll.indexOf(stale.id) && agentAll.includes('not confirmed · expired · Staging server') && agentAll.includes('Out of date: recalled last until confirmed'), agentAll)
    check('search still finds the out-of-date note, after every current one', hits.includes(stale.id) && hits.indexOf(stale.id) === hits.length - 1, JSON.stringify(hits))
    check('retiring a note takes it out of recall and prompts', store.retire(later.id, 'superseded by the hosted checkout') && !store.search('legacy gateway', 8, { scope: shop }).some((n) => n.id === later.id) && !ids().includes(later.id))
    same('it is kept, marked replaced, with why', [store.get(later.id)?.status, store.get(later.id)?.versions?.at(-1)?.why], ['replaced', 'superseded by the hosted checkout'])
    const back = store.undo(later.id)
    check('Restore brings it back into recall', back?.status === 'active' && store.search('legacy gateway', 8, { scope: shop }).some((n) => n.id === later.id))
    check("a note scoped to another project is never recalled here", !store.search('payments', 8, { scope: site }).some((n) => n.scope))

    // ----- explicit project opt-in across nested folders, sibling protection, global preferences -----
    const globalPref = store.save({ title: 'Use pnpm', body: 'Always use pnpm across every repo.', kind: 'preference', scope: null, trust: 'user', source: { by: 'you', at: Date.now() } }, 'you')
    const shopChild = `${shop}/src/checkout`
    const shopSiblingPrefix = `${shop}-admin`
    check('without opt-in, child folders do not inherit parent notes while global preferences remain', !store.search('payments', 8, { scope: shopChild }).some((n) => n.id === fresh.id) && store.core({ scope: shopChild }).picked.some((n) => n.id === globalPref.id))
    store.setProjectScopes([shop])
    check('with opt-in, nested folder sees root notes and global preferences while sibling prefix and other projects stay isolated',
      store.search('payments', 8, { scope: shopChild }).some((n) => n.id === fresh.id) &&
      store.core({ scope: shopChild, about: 'payments checkout' }).picked.some((n) => n.id === fresh.id) &&
      store.core({ scope: shopChild }).picked.some((n) => n.id === globalPref.id) &&
      !store.search('payments', 8, { scope: shopSiblingPrefix }).some((n) => n.scope) &&
      !store.search('payments', 8, { scope: site }).some((n) => n.scope),
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
