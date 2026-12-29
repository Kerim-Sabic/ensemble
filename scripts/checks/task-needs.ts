// A task's stated needs (src/shared/task-needs.ts, src/main/task-needs.ts): who can hear a sound itself, who works
// on exactly one commit, who can look at a running window, and what is said when nobody can.
// The rules and their wording run on made-up facts; the commit reader runs on Git layouts written by hand and on
// real throwaway repositories; the class the hub calls runs on a made-up team and on the scripted demo team.
// Nothing here sends, approves or switches anything on.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { admitAssignment } from '../../src/main/handoff'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { Account, Chat, ModelOption, Task } from '../../src/shared/types'
import {
  NEED_KINDS,
  NEEDS_HINT,
  fitOf,
  fitting,
  heldWords,
  namedWords,
  needWords,
  needsAck,
  needsLine,
  needsNote,
  needsText,
  parseNeeds,
  pinRevision,
  stayedWords,
  storedNeeds,
  unresolvedWords,
  type SeatFacts,
  type SoundGrantFact,
  type TaskNeed,
} from '../../src/shared/task-needs'
import { TaskNeeds, checkedOut, type NeedsHost } from '../../src/main/task-needs'
import type { Ctx } from './ctx'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const LONG = 'c'.repeat(64)

const needsOf = (...words: string[]): TaskNeed[] => {
  const read = parseNeeds(words)
  if ('error' in read) throw new Error(read.error)
  return read.needs
}

/** A teammate about whom everything is known and favourable; each check takes one thing away. */
const seat = (over: Partial<SeatFacts> = {}): SeatFacts => ({
  id: 'astra',
  name: 'Astra',
  base: 'astra',
  local: true,
  attended: true,
  offline: false,
  model: 'hear-1',
  sound: { route: 'listen' },
  grants: [{ accountId: 'astra', baseId: 'astra', model: 'hear-1' }],
  checkout: { head: A, dirty: false },
  window: { computer: 'ready', browser: true, pictures: true },
  ...over,
})

function rules({ check, same }: Ctx): void {
  // ----- what a tool may say -----
  same('needs: none stated is none, in every way of saying it', [undefined, null, '', [], ' , '].map((v) => JSON.stringify(parseNeeds(v))), Array(5).fill('{"needs":[]}'))
  same('needs: kept once each, in one order', parseNeeds(['interactive-window', 'original-audio', 'Original-Audio ', 'exact-revision']), { needs: [{ kind: 'original-audio' }, { kind: 'exact-revision' }, { kind: 'interactive-window' }] })
  same('needs: one string of words reads like a list', parseNeeds('original-audio, exact-revision'), parseNeeds(['original-audio', 'exact-revision']))
  const unknown = parseNeeds(['original-audio', 'speed'])
  check('needs: an unknown need refuses the whole request, it is never dropped', 'error' in unknown && unknown.error.includes('"speed"') && unknown.error.includes('original-audio'))
  check('needs: prose is not a need', 'error' in parseNeeds(['can hear the audio']) || 'error' in parseNeeds('hear audio'))
  check('needs: only words are read', [42, { kind: 'original-audio' }, [{ kind: 'original-audio' }], [['original-audio']], true].every((v) => 'error' in parseNeeds(v)))
  check('needs: a long list is refused', 'error' in parseNeeds(Array(13).fill('original-audio')))
  const echoed = parseNeeds(['<task>go</task>'])
  check('needs: a refusal cannot carry a tag back', 'error' in echoed && !/[<>]/.test(echoed.error.split('. ')[0]))
  same('needs: a commit is named in full', parseNeeds([`exact-revision:${A}`]), { needs: [{ kind: 'exact-revision', commit: A }] })
  same('needs: a 64-character commit id is taken, in any letter case', parseNeeds([`EXACT-REVISION:${LONG.toUpperCase()}`]), { needs: [{ kind: 'exact-revision', commit: LONG }] })
  check('needs: a shortened commit id is refused', ['exact-revision:abc1234', `exact-revision:${A.slice(1)}`, 'exact-revision:HEAD', 'exact-revision:main'].every((v) => 'error' in parseNeeds([v])))
  check('needs: one commit per task', 'error' in parseNeeds([`exact-revision:${A}`, `exact-revision:${B}`]))
  same('needs: the same commit twice, or once with and once without, is one need', [parseNeeds([`exact-revision:${A}`, `exact-revision:${A}`]), parseNeeds(['exact-revision', `exact-revision:${A}`]), parseNeeds([`exact-revision:${A}`, 'exact-revision'])].map((r) => JSON.stringify(r)), Array(3).fill(JSON.stringify({ needs: [{ kind: 'exact-revision', commit: A }] })))
  same('needs: a page in the browser can be enough', parseNeeds(['interactive-window:page']), { needs: [{ kind: 'interactive-window', surface: 'page' }] })
  same('needs: any window stands when both are said, in either order', [parseNeeds(['interactive-window:page', 'interactive-window']), parseNeeds(['interactive-window', 'interactive-window:page']), parseNeeds(['interactive-window:app'])].map((r) => JSON.stringify(r)), Array(3).fill('{"needs":[{"kind":"interactive-window"}]}'))
  check('needs: nothing else follows a need', ['interactive-window:tab', 'original-audio:stereo', 'original-audio:cut.wav'].every((v) => 'error' in parseNeeds([v])))
  check('needs: the hint for the tool names all three and says it allows nothing', NEED_KINDS.every((k) => NEEDS_HINT.includes(`"${k}"`)) && /allows nothing/.test(NEEDS_HINT))

  // ----- which commit is meant -----
  const loose = needsOf('original-audio', 'exact-revision')
  same('revision: nothing to settle leaves the list as it is', pinRevision(needsOf('original-audio'), undefined), { needs: [{ kind: 'original-audio' }] })
  same('revision: without a commit it is kept to where the folder is', pinRevision(loose, A), { needs: [{ kind: 'original-audio' }, { kind: 'exact-revision', commit: A }] })
  check('revision: a folder whose commit cannot be read settles nothing', [undefined, '', 'main', A.slice(2)].every((h) => 'error' in pinRevision(loose, h)))
  same('revision: a named commit is not replaced by where the folder is', pinRevision(needsOf(`exact-revision:${B}`), A), { needs: [{ kind: 'exact-revision', commit: B }] })

  // ----- hearing -----
  const hear = needsOf('original-audio')
  const none = fitOf([], seat({ sound: { route: 'local' }, grants: [] }))
  check('fit: a task without needs fits anyone and weighs nothing', none.ok && none.checks.length === 0 && fitOf(undefined, seat()).ok && fitOf(null, seat()).checks.length === 0)
  const heard = fitOf(hear, seat())
  check('hear: the approved account hears it, and is told what a listening window is', heard.ok && /mono/.test(heard.checks[0].note || '') && /hears the sound itself on hear-1/.test(heard.checks[0].why))
  check('hear: a sound that goes in with the message needs no such note', fitOf(hear, seat({ sound: { route: 'native' } })).checks[0].note === undefined)
  const deaf = fitOf(hear, seat({ sound: { route: 'local' } }))
  check('hear: a model that takes no sound cannot, whatever was approved', !deaf.ok && deaf.checks[0].gap === 'ability' && !deaf.checks[0].able && /not hearing it/.test(deaf.checks[0].why))
  same('hear: a model that has not said is not assumed to', [fitOf(hear, seat({ sound: { route: 'unknown' } })), fitOf(hear, seat({ sound: {} })), fitOf(hear, seat({ sound: undefined }))].map((f) => [f.ok, f.checks[0].gap]), Array(3).fill([false, 'unknown']))
  const unasked = fitOf(hear, seat({ grants: [] }))
  check('hear: without the person\'s approval it could, and does not', !unasked.ok && unasked.checks[0].gap === 'approval' && unasked.checks[0].able === true)
  const other = fitOf(hear, seat({ grants: [{ accountId: 'luna', baseId: 'luna', model: 'hear-1' }] }))
  check('hear: an approval for another account is not this one\'s', !other.ok && /another account/.test(other.checks[0].why) && /does not move with a task/.test(other.checks[0].why))
  const rehomed = fitOf(hear, seat({ base: 'luna' }))
  check('hear: the same agent on another sign-in starts with nothing', !rehomed.ok && rehomed.checks[0].gap === 'approval')
  const stepped = fitOf(hear, seat({ model: 'hear-2' }))
  check('hear: another model on the same account starts with nothing', !stepped.ok && /approved the sound for hear-1 on this account, not for hear-2/.test(stepped.checks[0].why))
  check('hear: a chat that keeps sound on this computer sends none', fitOf(hear, seat({ offline: true })).checks[0].gap === 'approval' && fitOf(hear, seat({ offline: undefined })).checks[0].gap === 'unknown')
  check('hear: nobody at the chat, nothing sent', fitOf(hear, seat({ attended: false })).checks[0].gap === 'approval' && fitOf(hear, seat({ attended: undefined })).checks[0].gap === 'unknown')
  check('hear: no settled model, no approval to match', fitOf(hear, seat({ model: undefined })).checks[0].gap === 'unknown')
  // Every approval the app knows, handed to every candidate: each still hears only by its own.
  const grants: SoundGrantFact[] = [
    { accountId: 'astra', baseId: 'astra', model: 'hear-1' },
    { accountId: 'luna', baseId: 'luna', model: 'hear-2' },
    { accountId: 'helper', baseId: 'astra', model: 'hear-1' },
  ]
  const team = [
    seat({ grants }),
    seat({ id: 'luna', name: 'Luna', base: 'luna', model: 'hear-2', grants }),
    seat({ id: 'luna', name: 'Luna', base: 'luna', model: 'hear-1', grants }),
    seat({ id: 'helper', name: 'Helper', base: 'astra', grants }),
    seat({ id: 'helper', name: 'Helper', base: 'luna', grants }),
    seat({ id: 'other', name: 'Other', base: 'astra', grants }),
    seat({ id: 'sol', name: 'Sol', base: 'sol', grants }),
  ]
  same('hear: all approvals handed to everyone let each use only its own', fitting(hear, team).fits.map((f) => f.ok), [true, true, false, true, false, false, false])
  let wrong = 0
  let cases = 0
  const tri = [true, false, undefined] as const
  for (const route of ['native', 'listen', 'local', 'unknown', undefined] as const)
    for (const attended of tri)
      for (const offline of tri)
        for (const model of ['hear-1', undefined])
          for (const grant of ['none', 'exact', 'account', 'base', 'model'] as const) {
            const g: SoundGrantFact[] = grant === 'none' ? [] : [{ accountId: grant === 'account' ? 'luna' : 'astra', baseId: grant === 'base' ? 'luna' : 'astra', model: grant === 'model' ? 'hear-2' : 'hear-1' }]
            const want = (route === 'native' || route === 'listen') && attended === true && offline === false && model === 'hear-1' && grant === 'exact'
            const got = fitOf(hear, seat({ sound: route ? { route } : undefined, attended, offline, model, grants: g }))
            if (got.ok !== want || got.checks.length !== 1 || (!got.ok && (!got.checks[0].gap || !got.checks[0].why))) wrong++
            cases++
          }
  same(`hear: right in all ${cases} mixes of route, presence, offline, model and approval`, wrong, 0)

  // ----- exactly one commit -----
  const exact = needsOf(`exact-revision:${A}`)
  const at = fitOf(exact, seat())
  check('revision: the folder at that commit with nothing uncommitted fits, with nothing left to say', at.ok && at.checks[0].note === undefined && at.checks[0].why.includes(A.slice(0, 10)))
  const unsure = fitOf(exact, seat({ checkout: { head: A } }))
  check('revision: uncommitted changes that were not looked for are said, with how to look', unsure.ok && /git status --porcelain/.test(unsure.checks[0].note || ''))
  const moved = fitOf(exact, seat({ checkout: { head: B } }))
  check('revision: a folder at another commit does not fit, and both are named', !moved.ok && moved.checks[0].gap === 'state' && moved.checks[0].why.includes(A.slice(0, 10)) && moved.checks[0].why.includes(B.slice(0, 10)))
  check('revision: known uncommitted changes are not exactly that commit', fitOf(exact, seat({ checkout: { head: A, dirty: true } })).checks[0].gap === 'state')
  same('revision: a commit that cannot be read is not assumed', [{}, { head: '' }, { head: 'main' }, { head: A.slice(0, 12) }, undefined].map((checkout) => fitOf(exact, seat({ checkout })).checks[0].gap), Array(5).fill('unknown'))
  check('revision: someone who does not work in this folder cannot', fitOf(exact, seat({ local: false })).checks[0].gap === 'ability' && fitOf(exact, seat({ local: undefined })).checks[0].gap === 'unknown')
  check('revision: a need that was never settled to a commit is not met', !fitOf(needsOf('exact-revision'), seat()).ok && !fitOf([{ kind: 'exact-revision', commit: 'main' }], seat()).ok)
  wrong = cases = 0
  for (const local of tri)
    for (const head of [A, B, undefined, 'garbage'])
      for (const dirty of tri)
        for (const commit of [A, undefined]) {
          const want = local === true && commit === A && head === A && dirty !== true
          const got = fitOf([{ kind: 'exact-revision', commit }], seat({ local, checkout: { head, dirty } }))
          if (got.ok !== want || (!got.ok && !got.checks[0].gap)) wrong++
          cases++
        }
  same(`revision: right in all ${cases} mixes of place, commit and changes`, wrong, 0)

  // ----- a running window -----
  const win = needsOf('interactive-window')
  const page = needsOf('interactive-window:page')
  check('window: control already allowed, and a model that sees', fitOf(win, seat()).ok && fitOf(win, seat()).checks[0].note === undefined)
  const asked = fitOf(win, seat({ window: { computer: 'ask', browser: false, pictures: true } }))
  check('window: where the person is asked first, that is said and nothing is assumed', asked.ok && /may say no/.test(asked.checks[0].note || ''))
  check('window: nobody at the chat to ask or to watch', fitOf(win, seat({ attended: false })).checks[0].gap === 'approval' && fitOf(page, seat({ attended: false })).checks[0].gap === 'approval' && fitOf(win, seat({ attended: undefined })).checks[0].gap === 'unknown')
  check('window: control switched off or not there', fitOf(win, seat({ window: { computer: 'off', browser: true, pictures: true } })).checks[0].gap === 'ability')
  same('window: what is not known about this computer is not assumed', [{}, undefined, { browser: true, pictures: true }].map((window) => fitOf(win, seat({ window })).checks[0].gap), Array(3).fill('unknown'))
  check('window: a model that takes no pictures cannot see one', fitOf(win, seat({ window: { computer: 'ready', pictures: false } })).checks[0].gap === 'ability' && fitOf(win, seat({ window: { computer: 'ready' } })).checks[0].gap === 'unknown')
  check('window: someone on another computer cannot', fitOf(win, seat({ local: false })).checks[0].gap === 'ability' && fitOf(page, seat({ local: undefined })).checks[0].gap === 'unknown')
  const viaBrowser = fitOf(page, seat({ window: { computer: 'off', browser: true } }))
  check('window: for a page the team\'s browser is enough, and what it cannot see is said', viaBrowser.ok && /browser/.test(viaBrowser.checks[0].why) && /outline/.test(viaBrowser.checks[0].note || ''))
  check('window: the browser does not stand in for any window', !fitOf(win, seat({ window: { computer: 'off', browser: true, pictures: true } })).ok)
  const noPage = fitOf(page, seat({ window: { computer: 'off', browser: false, pictures: true } }))
  check('window: with neither, both are named', !noPage.ok && /switched off/.test(noPage.checks[0].why) && /browser is switched off/.test(noPage.checks[0].why))
  wrong = cases = 0
  for (const local of tri)
    for (const attended of tri)
      for (const computer of ['ready', 'ask', 'off', undefined] as const)
        for (const browser of tri)
          for (const pictures of tri)
            for (const surface of ['page', undefined] as const) {
              const want = local === true && attended === true && (((computer === 'ready' || computer === 'ask') && pictures === true) || (surface === 'page' && browser === true))
              const got = fitOf([{ kind: 'interactive-window', surface }], seat({ local, attended, window: { computer, browser, pictures } }))
              if (got.ok !== want || (!got.ok && (!got.checks[0].gap || !got.checks[0].why))) wrong++
              cases++
            }
  same(`window: right in all ${cases} mixes of place, presence, control, browser and sight`, wrong, 0)

  // ----- what is kept on a task, and what cannot be read -----
  same('kept: words and settled needs read the same', storedNeeds(['original-audio', `exact-revision:${A}`, 'interactive-window:page']), [{ kind: 'original-audio' }, { kind: 'exact-revision', commit: A }, { kind: 'interactive-window', surface: 'page' }])
  same('kept: back to the words a tool takes', needsText([{ kind: 'original-audio' }, { kind: 'exact-revision', commit: A }, { kind: 'interactive-window', surface: 'page' }, { kind: 'interactive-window' }]), ['original-audio', `exact-revision:${A}`, 'interactive-window:page', 'interactive-window'])
  same('kept: nothing kept is no needs', [storedNeeds(undefined), storedNeeds(null), storedNeeds('original-audio'), storedNeeds({})], [[], [], [], []])
  const odd = [{ kind: 'telepathy' }, 'telepathy', '', null, 7, { kind: 'original-audio', commit: A }] as unknown as TaskNeed[]
  same('kept: a need this version cannot read is never met, one by one', odd.map((n) => fitOf([n], seat()).ok), [false, false, false, false, false, true])
  check('kept: one unreadable need among good ones still holds the task', !fitOf(['original-audio', 'telepathy'], seat()).ok && fitOf(['original-audio'], seat()).ok)
  check('kept: an unreadable need has words too', /cannot check/.test(needWords({ kind: 'telepathy' } as unknown as TaskNeed)) && /cannot check/.test(fitOf(['telepathy'], seat()).checks[0].why))

  // ----- several needs at once -----
  const all = needsOf('original-audio', `exact-revision:${A}`, 'interactive-window')
  check('fit: every need has to hold', fitOf(all, seat()).ok && fitOf(all, seat()).checks.length === 3 && !fitOf(all, seat({ checkout: { head: B } })).ok && !fitOf(all, seat({ grants: [] })).ok)
  same('fit: the order of the candidates is kept, and only who fits is open', fitting(exact, [seat({ id: 'z', checkout: { head: B } }), seat({ id: 'y' }), seat({ id: 'x', local: false }), seat({ id: 'w' })]).open, ['y', 'w'])

  // ----- what is said -----
  const luna = seat({ id: 'luna', name: 'Luna', base: 'luna', grants: [] })
  const claude = seat({ id: 'claude', name: 'Claude', base: 'claude', sound: { route: 'local' }, grants: [] })
  const idle = seat({ id: 'sol', name: 'Sol', base: 'sol', grants: [{ accountId: 'sol', baseId: 'sol', model: 'hear-1' }] })
  const said = unresolvedWords(hear, [fitOf(hear, luna), fitOf(hear, claude), fitOf(hear, idle)])
  check('words: nobody fits, each reason on its own line', said.includes('- Luna: its model takes sound, but the person has not approved this sound for it.') && said.includes('- Claude: its model does not take sound.'))
  check('words: who could hear it once the person approves is named, and only them', /Luna could hear it once the person sends the file there/.test(said) && !/Claude could/.test(said))
  check('words: someone who fits and still was not chosen is said to be unable to take work', /Sol could, but cannot take work right now/.test(said))
  check('words: it ends by saying nothing was handed out and what to do instead', /Nothing was handed out\. Hand out the parts that do not need this on their own, and say in your answer what stays unchecked and why\.$/.test(said))
  check('words: with nobody weighed it still says what is needed', /Nobody who can take work right now can hear the original sound itself\./.test(unresolvedWords(hear, [])))
  const many = unresolvedWords(exact, Array.from({ length: 9 }, (_, i) => fitOf(exact, seat({ id: `s${i}`, name: `S${i}`, checkout: { head: B } }))))
  check('words: a long team is cut short, and said to be', many.split('\n').filter((l) => l.startsWith('- ')).length === 7 && many.includes('and 3 more'))
  check('words: a moved folder is called that, and nothing was checked out to fix it', /Nothing was checked out or changed to make it fit/.test(many))
  const named = namedWords(hear, fitOf(hear, claude), [fitOf(hear, seat()), fitOf(hear, luna)])
  check('words: a named teammate who cannot is not replaced', /^Claude cannot take this as it stands: its model does not take sound/.test(named) && /Astra can\./.test(named) && /not given to someone else in Claude's place\.$/.test(named) && !/Luna can/.test(named))
  check('words: named, with nobody else able, says what only the person can do', /Luna could hear it once the person/.test(namedWords(hear, fitOf(hear, claude), [fitOf(hear, luna)])))
  same('words: why a task that was handed out does not go on, by what changed', (['start', 'move', 'model'] as const).map((w) => heldWords(hear, fitOf(hear, luna), w).split(':')[0]), ['Not started', 'Not carried on after it changed hands', 'Not carried on on another model'])
  check('words: a held task says no approval was carried over and what stays unchecked', /no approval was carried over/.test(heldWords(hear, fitOf(hear, luna), 'move')) && /still unchecked/.test(heldWords(hear, fitOf(hear, luna))))
  check('words: the owner is told what was checked, what was not, and not to work around it', /because it needs someone who can hear the original sound itself/.test(needsNote(hear, heard)) && /mono/.test(needsNote(hear, heard)) && /instead of working around it/.test(needsNote(hear, heard)))
  check('words: whoever handed it out is told the same, and that it is checked again', /^ Needs checked: Astra hears the sound itself/.test(needsAck(hear, heard)) && /checked again whenever the task starts, changes hands or changes model\.$/.test(needsAck(hear, heard)))
  same('words: nothing is said for a task without needs or an owner who does not fit', [needsNote([], heard), needsAck(undefined, heard), needsNote(hear, unasked), needsAck(hear, unasked), needsLine(undefined), needsLine([])], ['', '', '', '', '', ''])
  same('words: needs on one line', needsLine(all), `needs someone who can hear the original sound itself, work on exactly commit ${A.slice(0, 10)} and look at and operate a running window on this computer`)
  check('words: a task that stayed where it was says why', /nobody else who can take work right now can hear the original sound itself, and a task is never moved to someone who cannot/.test(stayedWords(hear)))
}

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const who = ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', '-c', 'commit.gpgsign=false']

/** A repository written by hand: just the files the reader looks at. */
function layout(dir: string, files: Record<string, string>): string {
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  return dir
}

function commits({ check, same }: Ctx, root: string): void {
  const plain = layout(path.join(root, 'plain'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n`, 'src/deep/file.txt': 'x' })
  same('commit: a branch kept in its own file', checkedOut(plain), { head: A })
  same('commit: asked from a folder inside the project', checkedOut(path.join(plain, 'src', 'deep')), { head: A })
  const packs = layout(path.join(root, 'packed'), { '.git/HEAD': 'ref: refs/heads/feature/one\n', '.git/packed-refs': `# pack-refs with: peeled fully-peeled sorted \n${B} refs/heads/feature/one-more\n${A} refs/heads/feature/one\r\n^${B}\n${B} refs/tags/feature/one\n` })
  same('commit: a branch Git packed away, told from one with a longer name', checkedOut(packs), { head: A })
  const both = layout(path.join(root, 'both'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${B}\n`, '.git/packed-refs': `${A} refs/heads/main\n` })
  same('commit: its own file is newer than the packed list', checkedOut(both), { head: B })
  const torn = layout(path.join(root, 'torn'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': 'not a commit\n', '.git/packed-refs': `${A} refs/heads/main\n` })
  same('commit: a branch file that cannot be read is not papered over with the packed list', checkedOut(torn), {})
  same('commit: on no branch', checkedOut(layout(path.join(root, 'detached'), { '.git/HEAD': `${LONG}\n` })), { head: LONG })
  const linked = path.join(root, 'linked')
  layout(path.join(root, 'main'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n`, '.git/refs/heads/task/t3-check': `${B}\n`, '.git/worktrees/linked/HEAD': 'ref: refs/heads/task/t3-check\n', '.git/worktrees/linked/commondir': '../..\n' })
  layout(linked, { '.git': `gitdir: ${path.join(root, 'main', '.git', 'worktrees', 'linked')}\n` })
  same('commit: a worktree is read through to the checkout it was made from', [checkedOut(linked), checkedOut(path.join(root, 'main'))], [{ head: B }, { head: A }])
  same('commit: a name that points at a name', checkedOut(layout(path.join(root, 'chain'), { '.git/HEAD': 'ref: refs/heads/alias\n', '.git/refs/heads/alias': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n` })), { head: A })
  same('commit: names that go round in a circle end unread', checkedOut(layout(path.join(root, 'loop'), { '.git/HEAD': 'ref: refs/heads/a\n', '.git/refs/heads/a': 'ref: refs/heads/b\n', '.git/refs/heads/b': 'ref: refs/heads/a\n' })), {})
  same('commit: unreadable in every other way is unknown, never a guess', [
    checkedOut(layout(path.join(root, 'unborn'), { '.git/HEAD': 'ref: refs/heads/main\n' })),
    checkedOut(layout(path.join(root, 'escape'), { '.git/HEAD': 'ref: refs/heads/../../../HEAD\n' })),
    checkedOut(layout(path.join(root, 'elsewhere'), { '.git/HEAD': 'ref: ../other/HEAD\n' })),
    checkedOut(layout(path.join(root, 'reftable'), { '.git/HEAD': 'ref: refs/heads/.invalid\n', '.git/reftable/tables.list': '' })),
    checkedOut(layout(path.join(root, 'short'), { '.git/HEAD': `${A.slice(0, 12)}\n` })),
    checkedOut(layout(path.join(root, 'huge'), { '.git/HEAD': `${A}\n${' '.repeat(5000)}` })),
    checkedOut(layout(path.join(root, 'pointer'), { '.git': 'somewhere else\n' })),
    checkedOut(layout(path.join(root, 'gone'), { '.git': `gitdir: ${path.join(root, 'nowhere')}\n` })),
    checkedOut(path.join(root, 'missing')),
    checkedOut(''),
  ], Array(10).fill({}))
  // A project folder below a ceiling is not taken for part of the checkout above it, as Git itself would not.
  const outer = layout(path.join(root, 'outer'), { '.git/HEAD': `${A}\n`, 'runs/project/file.txt': 'x' })
  const before = process.env.GIT_CEILING_DIRECTORIES
  try {
    process.env.GIT_CEILING_DIRECTORIES = [fs.realpathSync.native(path.join(outer, 'runs')), before].filter(Boolean).join(path.delimiter)
    same('commit: a folder under a ceiling does not borrow the commit of the checkout above', [checkedOut(path.join(outer, 'runs', 'project')), checkedOut(outer)], [{}, { head: A }])
  } finally {
    if (before === undefined) delete process.env.GIT_CEILING_DIRECTORIES
    else process.env.GIT_CEILING_DIRECTORIES = before
  }

  // The same answers Git gives, on real repositories.
  let version = ''
  try {
    version = git(root, '--version')
  } catch {
    console.log('  (git is not installed here: the reader was checked on written layouts only)')
  }
  if (!version) return
  const real = path.join(root, 'real')
  fs.mkdirSync(real)
  git(real, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(real, 'a.txt'), 'one\n')
  git(real, 'add', '-A')
  git(real, ...who, 'commit', '-q', '-m', 'one')
  const first = git(real, 'rev-parse', 'HEAD')
  same('git: a fresh commit on a branch', checkedOut(real).head, first)
  fs.writeFileSync(path.join(real, 'a.txt'), 'two\n')
  git(real, ...who, 'commit', '-q', '-am', 'two')
  const second = git(real, 'rev-parse', 'HEAD')
  check('git: the next commit is seen at once', second !== first && checkedOut(real).head === second)
  git(real, 'pack-refs', '--all')
  same('git: after Git packs its branches', checkedOut(real).head, second)
  fs.writeFileSync(path.join(real, 'a.txt'), 'three\n')
  git(real, ...who, 'commit', '-q', '-am', 'three')
  const third = git(real, 'rev-parse', 'HEAD')
  same('git: a commit made after packing wins over the packed list', checkedOut(real).head, third)
  const tree = path.join(root, 'real-wt')
  git(real, 'worktree', 'add', '-q', '-b', 'task/t1-check', tree, first)
  same('git: a worktree made at an earlier commit, and the project beside it', [checkedOut(tree).head, checkedOut(real).head], [first, third])
  git(tree, 'checkout', '-q', '--detach', second)
  same('git: a worktree on no branch', checkedOut(tree).head, git(tree, 'rev-parse', 'HEAD'))
  fs.writeFileSync(path.join(real, 'a.txt'), 'uncommitted\n')
  same('git: uncommitted changes do not move the commit, and are not claimed either way', checkedOut(real), { head: third })
}

const model = (value: string, inputModalities?: string[], isDefault = false): ModelOption => ({ value, label: value, inputModalities, isDefault })
const account = (id: string, provider: Account['provider'], over: Partial<Account> = {}): Account => ({ id, name: id[0].toUpperCase() + id.slice(1), provider, configDir: null, accent: 'blue', model: null, effort: null, enabled: true, createdAt: 0, ...over })

function routes({ check, same }: Ctx, root: string): void {
  const here = layout(path.join(root, 'project'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n` })
  const copy = layout(path.join(root, 'project-wt-t9'), { '.git/HEAD': `${B}\n` })
  const chat = { id: 'c1', title: 'Cut review', cwd: here, createdAt: 0, updatedAt: 0, permission: 'auto', sessions: {} } as unknown as Chat
  const claude = account('claude', 'claude')
  const astra = account('astra', 'chatgpt', { model: 'hear-1' })
  const luna = account('luna', 'chatgpt', { model: 'hear-1' })
  const text = account('text', 'chatgpt', { model: 'text-1' })
  const gemini = account('gemini', 'gemini')
  const grok = account('grok', 'grok')
  const operator = account('operator', 'operator')
  const helper = account('helper', 'chatgpt', { spawned: { chatId: 'c1', base: 'astra', by: 'claude', depth: 1, at: 0 } })
  const models: Record<string, ModelOption[]> = {
    chatgpt: [model('hear-1', ['text', 'image', 'audio'], true), model('hear-2', ['text', 'image', 'audio']), model('text-1', ['text']), model('blind-1')],
    claude: [model('fable', undefined, true)],
    gemini: [model('flash', undefined, true)],
    grok: [model('grok-build', undefined, true)],
    operator: [],
  }
  const calls: string[] = []
  const state = { unattended: false, computer: 'ask' as 'on' | 'ask' | 'off' | undefined, hands: { browser: true, computer: true }, declared: undefined as { image?: boolean; audio?: boolean } | undefined, grants: [] as SoundGrantFact[] }
  const baseOf = (id: string): string => (id === 'helper' ? helper.spawned!.base : id)
  const everyone = [claude, astra, luna, text, gemini, grok, operator, helper]
  const host: NeedsHost = {
    baseId: (id) => (calls.push('baseId'), baseOf(id)),
    soundReach: (id, wanted) => {
      calls.push('soundReach')
      const a = everyone.find((x) => x.id === baseOf(id))!
      const list = models[a.provider]
      const m = list.find((x) => (wanted || a.model ? x.value === (wanted || a.model) : x.isDefault))
      if (a.provider === 'chatgpt') return { route: m?.inputModalities?.includes('audio') ? 'listen' : 'local', model: m?.value }
      if (a.provider === 'gemini') return { route: state.declared?.audio === true ? 'native' : state.declared?.audio === false ? 'local' : 'unknown', model: m?.value }
      return { route: 'local', model: m?.value }
    },
    choices: (a) => (calls.push('choices'), models[a.provider]),
    declared: () => (calls.push('declared'), state.declared),
    abilities: () => (calls.push('abilities'), state.hands),
    computer: () => (calls.push('computer'), state.computer),
    unattended: () => (calls.push('unattended'), state.unattended),
    grants: () => (calls.push('grants'), state.grants),
  }
  const needs = new TaskNeeds(host)

  // ----- ordinary work is not touched -----
  same('route: a task without needs has no route at all', [needs.route(chat, undefined), needs.route(chat, []), needs.route(chat, null)], [null, null, null])
  same('route: reading no needs asks nothing of the hub or the disk', [needs.read(chat, undefined), needs.read(chat, []), calls.length], [[], [], 0])
  const wrongWord = needs.read(chat, ['window'])
  check('route: a need it does not know comes back as the refusal', typeof wrongWord === 'string' && wrongWord.includes('"window"'))

  // ----- the commit is settled when the task is handed out -----
  same('route: kept to the commit the chat\'s folder is at', needs.read(chat, ['exact-revision']), [{ kind: 'exact-revision', commit: A }])
  same('route: a named commit is kept as named', needs.read(chat, [`exact-revision:${B}`, 'original-audio']), [{ kind: 'original-audio' }, { kind: 'exact-revision', commit: B }])
  const nowhere = needs.read({ ...chat, cwd: path.join(root, 'no-project') } as Chat, ['exact-revision'])
  check('route: a folder that is no checkout cannot keep a task to a commit', typeof nowhere === 'string' && /could not be read/.test(nowhere))
  check('route: settling a commit asks the hub nothing', calls.length === 0)

  // ----- only what the needs ask about is looked at -----
  const exact = needs.route(chat, needs.read(chat, ['exact-revision']) as TaskNeed[])!
  same('route: everyone here works on that commit, except the Operator on its own computer', everyone.map((a) => exact.fits(a)), [true, true, true, true, true, true, false, true])
  same('route: for a commit, sound and hands are never asked about', [...new Set(calls)].sort(), ['baseId', 'unattended'])
  check('route: the Operator is told why', /does not work in this folder/.test(exact.named(operator, [claude])) && /Claude can\./.test(exact.named(operator, [claude])))
  same('route: a commit binds no model', [exact.bound(astra), exact.bound(claude)], [undefined, undefined])
  const inCopy = needs.route(chat, [{ kind: 'exact-revision', commit: A }], { task: { id: 't9', worktree: { path: copy, state: 'active' } as Task['worktree'] } })!
  check('route: a task with its own checkout is weighed there, not in the project folder', !inCopy.fits(claude) && inCopy.held(claude, undefined, 'start').includes(`is at ${B.slice(0, 10)}, not at ${A.slice(0, 10)}`))
  const closed = needs.route(chat, [{ kind: 'exact-revision', commit: A }], { task: { id: 't9', worktree: { path: copy, state: 'merged' } as Task['worktree'] } })!
  check('route: once that checkout is closed the project folder counts again', closed.fits(claude))
  fs.writeFileSync(path.join(here, '.git', 'refs', 'heads', 'main'), `${B}\n`)
  const later = needs.route(chat, [{ kind: 'exact-revision', commit: A }])!
  check('route: asked again after the folder moved, the same task no longer fits', !later.fits(claude) && /^Not started: this task needs someone who can work on exactly commit/.test(later.held(claude, undefined)) && exact.fits(claude))
  fs.writeFileSync(path.join(here, '.git', 'refs', 'heads', 'main'), `${A}\n`)

  // ----- hearing: capacity is not access -----
  calls.length = 0
  const hear = needs.route(chat, ['original-audio'])!
  same('route: nobody hears a task\'s sound without the person\'s approval for them', everyone.map((a) => hear.fits(a)), Array(8).fill(false))
  same('route: for hearing, hands are never asked about', calls.filter((c) => c === 'abilities' || c === 'computer' || c === 'choices').length, 0)
  const nobody = hear.nobody([claude, astra, text, gemini, operator])
  check('route: the refusal tells who could hear it and who cannot', /Astra could hear it once the person sends the file there/.test(nobody) && /- Claude: its model does not take sound/.test(nobody) && /- Text: its model does not take sound/.test(nobody) && /- Gemini: its model has not said whether it takes sound/.test(nobody) && !/Text could|Gemini could|Claude could/.test(nobody))
  state.grants = [{ accountId: 'astra', baseId: 'astra', model: 'hear-1' }]
  same('route: an approval lets its own account hear, and nobody beside it', everyone.map((a) => hear.fits(a)), [false, true, false, false, false, false, false, false])
  check('route: the same account on another model is not approved', !hear.fit(astra, 'hear-2').ok && hear.held(astra, 'hear-2', 'model').startsWith('Not carried on on another model'))
  check('route: a task that changed hands is not heard by its new owner', hear.held(luna, undefined, 'move').startsWith('Not carried on after it changed hands') && /another account/.test(hear.held(luna, undefined, 'move')))
  same('route: the model that was weighed is the one the task is kept on', [hear.bound(astra), hear.bound(astra, 'hear-2'), hear.bound(astra, null)], ['hear-1', 'hear-2', undefined])
  check('route: an approval for an account is not one for an agent started on it', !hear.fit(helper).ok && !hear.fitNew(astra).ok && !hear.fitsNew(astra) && /A new agent on Astra/.test(hear.namedNew(astra)))
  state.grants = [{ accountId: 'helper', baseId: 'astra', model: 'hear-1' }]
  check('route: an agent approved where it is', hear.fit(helper).ok)
  check('route: weighed on the sign-in it would move to, it is not, before it moves', !hear.fitOn(helper, luna).ok && hear.fitOn(helper, astra).ok)
  const named = needs.route(chat, ['original-audio'], { modelOf: (a) => (a.provider === 'chatgpt' ? 'hear-1' : null) })!
  check('route: someone who cannot run the model the task names is ruled out, with that reason', !named.fits(claude) && /cannot run the model this task names/.test(named.named(claude)) && named.fits(helper))
  state.grants = [{ accountId: 'astra', baseId: 'astra', model: 'hear-1' }]
  check('route: a chat that keeps sound on this computer sends none, approved or not', !needs.route({ ...chat, videoOffline: true } as Chat, ['original-audio'])!.fits(astra))
  state.unattended = true
  check('route: nor does a run nobody is watching', !hear.fits(astra) && /nobody is at this chat/.test(hear.named(astra)))
  state.unattended = false
  state.declared = { audio: true, image: true }
  state.grants = [{ accountId: 'gemini', baseId: 'gemini', model: 'flash' }]
  check('route: a Gemini agent that said it takes sound, approved for it', hear.fits(gemini) && hear.fit(gemini).checks[0].note === undefined && hear.bound(gemini) === 'flash')
  state.declared = undefined
  state.grants = []

  // ----- a window: this computer, and nothing assumed -----
  const win = needs.route(chat, ['interactive-window'])!
  same('route: who can look at a window here (asked first, text-only and undeclared models left out)', everyone.map((a) => win.fits(a)), [true, true, true, false, false, true, false, true])
  check('route: where the person is asked first, the owner is told so', /may say no/.test(win.note(claude)) && /may say no/.test(win.ack(claude)))
  check('route: a model that has not said it takes pictures is not assumed to', /has not said whether it takes pictures/.test(win.named(astra, [], 'blind-1')) && /does not take pictures/.test(win.named(text)))
  same('route: seeing depends on the model only where a sign-in\'s models differ', [win.bound(astra), win.bound(claude), win.bound(grok)], ['hear-1', undefined, undefined])
  state.declared = { image: true }
  check('route: a Gemini agent that said it takes pictures', win.fits(gemini))
  state.declared = undefined
  state.computer = 'on'
  check('route: control already switched on needs no word', win.fits(claude) && win.note(claude).length > 0 && !/may say no/.test(win.note(claude)))
  state.computer = undefined
  check('route: a setting that cannot be read is not taken for yes', !win.fits(claude) && /not known whether this computer can be controlled/.test(win.named(claude)))
  state.computer = 'off'
  check('route: control switched off', !win.fits(claude) && /switched off/.test(win.named(claude)))
  const page = needs.route(chat, ['interactive-window:page'])!
  check('route: a page is still reachable through the team\'s browser', page.fits(claude) && page.fits(text) && /outline/.test(page.note(text)) && !page.fits(operator))
  state.hands = { browser: false, computer: false }
  state.computer = 'on'
  check('route: with no hands on this computer, a setting alone is not access', !win.fits(claude) && !page.fits(claude))
  state.hands = { browser: true, computer: true }
  state.unattended = true
  check('route: in a run nobody is watching, no window and no page', !win.fits(claude) && !page.fits(claude))
  state.unattended = false
  state.computer = 'ask'

  // ----- several needs, and the words the hub passes on -----
  state.grants = [{ accountId: 'astra', baseId: 'astra', model: 'hear-1' }]
  const all = needs.route(chat, needs.read(chat, ['original-audio', 'exact-revision', 'interactive-window']) as TaskNeed[])!
  same('route: all three at once leave the one account that meets each', everyone.filter(all.fits).map((a) => a.id), ['astra'])
  check('route: the owner\'s note names all three and every caveat', ['hear the original sound itself', `exactly commit ${A.slice(0, 10)}`, 'running window', 'mono', 'git status --porcelain', 'may say no'].every((w) => all.note(astra).includes(w)))
  check('route: a teammate who fits has no refusal and nothing held', all.named(astra, everyone) === '' && all.held(astra, undefined) === '' && all.held(astra, 'hear-1', 'model') === '')
  check('route: nothing is said to or about someone who does not fit', all.note(claude) === '' && all.ack(claude) === '')
  state.grants = []
  same('route: needs kept as words weigh like settled ones', [needs.route(chat, ['original-audio', `exact-revision:${A}`])!.fits(claude), needs.route(chat, [`exact-revision:${A}`])!.fits(claude), needs.route(chat, ['telepathy'])!.fits(claude)], [false, true, false])
}

/** Runs something that only reads, with Git's search for a checkout stopped at `dir`: nothing above a fixture is taken for its project. */
function below<T>(dir: string, run: () => T): T {
  const before = process.env.GIT_CEILING_DIRECTORIES
  process.env.GIT_CEILING_DIRECTORIES = [fs.realpathSync.native(dir), before].filter(Boolean).join(path.delimiter)
  try {
    return run()
  } finally {
    if (before === undefined) delete process.env.GIT_CEILING_DIRECTORIES
    else process.env.GIT_CEILING_DIRECTORIES = before
  }
}

/**
 * The same class on the scripted demo team, with the hub's own answers. Skipped where there is no hub to ask.
 * Who is weighed is chosen by what the team declares, never by its place in a list: the ChatGPT sign-in with, from
 * its own models, one that says it takes sound and one that has said nothing, and a Claude sign-in beside it.
 */
async function demo(c: Ctx): Promise<void> {
  if (typeof c.freshHub !== 'function') return
  const { check, same } = c
  const { hub: h } = await c.freshHub('taskneeds')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-task-needs-demo-'))
  try {
    below(root, () => {
      const priv = h as unknown as {
        soundReach(id: string, model?: string): ReturnType<NeedsHost['soundReach']>
        choices(a: Account): ModelOption[]
        takes: Map<string, { image?: boolean }>
        hands: { abilities(): { browser: boolean; computer: boolean } }
        guard: { unattended(chat: Chat): boolean }
      }
      const granted: SoundGrantFact[] = []
      const needs = new TaskNeeds({
        baseId: (id) => h.accounts.baseId(id),
        soundReach: (id, model) => priv.soundReach(id, model),
        choices: (a) => priv.choices(a),
        declared: (baseId) => priv.takes.get(baseId),
        abilities: () => priv.hands.abilities(),
        computer: () => h.settings.computer,
        unattended: (chat) => priv.guard.unattended(chat),
        grants: () => granted,
      })
      const team = h.accounts.accounts.filter((a) => a.enabled)
      const gpt = team.find((a) => a.provider === 'chatgpt')
      const claude = team.find((a) => a.provider === 'claude')
      const list = gpt ? priv.choices(gpt) : []
      const voice = list.find((m) => m.inputModalities?.includes('audio') && m.inputModalities.includes('image'))
      const silent = list.find((m) => !m.inputModalities)
      check(
        'demo: the scripted team has a ChatGPT sign-in offering a model that says it takes sound and one that has said nothing, beside a Claude sign-in',
        !!gpt && !!claude && !!voice && !!silent,
        JSON.stringify({ team: team.map((a) => `${a.name}/${a.provider}`), models: list.map((m) => `${m.value}:${m.inputModalities?.join('+') || 'unsaid'}`) }),
      )
      if (!gpt || !claude || !voice || !silent) return
      const project = layout(path.join(root, 'project'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n` })
      const chat = h.createChat({ cwd: project, title: 'Who can hear this?' })
      /** A task that names a model for the ChatGPT sign-in, as assign_task can. */
      const on = (model: string) => needs.route(chat, ['original-audio'], { modelOf: (a) => (a.id === gpt.id ? model : undefined) })!
      const hear = on(voice.value)
      const mute = on(silent.value)

      // ----- hearing: what a model says it takes decides who could, the person's approval who does -----
      same('demo: the hub says how a sound reaches each of them', [priv.soundReach(gpt.id, voice.value).route, priv.soundReach(gpt.id, silent.value).route, priv.soundReach(claude.id).route], ['listen', 'local', 'local'])
      same('demo: with nothing approved nobody hears a task\'s sound, whichever model is named', [team.filter(hear.fits).length, team.filter(mute.fits).length], [0, 0])
      same('demo: only the sign-in on the model that says it takes sound could, once the person approves', [team.filter((a) => hear.fit(a).checks[0].able === true).map((a) => a.id), team.filter((a) => mute.fit(a).checks[0].able === true).length], [[gpt.id], 0])
      const refusal = hear.nobody(team)
      check('demo: the refusal gives each teammate\'s reason, names who could, and says nothing was handed out', team.slice(0, 6).every((a) => refusal.includes(`- ${a.name}: `)) && refusal.includes(`${gpt.name} could hear it once the person sends the file there`) && /Nothing was handed out/.test(refusal), refusal)
      granted.push({ accountId: gpt.id, baseId: h.accounts.baseId(gpt.id), model: voice.value })
      same('demo: one approval, one listener', team.filter(hear.fits).map((a) => a.id), [gpt.id])
      same('demo: and the task is kept on the very model that was approved', hear.bound(gpt), voice.value)
      check('demo: the same sign-in on another model is not approved by it', !mute.fits(gpt) && !hear.fit(gpt, silent.value).ok)
      check('demo: nor is an agent that would be started on that sign-in', !hear.fitsNew(gpt) && /another account/.test(hear.namedNew(gpt)))
      same('demo: as the account is set, it hears only if that is the model it is set to', needs.route(chat, ['original-audio'])!.fits(gpt), priv.soundReach(gpt.id).model === voice.value)
      chat.videoOffline = true
      check('demo: a chat set to work offline sends no sound, approved or not', !hear.fits(gpt))
      chat.videoOffline = false
      chat.watchId = 'fixture'
      check('demo: a run nobody is watching hears nothing and takes no window or page', priv.guard.unattended(chat) && !hear.fits(gpt) && !needs.route(chat, ['interactive-window'])!.fits(claude) && !needs.route(chat, ['interactive-window:page'])!.fits(claude))
      delete chat.watchId
      check('demo: with someone at the chat again, the approved sign-in hears', hear.fits(gpt))

      // ----- a window: only what the app has hands for right now, and a model that sees -----
      const can = priv.hands.abilities()
      const set = h.settings.computer
      const reach = can.computer && (set === 'on' || set === 'ask')
      const win = needs.route(chat, ['interactive-window'])!
      const page = needs.route(chat, ['interactive-window:page'])!
      same('demo: a Claude sign-in reaches a window exactly when the app has hands for this computer, and a page also through the team\'s browser', [win.fits(claude), page.fits(claude)], [reach, reach || can.browser])
      same('demo: so does the ChatGPT sign-in on a model that says it takes pictures', win.fit(gpt, voice.value).ok, reach)
      check('demo: a model that has not said it takes pictures is not sent to look at a window', !win.fit(gpt, silent.value).ok)
      same('demo: a task for a window is kept on the model that was weighed, where a sign-in\'s models differ', [win.bound(gpt, voice.value), win.bound(claude)], [voice.value, undefined])

      // ----- exactly one commit: the chat's folder, read from Git's own files -----
      const pinned = needs.read(chat, ['exact-revision'])
      same('demo: a task is kept to the commit the chat\'s folder is at', pinned, [{ kind: 'exact-revision', commit: A }])
      const exact = needs.route(chat, pinned as TaskNeed[])!
      same('demo: everyone on the team works on that commit', team.filter(exact.fits).length, team.length)
      fs.writeFileSync(path.join(project, '.git', 'refs', 'heads', 'main'), `${B}\n`)
      check('demo: after the folder moved, nobody does, and the task is not started', team.every((a) => !needs.route(chat, pinned as TaskNeed[])!.fits(a)) && /^Not started: /.test(needs.route(chat, pinned as TaskNeed[])!.held(claude, undefined)))
      const plain = path.join(root, 'plain')
      fs.mkdirSync(plain)
      const nowhere = needs.read({ ...chat, cwd: plain }, ['exact-revision'])
      check('demo: a folder that is no checkout cannot keep a task to a commit', typeof nowhere === 'string' && /could not be read/.test(nowhere))
      check('demo: a chat without needs has no route', needs.route(chat, undefined) === null && needs.route(chat, []) === null)
    })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    await h.dispose()
  }
}

/** A protected request (src/main/handoff.ts): one without needs keeps the signature it always had, one with needs is bound to them. */
function handoffs({ check, same }: Ctx): void {
  const sig = (extra: Record<string, unknown> = {}): string => {
    const got = admitAssignment({ to: ' Astra ', title: 'Listen', brief: 'Say what you hear.', ...extra } as Parameters<typeof admitAssignment>[0], 'lead', [])
    return typeof got === 'string' ? got : got.signature
  }
  const legacy = createHash('sha256').update(JSON.stringify(['astra', 'Listen', 'Say what you hear.', undefined, undefined, undefined, []])).digest('hex')
  same('handoff: a request without needs keeps the signature it always had', [sig(), sig({ needs: [] }), sig({ needs: undefined })], [legacy, legacy, legacy])
  if (sig({ needs: ['original-audio'] }) === legacy) {
    console.log('  (src/main/handoff.ts does not bind needs into a protected request yet: those checks start with that change)')
    return
  }
  check('handoff: needs are part of what a protected request asks for', sig({ needs: ['original-audio'] }) !== sig({ needs: ['exact-revision'] }) && sig({ needs: ['original-audio'] }) !== sig({ needs: ['original-audio', 'exact-revision'] }))
  same('handoff: said in another order or letter case, the same needs are the same request', sig({ needs: ['Exact-Revision', 'original-audio '] }), sig({ needs: ['original-audio', 'exact-revision'] }))
}

/** A runtime that starts no program: it keeps what it was sent, and ends a turn when told to. */
class Quiet implements AgentRuntime {
  static all: Quiet[] = []
  sent: TurnInput[] = []
  disposed = false
  constructor(
    public s: AgentSession,
    public run?: RunSpec,
  ) {
    Quiet.all.push(this)
  }
  private say(ev: RuntimeEvent): void {
    if (!this.disposed) this.s.emit(ev)
  }
  send(input: TurnInput): void {
    this.sent.push(input)
    this.say({ type: 'session', sessionId: 'demo', model: this.run?.model || this.s.account.model || undefined })
  }
  steer(): boolean {
    return false
  }
  async interrupt(): Promise<void> {
    this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
  }
  async setPermission(): Promise<void> {}
  finish(text = 'Outcome: done\nFinished.'): void {
    this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 })
  }
  /** The account ran out of allowance in the middle of the turn. */
  dry(): void {
    this.say({ type: 'turn-end', status: 'error', reason: 'limit', error: 'The usage limit was reached.', resultText: '', durationMs: 1 })
  }
  dispose(): void {
    this.disposed = true
  }
}

/**
 * The hub itself, once src/main/hub.ts calls this helper: what assign_task and spawn_agent answer, what is kept on
 * the task, what its owner is told, and what happens when the task starts or its owner runs out.
 * Skipped, with a line saying so, while the hub does not read `needs`. Scripted runtimes only: no model is called.
 */
async function wired(c: Ctx): Promise<void> {
  if (typeof c.freshHub !== 'function') return
  const { check, same } = c
  const { hub: h } = await c.freshHub('taskneedswired')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-task-needs-wired-'))
  try {
    const hub = h as unknown as {
      assign(chat: Chat, from: Account, args: Record<string, unknown>): string
      spawn(chat: Chat, by: Account, args: Record<string, unknown>): string
      pick(chat: Chat, opts: Record<string, unknown>): Account | null
      idleAccount(chat: Chat): Account | undefined
      rehome(chat: Chat, agent: Account): unknown
      session(chat: Chat, a: Account): AgentSession
      tasksOf(chatId: string): Task[]
      taskStatusText(chat: Chat): string
      toolsFor(session: AgentSession): { name: string; schema: Record<string, { description?: string } | undefined> }[]
      lead(chat: Chat): Account | null
      choices(a: Account): ModelOption[]
      taskNeeds?: { host: NeedsHost }
      hands: { abilities(): { browser: boolean; computer: boolean; yourBrowser: boolean } }
      buildRuntime(s: AgentSession, run?: RunSpec): AgentRuntime
    }
    hub.buildRuntime = (s, run) => new Quiet(s, run)
    // No hands on this hub, whatever this computer has: by the app's own facts a window is then out of everyone's reach.
    hub.hands.abilities = () => ({ browser: false, computer: false, yourBrowser: false })
    const project = layout(path.join(root, 'project'), { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n` })
    const head = (commit: string): void => fs.writeFileSync(path.join(project, '.git', 'refs', 'heads', 'main'), `${commit}\n`)
    const chat = h.createChat({ cwd: project, title: 'Needs, end to end' })
    const lead = hub.lead(chat)
    const mates = h.accounts.accounts.filter((a) => a.enabled && a.id !== lead?.id)
    const gpt = mates.find((a) => a.provider === 'chatgpt')
    const [one, two] = mates.filter((a) => a.provider === 'claude')
    const voice = gpt && hub.choices(gpt).find((m) => m.inputModalities?.includes('audio'))
    check('wired: the scripted team has a lead, two Claude teammates and a ChatGPT one with a model that says it takes sound', !!lead && !!one && !!two && !!gpt && !!voice, JSON.stringify(h.accounts.accounts.map((a) => `${a.name}/${a.provider}`)))
    if (!lead || !one || !two || !gpt || !voice) return
    const tasks = (): Task[] => hub.tasksOf(chat.id)
    const count = (): number => tasks().length
    const last = (): Task => tasks()[tasks().length - 1]
    const turns = (a: Account): Quiet[] => Quiet.all.filter((q) => q.s === hub.session(chat, a) && !q.disposed)
    const told = (a: Account): string => turns(a).flatMap((q) => q.sent).map((i) => i.text).join('\n')
    const reached = (t: Task): boolean => told(h.accounts.get(t.to) || one).includes(`<task id="${t.id}"`)
    const give = (args: Record<string, unknown>): string => hub.assign(chat, lead, { worktree: false, ...args })
    /** Its owner gets the task and ends the turn the way `how` says. */
    const end = async (t: Task, how: 'finish' | 'dry' = 'finish'): Promise<void> => {
      await c.until(`${t.id} reaches its owner`, () => reached(t), 10000)
      const owner = h.accounts.get(t.to)
      const turn = owner ? turns(owner).at(-1) : undefined
      if (how === 'dry') turn?.dry()
      else turn?.finish()
    }

    // ----- whether the hub reads `needs` at all -----
    const none = count()
    const wrong = give({ to: 'auto', title: 'Fast one', brief: 'Be quick about it.', needs: ['speed'] })
    if (!hub.taskNeeds || count() !== none || !/"speed" is not a need the app can check/.test(wrong)) {
      c.check('the hub validates the requested task needs before scheduling', false, wrong)
      return
    }
    check('wired: a need the app cannot check is refused, and no task is recorded', count() === none && /original-audio/.test(wrong), wrong)

    // ----- ordinary work is scheduled as it always was -----
    const usual = h.settings.idleAccounts ? hub.idleAccount(chat) : hub.pick(chat, { exclude: [lead.id], spareLead: true, roomy: true }) || hub.pick(chat, { exclude: [lead.id], spareLead: true })
    const plain = give({ to: 'auto', title: 'Plain work', brief: 'Tidy the notes.' })
    const t1 = last()
    check('wired: a task without needs goes to whoever the usual choice names, keeps no needs and hears nothing about them', count() === none + 1 && t1.to === usual?.id && !t1.needs && !/Needs checked/.test(plain) && /^Task t\d+ is with /.test(plain), plain)
    await end(t1)
    await c.until('the plain task ends', () => t1.status === 'done', 10000)
    check('wired: and its owner is told nothing about needs', !/because it needs someone who can/.test(told(h.accounts.get(t1.to)!)))

    // ----- exactly one commit -----
    const kept = give({ to: 'auto', title: 'Check the build', brief: 'Check the build at this commit.', needs: ['exact-revision'] })
    const t2 = last()
    same('wired: a task kept to the commit the folder is at keeps that very commit', needsText(t2.needs), [`exact-revision:${A}`])
    check('wired: whoever handed it out is told what was checked, and that it is checked again', /Needs checked: /.test(kept) && kept.includes(A.slice(0, 10)) && /checked again whenever the task starts, changes hands or changes model/.test(kept), kept)
    await c.until('the owner is handed the task', () => reached(t2), 10000)
    const note2 = told(h.accounts.get(t2.to)!)
    check('wired: its owner is told what it was chosen for, and what was not checked', /because it needs someone who can work on exactly commit/.test(note2) && /git status --porcelain/.test(note2) && /instead of working around it/.test(note2), note2.slice(-700))
    check('wired: a list of tasks shows what a task needs, and nothing for one that needs nothing', new RegExp(`${t2.id} · .*needs someone who can work on exactly commit ${A.slice(0, 10)}`).test(hub.taskStatusText(chat)) && !new RegExp(`${t1.id} · .*needs someone`).test(hub.taskStatusText(chat)), hub.taskStatusText(chat))

    // Its owner runs out: it goes on to someone who works on the same commit, and is told the same.
    const first = t2.to
    await end(t2, 'dry')
    await c.until('the task changes hands', () => t2.to !== first || t2.status === 'failed', 10000)
    check('wired: when its owner runs out, a task kept to a commit goes on to someone at the same commit', t2.to !== first && t2.movedFrom === first && t2.status !== 'failed', `${t2.status} ${t2.to} ${t2.result || ''}`)
    if (t2.to !== first) {
      await c.until('the new owner is handed it', () => reached(t2), 10000)
      // The folder moves on: the next time its owner runs out, nobody meets it, so it stays and says why.
      head(B)
      const second = t2.to
      await end(t2, 'dry')
      await c.until('the task ends where it was', () => t2.status === 'failed' || t2.status === 'done' || t2.to !== second || !!t2.parkedUntil, 10000)
      check('wired: after the folder moved it is not passed on to anyone, and its report says why', t2.to === second && (t2.status === 'failed' ? /It was not passed on: nobody else who can take work right now can work on exactly commit/.test(t2.result || '') : !!t2.parkedUntil), `${t2.status} ${t2.to} ${t2.result || ''}`)
      head(A)
    }

    // ----- weighed again when a task starts -----
    give({ to: one.name, title: 'Build it', brief: 'Build the thing.' })
    const tA = last()
    const lined = give({ to: two.name, title: 'Check it at this commit', brief: 'Check what was built.', after: [tA.id], needs: ['exact-revision'] })
    const tB = last()
    check('wired: a task lined up behind another is weighed when it is handed out', /is lined up for/.test(lined) && /Needs checked: /.test(lined) && tB.status === 'queued' && needsText(tB.needs)[0] === `exact-revision:${A}`, lined)
    head(B)
    await end(tA)
    await c.until('the lined-up task is weighed again as it starts', () => tB.status !== 'queued', 10000)
    check('wired: the folder moved while it waited, so it is not started, and the reason is its report', tB.status === 'failed' && /^Not started: this task needs someone who can work on exactly commit/.test(tB.result || '') && (tB.result || '').includes(`is at ${B.slice(0, 10)}, not at ${A.slice(0, 10)}`), `${tB.status}: ${tB.result}`)
    check('wired: and nothing of it reached the teammate it was for', !told(two).includes(`<task id="${tB.id}"`))
    head(A)

    // ----- hearing: refused with reasons, never rerouted -----
    const n0 = count()
    const named = give({ to: one.name, title: 'Listen to the cut', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    check('wired: a named teammate who cannot hear it is refused with the reason, and nobody is given it instead', named.startsWith(`${one.name} cannot take this as it stands: its model does not take sound`) && /not given to someone else/.test(named) && count() === n0, named)
    const nobody = give({ to: 'auto', title: 'Listen to the cut', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    check('wired: with nobody able to hear it nothing is handed out, and the reasons are given', /^Nobody who can take work right now can hear the original sound itself/.test(nobody) && /\n- .+: /.test(nobody) && /Nothing was handed out/.test(nobody) && count() === n0, nobody)
    const capable = give({ to: gpt.name, model: voice.value, title: 'Listen to the cut', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    check('wired: a model that could hear it is still refused without the person\'s approval, and that is what it says', /has not approved this sound for it/.test(capable) && new RegExp(`${gpt.name} could hear it once the person sends the file there`).test(capable) && count() === n0, capable)
    const window = give({ to: 'auto', title: 'Click through the app', brief: 'Open the running app and click through it.', needs: ['interactive-window'] })
    check('wired: a window nobody can reach is not handed out, and nothing was switched on for it', /^Nobody who can take work right now can look at and operate a running window on this computer/.test(window) && /Nothing was switched on or allowed/.test(window) && count() === n0, window)
    const started = (chat.agents || []).length
    const helper = hub.spawn(chat, lead, { role: 'listens to the cut', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    check('wired: no agent is started for a task none could do: a new agent has no approval of its own', (chat.agents || []).length === started && count() === n0 && /Nothing was handed out/.test(helper), helper)
    const bare = hub.spawn(chat, lead, { role: 'stands by', needs: ['exact-revision'] })
    check('wired: needs without a first task are refused rather than dropped', (chat.agents || []).length === started && /brief/.test(bare), bare)

    // An approval, as the app would hold it for one account and one model, lets that account take it and nobody else.
    const grants: SoundGrantFact[] = [{ accountId: gpt.id, baseId: h.accounts.baseId(gpt.id), model: voice.value }]
    hub.taskNeeds.host.grants = () => grants
    const heard = give({ to: 'auto', model: voice.value, title: 'Listen to the cut', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    const tH = last()
    check('wired: with the person\'s approval for one account and model, the task goes to that account on that model', count() === n0 + 1 && tH.to === gpt.id && tH.model === voice.value && /Needs checked: /.test(heard) && /mono/.test(heard), heard)
    await end(tH, 'dry')
    await c.until('the task ends where it was', () => tH.status === 'failed' || tH.to !== gpt.id || !!tH.parkedUntil, 10000)
    check('wired: when that account runs out the task is not passed on: the approval is for it alone', tH.to === gpt.id && !tH.movedFrom && (tH.status === 'failed' ? /It was not passed on: nobody else who can take work right now can hear the original sound itself/.test(tH.result || '') : !!tH.parkedUntil), `${tH.status} ${tH.to} ${tH.result || ''}`)
    grants.length = 0
    const again = give({ to: gpt.name, model: voice.value, title: 'Listen once more', brief: 'Say whether the music ducks under the voice.', needs: ['original-audio'] })
    check('wired: once the approval is gone the same request is refused', /has not approved this sound for it/.test(again) && count() === n0 + 1, again)

    // ----- an agent started for a task with needs, and where it may move -----
    const made = hub.spawn(chat, lead, { name: 'Pin', role: 'checks the build at one commit', brief: 'Check the build at this commit.', needs: ['exact-revision'] })
    const agent = (chat.agents || []).find((a) => a.name === 'Pin')
    const tS = last()
    check('wired: an agent started for a task with needs gets that task, with the needs kept on it', !!agent && tS.to === agent?.id && needsText(tS.needs)[0] === `exact-revision:${A}` && /Needs checked: /.test(made), made)
    if (agent?.spawned) {
      const base = agent.spawned.base
      head(B)
      check('wired: an agent holding a task whose needs would not hold elsewhere is not moved to another sign-in', hub.rehome(chat, agent) === null && agent.spawned.base === base)
      head(A)
    }

    // ----- the tools say what `needs` is for -----
    const tools = hub.toolsFor(hub.session(chat, lead))
    same('wired: assign_task and spawn_agent take needs, with the words that say they allow nothing', ['assign_task', 'spawn_agent'].map((n) => /allows nothing/.test(tools.find((t) => t.name === n)?.schema.needs?.description || '')), [true, true])
  } finally {
    await h.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

export default async function taskNeeds(c: Ctx): Promise<void> {
  rules(c)
  handoffs(c)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-task-needs-'))
  try {
    below(root, () => {
      commits(c, root)
      routes(c, root)
    })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
  await demo(c)
  await wired(c)
}
