// Four places instead of eleven (10.0). docs/four-places.md says where everything of 9.0 is now: this file holds the app's
// own addresses to it, line by line, and scripts/visual/four10.mjs opens every line in the demo. Then the settings: none is
// drawn that the search does not know, none is lost, and each is found by what people really type. Then the eight commands,
// and what was made, by when. Pure: no window, no store.
import fs from 'node:fs'
import { APP_COMMANDS, parseCommand } from '../../src/shared/auto'
import { sheetOf } from '../../src/shared/thing'
import { plain } from '../../src/renderer/src/components/auto/plain'
import { commandRows, SHOWN_COMMANDS } from '../../src/renderer/src/components/chat/composer/commands'
import { madeGroups, saysAll, whenMade } from '../../src/renderer/src/components/home/when-made'
import { findSettings } from '../../src/renderer/src/components/settings/find'
import { settingOf, SETTINGS } from '../../src/renderer/src/components/settings/list'
import { PARTS, SETTINGS_PAGES, settingsAt } from '../../src/renderer/src/components/settings/pages'
import { HOME_PAGES, homePage, MEMORY_PAGES, memoryPage, placeOf, PLACES, WORK_PAGES, workPage, workStep, type CortexTab } from '../../src/renderer/src/lib/places'
import { STAGE_TABS, tabForKey } from '../../src/renderer/src/lib/stage'
import type { View } from '../../src/renderer/src/store'
import type { Ctx } from './ctx'

const UI = 'src/renderer/src'
const read = (file: string): string => fs.readFileSync(file, 'utf8')
const component = (file: string): string => read(`${UI}/components/${file}`)

/** Every place, tab, page of Settings, key and command 9.0 had. Nobody takes a line of the list away without changing this. */
const BEFORE = {
  view: ['chat', 'live', 'team', 'flow', 'result', 'sources', 'memory', 'library', 'now', 'inbox', 'away'],
  tab: ['accounts', 'watches', 'usage'],
  memory: ['notes', 'review', 'graph', 'learned', 'studies'],
  modal: ['connectors'],
  settings: ['General', 'Team', 'Permissions', 'Operator', 'Models and allowance', 'Video review', 'Goals', 'Browser and computer', 'Knowledge', 'Phone and remote', 'On this computer', 'About'],
  key: ['Ctrl+0', 'Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+N', 'Ctrl+,', 'Ctrl+K'],
  command: ['auto', 'direct', 'max', 'quick', 'progress', 'verified', 'goal', 'loop', 'plan', 'council', 'research', 'gocrazy', 'github', 'watch', 'side', 'learn', 'ultra', 'team', 'thorough'],
}

/** Every setting of 9.0 by the name it is kept under. Each can still be changed somewhere in Settings. */
const KEPT = 'autoStage browser chatNotes cleanWorkCopies computer defaultCwd defaultPermission economy fullAccessAsk globalHotkey goalCheck goalRounds handover holdReports idleAccounts keepRunning keepUndo launchAnimation launchAtLogin launchSound leadId lightTalk maxAgents maxPerAgent memoryEnabled noticeCircles notifications parallelWork projectMap protectedHandoffs quickReplies recall reviewCheckpoints showDetails smartModels smartTitles sounds suggestions taskLimits theme vaultNotes vaultPath voice worktreeRoot worktrees yourBrowser'.split(' ')

interface Line { was: string; now: string; way: string; arg: string; on: string }

/** The rows of the list, whichever table they stand in. */
function lines(): Line[] {
  return read('docs/four-places.md')
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*(Was here|-+)/.test(l))
    .map((l) => {
      const [was, now, way, on] = l.split('|').slice(1, -1).map((x) => x.trim().replace(/^`(.*)`$/, '$1'))
      const at = way.indexOf(':')
      return { was, now, way: way.slice(0, at), arg: way.slice(at + 1), on }
    })
}

export default async function four10(c: Ctx): Promise<void> {
  const { check, same } = c
  const list = lines()

  // ───────────── the list is whole ─────────────
  for (const [way, names] of Object.entries(BEFORE)) {
    const there = new Set(list.filter((l) => l.way === way).map((l) => l.arg))
    same(`the list says where every ${way} of before is now`, names.filter((n) => !there.has(n)), [])
  }
  const views = /export type View = ([^\n]+)/.exec(read(`${UI}/store.ts`))![1].match(/'(\w+)'/g)!.map((v) => v.slice(1, -1))
  same('an address nobody wrote down is none: every view of the window is in the list', views.filter((v) => !BEFORE.view.includes(v)), [])
  const ui = fs.readdirSync(UI, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/[\\/]test[\\/]/.test(f)).map((f) => read(`${UI}/${f}`)).join('\n')
  const looked = [...new Set(list.flatMap((l) => l.on.match(/data-[a-z-]+/g) || []))]
  same('what the list says stands on screen is something the window draws', looked.filter((d) => !ui.includes(d)), [])

  // ───────────── every old address leads where the list says ─────────────
  const label = <T extends { value: string; label: string }>(pages: readonly T[], value: string | null): string => pages.find((p) => p.value === value)?.label || ''
  const leads = (l: Line): string => {
    if (l.way === 'view' || l.way === 'key' || (l.way === 'tab' && l.arg === 'watches')) {
      const view = (l.way === 'view' ? l.arg : l.way === 'tab' ? 'inbox' : l.arg === 'Ctrl+N' ? 'chat' : l.arg === 'Ctrl+0' ? HOME_PAGES.find((p) => p.key === '0')!.view : tabForKey(l.arg.at(-1)!) || '') as View
      if (l.way === 'key' && !view) return l.now
      // The start page is the chat with no chat open.
      const chat = l.arg === 'chat' || l.arg === 'Ctrl+N' ? null : 'c'
      const place = placeOf(view, chat)
      if (view === 'away') return PLACES[place]
      return [PLACES[place], place === 'home' ? label(HOME_PAGES, homePage(view, chat)) : place === 'work' ? label(WORK_PAGES, workPage(view)) : ''].filter(Boolean).join(', ')
    }
    if (l.way === 'memory') return `${PLACES.memory}, ${label(MEMORY_PAGES, memoryPage(l.arg as CortexTab))}`
    if (l.way === 'settings' || l.way === 'modal' || l.way === 'tab') {
      const spot = settingsAt(l.arg === 'connectors' ? 'Connectors' : l.arg === 'accounts' ? 'Accounts' : l.arg === 'usage' ? 'Usage' : l.arg)
      if (!spot) return 'nowhere'
      const place = `${PLACES.settings}, ${spot.page}`
      return l.now === place ? place : `${place}, ${spot.more ? 'More' : spot.part}`
    }
    return l.now
  }
  same('every old address, tab, page and key leads where the list says it does', list.filter((l) => !l.now.startsWith(leads(l))).map((l) => `${l.way}:${l.arg} -> ${leads(l)}, not ${l.now}`), [])
  check('and none of them leads nowhere', list.length > 60 && list.every((l) => l.was && l.now && l.way && l.arg && l.on), String(list.length))
  same('Ctrl+0 to 5 are the keys they were', [STAGE_TABS.map((t) => `${t.key} ${t.value}`), HOME_PAGES.flatMap((p) => (p.key ? [`${p.key} ${p.view}`] : []))], [['1 chat', '2 live', '3 result', '4 flow', '5 sources'], ['0 now']])
  same('there are four places, and each has at most three pages', [Object.values(PLACES), HOME_PAGES.length, WORK_PAGES.length, MEMORY_PAGES.length], [['Home', 'The work', 'Memory', 'Settings'], 3, 3, 3])
  same('without a chat an address of the work is Home, never an empty page', (['chat', 'live', 'team', 'flow', 'result', 'sources'] as const).map((v) => homePage(v, null)), Array(6).fill('today'))
  same('beside a chat alone stands one button: what is going on before what came of it, and nothing where there is nothing', [
    workStep({ working: true, result: true, sources: true, worked: true })?.view, workStep({ working: false, result: true, sources: true, worked: true })?.view, workStep({ working: false, result: false, sources: true, worked: true })?.view, workStep({ working: false, result: false, sources: false, worked: true })?.view, workStep({ working: false, result: false, sources: false, worked: false }),
  ], ['live', 'result', 'sources', 'live', null])

  // ───────────── the names of before are gone from the window ─────────────
  const said = ui.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
  same('nothing on screen sends a person to a place that is no more', (said.match(/Mission control|[^\n]{0,30}\b(?:in|Open|open) (?:Cortex|Connectors|the Library|the Inbox)\b[^\n]{0,20}/g) || []), [])

  // ───────────── the settings ─────────────
  same('Settings has five pages, and every setting stands in a part of one', [SETTINGS_PAGES.length, SETTINGS.filter((s) => !PARTS[s.page]?.some((p) => p.part === s.part)).map((s) => s.label)], [5, []])
  const dialogs = component('Dialogs.tsx')
  const rows: Record<string, string> = { OperatorSettings: component('operator/OperatorSettings.tsx') + component('operator/OperatorComputer.tsx'), RemoteSection: component('remote/RemoteSection.tsx'), CortexConnectRows: component('CortexConnect.tsx'), AboutLicences: component('operator/Licences.tsx'), KeyRows: component('settings/Keys.tsx') }
  for (const name of ['TaskLimitRows', 'WorktreeRows', 'WorkCopyRows']) rows[name] = new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}\\n`).exec(dialogs)![0]
  const limits = [...dialogs.slice(dialogs.indexOf('const LIMIT_ROWS'), dialogs.indexOf('function LimitBox')).matchAll(/label: '([^']+)'/g)].map((m) => m[1])
  const login = /const loginLabel = \w+ \? '([^']+)' : '([^']+)'/.exec(dialogs)!.slice(1)
  /** The rows a piece of source draws, by the words on them. */
  const drawn = (source: string): string[] =>
    [...source.matchAll(/<(?:SRow|Row|Found)\b(?:\s+(?:wide|key=\{[^}]*\}))*\s+(?:label|name)=(?:"([^"]+)"|\{(?:`([^`]+)`|(\w+))\})|data-setting="([^"]+)"/g)].flatMap(([, words, pattern, name, own]) => {
      if (name) return name === 'loginLabel' ? login : []
      if (pattern?.startsWith('Task limits: ')) return limits.map((l) => `Task limits: ${l}`)
      if (pattern) return SETTINGS.flatMap((s) => [s.label, ...(s.also || [])]).filter((l) => new RegExp(`^${pattern.replace(/\$\{[^}]*\}/g, '.+')}$`).test(l))
      return [words || own]
    })
  const onPage = new Map<string, Set<string>>()
  for (const [, title, body] of dialogs.matchAll(/<Page title="([^"]+)">([\s\S]*?)\n {8}<\/Page>/g)) {
    const inside = [body, ...Object.entries(rows).flatMap(([name, source]) => (body.includes(`<${name}`) ? [source] : []))]
    onPage.set(title, new Set(inside.flatMap(drawn)))
  }
  same('the five pages of the window are the five of the list', [...onPage.keys()], SETTINGS_PAGES.map((p) => p.id))
  same('no row is drawn that the search does not know', [...onPage].flatMap(([page, labels]) => [...labels].filter((l) => settingOf(l)?.page !== page).map((l) => `${l} (${page})`)), [])
  same('no setting is in the search that is not drawn on its page', SETTINGS.filter((s) => ![s.label, ...(s.also || [])].some((l) => onPage.get(s.page)?.has(l))).map((s) => `${s.label} (${s.page})`), [])
  same('no setting of before is lost: each can still be changed', KEPT.filter((k) => !new RegExp(`\\b${k}\\b`).test([dialogs, ...Object.values(rows), component('settings/WorkCopies.tsx'), component('settings/MediaReview.tsx')].join('\n'))), [])

  // ───────────── every setting is found ─────────────
  const first = (q: string): string => findSettings(q)[0]?.setting.label || ''
  same('every setting is the first found by its own name, and by every other name it has', SETTINGS.flatMap((s) => [s.label, ...(s.also || [])].filter((n) => first(n) !== s.label)), [])
  // What two readers who saw only the names and the line under them would type, about five for each. Written before the
  // search was finished; the second reader's were tried once before anything was changed: 145 of 154 found.
  const asked = JSON.parse(read('scripts/checks/four10-words.json')) as Record<string, string[]>
  same('for every setting it is written down what people type to find it', SETTINGS.filter((s) => (asked[s.label]?.length || 0) < 3).map((s) => s.label), [])
  const tries = Object.entries(asked).flatMap(([name, words]) => words.map((q) => ({ name, q, at: findSettings(q).findIndex((f) => f.setting.label === name) })))
  const share = (n: number): string => `${n} of ${tries.length}`
  const found = tries.filter((t) => t.at >= 0)
  const near = tries.filter((t) => t.at >= 0 && t.at < 3)
  check('what people type finds the setting they mean', found.length >= tries.length * 0.98, share(found.length))
  check('and it is among the first three', near.length >= tries.length * 0.94, share(near.length))
  same('no setting is found by luck: most of what is typed for it leads to it', Object.keys(asked).filter((name) => near.filter((t) => t.name === name).length <= asked[name].length / 2), [])
  same('words that mean no setting find none', ['pancake recipe', 'qwertz', 'zzz'].map((q) => findSettings(q).length), [0, 0, 0])
  same('a slip of the finger does no harm', ['notifcations', 'dark mdoe', 'langauge'].map((q) => first(q)), ['Notifications', 'Appearance', 'Voice'])

  // ───────────── the commands ─────────────
  same('eight commands are shown, and the list says which', [SHOWN_COMMANDS.length, commandRows('').map((r) => r.name), list.filter((l) => l.way === 'command' && l.now === 'shown').map((l) => l.arg).sort()], [8, [...SHOWN_COMMANDS], [...SHOWN_COMMANDS].sort()])
  same('every other one shows as soon as it is typed', APP_COMMANDS.filter((x) => commandRows(x.name)[0]?.name !== x.name).map((x) => x.name), [])
  same('and every one that worked still does', BEFORE.command.filter((x) => !parseCommand(x === 'progress' ? '/progress' : `/${x} the pricing page`)), [])
  same('the other spellings mean what they meant', ['ultra', 'team', 'thorough'].map((x) => { const p = parseCommand(`/${x} go`); return p?.kind === 'mode' ? p.mode : '' }), ['max', 'auto', 'verified'].map((x) => { const p = parseCommand(`/${x} go`); return p?.kind === 'mode' ? p.mode : 'none' }))

  // ───────────── what was made, by when ─────────────
  const now = new Date(2026, 11, 26, 15).getTime()
  const day = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime()
  same('made: by the day, the week from Monday, and then the month', [day(2026, 12, 26, 1), day(2026, 12, 25, 23), day(2026, 12, 21, 0), day(2026, 12, 20, 23), day(2026, 12, 14, 0), day(2026, 12, 13), day(2026, 11, 2), day(2025, 12, 26)].map((t) => whenMade(t, now)), ['Today', 'Yesterday', 'This week', 'Last week', 'Last week', 'December', 'November', 'December 2025'])
  same('made: the newest first, and no head twice', madeGroups([{ at: day(2026, 12, 15) }, { at: day(2026, 12, 26) }, { at: day(2026, 12, 18) }], now).map((g) => [g.when, g.things.length]), [['Today', 1], ['Last week', 2]])
  same('made: every word counts, in any order and without its accents', [saysAll('pricing bakery', 'Pricing page', 'Bäckerei, the bakery'), saysAll('backerei', 'Bäckerei'), saysAll('pricing harbour', 'Pricing page'), saysAll('', 'x')], [true, true, false, true])

  // ───────────── what a small picture or a row says of an answer ─────────────
  const drawnAnswer = 'Three plans.\n\n```ui\n{"type":"stats","items":[{"label":"Plans","value":3}]}\n```\n\nTeam is the one to push.'
  check('a drawn block in an answer is never shown as its data', !/stats|\{/.test(plain(drawnAnswer)) && !(sheetOf(drawnAnswer) || []).some((l) => /stats|\{/.test(l.s)), JSON.stringify([plain(drawnAnswer), sheetOf(drawnAnswer)]))
}
