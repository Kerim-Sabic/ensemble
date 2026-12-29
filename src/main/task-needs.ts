// A task's stated needs, weighed with what the hub already knows (the rules are in src/shared/task-needs.ts).
// This file gathers the facts and words the answers; it starts no program, asks nobody and allows nothing.
// The hub calls it wherever a task gets an owner or a model: when it is handed out, when it starts, when it is
// tried again, and when it or its agent moves. A task without needs never reaches it.
import fs from 'node:fs'
import path from 'node:path'
import type { Account, Chat, ModelOption, Task } from '@shared/types'
import type { SoundRoute } from '@shared/media'
import {
  fitOf,
  heldWords,
  namedWords,
  needsAck,
  needsNote,
  parseNeeds,
  pinRevision,
  storedNeeds,
  unresolvedWords,
  type Fit,
  type SeatFacts,
  type SoundGrantFact,
  type StatedNeeds,
  type TaskNeed,
} from '@shared/task-needs'
import { gitRoot } from './repository'

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** The text of a small file Git keeps, or undefined when it is missing, no plain file, or larger than Git writes there. */
function small(file: string, max = 4096): string | undefined {
  try {
    const st = fs.statSync(file)
    return st.isFile() && st.size <= max ? fs.readFileSync(file, 'utf8') : undefined
  } catch {
    return undefined
  }
}

/** A branch whose own file Git has packed away: its line in packed-refs. */
function packed(common: string, name: string): string | undefined {
  const text = small(path.join(common, 'packed-refs'), 8 * 1024 * 1024)
  if (!text) return undefined
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (line.length <= name.length + 1 || !line.endsWith(name) || line[line.length - name.length - 1] !== ' ') continue
    const id = line.slice(0, line.length - name.length - 1)
    if (OBJECT_ID.test(id)) return id
  }
  return undefined
}

/**
 * The commit a folder is checked out at, from Git's own files: a handful of small reads, no program started and
 * nothing awaited, so a task can be weighed in the same breath as it is handed over. Empty when it cannot be told
 * for sure (no repository, no commit yet, references kept in a form that is not plain files), and a commit that
 * is not known never passes. Whether the folder holds uncommitted changes is not read here.
 */
export function checkedOut(dir: string): { head?: string } {
  try {
    const root = dir ? gitRoot(dir) : null
    if (!root) return {}
    const dot = path.join(root, '.git')
    let gitDir = dot
    if (!fs.statSync(dot).isDirectory()) {
      // A worktree or a submodule: its .git is one line that says where Git keeps it.
      const at = /^gitdir: (.+)$/.exec((small(dot) || '').trim())
      if (!at) return {}
      gitDir = path.resolve(root, at[1])
    }
    // Branches of a worktree live with the checkout it was made from.
    const shared = small(path.join(gitDir, 'commondir'))?.trim()
    const common = shared ? path.resolve(gitDir, shared) : gitDir
    let value = small(path.join(gitDir, 'HEAD'))?.trim()
    for (let hops = 0; value && hops < 5; hops++) {
      if (OBJECT_ID.test(value)) return { head: value }
      const ref = /^ref: (refs\/[^\s\\~^:?*[]+)$/.exec(value)
      if (!ref || ref[1].includes('..')) return {}
      const name = ref[1]
      // Its own file is the newest word, and a file that is there but unreadable is not papered over with the
      // packed list, which only says what was true when Git last tidied up.
      const own = small(path.join(common, name)) ?? (common !== gitDir ? small(path.join(gitDir, name)) : undefined)
      value = own !== undefined ? own.trim() : packed(common, name)
    }
    return {}
  } catch {
    return {}
  }
}

/** What the hub is asked for. Every answer is something it already holds: nothing is probed, asked or allowed to give it. */
export interface NeedsHost {
  /** The sign-in an account, or an agent started in a chat, works on (AccountManager.baseId). */
  baseId(id: string): string
  /** How a sound reaches the model a teammate would run, and which model that is: the one named, else its own, else its sign-in's (Hub.soundReach). */
  soundReach(id: string, model?: string): { route: SoundRoute; model?: string }
  /** The models a sign-in offers (Hub.choices). */
  choices(account: Account): ModelOption[]
  /** What a Gemini agent said it takes when it last started on that sign-in; undefined before it has run. */
  declared(baseId: string): { image?: boolean } | undefined
  /** Which hands the app has right now (Hands.abilities). */
  abilities(): { browser: boolean; computer: boolean }
  /** The setting for control of this computer. */
  computer(): 'on' | 'ask' | 'off' | undefined
  /** A run nobody is watching (Guard.unattended). */
  unattended(chat: Chat): boolean
  /** Approvals to hear this task's sound that are in force right now. Left out: there are none, which is how it is while a task turn carries no approval. */
  grants?(chat: Chat, task?: Pick<Task, 'id'>): SoundGrantFact[]
}

/** Whether a model takes pictures, by what its own runtime says (as src/shared/media.ts does for sound), never by its name. */
function takesPictures(account: Pick<Account, 'provider'>, model: ModelOption | undefined, declared: { image?: boolean } | undefined): boolean | undefined {
  if (account.provider === 'claude' || account.provider === 'grok') return true
  if (account.provider === 'gemini') return declared?.image
  if (account.provider === 'chatgpt') return model?.inputModalities ? model.inputModalities.includes('image') : undefined
  return false
}

export interface RouteOptions {
  /** The task, once there is one: its own checkout is where the work happens while that is active. */
  task?: Pick<Task, 'id' | 'worktree'>
  /**
   * The model the task would run on with a teammate: a model's value; undefined for the one the account is set
   * to; null when that teammate cannot run the model the task names, which rules it out.
   */
  modelOf?: (account: Account) => string | null | undefined
}

/** One task's needs, weighed against whoever the hub asks about. Made where the question comes up, and thrown away after. */
export class NeedsRoute {
  private head?: { head?: string }

  constructor(
    private readonly host: NeedsHost,
    private readonly chat: Chat,
    readonly needs: TaskNeed[],
    private readonly o: RouteOptions = {},
  ) {}

  private has(kind: TaskNeed['kind']): boolean {
    return this.needs.some((n) => n?.kind === kind)
  }

  /** Read once for everyone weighed: they would all work in the same folder. */
  private checkout(): { head?: string } {
    const wt = this.o.task?.worktree
    return (this.head ??= checkedOut(wt?.state === 'active' ? wt.path : this.chat.cwd))
  }

  /**
   * What is known about `who` doing the task on `on`'s sign-in. Only the facts the task's needs ask about are
   * gathered. `on` differs from `who` for an agent weighed on a sign-in it is not on yet.
   */
  private seat(who: { id: string; name: string }, on: Account, base: string, model: string | undefined): SeatFacts {
    const seat: SeatFacts = {
      id: who.id,
      name: who.name,
      base,
      local: on.provider !== 'operator',
      attended: !this.host.unattended(this.chat),
      offline: this.chat.videoOffline === true,
      model,
    }
    if (this.has('original-audio')) {
      const reach = this.host.soundReach(on.id, model)
      seat.sound = { route: reach.route }
      seat.model = model || reach.model
      seat.grants = this.host.grants?.(this.chat, this.o.task) || []
    }
    if (this.has('exact-revision')) seat.checkout = this.checkout()
    if (this.has('interactive-window')) {
      const can = this.host.abilities()
      const set = this.host.computer()
      // The model it would run when the task names none is the hub's to say (an agent started in a chat runs its
      // sign-in's), so that a sign-in weighed for a new agent and the agent itself are weighed on the same one.
      const value = seat.model || this.host.soundReach(on.id, model).model
      const option = value ? this.host.choices(on).find((m) => m.value === value) : undefined
      seat.model ||= option?.value
      seat.window = {
        computer: !can.computer || set === 'off' ? 'off' : set === 'on' ? 'ready' : set === 'ask' ? 'ask' : undefined,
        browser: can.browser,
        pictures: takesPictures(on, option, this.host.declared(base)),
      }
    }
    return seat
  }

  /** Whether what was weighed holds for one model only: hearing always (an approval is for one model), seeing where the models of a sign-in differ in it. */
  private perModel(on: Account): boolean {
    return this.has('original-audio') || (this.has('interactive-window') && on.provider === 'chatgpt')
  }

  private weigh(who: { id: string; name: string }, on: Account, base: string, model: string | null | undefined): Fit {
    const named = model === undefined ? this.o.modelOf?.(on) : model
    if (named === null) {
      return { id: who.id, name: who.name, ok: false, checks: this.needs.slice(0, 1).map((need) => ({ need, ok: false, gap: 'ability' as const, why: 'it cannot run the model this task names' })) }
    }
    return fitOf(this.needs, this.seat(who, on, base, named || undefined))
  }

  /** A teammate as it stands: an account, or an agent on the sign-in it has now. `model`: one settled for the task, else the one the options name. */
  fit(account: Account, model?: string | null): Fit {
    return this.weigh(account, account, this.host.baseId(account.id), model)
  }

  /** An agent weighed on a sign-in it would move to, before it moves: what was approved for it where it is does not come along. */
  fitOn(agent: Account, base: Account, model?: string | null): Fit {
    return this.weigh(agent, base, base.id, model)
  }

  /** An agent that is not started yet, on the sign-in it would work on. It starts with no approval of its own. */
  fitNew(base: Account, model?: string | null): Fit {
    return this.weigh({ id: `new:${base.id}`, name: `A new agent on ${base.name}` }, base, base.id, model)
  }

  /** For the hub's own choosing: whether a teammate may be chosen at all. The choosing itself stays as it is. */
  readonly fits = (account: Account): boolean => this.fit(account).ok

  /** The same for a sign-in a new agent would be started on. */
  readonly fitsNew = (base: Account): boolean => this.fitNew(base).ok

  /**
   * The model to keep the task on, when what was weighed holds for one model only: the very model that was
   * weighed. Undefined when the needs do not depend on the model, or none is known: the task's model is then
   * chosen as for any other task, and weighed again when the task starts.
   */
  bound(account: Account, model?: string | null): string | undefined {
    if (!this.perModel(account)) return undefined
    const named = model === undefined ? this.o.modelOf?.(account) : model
    return named === null ? undefined : this.seat(account, account, this.host.baseId(account.id), named || undefined).model
  }

  /** Nobody who can take work fits: what whoever handed the task out is told. `weighed`: everyone who was considered. */
  nobody(weighed: Account[]): string {
    return unresolvedWords(this.needs, weighed.map((a) => this.fit(a)))
  }

  /** The same when a new agent was to be started for it: the sign-ins it could have worked on. */
  nobodyNew(bases: Account[]): string {
    return unresolvedWords(this.needs, bases.map((a) => this.fitNew(a)))
  }

  /** A teammate named for the task: empty when it fits, else why not. It is never given to someone else in their place. */
  named(account: Account, others: Account[] = [], model?: string | null): string {
    const fit = this.fit(account, model)
    return fit.ok ? '' : namedWords(this.needs, fit, others.filter((a) => a.id !== account.id).map((a) => this.fit(a)))
  }

  /** The same for a sign-in named for a new agent. */
  namedNew(base: Account, others: Account[] = [], model?: string | null): string {
    const fit = this.fitNew(base, model)
    return fit.ok ? '' : namedWords(this.needs, fit, others.filter((a) => a.id !== base.id).map((a) => this.fitNew(a)))
  }

  /**
   * Asked again when a task that was already handed out starts, is tried again, or changes owner or model: empty
   * when its owner still fits, else the task's report in place of the work.
   */
  held(account: Account, model: string | null | undefined, when: 'start' | 'move' | 'model' = 'start'): string {
    const fit = this.fit(account, model)
    return fit.ok ? '' : heldWords(this.needs, fit, when)
  }

  /** What the owner is told with the brief, to follow "Note from the app: ". Empty when it does not fit. */
  note(account: Account, model?: string | null): string {
    return needsNote(this.needs, this.fit(account, model))
  }

  /** What whoever handed it out is told, after the line that says who has it. */
  ack(account: Account, model?: string | null): string {
    return needsAck(this.needs, this.fit(account, model))
  }
}

/** Reads what a tool was given as `needs`, and weighs tasks that have some. One for the hub. */
export class TaskNeeds {
  constructor(private readonly host: NeedsHost) {}

  /**
   * `needs` as assign_task or spawn_agent got it: the settled needs (none for ordinary work), or the words of a
   * refusal. A task kept to a commit without naming one is kept to the commit the chat's folder is at right now.
   */
  read(chat: Chat, input: unknown): TaskNeed[] | string {
    const parsed = parseNeeds(input)
    if ('error' in parsed) return parsed.error
    if (!parsed.needs.some((n) => n.kind === 'exact-revision' && !n.commit)) return parsed.needs
    const pinned = pinRevision(parsed.needs, checkedOut(chat.cwd).head)
    return 'error' in pinned ? pinned.error : pinned.needs
  }

  /** Null for a task without needs: the caller then does exactly what it did before. */
  route(chat: Chat, needs: StatedNeeds, o: RouteOptions = {}): NeedsRoute | null {
    const list = storedNeeds(needs)
    return list.length ? new NeedsRoute(this.host, chat, list, o) : null
  }
}
