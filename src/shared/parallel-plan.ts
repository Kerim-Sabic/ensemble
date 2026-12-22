/**
 * Plan different required results, never copies of a bet. No request, process,
 * clock, filesystem, provider or price lookup. Sizes are relative estimates only.
 */
export interface WorkUnit {
  id: string
  check: string
  reads: string[]
  writes: string[]
  after?: string[]
  size?: number
}

export interface WorkCurve {
  width: number
  finish: number
  peak: number
  first: string[]
}

export interface WorkPlan {
  selected: WorkCurve
  curve: WorkCurve[]
  serial: number
  critical: number
}

export type Priority = 'path' | 'arrival'

export function checkKey(text: string): string {
  return text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
}

/** File claims are relative to one repository. No glob, traversal, platform
 * alias or alternate stream. The disk layer must also check links and aliases. */
export function claimPath(raw: string): string {
  if (typeof raw !== 'string' || !raw || raw.length > 1024) throw Error('Name a relative file.')
  const p = raw.normalize('NFKC').replaceAll('\\', '/').toLowerCase()
  if (/[\u0000-\u001f\u007f:*?"<>|]/.test(p) || p.length > 1024 || p.split('/').some(s =>
    !s || s === '.git' || s === '..' || s === '.' || s.trim() !== s || s.endsWith('.') ||
    /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s))) {
    throw Error('Use project-relative paths without a drive, wildcard, hidden Git folder or parent reference.')
  }
  return p
}

function filesOf(paths: string[]) {
  const pathsOnly = new Set(paths)
  const parents = new Set<string>()
  for (const p of pathsOnly) {
    for (let i = p.indexOf('/'); i >= 0; i = p.indexOf('/', i + 1)) parents.add(p.slice(0, i))
  }
  return { pathsOnly, parents }
}

type Scope = ReturnType<typeof filesOf>
function intersects(a: Scope, b: Scope): boolean {
  if (!a.pathsOnly.size || !b.pathsOnly.size) return false
  for (const p of a.pathsOnly) if (b.pathsOnly.has(p) || b.parents.has(p)) return true
  for (const p of b.pathsOnly) if (a.parents.has(p)) return true
  return false
}

export function claimsCollide(a: Pick<WorkUnit, 'reads' | 'writes'>, b: Pick<WorkUnit, 'reads' | 'writes'>): boolean {
  const aw = filesOf(a.writes.map(claimPath)), bw = filesOf(b.writes.map(claimPath))
  return intersects(aw, bw) || intersects(aw, filesOf(b.reads.map(claimPath))) || intersects(bw, filesOf(a.reads.map(claimPath)))
}

function validate(units: WorkUnit[]) {
  if (units.length < 1 || units.length > 128) throw Error('Use 1 to 128 units.')
  const checks = new Set<string>()
  const ids = new Set<string>()
  const data = units.map((u,i) => {
    if (!u || typeof u.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(u.id)) throw Error('Use a short lowercase ID for each job.')
    if (ids.has(u.id)) throw Error('Duplicate ID ' + u.id)
    ids.add(u.id)
    const key = typeof u.check === 'string' && checkKey(u.check)
    if (!key || key.length < 3 || u.check.length > 280) throw Error('Give ' + u.id + ' a separate check.')
    if (checks.has(key)) throw Error('Two jobs have the same check. Give it one owner.')
    checks.add(key)
    if (!Array.isArray(u.reads) || !Array.isArray(u.writes) || u.reads.length + u.writes.length < 1) throw Error('Declare the files for ' + u.id)
    const size = u.size ?? 1
    if (!Number.isInteger(size) || size < 1 || size > 10) throw Error('Size must be 1 through 10.')
    if (u.after !== undefined && (!Array.isArray(u.after) || u.after.length > units.length)) throw Error('Check the dependencies of ' + u.id)
    const after = [...new Set(u.after)]
    const reads = filesOf(u.reads.map(claimPath)), writes = filesOf(u.writes.map(claimPath))
    return { id: u.id, i, after, size, reads, writes, rank: 0, following: [] as number[] }
  })
  const index = new Map(data.map(v => [v.id,v.i]))
  for (const u of data) {
    for (const key of u.after) {
      const at = index.get(key)
      if (at === undefined) throw Error('Unknown dependency for ' + u.id)
      data[at].following.push(u.i)
    }
  }
  function rank(i: number): number {
    const v = data[i]
    if (v.rank < 0) throw Error('Dependency cycle at ' + v.id)
    if (v.rank > 0) return v.rank
    v.rank = -1
    v.rank = v.size + Math.max(0,...v.following.map(rank))
    return v.rank
  }
  for (const v of data) rank(v.i)
  return data
}

export interface WorkSlot {
  id: string
  after: string[]
  size: number
  conflicts: ReadonlySet<string>
  rank: number
}

/** A chain of readers can be concurrent. Intersecting writers wait even without
 * a dependency. An explicit dependency always requires the predecessor to pass. */
export class WorkGraph {
  readonly arrival: readonly WorkSlot[]
  readonly path: readonly WorkSlot[]
  readonly critical: number
  readonly serial: number
  constructor(units: WorkUnit[]) {
    const data = validate(units)
    const locks = data.map(() => new Set<string>())
    for (const a of data) for (const b of data) {
      if (a.i <= b.i) continue
      if (intersects(a.writes,b.writes) || intersects(a.writes,b.reads) || intersects(b.writes,a.reads)) {
        locks[a.i].add(b.id)
        locks[b.i].add(a.id)
      }
    }
    this.arrival = data.map(({id, after, size, rank},i) => ({id,after,size,rank,conflicts:locks[i]}))
    this.path = [...this.arrival].sort((a,b) => b.rank - a.rank)
    this.critical = this.path[0].rank
    this.serial = this.arrival.reduce((s,r) => s + r.size, 0)
  }

  /** Unknown effects still own their files. No calendar event alone can unlock them. */
  ready(passed: ReadonlySet<string>, held: ReadonlySet<string>, count: number, priority: Priority = 'path',
    retired?: ReadonlySet<string>): WorkSlot[] {
    if (!Number.isSafeInteger(count) || count <= 0) return []
    const picked: WorkSlot[] = []
    const blocked = new Set(held)
    for (const u of this.arrival) if (held.has(u.id)) for (const k of u.conflicts) blocked.add(k)
    for (const u of this[priority]) {
      // A known harmless failure remains ineligible and cannot satisfy dependencies.
      // It has no outstanding write to hold up unrelated later work.
      if (passed.has(u.id) || retired?.has(u.id) || blocked.has(u.id) || u.after.some(k => !passed.has(k))) continue
      picked.push(u)
      if (picked.length === count) break
      for (const k of u.conflicts) blocked.add(k)
    }
    return picked
  }

  private forecast(width: number): WorkCurve {
    const passed = new Set<string>(), active = new Map<string,number>()
    let finish = 0, peak = 0
    const first: string[] = []
    while (passed.size < this.arrival.length) {
      const open = this.ready(passed,new Set(active.keys()),width-active.size)
      for (const r of open) {
        if (!finish) first.push(r.id)
        active.set(r.id, finish + r.size)
      }
      if (!active.size) throw Error('No feasible schedule.')
      peak = Math.max(peak,active.size)
      finish = Math.min(...active.values())
      for (const [id,time] of active) if (time <= finish) {
        active.delete(id)
        passed.add(id)
      }
    }
    return { width, finish, peak, first }
  }

  plan(limit: number): WorkPlan {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw Error('No capacity for a new worker.')
    const curve = Array.from({ length: Math.min(limit, this.arrival.length) }, (_,i) => this.forecast(i+1))
    const best = Math.min(...curve.map(r=>r.finish))
    // Use the smallest crew within 5% of the fastest feasible forecast.
    const selected = curve.find(r=>100*r.finish<=105*best)!
    return { selected, curve, serial:this.serial, critical:this.critical }
  }
}
