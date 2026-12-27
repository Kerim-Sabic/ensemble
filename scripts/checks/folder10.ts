// One waiting line per project folder (src/main/folder-line.ts): merging, discarding, "Take it" and a piece from another
// person never write into one project at the same time. Real git in throwaway folders.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FolderLine, projectOf } from '../../src/main/folder-line'
import { createWorktree } from '../../src/main/worktrees'
import type { Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

const git = (cwd: string, ...a: string[]): string => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const soon = (): Promise<void> => new Promise((r) => setTimeout(r, 30))
/** A door somebody else opens. */
const door = (): { open: () => void; shut: Promise<void> } => { let open!: () => void; const shut = new Promise<void>((r) => { open = r }); return { open, shut } }

export default async function folder10(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = path.join(os.tmpdir(), `ensemble-auto-folder10-${process.pid}`)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  const project = (name: string): string => {
    const at = path.join(root, name)
    fs.mkdirSync(path.join(at, 'inner'), { recursive: true })
    git(at, 'init', '-q', '-b', 'main')
    for (const [k, v] of [['user.name', 'Demo'], ['user.email', 'demo@localhost'], ['core.autocrlf', 'false']]) git(at, 'config', k, v)
    fs.writeFileSync(path.join(at, 'a.txt'), 'a\n')
    git(at, 'add', '.')
    git(at, 'commit', '-qm', 'Start')
    return at
  }
  const { hub } = await c.freshHub('folder10')
  try {
    const shop = project('shop'), other = project('other')
    git(shop, 'worktree', 'add', '-q', path.join(root, 'beside'), '-b', 'beside')
    same('one line: a folder inside the project and a checkout beside it are the same project, another one is not', [projectOf(path.join(shop, 'inner')) === projectOf(shop), projectOf(path.join(root, 'beside')) === projectOf(shop), projectOf(other) === projectOf(shop)], [true, true, false])

    const line = new FolderLine()
    const seen: string[] = []
    const waited: string[] = []
    const d = door()
    const a = line.turn(shop, 'A', async () => { seen.push('a+'); await d.shut; seen.push('a-'); throw new Error('A broke') }).catch((e: Error) => e.message)
    const b = line.turn(path.join(root, 'beside'), 'B', async () => { seen.push('b+'); await soon(); seen.push('b-'); return 2 }, (who) => waited.push(`B behind ${who}`))
    const third = line.turn(shop, 'C', async () => { seen.push('c'); return 3 }, (who) => waited.push(`C behind ${who}`))
    await line.turn(other, 'D', async () => { seen.push('d') }, () => waited.push('D'))
    await soon()
    same('one line: the second waits, another project does not', [[...seen], [...waited], line.at(shop)], [['a+', 'd'], ['B behind A', 'C behind A'], 'A'])
    d.open()
    same('one line: in the order they came, each alone, also after one that broke', [await a, await b, await third, seen, line.at(shop)], ['A broke', 2, 3, ['a+', 'd', 'a-', 'b+', 'b-', 'c'], ''])
    const late = door()
    let after: Promise<string> | undefined
    const inner = await line.turn(shop, 'E', async () => {
      after = late.shut.then(() => line.turn(shop, 'later', async () => line.at(shop)))
      return line.turn(shop, 'inside E', async () => line.at(shop))
    })
    const f = door()
    const holder = line.turn(shop, 'F', () => f.shut)
    late.open()
    await soon()
    f.open()
    await holder
    same('one line: asked for again from inside the same work it goes on; what is left over from it waits like anyone', [inner, await after], ['E', 'later'])

    // The app itself: two chats on one project.
    hub.updateSettings({ smartTitles: false, worktreeRoot: path.join(root, 'copies') })
    const made = async (title: string, file: string): Promise<{ chat: Chat; task: Task }> => {
      const chat = hub.createChat({ cwd: shop, title })
      const lead = hub['lead'](chat)!
      const mate = hub.accounts.accounts.find((x) => x.enabled && x.id !== lead.id)!
      const wt = await createWorktree({ cwd: shop, root: path.join(root, 'copies'), taskId: file.split('.')[0], title })
      if (!wt || !('path' in wt)) throw new Error(`no copy: ${JSON.stringify(wt)}`)
      const at = wt.path
      fs.writeFileSync(path.join(at, file), `${title}\n`)
      git(at, 'add', '.')
      git(at, 'commit', '-qm', title)
      const task = { id: 't1', chatId: chat.id, from: lead.id, to: mate.id, title, brief: title, status: 'done', createdAt: Date.now(), worktree: wt } as unknown as Task
      hub['tasks'].set(chat.id, [task])
      return { chat, task }
    }
    const one = await made('Prices', 'prices.txt'), two = await made('Opening hours', 'hours.txt'), three = await made('Old idea', 'idea.txt')
    const lines = (chat: Chat): string => hub['sessionsOf'](chat.id).flatMap((s) => s.items).map((i) => (i.kind === 'notice' ? i.text : '')).join('\n')
    for (const keepUndo of [true, false]) {
      hub.updateSettings({ keepUndo })
      const hold = door()
      const guest = hub.undo.join({ id: two.chat.id, cwd: shop }, { task: 'space:Logo', agent: 'Mira' }, async () => { await hold.shut; return null }, async () => null)
      const x = keepUndo ? one : two
      const merge = hub.worktreeMerge(x.chat.id, 't1')
      const gone = keepUndo ? undefined : hub.worktreeDiscard(three.chat.id, 't1', (await hub.worktreeLoss(three.chat.id, 't1'))?.stamp)
      await c.until('the one who waits is told', () => /waits its turn/.test(lines(x.chat)), 10_000)
      const file = keepUndo ? 'prices.txt' : 'hours.txt'
      same(`one line: with the way back ${keepUndo ? 'on' : 'off'} a merge waits for a piece from another person, and says so`, [fs.existsSync(path.join(shop, file)), lines(x.chat).split('\n').find((l) => /waits its turn/.test(l))], [false, `“${x.task.title}” waits its turn: “Logo” from Mira is being put into this project right now. It goes on by itself.`])
      const again = await hub.worktreeMerge(x.chat.id, 't1')
      check('one line: pressed twice while it waits, it is merged once', !again.ok && /already/.test(again.error || ''), JSON.stringify(again))
      if (gone) check('one line: discarding waits as well', fs.existsSync(three.task.worktree!.path))
      hold.open()
      await guest
      const r = await merge
      same('one line: then it goes on by itself, and nothing is lost', [r.ok, r.error, fs.existsSync(path.join(shop, file)), x.task.worktree!.state], [true, undefined, true, 'merged'])
      if (gone) {
        const g = await gone
        check('one line: and so does the discard', g.ok && three.task.worktree!.state === 'discarded', JSON.stringify(g))
      }
    }
    same('one line: nobody is left in it', hub.folderLine.at(shop), '')
  } finally {
    await hub.dispose().catch(() => undefined)
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}
