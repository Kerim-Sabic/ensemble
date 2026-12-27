import fs from 'node:fs'
import path from 'node:path'
import { online } from '../../storage/guard'
import { placed, type Play, type Went } from './files'
import { MOST } from './git'
import { COMMA, ONE, STAR, Unsure } from './read'
import type { Node } from './tree'

// `sqlite3 file "…"`, played on a copy of the file. Only plain statements about rows and whole tables, and only functions
// known here; no command of the program itself, no second file, nothing loaded.

const P = fs.promises
const FUNCTIONS = /^(?:count|max|min|sum|avg|total|length|lower|upper|substr|substring|trim|ltrim|rtrim|replace|abs|round|coalesce|ifnull|nullif|iif|date|time|datetime|julianday|strftime|unixepoch|instr|typeof|cast|in|values|exists|and|or|not|where|on|then|when|else|between|like|is|select|from|set|as|by|having|union|all|except|intersect|any)$/i

/** The statements of a line of SQL. Throws where one of them is not of the few kinds played here. */
export function statements(sql: string): string[][] {
  const out: string[][] = [[]]
  for (let i = 0; i < sql.length;) {
    const rest = sql.slice(i)
    const m = /^(?:\s+|'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|[A-Za-z_][\w$]*|\d+(?:\.\d+)?(?![\w.])|;|<=|>=|<>|!=|==|\|\||-(?!-)|\/(?!\*)|[+*%=<>(),.])/.exec(rest)
    if (!m) throw new Unsure('signs in the SQL that are not known here')
    i += m[0].length
    if (m[0] === ';') out.push([])
    else if (m[0].trim()) out.at(-1)!.push(m[0])
  }
  const list = out.filter((s) => s.length)
  for (const s of list) {
    const up = s.map((w) => w.toUpperCase())
    const [a, b] = up
    if (!(/^(?:SELECT|DELETE|UPDATE|INSERT|REPLACE)$/.test(a) || (a === 'DROP' && b === 'TABLE') || (/^(?:BEGIN|COMMIT|END|ROLLBACK)$/.test(a) && up.slice(1).every((w) => /^(?:TRANSACTION|DEFERRED|IMMEDIATE|EXCLUSIVE)$/.test(w))))) throw new Unsure(`the statement ${a}`)
    if (up.includes('WITH') || up.some((w) => /^["`[]?SQLITE_/.test(w))) throw new Unsure('SQL of a kind not played here')
    s.forEach((w, n) => { if (s[n + 1] === '(' && /^[A-Za-z_]/.test(w) && !FUNCTIONS.test(w) && up[n - 1] !== 'INTO') throw new Unsure(`the function ${w}`) })
  }
  if (!list.length) throw new Unsure('no SQL')
  return list
}

const there = (name: string): boolean => (process.env.PATH || process.env.Path || '').split(path.delimiter).some((d) => d && (process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']).some((e) => fs.existsSync(path.join(d, name + e))))
const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`

export interface Rows { table: string; gone: boolean; deleted: number; changed: number }
interface Sheet { node: Node; before: string; after: string; from: string }

export class DataPlay {
  private readonly sheets: Sheet[] = []
  constructor(private readonly room: string, private readonly go: () => void) {}

  private async lay(from: string, to: string): Promise<string> {
    const look = async (): Promise<string> => { const s = await P.stat(from, { bigint: true }).catch(() => null); return s ? `${s.size} ${s.mtimeNs}` : '' }
    const s = await P.stat(from).catch(() => null)
    if (!s) return ''
    if (online(s) || s.size > MOST.bytes / 2) throw new Unsure('a database too large to copy')
    const was = await look()
    await P.copyFile(from, to)
    if ((await look()) !== was) throw new Unsure('somebody is writing into the database')
    return was
  }

  async play(p: Play, words: string[]): Promise<Went> {
    this.go()
    if (words.length !== 2 || words[0].startsWith('-') || words.some((w) => !w || w === COMMA)) throw new Unsure('how sqlite3 is called')
    const sql = words[1].replaceAll(STAR, '*').replaceAll(ONE, '?')
    // PowerShell takes these away on the way to a program.
    if (p.shell !== 'sh' && sql.includes('"')) throw new Unsure('quotes PowerShell does not hand on')
    statements(sql)
    if (!there('sqlite3')) throw new Unsure('sqlite3 is not on this computer')
    const home = process.env.HOME || process.env.USERPROFILE || ''
    if (home && fs.existsSync(path.join(home, '.sqliterc'))) throw new Unsure('sqlite3 has settings of its own here')
    const n = await p.tree.at(placed(p, words[0]))
    if (n?.kind !== 'file') throw new Unsure('there is no such database')
    let sheet = this.sheets.find((s) => s.node === n)
    if (!sheet) {
      const from = n.src!
      const at = path.join(this.room, `d${this.sheets.length}`)
      await P.mkdir(at, { recursive: true })
      sheet = { node: n, from, before: path.join(at, 'before.db'), after: path.join(at, 'after.db') }
      if (fs.existsSync(`${from}-journal`)) throw new Unsure('something is under way in the database')
      const was = await this.lay(from, sheet.before)
      await this.lay(`${from}-wal`, `${sheet.before}-wal`)
      if (was !== (await P.stat(from, { bigint: true }).then((s) => `${s.size} ${s.mtimeNs}`))) throw new Unsure('somebody is writing into the database')
      await P.copyFile(sheet.before, sheet.after)
      if (fs.existsSync(`${sheet.before}-wal`)) await P.copyFile(`${sheet.before}-wal`, `${sheet.after}-wal`)
      this.sheets.push(sheet)
      n.src = sheet.after
      n.data = true
    }
    const db = await this.open(sheet.after)
    try {
      const odd = db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE sql LIKE 'CREATE VIRTUAL%' OR sql LIKE '%WITHOUT%ROWID%' OR (type IN ('view', 'trigger') AND sql LIKE '%WITH%')").get() as { n: number }
      if (odd.n) throw new Unsure('a database with tables of another kind')
      db.exec(sql)
    } catch (e) { throw e instanceof Unsure ? e : new Unsure('the database says no to it') } finally { db.close() }
    return true
  }

  private async open(file: string): Promise<import('node:sqlite').DatabaseSync> {
    const { DatabaseSync } = await import('node:sqlite')
    try { return new DatabaseSync(file, { enableForeignKeyConstraints: false, allowExtension: false }) } catch { throw new Unsure('a database that cannot be opened') }
  }

  /** What is gone from each table, row by row. */
  async rows(): Promise<Rows[]> {
    const out: Rows[] = []
    for (const s of this.sheets) {
      this.go()
      if (s.node.src !== s.after || !s.node.parent) throw new Unsure('a database that is changed and then moved')
      const db = await this.open(s.after)
      try {
        db.prepare('ATTACH ? AS was').run(s.before)
        const list = (of: string): Map<string, string> => new Map((db.prepare(`SELECT name, sql FROM ${of}.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite~_%' ESCAPE '~'`).all() as { name: string; sql: string }[]).map((t) => [t.name, t.sql]))
        const now = list('main')
        const n = (sql: string): number => Number((db.prepare(sql).get() as { n: number }).n)
        for (const [table, sql] of list('was')) {
          this.go()
          const t = quoted(table)
          if (!now.has(table)) { out.push({ table, gone: true, deleted: n(`SELECT count(*) AS n FROM was.${t}`), changed: 0 }); continue }
          const cols = (db.prepare(`SELECT name FROM pragma_table_info(?, 'was')`).all(table) as { name: string }[]).map((c) => c.name)
          if (sql !== now.get(table) || cols.some((c) => /^(?:rowid|oid|_rowid_)$/i.test(c))) throw new Unsure('a table that is made anew')
          const deleted = n(`SELECT count(*) AS n FROM was.${t} WHERE rowid NOT IN (SELECT rowid FROM main.${t})`)
          const changed = n(`SELECT count(*) AS n FROM was.${t} AS a JOIN main.${t} AS b ON a.rowid = b.rowid WHERE ${cols.map((c) => `a.${quoted(c)} COLLATE BINARY IS NOT b.${quoted(c)}`).join(' OR ')}`)
          if (deleted || changed) out.push({ table, gone: false, deleted, changed })
        }
      } catch (e) { throw e instanceof Unsure ? e : new Unsure('a database that cannot be compared') } finally { db.close() }
    }
    return out
  }
}
