// A protected handoff must reach disk before the renderer or another worker can see it.
// Keep one replacement record for a burst. This is a set of current rows, never a list
// of operations to execute. Only a successful full snapshot can retire the record.
import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { neverSaved, readJson } from './util'
import { TaskLog } from './task-log'
import type { Task } from '../shared/types'

type Stamp = { epoch: number; id: string }
type Snapshot = Task & { savedHandoffs?: Stamp }
type Overlay = { version: 1; chat: string; base: Stamp; changes: [number, Task][] }
type Active = { chat: string; base: Stamp; count: number; changes: Map<number, Task> }
const limit = 512 * 1024
const maxChanges = 48
const digest = (v: string) => createHash('sha256').update(v).digest('hex')
const stamp = (rows: Task[]) => (rows[0] as Snapshot | undefined)?.savedHandoffs
const fileOf = (file: string) => file + '.handoffs'

function encode(overlay: Overlay): string {
  const data = JSON.stringify(overlay)
  // One synced file, including the checksum. Never acknowledge before the atomic rename.
  return JSON.stringify({ checksum: digest(data), data })
}

function valid(s?: Stamp): s is Stamp {
  return !!s && Number.isSafeInteger(s.epoch) && s.epoch > 0 && typeof s.id === 'string' && s.id.length === 36
}

function restored(raw: string, rows: Task[], chat: string): Active | undefined {
  const base = stamp(rows)
  if (!valid(base)) throw Error('Missing handoff snapshot')
  const entry = JSON.parse(raw)
  if (typeof entry.data !== 'string' || digest(entry.data) !== entry.checksum) throw Error('Damaged handoff record')
  const o: Overlay = JSON.parse(entry.data)
  if (o.version !== 1 || o.chat !== chat || !valid(o.base)) throw Error('Unrecognized handoff record')
  // A complete snapshot was saved, then the process stopped before retiring the older file.
  if (base.epoch > o.base.epoch) return
  if (base.epoch !== o.base.epoch || base.id !== o.base.id) throw Error('Handoff snapshot mismatch')
  if (!Array.isArray(o.changes) || !o.changes.length || o.changes.length > maxChanges) throw Error('Invalid changes')
  const changes = new Map<number, Task>()
  const ids = new Set(rows.map(t => t.id))
  for (const [i, row] of o.changes) {
    if (!Number.isSafeInteger(i) || i < 0 || i > rows.length || changes.has(i) ||
        row?.chatId !== chat || !row.id || (i === rows.length ? ids.has(row.id) : rows[i].id !== row.id)) {
      throw Error('Misdirected handoff')
    }
    changes.set(i, row)
    ids.add(row.id)
    rows[i] = row
  }
  return { chat, base, count: rows.length, changes }
}

export class HandoffStore {
  private active = new Map<string, Active>()
  private refused = new Set<string>()
  private dirty = new Set<string>()
  /** Writes the rows that changed; the stamp that retires a record goes in the same line. */
  readonly disk = new TaskLog()

  /** A queued ordinary edit or a delivered receipt must also survive the next acknowledgement. */
  ordinaryEdit(file: string): void {
    if (this.active.has(file)) this.dirty.add(file)
  }

  needsCheckpoint(file: string): boolean {
    return !!this.active.get(file)?.changes.size
  }

  drop(file: string): void {
    this.disk.forget(file)
    this.active.delete(file)
    this.refused.delete(file)
    this.dirty.delete(file)
  }

  blocked(file: string): boolean {
    return this.refused.has(file)
  }

  /** On a damaged or unreadable committed record, keep the evidence intact and prohibit replay. */
  read(file: string, chat: string): Task[] {
    if (this.refused.has(file)) return []
    // Most chats never handed anything out.
    if (neverSaved(file)) {
      this.active.delete(file)
      return []
    }
    if (this.disk.broken(file)) {
      this.refused.add(file)
      return []
    }
    const rows = readJson<Task[]>(file, [])
    const source = fileOf(file)
    try {
      if (stamp(rows) && !valid(stamp(rows))) throw Error('Invalid handoff snapshot')
      let raw: string | undefined
      try {
        if (fs.statSync(source).size > limit) throw Error('Oversized handoff record')
        raw = fs.readFileSync(source, 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      }
      const state = raw === undefined ? undefined : restored(raw, rows, chat)
      if (state) this.active.set(file, state)
      else this.active.delete(file)
      return rows
    } catch {
      this.refused.add(file)
      return []
    }
  }

  /** A stable snapshot is also a boundary for older versions that read just tasks.json. */
  snapshot(file: string, rows: Task[]): boolean {
    if (this.refused.has(file)) return false
    const prior = this.active.get(file)?.base ?? stamp(rows)
    if (!prior && !rows.some(t => t.handoff)) return this.disk.save(file, rows)
    if (!rows.length || (prior && !valid(prior))) return false
    const base = { epoch: (prior?.epoch ?? 0) + 1, id: randomUUID() }
    const copy: Snapshot[] = rows.slice()
    copy[0] = { ...copy[0], savedHandoffs: base }
    if (!this.disk.save(file, copy)) return false
    const old = this.active.get(file)
    this.active.set(file, { chat: rows[0].chatId, base, count: rows.length, changes: new Map() })
    this.dirty.delete(file)
    // A held older file is harmless. The snapshot's newer epoch fences it out.
    if (old?.changes.size || prior) {
      try { fs.unlinkSync(fileOf(file)) } catch { /* stale or absent */ }
    }
    return true
  }

  /** New admissions can only append. A batch is represented by one atomic replacement. */
  save(file: string, rows: Task[], changed: Task[]): boolean {
    if (this.refused.has(file)) return false
    const state = this.active.get(file)
    if (!state || state.count > rows.length || !changed.length || this.dirty.has(file) || this.disk.unsure.has(file)) return this.snapshot(file, rows)
    const changes = new Map(state.changes)
    for (const row of changed) {
      const i = rows.indexOf(row)
      if (i < 0 || row.chatId !== state.chat) return false
      changes.set(i, row)
    }
    for (let i = state.count; i < rows.length; i++) changes.set(i, rows[i])
    if (changes.size > maxChanges) return this.snapshot(file, rows)
    const data = encode({ version: 1, base: state.base, chat: state.chat, changes: [...changes].sort(([a],[b]) => a-b) })
    if (Buffer.byteLength(data) > limit) return this.snapshot(file, rows)
    const out = fileOf(file)
    const tmp = out + '.' + process.pid + '.tmp'
    try {
      fs.writeFileSync(tmp, data, { encoding: 'utf8', flush: true })
      fs.renameSync(tmp, out)
    } catch {
      return false
    }
    state.count = rows.length
    state.changes = changes
    return true
  }
}
