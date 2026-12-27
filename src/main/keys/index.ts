// The safe for keys and passwords. Each is locked by the computer itself (Windows, the keychain of a Mac, the keyring of
// a Linux desktop) and lies locked in <data>/keys.json. An agent only ever knows its name. The app puts it into the
// environment of a program it starts itself, once the person allowed that chat to use it there, and blanks it in all that
// comes back (runner.ts). No agent's own shell gets one: what a provider's program reads there it also writes down.
import path from 'node:path'
import { nameFor } from '@shared/key-words'
import { KEY_ASK, KEY_NAME, type KeyAskInput, type KeyMethods, type KeyReply, type KeysView, type OpenKey } from '@shared/keys'
import { readJson, writeJson } from '../util'
import type { PermissionAsk } from '../providers/types'
import type { Shell } from '../engine/keeper'
import { Blank, isPlain, type Secret } from './blank'
import { type KeysHost, SAFE } from './door'
import { KeyedRuns } from './runner'
import { forOf, missedIn, namesIn } from './words'

interface Kept {
  name: string
  sealed: string
  madeAt: number
  usedAt?: number
  plain?: true
  /** The chats that may use it, and for what. */
  allowed: { chatId: string; for: string[] }[]
}
interface File { v: 1; keys: Kept[] }

export interface NeedsKeys {
  chatId: string
  /** Who asks, by name. */
  agent: string
  /** What the agent named, besides what its command reads. */
  names?: unknown
  command: string
  what: string
  signal: AbortSignal
  ask(ask: PermissionAsk): Promise<{ decision: string; note?: string; left?: boolean }>
}

const SHORTEST = 4
const NO_LOCK = 'This computer has no lock the app can use, so no key is kept here. On Linux that takes a keyring, as GNOME and KDE have one.'
/** A line end from copying is not part of a key. One of several lines keeps its own, as every program reads them. */
const tidy = (v: string): string => { v = v.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); return /\n./.test(v.trim()) ? v : v.trim() }
const LOST = (n: string): string => `The lock of ${n} does not open here: it was locked by another account or another computer. It has to be typed in again, in Settings, Keys.`

export class Keys implements KeyMethods {
  readonly runs = new KeyedRuns()
  private readonly file: string
  private data: File
  /** What the safe held when it was last opened, for as long as the app is open. */
  private readonly opened = new Map<string, string | null>()
  private few: Blank | null | undefined
  private found: OpenKey[] | null = null
  constructor(private readonly host: KeysHost) {
    this.file = path.join(host.dataDir(), SAFE)
    const was = readJson<Partial<File>>(this.file, {})
    this.data = { v: 1, keys: (Array.isArray(was.keys) ? was.keys : []).filter((k) => k && KEY_NAME.test(k.name) && typeof k.sealed === 'string').map((k) => ({ ...k, allowed: Array.isArray(k.allowed) ? k.allowed : [] })) }
  }

  names(): string[] { return this.data.keys.map((k) => k.name) }
  private of(name: string): Kept | undefined { return this.data.keys.find((k) => k.name === name) }

  private save(): boolean {
    this.few = undefined
    const ok = writeJson(this.file, this.data)
    this.host.changed()
    return ok
  }

  /** Null: its lock does not open here. */
  private value(k: Kept): string | null {
    const had = this.opened.get(k.name)
    if (had !== undefined) return had
    let v: string | null = null
    try { v = this.host.sealer()?.open(k.sealed) ?? null } catch { /* another account or computer */ }
    // A lock that gives back what it was given has not locked anything.
    if (v === k.sealed || !v) v = null
    this.opened.set(k.name, v)
    return v
  }

  // ───────────── the window ─────────────

  async keysView(): Promise<KeysView> {
    return {
      lock: !!this.host.sealer(),
      ...(this.host.sealer() ? {} : { note: NO_LOCK }),
      keys: this.data.keys.map((k) => ({
        name: k.name, madeAt: k.madeAt, ...(k.usedAt ? { usedAt: k.usedAt } : {}), ...(this.value(k) === null ? { lost: true as const } : {}), ...(k.plain ? { plain: true as const } : {}),
        allowed: k.allowed.flatMap((a) => { const chat = this.host.chatName(a.chatId); return chat === undefined ? [] : [{ chatId: a.chatId, chat, for: a.for }] }),
      })).sort((a, b) => a.name.localeCompare(b.name)),
      open: this.found && await Promise.all(this.found.map(async (o) => { const { name, safe } = await this.place(o); return { ...o, name, safe } })),
    }
  }

  /** Whether a key that lies open is in the safe, and under which name it is or would be: never in the place of another. */
  private async place(o: OpenKey): Promise<{ name: string; safe: boolean; value: string | null }> {
    const value = await (await import('./open')).readOpen(o)
    const full = `${nameFor(path.basename(o.folder)) || 'OTHER'}_${o.name}`.slice(-60).replace(/^[^A-Za-z]+/, '')
    const names = [o.name, full, ...Array.from({ length: 50 }, (_, i) => `${o.name}_${i + 2}`)]
    const same = value !== null && names.find((n) => { const k = this.of(n); return k && this.value(k) === tidy(value) })
    if (same) return { name: same, safe: true, value }
    return { name: names.find((n) => { const k = this.of(n); return !k || this.value(k) === null }) ?? o.name, safe: false, value }
  }

  async keysPut(name: string, value: string): Promise<KeyReply> {
    name = String(name ?? '').trim()
    value = tidy(String(value ?? ''))
    if (!KEY_NAME.test(name)) return { ok: false, why: 'A name is letters, digits and underscores, and does not start with a digit: SHOP_API_KEY.' }
    if (/^(?:PATH|HOME|USER|USERNAME|USERPROFILE|SHELL|TEMP|TMP|TMPDIR|PWD|LANG|SYSTEMROOT|WINDIR|COMSPEC|APPDATA|LOCALAPPDATA|NODE_OPTIONS|LD_PRELOAD|BASH_ENV|ENV|IFS|PERL5OPT|PYTHONPATH|DYLD_\w+|GIT_(?!\w*(?:TOKEN|PASS|PASSWORD|SECRET|PAT)$)\w+|ENSEMBLE_\w+)$/i.test(name)) return { ok: false, why: 'Programs use this name for something else. Pick another.' }
    if (value.trim().length < SHORTEST) return { ok: false, why: 'This is too short to be known again in a text, so it could not be blanked.' }
    if (value.includes('\0') || value.length > 30_000) return { ok: false, why: 'No program could be given this. It has to be text of at most 30,000 characters.' }
    if (!this.host.sealer()) return { ok: false, why: NO_LOCK }
    let sealed: string
    try { sealed = this.host.sealer()!.seal(value) } catch (e) { return { ok: false, why: `The computer could not lock it: ${(e as Error).message}` } }
    if (sealed.includes(value)) return { ok: false, why: NO_LOCK }
    const had = this.of(name)
    const next: Kept = { name, sealed, madeAt: Date.now(), ...(isPlain(value) ? { plain: true as const } : {}), allowed: had?.allowed ?? [] }
    this.data.keys = [...this.data.keys.filter((k) => k !== had), next]
    this.opened.set(name, value)
    if (!this.save()) {
      this.data.keys = [...this.data.keys.filter((k) => k !== next), ...(had ? [had] : [])]
      this.opened.delete(name)
      return { ok: false, why: 'It could not be written down. Check the free space on this drive.' }
    }
    return { ok: true, ...(next.plain ? { words: 'So short a password can only be blanked where it stands whole.' } : {}) }
  }

  async keysRemove(name: string): Promise<KeyReply> {
    const k = this.of(name)
    if (!k) return { ok: true }
    this.data.keys = this.data.keys.filter((x) => x !== k)
    this.opened.delete(name)
    // The copy from before the last writing has it too.
    return this.save() && writeJson(this.file, this.data) ? { ok: true } : { ok: false, why: 'It could not be written down. Check the free space on this drive.' }
  }

  async keysTakeBack(name: string, chatId: string): Promise<KeyReply> {
    const k = this.of(name)
    if (k) { k.allowed = k.allowed.filter((a) => a.chatId !== chatId); this.save() }
    return { ok: true }
  }

  async keysLook(): Promise<KeysView> {
    const { openKeys } = await import('./open')
    this.found = await openKeys(this.host.folders())
    return this.keysView()
  }

  async keysTake(id: string, out: boolean): Promise<KeyReply> {
    const o = this.found?.find((x) => x.id === id)
    if (!o) return { ok: false, why: 'It is not there any more. Look again.' }
    const { name, safe, value } = await this.place(o)
    if (value === null) return { ok: false, why: `${o.file} is different now. Look again.` }
    if (!safe) {
      const r = await this.keysPut(name, value)
      if (!r.ok) return r
    }
    if (!out) return { ok: true, words: `${name} is in the safe. It is still in ${o.file} too.` }
    const no = await (await import('./open')).takeOut(o, value)
    if (no) return { ok: false, why: no }
    this.found = this.found!.filter((x) => x !== o)
    this.host.changed()
    return { ok: true, words: `${name} is in the safe and out of ${o.file}.` }
  }

  // ───────────── a command that needs keys ─────────────

  /** The keys a command names. Empty: it needs none. */
  needs(command: string, names?: unknown): string[] {
    const named = (Array.isArray(names) ? names : typeof names === 'string' ? names.split(/[\s,]+/) : []).map((n) => String(n).replace(/^\$\{?|\}$/g, '').trim()).filter(Boolean)
    return [...new Set([...named, ...namesIn(command, this.names())])]
  }

  /** The person allows a chat to use them for this, once, or types in what is not there yet. Words: not allowed. */
  async allow(o: NeedsKeys): Promise<{ names: string[]; asked: boolean } | { no: string } | null> {
    const names = this.needs(o.command, o.names)
    if (!names.length) return null
    const odd = names.find((n) => !KEY_NAME.test(n))
    if (odd) return { no: `${odd} is not the name of a key. Name it as the program reads it from its environment: SHOP_API_KEY.` }
    if (!this.host.sealer()) return { no: NO_LOCK }
    /** Not in the safe, or behind a lock that does not open here: it is typed in first. */
    const missing = new Set(names.filter((n) => { const k = this.of(n); return !k || this.value(k) === null }))
    const wants = forOf(o.command)
    const news = names.filter((n) => missing.has(n) || wants.some((w) => !this.of(n)!.allowed.find((a) => a.chatId === o.chatId)?.for.includes(w)))
    if (news.length) {
      const input: KeyAskInput = { keys: news.map((name) => (missing.has(name) ? { name, missing: true as const } : { name })), for: wants, command: o.command, what: o.what }
      const r = await o.ask({ toolName: KEY_ASK, title: `${o.agent} wants to use ${news.join(', ')}`, detail: o.what, input, canRemember: false, signal: o.signal, personOnly: true })
      if (r.decision === 'deny') return { no: r.left ? `Not started. ${r.note || 'The person is asked whether it may use the key.'}` : `Not started: the person did not allow ${news.join(', ')} for this.${r.note ? ` They said: ${r.note}` : ''}` }
      const none = news.filter((n) => !this.of(n))
      if (none.length) return { no: `Not started: ${none.join(', ')} is not in the safe. The person can put it there in Settings, Keys.` }
      for (const n of news) {
        const k = this.of(n)!
        const at = k.allowed.find((a) => a.chatId === o.chatId)
        if (at) at.for = [...new Set([...at.for, ...wants])].slice(-60)
        else k.allowed.push({ chatId: o.chatId, for: wants })
      }
      this.save()
    }
    const shut = names.find((n) => this.value(this.of(n)!) === null)
    return shut ? { no: LOST(shut) } : { names, asked: news.length > 0 }
  }

  /** Starts it, with the keys in its environment. Asked again here, since it may have waited in line meanwhile. */
  async start(o: { chatId: string; names: string[]; dir: string; command: string; cwd: string; root: string; shell: Shell; over?: () => void }): Promise<void> {
    const wants = forOf(o.command)
    const secrets: Secret[] = o.names.map((name) => {
      const k = this.of(name)
      const value = k && k.allowed.some((a) => a.chatId === o.chatId && wants.every((w) => a.for.includes(w))) ? this.value(k) : null
      if (!k || value === null) throw new Error(`${name} may not be used any more.`)
      k.usedAt = Date.now()
      return { name, value }
    })
    this.save()
    const home = this.host.home?.()
    await this.runs.start({ dir: o.dir, command: o.command, cwd: o.cwd, shell: o.shell, root: o.root, secrets, over: o.over, skip: this.host.dataDir(), ...(home ? { home, env: { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') } } : {}) })
  }

  /** The chat is gone, and what it was allowed with it. */
  forget(chatId: string): void {
    let hit = false
    for (const k of this.data.keys) { const n = k.allowed.length; k.allowed = k.allowed.filter((a) => a.chatId !== chatId); hit ||= n !== k.allowed.length }
    if (hit) this.save()
  }

  // ───────────── what comes back some other way ─────────────

  /** Knows every key of the safe when it sees one: for what comes back without a key having been given. */
  private get all(): Blank | null {
    if (this.few === undefined) {
      const secrets = this.data.keys.flatMap((k): Secret[] => { const value = this.value(k); return value ? [{ name: k.name, value }] : [] })
      this.few = secrets.length ? new Blank(secrets, true) : null
    }
    return this.few
  }
  clean(text: string): string { return text.length > 5 && text.length < 8 * 1024 * 1024 ? this.all?.clean(text) ?? text : text }
  /** The same through all words of a value. Undefined: there was no key in it. */
  cleanAll(value: unknown): unknown {
    let hit = false
    const go = (v: unknown, deep: number): unknown => {
      if (typeof v === 'string') { const c = this.clean(v); if (c !== v) hit = true; return c }
      if (deep > 8 || !v || typeof v !== 'object') return v
      return Array.isArray(v) ? v.map((x) => go(x, deep + 1)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x, deep + 1)]))
    }
    const out = go(value, 0)
    return hit ? out : undefined
  }

  /** An agent's own shell that means a key of the safe: it is not there, and where it is. */
  ownShell(command: string): string {
    const names = namesIn(command, this.names()).filter((n) => process.env[n] === undefined)
    return names.length ? `Not run: ${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} in the app's safe, and your own shell does not have ${names.length > 1 ? 'them' : 'it'}. Use the \`run\` tool with keys: ${JSON.stringify(names)}. The app puts ${names.length > 1 ? 'them' : 'it'} in and blanks ${names.length > 1 ? 'them' : 'it'} in what comes back.` : ''
  }

  /** After a command that failed for want of a key: how it gets it. */
  tip(output: string): string {
    const { there, other } = missedIn(output, this.names())
    if (there.length) return `${there.join(', ')} ${there.length > 1 ? 'are' : 'is'} in the app's safe. Run this with the \`run\` tool and keys: ${JSON.stringify(there)}; you never see the value.`
    return other.length && this.host.sealer() ? `If it needs ${other.join(', ')}: run it with the \`run\` tool and keys: ${JSON.stringify(other)}. The person is asked for it once, in a box you do not see. Never ask for a key in the chat.` : ''
  }

  dispose(): Promise<void> { return this.runs.stopAll() }
}
