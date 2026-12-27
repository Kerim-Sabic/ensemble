// Two people on two computers, for the checks of src/main/duo: two hubs, a bare Git repository between
// them, and a project with everything in it that must and must not travel. Only folders made here.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { Hub } from '../../src/main/hub'
import type { DuoInfo, PieceView } from '../../src/shared/duo'
import { waitingIn, type OutItem } from '../../src/shared/outbox'
import type { Chat, Item } from '../../src/shared/types'

export const KEY = `sk-ant-${'api03-abcdefghijklmnopqrstuvwx'}`

export interface Side {
  hub: Hub
  dataDir: string
  chat: Chat
  dir: string
  info(): DuoInfo
  sync(): Promise<DuoInfo>
  read(file: string): string | null
  write(file: string, text: string): void
  said(re: RegExp): boolean
  /** What reached the lead, caught instead of run. */
  heard: string[]
  piece(title: string): PieceView
  tool(name: string, args?: Record<string, unknown>): Promise<string>
  /** What waits in the tray "Going out" here. */
  tray(): OutItem[]
  /** The person presses Send for all of it. */
  press(): Promise<{ sent: number; not: number }>
}

export function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** The address of the made-up repository between the two. */
export const FAR = 'shop@far.example:site.git'
/** Stands in for SSH: `ssh <host> "git-upload-pack 'site.git'"` is run in `dir`. Nothing reaches a network. */
export function farAway(dir: string): string {
  const file = path.join(dir, 'far.sh').replace(/\\/g, '/')
  fs.writeFileSync(file, `#!/bin/sh\nshift\ncd "${dir.replace(/\\/g, '/')}" || exit 1\ncase "$1" in git-upload-pack*|git-receive-pack*) eval "git \${1#git-}" ;; *) exit 1 ;; esac\n`, { mode: 0o755 })
  return `sh "${file}"`
}

export interface World {
  dir: string
  remote: string
  project: string
  hub(name: string): Promise<{ hub: Hub; dataDir: string }>
  side(box: { hub: Hub; dataDir: string }, chatId: string): Side
  /** Everything reachable or not in the remote, readable as text. */
  remoteText(): string
  remoteRefs(): string[]
  close(): Promise<void>
}

export async function world(c: Ctx, name: string): Promise<World> {
  const dir = path.join(os.tmpdir(), `ensemble-duo-${name}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  // This computer's own Git settings (line ends, names) must not decide what the checks see.
  fs.writeFileSync(path.join(dir, 'gitconfig'), '[user]\n\tname = Test\n\temail = t@localhost\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n')
  const had = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig')
  const remote = path.join(dir, 'site.git')
  // The repository on the network, without a network: what Git would ask a server over SSH is done in this folder.
  const hadSsh = process.env.GIT_SSH_COMMAND
  const hadKind = process.env.GIT_SSH_VARIANT
  process.env.GIT_SSH_COMMAND = farAway(dir)
  process.env.GIT_SSH_VARIANT = 'simple'
  sh(dir, 'init', '-q', '--bare', '-b', 'main', remote)
  const project = path.join(dir, 'kerim-site')
  sh(dir, 'init', '-q', '-b', 'main', project)
  sh(project, 'config', 'core.autocrlf', 'false')
  const put = (f: string, t: string): void => {
    fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true })
    fs.writeFileSync(path.join(project, f), t)
  }
  put('README.md', '# Site\n')
  put('src/app.js', Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n')
  put('src/old.js', 'old\n')
  put('.gitignore', '.env\nnode_modules/\n')
  sh(project, 'add', '-A')
  sh(project, 'commit', '-qm', 'Begin')
  sh(project, 'remote', 'add', 'origin', FAR)
  sh(project, 'push', '-q', '-u', 'origin', 'main')
  const hubs: Hub[] = []
  return {
    dir,
    remote,
    project,
    async hub(who) {
      const box = await c.freshHub(`duo-${name}-${who}`)
      hubs.push(box.hub)
      quick(box.hub)
      return box
    },
    side(box, chatId) {
      const chat = box.hub.chats.get(chatId)!
      const lead = box.hub.lead()!
      const heard: string[] = []
      const ses = box.hub['session'](chat, lead) as unknown as { enqueue: (p: { text: string }) => void }
      ses.enqueue = (p) => void heard.push(p.text)
      const rows = (): Item[] => box.hub.openChat(chatId).items[lead.id] || []
      const side: Side = {
        ...box,
        chat,
        dir: chat.cwd,
        info: () => box.hub.duo.of(chatId)!.info(),
        sync: async () => (await box.hub.duo.calls.sync(chatId))!,
        read: (f) => {
          try {
            return fs.readFileSync(path.join(chat.cwd, f), 'utf8')
          } catch {
            return null
          }
        },
        write: (f, t) => {
          fs.mkdirSync(path.dirname(path.join(chat.cwd, f)), { recursive: true })
          fs.writeFileSync(path.join(chat.cwd, f), t)
        },
        said: (re) => rows().some((i) => i.kind === 'notice' && re.test(i.text)),
        heard,
        piece: (title) => side.info().pieces.find((p) => p.title === title)!,
        tool: async (tool, args = {}) => {
          const t = (box.hub['toolsFor'](box.hub['session'](chat, lead)) as unknown as { name: string; run(a: Record<string, unknown>): Promise<string | { text: string }> }[]).find((x) => x.name === tool)!
          const r = await t.run(args)
          return typeof r === 'string' ? r : r.text
        },
        tray: () => waitingIn(box.hub.outbox.view()),
        press: () => box.hub.outbox.send(side.tray().map(({ id, digest }) => ({ id, digest }))),
      }
      return side
    },
    remoteText() {
      const ids = sh(remote, 'cat-file', '--batch-all-objects', '--batch-check').split('\n').map((l) => l.split(' '))
      return ids.map(([id, type]) => (type === 'blob' ? execFileSync('git', ['cat-file', 'blob', id], { cwd: remote, maxBuffer: 1 << 28 }).toString('latin1') : sh(remote, 'cat-file', '-p', id))).join('\n')
    },
    remoteRefs: () => sh(remote, 'for-each-ref', '--format=%(refname)').split('\n').filter(Boolean),
    async close() {
      for (const h of hubs) await h.dispose().catch(() => {})
      if (had === undefined) delete process.env.GIT_CONFIG_GLOBAL
      else process.env.GIT_CONFIG_GLOBAL = had
      if (hadSsh === undefined) delete process.env.GIT_SSH_COMMAND
      else process.env.GIT_SSH_COMMAND = hadSsh
      if (hadKind === undefined) delete process.env.GIT_SSH_VARIANT
      else process.env.GIT_SSH_VARIANT = hadKind
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

/** No waiting between two words, and nothing by itself: the checks say when a computer looks. */
export function quick(h: Hub): void {
  Object.assign(h.duo.tuning, { pollMs: 3_600_000, quietMs: 3_600_000, gapMs: 0, soonMs: 3_600_000, maxWaitMs: 3_600_000 })
}

/** Kerim shares, Ana joins: two computers in one space. */
export async function pair(c: Ctx, w: World): Promise<{ kerim: Side; ana: Side; code: string }> {
  const [a, b] = await Promise.all([w.hub('kerim'), w.hub('ana')])
  const chat = a.hub.createChat({ cwd: w.project, title: 'Site' })
  const kerim = w.side(a, chat.id)
  const code = (await a.hub.duo.calls.start(chat.id, { me: 'Kerim', name: 'Site', agreed: true })).code!
  const joined = await b.hub.duo.calls.join(code, { me: 'Ana', agreed: true, into: path.join(w.dir, 'ana') })
  const ana = w.side(b, joined.chatId)
  await kerim.sync()
  await ana.sync()
  return { kerim, ana, code }
}

export const failed = (p: Promise<unknown>): Promise<string> => p.then(() => '', (e: Error) => e.message)
