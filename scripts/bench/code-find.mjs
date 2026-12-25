// How often the project map (src/main/code) names the files a piece of work turned out to need, on real past work.
//
//   node scripts/bench/code-find.mjs [--repo <folder>]... [--commits 300] [--half tune|test|both] [--grid '{"history":[0,0.6]}'] [--sure] [--misses]
//
// For past commits with 1 to 10 changed source files: the commit's words are the question, with file names taken out,
// and the project is as it was BEFORE that commit, its history included. Counted is how many of the files it then
// changed, of those that were there, are among the places given. Nothing of a repository is run or checked out:
// everything is read with git from its object store. Offline.
//   plain   a word search over contents, best first by how many of the question's words a file holds, then by hits
//   bm25    the usual word weights over contents alone
//   map     the project map: 8 places, then 6 tied to them
//   given   what goes along with a request in the app: the same, or nothing where the map is not sure
import { build } from 'rolldown'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const all = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []))
const opt = (name, or) => all(name)[0] ?? or
const repos = all('--repo').length ? all('--repo') : [root]
const LIMIT = Number(opt('--commits', 300))
const HALF = opt('--half', 'test')
const GRID = JSON.parse(opt('--grid', '{}'))

// Several of these may run side by side.
const file = path.join(root, `out/test/code-find-lib-${process.pid}.mjs`)
await build({ input: path.join(root, 'src/main/code/lib.ts'), platform: 'node', logLevel: 'warn', output: { format: 'esm', file } })
const lib = await import(pathToFileURL(file).href)
fs.rmSync(file)

/** git, with nothing of the repository's own settings able to start a program. */
const SAFE = ['--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'log.showSignature=false', '-c', 'core.quotePath=false']
const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_TERMINAL_PROMPT: '0' }
function git(cwd, argv, input) {
  return new Promise((done, fail) => {
    const p = spawn('git', [...SAFE, ...argv], { cwd, env, stdio: ['pipe', 'pipe', 'inherit'] })
    const out = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', fail)
    p.on('close', (code) => (code ? fail(new Error(`git ${argv[0]} ended with ${code}`)) : done(Buffer.concat(out))))
    p.stdin.end(input)
  })
}

async function history(cwd) {
  const text = (await git(cwd, ['log', '--date-order', '-n', '6000', '-z', '--name-status', '--no-renames', '--format=%x01%H%x02%P%x02%ct%x02%s%x02%b%x03'])).toString('utf8')
  return text.split('\x01').slice(1).map((c) => {
    const [head, rest = ''] = c.split('\x03')
    const [id, parents, at, subject, body = ''] = head.split('\x02')
    const bits = rest.split('\0').map((s) => s.replace(/^\n/, '')).filter(Boolean)
    const files = []
    for (let i = 0; i + 1 < bits.length; i += 2) files.push({ how: bits[i][0], path: bits[i + 1] })
    return { id, parents: parents.split(' ').filter(Boolean), at: Number(at), subject, body, files }
  })
}

async function treeOf(cwd, id) {
  const tree = new Map()
  for (const row of (await git(cwd, ['ls-tree', '-r', '-z', '-l', id])).toString('utf8').split('\0')) {
    const m = /^(\d+) blob (\w+)\s+(\d+)\t([\s\S]+)$/.exec(row)
    if (m && m[1] !== '120000' && lib.wanted(m[4]) && lib.fits(m[4], Number(m[3]))) tree.set(m[4], m[2])
  }
  return tree
}

/** Contents by object id, many in one go. */
async function* blobs(cwd, ids) {
  for (let from = 0; from < ids.length; from += 1500) {
    const some = ids.slice(from, from + 1500)
    const all = await git(cwd, ['cat-file', '--batch'], some.join('\n') + '\n')
    let at = 0
    for (const id of some) {
      const end = all.indexOf(10, at)
      const size = Number(all.toString('latin1', at, end).split(' ')[2])
      if (!Number.isFinite(size)) { at = end + 1; continue }
      yield [id, all.toString('utf8', end + 1, end + 1 + size)]
      at = end + 2 + size
    }
  }
}

async function pool(list, n, work) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; await work(list[k], k) } }))
}

const EXT = '(?:tsx?|jsx?|mjs|cjs|mts|cts|py|go|rs|java|kt|cs|c|cc|cpp|h|hpp|rb|php|swift|css|scss|html|vue|svelte|md|json|ya?ml|toml|sh|ps1|txt)'
/** Takes file names out of a message: a question that names the file is no test. */
const nameless = (s) => s.replace(new RegExp(`[\\w@./\\\\-]*[\\w-]+\\.${EXT}\\b(?::\\d+)?`, 'g'), ' ').replace(/(?:[\w@.-]+\/){2,}[\w@.-]*/g, ' ')
  .replace(/^(?:Co-authored-by|Signed-off-by|Reviewed-by|Change-Id|Closes|Fixes|Refs?):?.*$/gim, ' ').replace(/https?:\/\/\S+/g, ' ')

const pct = (n) => (100 * n).toFixed(1).padStart(5) + '%'

async function run(cwd) {
  const name = path.basename(cwd)
  const commits = await history(cwd)
  const by = new Map(commits.map((c) => [c.id, c]))
  const source = (p) => lib.wanted(p) && lib.isSource(lib.langOf(p) || '')
  const cases = []
  for (const c of commits) {
    if (c.parents.length !== 1 || !by.has(c.parents[0])) continue
    const changed = c.files.filter((f) => source(f.path))
    if (!changed.length || changed.length > 10) continue
    const before = changed.filter((f) => f.how !== 'A').map((f) => f.path)
    const question = nameless(`${c.subject}\n${c.body}`).trim()
    if (before.length && question.length > 8) cases.push({ c, before, question })
    if (cases.length >= LIMIT) break
  }
  // One commit for tuning, the next held out, all along the history.
  const picked = cases.filter((_, i) => HALF === 'both' || (i % 2 === 0) === (HALF === 'tune')).reverse()
  const trees = new Map()
  await pool(picked, 8, async (x) => void trees.set(x.c.id, await treeOf(cwd, x.c.parents[0])))

  // Every version of every file is read once.
  const lex = new lib.Lexicon()
  const raw = new Map(), rawWords = []
  const facts = new Map(), plain = new Map()
  const where = new Map()
  for (const t of trees.values()) for (const [p, id] of t) if (!where.has(id)) where.set(id, p)
  for await (const [id, text] of blobs(cwd, [...where.keys()])) {
    const p = where.get(id)
    if (lib.madeByMachine(p, text)) continue
    facts.set(id, lib.scan(p, text, lex))
    const n = new Map()
    for (const w of text.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) || []) {
      const l = w.toLowerCase()
      let k = raw.get(l)
      if (k === undefined) { k = rawWords.length; raw.set(l, k); rawWords.push(l) }
      n.set(k, (n.get(k) || 0) + 1)
    }
    plain.set(id, n)
  }

  const index = new lib.CodeIndex(lex)
  let now = new Map()
  const grid = Array.isArray(GRID) ? GRID : Object.entries(GRID).reduce((sets, [k, vs]) => sets.flatMap((s) => vs.map((v) => ({ ...s, [k]: v }))), [{}])
  const weights = grid.map((g) => {
    const w = structuredClone(lib.WEIGHTS)
    for (const [k, v] of Object.entries(g)) { const [a, b] = k.split('.'); if (b === undefined) w[a] = v; else w[a][b] = v }
    return w
  })
  const score = () => ({ r8: 0, r14: 0, hit: 0, full: 0, all: 0, all14: 0 })
  const sum = { plain: score(), bm25: score(), map: weights.map(score), given: score() }
  let told = 0
  /** By how sure the map was, in tenths: questions, and those with one of the files in the first 8. */
  const bands = Array.from({ length: 10 }, () => [0, 0])
  let files = 0, ms = 0, asks = 0
  const slow = []
  const count = (s, list, want) => {
    const a = new Set(list.slice(0, 8)), b = new Set(list.slice(0, 14))
    const n8 = want.filter((p) => a.has(p)).length, n14 = want.filter((p) => b.has(p)).length
    s.r8 += n8 / want.length; s.r14 += n14 / want.length; s.hit += n8 ? 1 : 0
    s.all += n8; s.all14 += n14; s.full += want.length
  }
  let n = 0
  const misses = []
  for (const x of picked) {
    const tree = trees.get(x.c.id)
    for (const [p, id] of now) if (tree.get(p) !== id) index.remove(p)
    for (const [p, id] of tree) if (now.get(p) !== id && facts.has(id)) index.put(p, facts.get(id))
    now = tree
    const want = x.before.filter((p) => index.has(p))
    if (!want.length) continue
    n++
    files += want.length
    // Only what led up to this commit is known.
    const seen = new Set(), line = []
    const next = [by.get(x.c.parents[0])]
    while (next.length) {
      const c = next.pop()
      if (!c || seen.has(c.id)) continue
      seen.add(c.id)
      line.push(c)
      for (const p of c.parents) next.push(by.get(p))
    }
    line.sort((a, b) => b.at - a.at)
    index.setHistory(line.slice(0, 1500).filter((c) => c.parents.length < 2).map((c) => ({ id: c.id, at: c.at, subject: c.subject, files: c.files.filter((f) => index.has(f.path)).map((f) => f.path) })))

    // (a) What a search for the question's words shows, the file with most of them first.
    const asked = [...new Set((x.question.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) || []).map((w) => w.toLowerCase()).filter((w) => w.length > 2 && !lib.isStop(w)))].slice(0, 40)
    const like = asked.map((w) => { const s = new Set(); rawWords.forEach((r, k) => { if (r.includes(w)) s.add(k) }); return s })
    const found = []
    for (const [p, id] of tree) {
      const has = plain.get(id)
      if (!has) continue
      let words = 0, hits = 0
      for (const s of like) {
        let here = 0
        if (s.size < has.size) { for (const k of s) here += has.get(k) || 0 } else for (const [k, v] of has) if (s.has(k)) here += v
        if (here) { words++; hits += here }
      }
      if (words) found.push([p, words, hits])
    }
    count(sum.plain, found.sort((a, b) => b[1] - a[1] || b[2] - a[2]).map((f) => f[0]), want)

    // (b) BM25 over contents alone.
    const words = [...lib.read(x.question, lex).words.keys()]
    const docs = [...tree].filter(([, id]) => facts.has(id)).map(([p, id]) => [p, facts.get(id)])
    const avg = docs.reduce((a, [, f]) => a + f.len[0] * 0 + f.len[1] + f.len[2] + f.len[3], 0) / docs.length
    const tf = docs.map(([, f]) => { const m = new Map(); for (let k = 0; k < f.post.length; k += 2) if (words.includes(f.post[k])) m.set(f.post[k], lib.countIn(f.post[k + 1], 1) + lib.countIn(f.post[k + 1], 2) + lib.countIn(f.post[k + 1], 3)); return m })
    const df = new Map(words.map((w) => [w, tf.filter((m) => m.has(w)).length]))
    const bm = docs.map(([p, f], i) => {
      let s = 0
      for (const [w, c] of tf[i]) s += Math.log(1 + (docs.length - df.get(w) + 0.5) / (df.get(w) + 0.5)) * (c * 2.2) / (c + 1.2 * (0.25 + 0.75 * (f.len[1] + f.len[2] + f.len[3]) / avg))
      return [p, s]
    }).filter((d) => d[1]).sort((a, b) => b[1] - a[1])
    count(sum.bm25, bm.map((d) => d[0]), want)

    index.uses(want[0]) // the ties are worked out once, before the clock starts
    weights.forEach((w, i) => {
      index.w = w
      const t = performance.now()
      const a = index.ask(x.question)
      const took = performance.now() - t
      ms += took; asks++
      slow.push(took)
      const got = [...a.places, ...a.near].map((p) => p.path)
      count(sum.map[i], got, want)
      if (!i) {
        const step = Math.min(9, Math.floor(a.sure * 10))
        bands[step][0]++
        if (want.some((p) => got.slice(0, 8).includes(p))) bands[step][1]++
        // What a request really gets: nothing when it is not clear, and no place far behind the first.
        const p = lib.pack(index, a, { coding: true })
        if (p) told++
        const files = p?.files || []
        count(sum.given, [...files, ...Array(8 - files.length).fill(''), ...(p?.tied || [])], want)
      }
      if (!i && args.includes('--misses') && !want.some((p) => got.includes(p))) misses.push(`${a.sure.toFixed(2)} ${x.question.slice(0, 110).replace(/\n/g, ' ')}\n     wanted ${want.slice(0, 3).join(', ')}\n     gave   ${got.slice(0, 5).join(', ')}`)
    })
  }
  slow.sort((a, b) => a - b)
  console.log(`\n${name}: ${n} commits (${HALF}), ${Math.round(files / n * 10) / 10} files to find each, ${now.size} files to choose from`)
  console.log('            recall at 8   at 14   any of them in 8   of all files at 8 / 14')
  const row = (label, s) => console.log(`  ${label.padEnd(9)} ${pct(s.r8 / n)}      ${pct(s.r14 / n)}   ${pct(s.hit / n)}            ${pct(s.all / s.full)} / ${pct(s.all14 / s.full)}`)
  row('plain', sum.plain)
  row('bm25', sum.bm25)
  row('given', sum.given)
  sum.map.forEach((s, i) => row(grid.length > 1 ? 'map ' + JSON.stringify(grid[i]) : 'map', s))
  if (args.includes('--sure')) console.log(`  how sure, and how often right: ${bands.map(([a, b], i) => `${i / 10}: ${b}/${a}`).join('  ')}`)
  console.log(`  places are given for ${Math.round(100 * told / n)} of 100 questions`)
  console.log(`  a question took ${(ms / asks).toFixed(1)} ms on average, ${slow[Math.floor(slow.length * 0.95)].toFixed(1)} ms at most in 95 of 100`)
  if (misses.length) console.log(misses.slice(0, 25).join('\n'))
}

for (const r of repos) await run(path.resolve(r))
