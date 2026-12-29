import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { MemoryStore } from '../../src/main/memory'
import { chooseCore, formatMemorySearch, rankNotes } from '../../src/shared/memory'
import { expired, freshness, projectCounts, projectFilterScopes, projectNotes, resolveSelectedProject } from '../../src/shared/project-memory'
import {
  addProjectScope,
  addProjectSubfolder,
  normalizeProjectRoot,
  normalizeProjectScopes,
  parentScopeAfterRemoval,
  readProjectScopes,
  removeProjectScope,
  removeProjectSubfolder,
  resolveProjectScope,
  sameProjectScope,
  scopeIncludes,
  scopeKey,
  setProjectScopeMode,
  type ProjectScopeRule,
} from '../../src/shared/project-scope'

// Regression checks for current memory ranking (expired/stale unconfirmed demoted before slice,
// explicit uncertainty and expiry labels, consistent core recall) and explicit opt-in project
// scoping across nested folders with sibling, prefix-trap, traversal and monorepo isolation.
// Fictional content only.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const DAY = 86_400_000
  const now = Date.UTC(2026, 11, 29)
  const mono = 'd:/mono'
  const shop = 'd:/mono/apps/shop'
  const shopSrc = 'd:/mono/apps/shop/src'
  const shopUi = 'd:/mono/apps/shop/packages/ui'
  const shopUiKit = 'd:/mono/apps/shop/packages/ui-kit'
  const shopTests = 'd:/mono/apps/shop/tests'
  const shopVendor = 'd:/mono/apps/shop/vendor/other'
  const shopAdmin = 'd:/mono/apps/shop-admin'
  const billing = 'd:/mono/apps/billing'
  const secret = 'd:/mono/apps/secret'

  // ----- 1. Expiry demotion before slice & explicit uncertainty/expiry labels -----
  const mk = (id: string, o: Record<string, unknown> & { days: number }) => ({
    id,
    title: 'Note',
    body: 'Body',
    author: 'review',
    kind: 'fact' as const,
    trust: 'inferred' as const,
    status: 'active' as const,
    scope: shop,
    createdAt: now - o.days * DAY,
    updatedAt: now - o.days * DAY,
    source: { by: 'review', at: now - o.days * DAY },
    ...o,
  })

  const expiredExact = mk('older', { title: 'Staging server', body: 'Retired port 8080.', days: 200 })
  const currentBody = mk('current', { title: 'Test accounts', body: 'Staging server uses port 9080.', days: 2 })
  const confirmedOld = mk('confirmed-old', { title: 'Staging server TLS', body: 'Staging server enforces TLS 1.3.', trust: 'user', days: 300 })
  const waitingStale = mk('waiting-stale', { title: 'Staging server draft', body: 'Staging server canary flag.', trust: 'inferred', status: 'waiting', days: 180 })
  const outsideCur = mk('outside-cur', { title: 'Outside staging note', body: 'Staging server mentioned in docs.', trust: 'outside', days: 5 })
  const outsideExp = mk('outside-exp', { title: 'Staging server', body: 'Old outside staging server page.', trust: 'outside', days: 180 })
  const waitingUser = mk('waiting-user', { title: 'Staging server rule', body: 'Always deploy staging server first.', trust: 'user', status: 'waiting', source: { by: 'agent', chatTitle: 'Deploy', quote: 'deploy staging server first', at: now - 2 * DAY }, days: 2 })

  check('expiry fixture states', expired(expiredExact, now) && !expired(currentBody, now) && !expired(confirmedOld, now) && expired(outsideExp, now) && !expired(outsideCur, now))

  const ranked = rankNotes([expiredExact, currentBody], 'Staging server', { scope: shop, now })
  same('rankNotes puts current body match before expired exact title match', ranked.map((h) => h.note.id), ['current', 'older'])
  same('rankNotes carries expired, uncertain and freshness flags', [ranked[0].expired, ranked[0].uncertain, ranked[1].expired, ranked[1].uncertain, ranked[1].freshness.state], [false, true, true, true, 'stale'])
  same('core recall excludes both unconfirmed notes', chooseCore([expiredExact, currentBody], { scope: shop, about: 'Staging server' }).picked.length, 0)

  // Fill 8 current matches + 1 expired exact-title match; limit=8 must drop expired BEFORE slicing.
  const eightCurrent = Array.from({ length: 8 }, (_, i) => mk(`cur-${i}`, { title: `Runbook ${i}`, body: 'Staging server setup note.', days: i + 1 }))
  const top8 = rankNotes([expiredExact, ...eightCurrent], 'Staging server', { scope: shop, now }).slice(0, 8)
  check('8 current matches push expired exact-title match past limit 8', top8.length === 8 && top8.every((h) => !h.expired && h.note.id !== 'older'), top8.map((h) => h.note.id).join(','))

  // Stale waiting unconfirmed note is demoted below current unconfirmed notes too.
  const mixed = rankNotes([expiredExact, waitingStale, outsideExp, currentBody, outsideCur, confirmedOld], 'Staging server', { scope: shop, now })
  const demotedStart = mixed.findIndex((h) => h.expired || (h.uncertain && h.freshness.state === 'stale'))
  check('all current notes precede all expired or stale-waiting unconfirmed notes', demotedStart === 3 && mixed.slice(0, 3).every((h) => !h.expired && !(h.uncertain && h.freshness.state === 'stale')) && mixed.slice(3).map((h) => h.note.id).sort().join(',') === 'older,outside-exp,waiting-stale', mixed.map((h) => h.note.id).join(','))

  const formatted = formatMemorySearch(mixed, { now, nameOf: () => 'Agent' })
  check('formatted output labels confirmed stale without expired', formatted.includes('confirmed-old · fact · out of date · Staging server TLS') && !formatted.includes('confirmed-old · fact · expired') && formatted.includes('check it still holds'))
  check('formatted output labels active inferred current as not confirmed only', formatted.includes('current · fact · not confirmed · Test accounts'))
  check('formatted output labels active inferred expired clearly', formatted.includes('older · fact · not confirmed · expired · Staging server') && formatted.includes('Out of date: recalled last until confirmed'))
  check('formatted output labels waiting stale as not confirmed and out of date', formatted.includes('waiting-stale · fact · not confirmed · out of date · Staging server draft'))
  check('formatted output labels outside content current and expired', formatted.includes('outside-cur · fact · not confirmed · outside content · Outside staging note') && formatted.includes('outside-exp · fact · not confirmed · outside content · expired · Staging server'))
  const waitingUserText = formatMemorySearch([waitingUser], { now })
  check('waiting trust=user note with quote does not contradict not confirmed with You said this', waitingUserText.includes('waiting-user · fact · not confirmed · Staging server rule') && waitingUserText.includes('Waiting for your yes.') && !waitingUserText.includes('You said this'), waitingUserText)
  check('outside content never enters core instructions', !chooseCore([outsideCur, outsideExp, confirmedOld], { scope: shop, about: 'Staging server' }).picked.some((n) => n.trust === 'outside'))

  // Evidence age consistency in rankNotes (old source.at beats recent updatedAt).
  const oldEvidence = mk('old-ev', { title: 'Staging server', body: 'Staging server', updatedAt: now, source: { by: 'review', at: now - 200 * DAY }, days: 0 })
  same('evidenceAt governs demotion even when updatedAt is fresh', rankNotes([oldEvidence, currentBody], 'Staging server', { scope: shop, now }).map((h) => h.note.id), ['current', 'old-ev'])
  const epochEvidence = mk('epoch-ev', { title: 'Staging server epoch', body: 'Staging server', updatedAt: now, source: { by: 'review', at: 0 }, days: 0 })
  same('source.at = 0 does not fall through to fresh updatedAt', [freshness(epochEvidence, now).state, expired(epochEvidence, now)], ['stale', true])
  same('freshness confirmed old is stale without expiring', [freshness(confirmedOld, now).state, expired(confirmedOld, now)], ['stale', false])
  const waitingUserStale = mk('waiting-user-stale', { title: 'Staging server', body: 'Staging server waiting user note.', trust: 'user', status: 'waiting', days: 130 })
  const activeUserAging = mk('active-user-aging', { title: 'Staging server notes', body: 'Staging server active user note.', trust: 'user', status: 'active', days: 130 })
  same('waiting trust=user uses unconfirmed threshold (k=1) and is demoted behind current notes', [
    freshness(waitingUserStale, now).state,
    freshness(activeUserAging, now).state,
    rankNotes([waitingUserStale, activeUserAging], 'Staging server', { scope: shop, now }).map((h) => h.note.id),
  ], ['stale', 'aging', ['active-user-aging', 'waiting-user-stale']])

  // ----- 2. Path normalization, root validation & fail-closed rules -----
  same('scopeKey resolves dot segments, UNC slashes and POSIX case', [
    scopeKey('D:\\Mono\\Apps\\shop\\..\\shop-admin\\'),
    scopeKey('/srv/apps/./shop//src/'),
    scopeKey('/src/Shop'),
    scopeKey('/src/shop'),
    scopeKey('//Server//Share/Proj/../Other/'),
    scopeKey('//host//share/project'),
    scopeKey('/'),
    scopeKey('   '),
  ], ['d:/mono/apps/shop-admin', '/srv/apps/shop/src', '/src/Shop', '/src/shop', '//server/share/other', '//host/share/project', null, null])

  check('POSIX paths with different case never collide and invalid scopes never become global',
    !sameProjectScope('/src/Shop', '/src/shop', ['/src/Shop']) &&
    !scopeIncludes('/', shop, [{ root: shop }]) &&
    !scopeIncludes('//badhost/', shop, [{ root: shop }]) &&
    scopeIncludes('//host//share/project', '//host/share/project/sub', ['//host//share/project']),
  )

  same('normalizeProjectRoot rejects filesystem roots and relative paths', [
    normalizeProjectRoot('/'),
    normalizeProjectRoot('C:/'),
    normalizeProjectRoot('C:'),
    normalizeProjectRoot('//server/share'),
    normalizeProjectRoot('apps/shop'),
    normalizeProjectRoot('../shop'),
    normalizeProjectRoot('D:/mono/apps/shop/'),
    normalizeProjectRoot('//Server/Share/Project'),
    normalizeProjectRoot('/home/dev/project'),
  ], [null, null, null, null, null, null, 'd:/mono/apps/shop', '//server/share/project', '/home/dev/project'])

  check('addProjectScope rejects drive root', !addProjectScope([], 'C:/').ok)
  check('addProjectSubfolder rejects sibling, parent, drive-relative and equal-to-root',
    !addProjectSubfolder([shop], shop, shopAdmin).ok &&
    !addProjectSubfolder([shop], shop, mono).ok &&
    !addProjectSubfolder([shop], shop, 'd:src').ok &&
    !addProjectSubfolder([shop], shop, shop).ok &&
    !addProjectSubfolder([shop], shop, `${shop}/../billing`).ok,
  )

  const escapedInclude = normalizeProjectScopes([{ root: shop, include: ['../billing', '.', shop, 'd:/mono/apps/shop-admin'] }])
  same('invalid include entries fail closed to empty array (root only)', escapedInclude, [{ root: shop, include: [] }])
  same('non-array include fails closed to empty array', normalizeProjectScopes([{ root: shop, include: 'src' as unknown as string[] }]), [{ root: shop, include: [] }])
  same('duplicate roots keep the more explicit restriction', normalizeProjectScopes([{ root: shop, include: ['src'] }, shop]), [{ root: shop, include: [shopSrc] }])
  same('duplicate restricted rules intersect instead of unioning (fail-closed)', [
    normalizeProjectScopes([{ root: shop, include: [] }, { root: shop, include: ['src'] }]),
    normalizeProjectScopes([{ root: shop, include: ['packages'] }, { root: shop, include: ['packages/ui'] }]),
    normalizeProjectScopes([{ root: shop, include: ['src'] }, { root: shop, include: ['tests'] }]),
  ], [
    [{ root: shop, include: [] }],
    [{ root: shop, include: [shopUi] }],
    [{ root: shop, include: [] }],
  ])

  const addedSub = addProjectSubfolder([shop], shop, 'packages/ui')
  check('addProjectSubfolder switches to selected mode with validated relative subfolder', addedSub.ok && JSON.stringify(addedSub.scopes) === JSON.stringify([{ root: shop, include: [shopUi] }]))
  const removedLast = removeProjectSubfolder(addedSub.ok ? addedSub.scopes : [], shop, shopUi)
  same('removing the last selected subfolder fails closed to root only', removedLast, [{ root: shop, include: [] }])
  same('setProjectScopeMode restores all-subfolders explicitly', setProjectScopeMode(removedLast, shop, 'all-subfolders'), [{ root: shop }])
  same('removeProjectScope drops rule cleanly', removeProjectScope([{ root: shop }], shop), [])
  same('readProjectScopes safely reads untrusted settings', [readProjectScopes(null), readProjectScopes({}), readProjectScopes({ memoryProjectScopes: ['/', shop, { root: shop, include: ['src', '../billing'] }] })], [[], [], [{ root: shop, include: [shopSrc] }]])

  // ----- 3. Deepest root, selective nested folders, sibling & monorepo bleed protection -----
  const allShop: ProjectScopeRule[] = [{ root: shop }]
  same('resolveProjectScope default is exact', resolveProjectScope(shopSrc, []), shopSrc)
  same('resolveProjectScope with opted-in root shares nested folders only', [
    resolveProjectScope(shop, allShop),
    resolveProjectScope(shopSrc, allShop),
    resolveProjectScope(shopUi, allShop),
    resolveProjectScope(shopAdmin, allShop),
    resolveProjectScope(billing, allShop),
    resolveProjectScope(mono, allShop),
    resolveProjectScope('d:/mono/apps/shop/../shop-admin', allShop),
  ], [shop, shop, shop, shopAdmin, billing, mono, shopAdmin])

  const selectedShop: ProjectScopeRule[] = normalizeProjectScopes([{ root: shop, include: ['packages/ui', 'src'] }])
  same('selective nested folders share only inside included subtrees without prefix bleed', [
    resolveProjectScope(shop, selectedShop),
    resolveProjectScope(`${shopSrc}/deep`, selectedShop),
    resolveProjectScope(`${shopUi}/tokens`, selectedShop),
    resolveProjectScope(shopUiKit, selectedShop),
    resolveProjectScope(shopVendor, selectedShop),
  ], [shop, shop, shop, shopUiKit, shopVendor])

  const nestedRoots: ProjectScopeRule[] = normalizeProjectScopes([mono, { root: secret, include: ['src'] }])
  same('deepest opted-in root wins and excluded nested folder does not fall back to outer parent', [
    resolveProjectScope(`${secret}/src/api`, nestedRoots),
    resolveProjectScope(`${secret}/docs`, nestedRoots),
    resolveProjectScope(shop, nestedRoots),
  ], [secret, `${secret}/docs`, mono])
  same('parentScopeAfterRemoval warns only when removing an inner root exposes an outer opted-in parent', [
    parentScopeAfterRemoval(nestedRoots, secret),
    parentScopeAfterRemoval(normalizeProjectScopes([{ root: mono, include: ['apps/billing'] }, { root: secret, include: [] }]), secret),
    parentScopeAfterRemoval([{ root: secret, include: [] }], secret),
  ], [mono, null, null])

  check('global preferences always match any project scope', scopeIncludes(null, shopSrc, selectedShop) && scopeIncludes(undefined, shopAdmin, allShop) && !sameProjectScope(shop, shopAdmin, allShop))

  // ----- 4. MemoryStore dynamic callback, zero mutation of stored notes, projectNotes/projectCounts -----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-memory-scope-'))
  try {
    const settings: { memoryProjectScopes: ProjectScopeRule[] } = { memoryProjectScopes: [] }
    const store = new MemoryStore(dir, () => {}, { projectScopes: () => settings.memoryProjectScopes })
    const gPref = store.save({ title: 'Reply style', body: 'Use concise bullet points.', kind: 'preference', scope: null, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const rootDecision = store.save({ title: 'Shop router', body: 'Shop uses Vite Router.', kind: 'decision', scope: shop, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const monoNote = store.save({ title: 'Mono CI', body: 'Monorepo runs nightly checks.', kind: 'fact', scope: mono, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const testNote = store.save({ title: 'Shop test runner', body: 'Shop tests use Vitest.', kind: 'decision', scope: shopTests, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const adminNote = store.save({ title: 'Admin router', body: 'Admin uses Next Router.', kind: 'decision', scope: shopAdmin, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const billingNote = store.save({ title: 'Billing router', body: 'Billing uses Hash Router.', kind: 'decision', scope: billing, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const retiredShop = store.save({ title: 'Shop legacy router', body: 'Shop used old router.', kind: 'fact', scope: shop, trust: 'inferred', source: { by: 'review', at: now - 200 * DAY } }, 'review')
    store.retire(retiredShop.id, 'replace fixture')
    const staleShopFact = store.save({ title: 'Vite Router legacy', body: 'Old router flag.', kind: 'fact', scope: shop, trust: 'inferred', source: { by: 'review', at: now - 200 * DAY } }, 'review')

    const diskBefore = fs.readFileSync(path.join(dir, 'memory.json'), 'utf8')
    const testScopeBefore = store.get(testNote.id)?.scope

    // Default (no opt-in)
    check('default exact scope: child misses parent and sibling, keeps global preference',
      !store.core({ scope: shopSrc, about: 'router' }).picked.some((n) => n.id === rootDecision.id) &&
      store.core({ scope: shopSrc }).picked.some((n) => n.id === gPref.id) &&
      store.search('router', 8, { scope: shopSrc }).every((n) => !n.scope),
    )

    // Opt in shop (all subfolders) dynamically via settings callback
    settings.memoryProjectScopes = [{ root: shop }]
    const childCoreIds = store.core({ scope: shopSrc, about: 'router vitest' }).picked.map((n) => n.id)
    check('opted-in root shares root and pre-existing subfolder notes in core and keeps global pref',
      childCoreIds.includes(rootDecision.id) && childCoreIds.includes(testNote.id) && childCoreIds.includes(gPref.id) && !childCoreIds.includes(monoNote.id) && !childCoreIds.includes(adminNote.id) && !childCoreIds.includes(billingNote.id),
      JSON.stringify(childCoreIds),
    )
    const childSearchText = store.searchText('Vite Router', { scope: shopSrc, now })
    check('opted-in searchText returns confirmed root note ahead of expired subfolder/root unconfirmed note',
      childSearchText.indexOf(rootDecision.id) >= 0 &&
      childSearchText.indexOf(rootDecision.id) < childSearchText.indexOf(staleShopFact.id) &&
      childSearchText.includes('not confirmed · expired · Vite Router legacy'),
      childSearchText,
    )
    check('sibling prefix, adjacent sibling, traversal and monorepo parent stay isolated',
      !store.search('router', 8, { scope: shopAdmin }).some((n) => n.id === rootDecision.id || n.id === testNote.id) &&
      !store.search('router', 8, { scope: billing }).some((n) => n.id === rootDecision.id) &&
      !store.search('router', 8, { scope: 'd:/mono/apps/shop/../shop-admin' }).some((n) => n.id === rootDecision.id) &&
      !store.search('router', 8, { scope: mono }).some((n) => n.id === rootDecision.id),
    )

    // Narrow to selected subfolders only
    settings.memoryProjectScopes = normalizeProjectScopes([{ root: shop, include: ['src', 'packages/ui'] }])
    check('narrowing opt-in to selected subfolders excludes unchosen subfolder immediately',
      store.search('router', 8, { scope: `${shopUi}/tokens` }).some((n) => n.id === rootDecision.id) &&
      !store.search('router', 8, { scope: shopUiKit }).some((n) => n.id === rootDecision.id) &&
      !store.search('router', 8, { scope: shopTests }).some((n) => n.id === rootDecision.id),
    )

    // Opt back out
    settings.memoryProjectScopes = []
    check('opting back out immediately restores exact folder isolation',
      !store.search('router', 8, { scope: shopSrc }).some((n) => n.id === rootDecision.id) &&
      store.search('vitest', 8, { scope: shopTests }).some((n) => n.id === testNote.id),
    )

    // Existing stored notes on disk were never mutated by scoping toggles.
    same('stored note scopes and memory.json are untouched by opt-in toggles', [store.get(testNote.id)?.scope, fs.readFileSync(path.join(dir, 'memory.json'), 'utf8') === diskBefore], [testScopeBefore, true])

    // Write-time scope preservation across opt-in/opt-out (MemCritic repro):
    // Save Style in x, opt into root, save Style in y, opt out -> distinct IDs, exact scopes preserved.
    const storeRoot = 'd:/store'
    const storeX = 'd:/store/x'
    const storeY = 'd:/store/y'
    const styleX = store.save({ title: 'Style', body: 'X uses single quotes.', kind: 'preference', scope: storeX, trust: 'user', source: { by: 'you', at: now } }, 'you')
    settings.memoryProjectScopes = [{ root: storeRoot }]
    const styleY = store.save({ title: 'Style', body: 'Y uses double quotes.', kind: 'preference', scope: storeY, trust: 'user', source: { by: 'you', at: now } }, 'you')
    const groupedIds = store.search('Style', 8, { scope: storeX }).map((n) => n.id)
    check('while opted in, reads group both x and y without merging writes', styleX.id !== styleY.id && groupedIds.includes(styleX.id) && groupedIds.includes(styleY.id) && groupedIds.includes(gPref.id) && store.get(styleX.id)?.scope === storeX && store.get(styleY.id)?.scope === storeY, JSON.stringify(groupedIds))
    settings.memoryProjectScopes = []
    same('after opting out, exact scopes and counts for x, y and root stay intact (1, 1, 0)', [
      store.search('Style', 8, { scope: storeX }).filter((n) => n.scope === storeX).length,
      store.search('Style', 8, { scope: storeY }).filter((n) => n.scope === storeY).length,
      store.search('Style', 8, { scope: storeRoot }).filter((n) => n.scope === storeRoot).length,
    ], [1, 1, 0])

    // projectNotes & projectCounts honor optional projectScopes
    const scopedRules: ProjectScopeRule[] = [{ root: shop }]
    const pnTitles = projectNotes(store.live(), { project: shopSrc, show: 'current', projectScopes: scopedRules }).map((n) => n.title)
    check('projectNotes with projectScopes includes root, nested and global notes while excluding siblings and monorepo parent',
      pnTitles.includes('Shop router') && pnTitles.includes('Shop test runner') && pnTitles.includes('Reply style') && !pnTitles.includes('Admin router') && !pnTitles.includes('Mono CI'),
      JSON.stringify(pnTitles),
    )
    same('projectCounts with projectScopes counts expired notes cleanly', projectCounts(store.live(), shopSrc, now, scopedRules), { inUse: 3, waiting: 0, retired: 1, outOfDate: 1 })

    // Invalid non-empty scopes must never become null/global on save.
    const badRoot = store.save({ title: 'Bad root note', body: 'Should stay invalid-scoped, never global.', kind: 'fact', scope: '/', trust: 'user', source: { by: 'you', at: now } }, 'you')
    const badTrav = store.save({ title: 'Bad traversal note', body: 'Should stay invalid-scoped, never global.', kind: 'fact', scope: '/project/..', trust: 'user', source: { by: 'you', at: now } }, 'you')
    check('invalid non-empty scopes never turn global or leak into unrelated projects',
      badRoot.scope !== null && badTrav.scope !== null &&
      !store.search('invalid-scoped', 8, { scope: billing }).length &&
      !projectNotes([badRoot, badTrav], { project: 'everywhere', show: 'current' }).length,
      JSON.stringify([badRoot.scope, badTrav.scope]),
    )

    // Scope-only and trust-only edits must persist and create a version snapshot.
    const inferred = store.save({ title: 'Cache TTL', body: 'Use 60s TTL.', kind: 'fact', scope: shopSrc, trust: 'inferred', source: { by: 'review', at: now - 200 * DAY } }, 'review')
    const scopeEdited = store.save({ id: inferred.id, title: 'Cache TTL', body: 'Use 60s TTL.', kind: 'fact', scope: shop, trust: 'inferred', source: { by: 'you', at: now } }, 'you')
    const trustEdited = store.save({ id: inferred.id, title: 'Cache TTL', body: 'Use 60s TTL.', kind: 'fact', scope: shop, trust: 'user', source: { by: 'you', at: now } }, 'you')
    same('scope-only and trust-only edits persist and snapshot versions', [scopeEdited.scope, trustEdited.trust, (trustEdited.versions || []).length], [shop, 'user', 2])

    // LearnedFeed filter helpers group nested folders under opted-in roots and remap cleanly on toggle.
    const optInScopes = projectFilterScopes([rootDecision, testNote, adminNote, gPref], scopedRules)
    same('projectFilterScopes groups nested folders under opted-in root without siblings', optInScopes, [shop, shopAdmin])
    same('resolveSelectedProject remaps nested selection to opted-in root and falls back to all after opt-out', [
      resolveSelectedProject(shopTests, optInScopes, scopedRules),
      resolveSelectedProject(shop, projectFilterScopes([testNote], []), []),
      resolveSelectedProject('everywhere', optInScopes, scopedRules),
    ], [shop, 'all', 'everywhere'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
