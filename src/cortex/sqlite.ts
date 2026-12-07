// A thin layer over node:sqlite (built into Node 22.13+ and into Electron 45's Node 24), so the
// engine needs no native module that must be rebuilt for every Electron version and every machine.
// Verified 2026-12-07: FTS5, contentless_delete, bm25() weights and unicode61 work in both
// Node 22.18 (SQLite 3.50.2) and Electron 45.3.1 (Node 24.22.2, SQLite 3.53.4).
//
// The shape follows the small part of better-sqlite3 the engine uses: prepare().all/get/run/iterate,
// pluck(), transaction(), pragma(), exec().

import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'

type Param = SQLInputValue | Record<string, SQLInputValue>

// node:sqlite announces itself as experimental on the first use; it is stable enough for this
// (the API surface used here has not changed since 22.13), so that one warning is dropped.
const original = process.emitWarning
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  const text = typeof warning === 'string' ? warning : warning?.message
  const type = typeof rest[0] === 'string' ? rest[0] : (rest[0] as { type?: string } | undefined)?.type
  if (type === 'ExperimentalWarning' && /SQLite/i.test(text || '')) return
  return (original as (...a: unknown[]) => void).call(process, warning, ...rest)
}) as typeof process.emitWarning

export class Statement<P extends unknown[] = unknown[], R = any> {
  private plucked = false
  constructor(private st: StatementSync) {}

  /** Rows become their first column. */
  pluck(): this {
    this.plucked = true
    return this
  }

  private shape(row: unknown): R {
    if (!this.plucked || row === undefined) return row as R
    return Object.values(row as Record<string, unknown>)[0] as R
  }

  all(...args: P | Param[]): R[] {
    const rows = this.st.all(...(args as any[]))
    return this.plucked ? rows.map((r) => this.shape(r)) : (rows as R[])
  }

  get(...args: P | Param[]): R | undefined {
    return this.shape(this.st.get(...(args as any[])))
  }

  run(...args: P | Param[]): { changes: number; lastInsertRowid: number | bigint } {
    const r = this.st.run(...(args as any[]))
    return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid }
  }

  *iterate(...args: P | Param[]): IterableIterator<R> {
    for (const row of this.st.iterate(...(args as any[]))) yield this.shape(row)
  }
}

export class SqliteDb {
  private db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  /** `db.pragma('journal_mode = WAL')`. */
  pragma(setting: string): void {
    this.db.exec(`pragma ${setting}`)
  }

  prepare<P extends unknown[] = unknown[], R = any>(sql: string): Statement<P, R> {
    return new Statement<P, R>(this.db.prepare(sql))
  }

  /** Wraps a function so it runs inside one transaction: all of it happens, or none of it. */
  transaction<A extends unknown[], T>(fn: (...args: A) => T): (...args: A) => T {
    return (...args: A): T => {
      this.db.exec('begin immediate')
      try {
        const out = fn(...args)
        this.db.exec('commit')
        return out
      } catch (e) {
        try {
          this.db.exec('rollback')
        } catch {
          /* already rolled back */
        }
        throw e
      }
    }
  }

  close(): void {
    this.db.close()
  }
}
