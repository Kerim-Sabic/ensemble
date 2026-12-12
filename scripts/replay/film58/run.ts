// The file side of the film benchmark (the rules are in core.ts): read a manifest and its cuts, write the anonymous
// review folder and the separate key, and read returned forms. Nothing here ever overwrites or changes a file that
// exists: new folders and files only, copies with COPYFILE_EXCL, originals only read.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomInt } from 'node:crypto'
import type { FilmScan } from '../../../src/shared/film-scan'
import { aggregate, checkCases, makePlan, readReview, type Budget, type CaseInput, type Cut, type Key, type Reading, type Report, KEY_FORMAT, validBudget } from './core'
import { EXAMPLE_BRIEF, EXAMPLE_BUDGET, EXAMPLE_TEASER } from './example'

export class Refusal extends Error {}
const refuse = (msg: string): never => {
  throw new Refusal(msg)
}

const sha256File = (file: string): { sha256: string; size: number } => {
  const h = createHash('sha256')
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(1 << 20)
  let size = 0
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null)
      if (!n) break
      h.update(buf.subarray(0, n))
      size += n
    }
  } finally {
    fs.closeSync(fd)
  }
  return { sha256: h.digest('hex'), size }
}

/** Refuses at once when a result file already exists, before any work is done for it. */
export function ensureNew(file: string): void {
  if (fs.existsSync(file)) refuse('That file already exists. Choose a new one; this never overwrites.')
}

/** Writes a file that must not exist yet. */
export function writeNew(file: string, text: string | Buffer): void {
  try {
    fs.writeFileSync(file, text, { flag: 'wx' })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') refuse('That file already exists. Choose a new one; this never overwrites.')
    throw e
  }
}

/** How a cut's file is found: by case and system (neither can hold a bar). */
const fileKey = (caseId: string, system: string): string => `${caseId}|${system.toLowerCase()}`

// ───────────── the manifest ─────────────

interface ManifestCut {
  system?: unknown
  file?: unknown
  briefSha256?: unknown
  budget?: unknown
  scan?: unknown
}
interface ManifestCase {
  id?: unknown
  brief?: unknown
  budget?: unknown
  targetSeconds?: unknown
  aspect?: unknown
  cuts?: unknown
}

const asScan = (v: unknown): FilmScan | undefined => {
  if (v === undefined) return undefined
  const s = v as Partial<FilmScan>
  const n = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x >= 0
  if (!s || typeof s !== 'object' || !n(s.duration) || !n(s.width) || !n(s.height) || !n(s.fps) || !Array.isArray(s.moments) || !n(s.cuts) || !Array.isArray(s.warnings) || typeof s.hasAudio !== 'boolean') refuse('A cut has a "scan" that is not the shape Ensemble\'s film scan gives (duration, width, height, fps, hasAudio, moments, cuts, warnings).')
  return s as FilmScan
}

/** Reads the manifest, the briefs and every cut (hashed, never changed). Relative paths are relative to the manifest. */
export function loadManifest(manifestFile: string): { name: string; cases: CaseInput[]; files: Map<string, string> } {
  let m: { name?: unknown; cases?: unknown }
  try {
    m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  } catch {
    return refuse('The manifest could not be read as JSON.')
  }
  if (typeof m.name !== 'string' || !m.name.trim() || !Array.isArray(m.cases)) refuse('The manifest needs a "name" and a list of "cases".')
  const base = path.dirname(path.resolve(manifestFile))
  /** The file behind each cut, by case and system. */
  const files = new Map<string, string>()
  const cases: CaseInput[] = (m.cases as ManifestCase[]).map((c) => {
    const id = String(c.id ?? '')
    if (typeof c.brief !== 'string' || !Array.isArray(c.cuts)) return refuse(`Case "${id}" needs a "brief" file and a list of "cuts".`)
    let briefText = ''
    try {
      briefText = fs.readFileSync(path.resolve(base, c.brief), 'utf8')
    } catch {
      refuse(`Case "${id}": the brief file could not be read.`)
    }
    if (!validBudget(c.budget)) refuse(`Case "${id}": the budget needs minutes above 0 (and optional usd and revisions).`)
    const cuts: Cut[] = (c.cuts as ManifestCut[]).map((x) => {
      const system = String(x.system ?? '')
      if (typeof x.file !== 'string') return refuse(`Case "${id}", ${system || '(no system)'}: a cut needs a "file".`)
      const file = path.resolve(base, x.file)
      let st: fs.Stats
      try {
        st = fs.statSync(file)
      } catch {
        return refuse(`Case "${id}", ${system}: the cut's file could not be found.`)
      }
      if (!st.isFile()) return refuse(`Case "${id}", ${system}: the cut is not a file.`)
      const { sha256, size } = sha256File(file)
      files.set(fileKey(id, system), file)
      if (typeof x.briefSha256 !== 'string') return refuse(`Case "${id}", ${system}: a cut must give "briefSha256", the hash of the brief it was made from.`)
      return { system, ext: path.extname(file).toLowerCase(), sha256, size, briefSha256: x.briefSha256, budget: x.budget as Budget, ...(x.scan !== undefined ? { scan: asScan(x.scan) } : {}) }
    })
    return {
      id,
      brief: briefText,
      briefSha256: createHash('sha256').update(briefText).digest('hex'),
      budget: c.budget as Budget,
      ...(typeof c.targetSeconds === 'number' ? { targetSeconds: c.targetSeconds } : {}),
      ...(typeof c.aspect === 'string' ? { aspect: c.aspect } : {}),
      cuts,
    }
  })
  return { name: String(m.name).trim(), cases, files }
}

/** The tool names a clip's own bytes may carry (its first and last 128 KB are looked at). */
export function metadataLeaks(file: string, terms: string[]): string[] {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const n = Math.min(size, 131072)
    const head = Buffer.alloc(n)
    const tail = Buffer.alloc(n)
    fs.readSync(fd, head, 0, n, 0)
    fs.readSync(fd, tail, 0, n, Math.max(0, size - n))
    const text = `${head.toString('latin1')}\n${tail.toString('latin1')}`.toLowerCase()
    return [...new Set(terms.filter((t) => t && text.includes(t.toLowerCase())))]
  } finally {
    fs.closeSync(fd)
  }
}

// ───────────── prepare ─────────────

export interface PrepareOptions {
  out: string
  reviewers?: number
  seed?: number
  /** Where the key goes. Default: <out>/key/key.json, a folder of its own beside review/. */
  keyFile?: string
  /** Go ahead although a clip's bytes name a tool. */
  allowMetadata?: boolean
}

const REVIEWER_README = `# Reviewing the clips

You have a folder of clips (clips/) and a form of your own (forms/reviewer-N.json, the one with your number).
Nobody knows, and you should not guess, which tool made which clip.

1. For each case in your form, read the brief, then watch all of its clips (the "clips" list is in your order).
2. Score each clip from 1 (poor) to 5 (excellent) on every question.
3. For every question write a reason that says what you saw and when ("00:03 the product name is cut off on the title card"). A score without a reason is not counted.
4. Name the clip you would send to the client, or "tie", and say why.
5. Save the form and send back only your own file. If you recognised a tool in a clip, say so in the overall reason.

Do not edit the clip names or the form's structure.
`

/** Builds the anonymous review folder and the key from a manifest. Never writes into an existing folder. */
export function prepare(manifestFile: string, o: PrepareOptions): { key: Key; reviewDir: string; keyFile: string; clips: number; forms: number; warnings: string[] } {
  const reviewers = o.reviewers ?? 3
  if (!Number.isInteger(reviewers) || reviewers < 1 || reviewers > 12) refuse('Reviewers must be a whole number from 1 to 12.')
  const out = path.resolve(o.out)
  if (fs.existsSync(out)) refuse('The output folder already exists. Choose a new one; this never writes into an existing folder.')
  const { name, cases, files } = loadManifest(manifestFile)
  const { problems, notes } = checkCases(cases)
  if (problems.length) refuse(`These cuts cannot be compared:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
  // Blind integrity: a clip whose bytes name its tool is not blind.
  const terms = [...new Set([...cases.flatMap((c) => c.cuts.map((x) => x.system)), 'ensemble', 'hyperframes', 'remotion'])]
  const warnings: string[] = []
  const leaks: string[] = []
  for (const c of cases) for (const cut of c.cuts) {
    const found = metadataLeaks(files.get(fileKey(c.id, cut.system))!, terms)
    if (found.length) leaks.push(`Case "${c.id}", ${cut.system}: the file's own data mentions ${found.join(', ')}.`)
  }
  if (leaks.length && !o.allowMetadata) refuse(`A blind comparison needs clips that do not name their tool. Re-export without metadata, or pass --allow-metadata to go on knowing reviewers may see it:\n${leaks.map((l) => `  - ${l}`).join('\n')}`)
  warnings.push(...leaks.map((l) => `${l} (allowed)`))
  const seed = o.seed ?? randomInt(1, 2 ** 31)
  const { key, forms } = makePlan({ name, cases, seed, reviewers, notes: [...notes, ...warnings] })
  const review = path.join(out, 'review')
  const keyFile = path.resolve(o.keyFile ?? path.join(out, 'key', 'key.json'))
  if (o.keyFile && fs.existsSync(keyFile)) refuse('The key file already exists. Choose a new one; this never overwrites.')
  fs.mkdirSync(path.join(review, 'clips'), { recursive: true })
  fs.mkdirSync(path.join(review, 'forms'))
  fs.mkdirSync(path.dirname(keyFile), { recursive: true })
  let clips = 0
  for (const kc of key.cases) for (const clip of kc.clips) {
    fs.copyFileSync(files.get(fileKey(kc.id, clip.system))!,path.join(review, 'clips', `${clip.code}${clip.ext}`), fs.constants.COPYFILE_EXCL)
    clips++
  }
  for (const f of forms) writeNew(path.join(review, 'forms', `reviewer-${f.reviewer.slice(1)}.json`), `${JSON.stringify(f, null, 2)}\n`)
  writeNew(path.join(review, 'README.md'), REVIEWER_README)
  writeNew(keyFile, `${JSON.stringify(key, null, 2)}\n`)
  return { key, reviewDir: review, keyFile, clips, forms: forms.length, warnings }
}

// ───────────── aggregate ─────────────

export function readKey(file: string): Key {
  let k: Key
  try {
    k = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return refuse('The key could not be read as JSON.')
  }
  if (!k || k.format !== KEY_FORMAT || !Array.isArray(k.cases) || typeof k.id !== 'string') refuse('This is not a key of this benchmark.')
  return k
}

/** Counts the returned forms against the key. The same file twice, or the same reviewer twice, is refused. */
export function aggregateFiles(keyFile: string, reviewFiles: string[]): Report {
  const key = readKey(keyFile)
  if (!reviewFiles.length) refuse('Give at least one returned review form.')
  const seen = new Set<string>()
  const readings: Reading[] = reviewFiles.map((f, i) => {
    let text: string
    try {
      text = fs.readFileSync(f, 'utf8')
    } catch {
      return refuse(`Review ${i + 1} could not be read.`)
    }
    const h = createHash('sha256').update(text.replaceAll('\r\n', '\n').trim()).digest('hex')
    if (seen.has(h)) refuse(`Review ${i + 1} repeats a previous file. Supply each form once.`)
    seen.add(h)
    try {
      return readReview(JSON.parse(text), key)
    } catch (e) {
      return refuse(`Review ${i + 1}: ${(e as Error).message}`)
    }
  })
  try {
    return aggregate(key, readings)
  } catch (e) {
    return refuse((e as Error).message)
  }
}

// ───────────── synthetic fixtures ─────────────

/**
 * Writes PLACEHOLDER files (not films) and a manifest for trying the pipeline: three invented systems, two cases,
 * made-up scan facts. Nothing in it is a result; it exists so the commands can be run without real cuts.
 */
export function writeFixtures(dir: string): { manifest: string } {
  const out = path.resolve(dir)
  if (fs.existsSync(out)) refuse('The folder already exists. Choose a new one.')
  fs.mkdirSync(path.join(out, 'cuts'), { recursive: true })
  const briefs = [
    { id: 'launch-film', file: 'brief-launch.txt', text: EXAMPLE_BRIEF, target: 45, aspect: '16:9', w: 1920, h: 1080 },
    { id: 'teaser', file: 'brief-teaser.txt', text: EXAMPLE_TEASER, target: 15, aspect: '9:16', w: 1080, h: 1920 },
  ]
  for (const b of briefs) writeNew(path.join(out, b.file), b.text)
  const systems = ['Ensemble', 'HyperFrames', 'Remotion']
  const manifest = {
    name: 'Synthetic example, not a real comparison',
    cases: briefs.map((b, bi) => ({
      id: b.id,
      brief: b.file,
      budget: EXAMPLE_BUDGET,
      targetSeconds: b.target,
      aspect: b.aspect,
      cuts: systems.map((s, si) => {
        const rel = `cuts/${s.toLowerCase()}-${b.id}.mp4`
        // Placeholder bytes: a different, repeatable body per file; the text says it is not a film.
        const body = Buffer.alloc(2048)
        for (let i = 0; i < body.length; i++) body[i] = (i * 31 + si * 7 + bi * 13 + 5) & 255
        writeNew(path.join(out, rel), Buffer.concat([Buffer.from('SYNTHETIC PLACEHOLDER, NOT A FILM\n'), body]))
        const scan: FilmScan = { duration: b.target + (si - 1) * 0.8, width: b.w, height: b.h, fps: 30, hasAudio: true, loudnessLufs: -16 - si, moments: [], cuts: 9 + si * 3, warnings: [] }
        return { system: s, file: rel, briefSha256: createHash('sha256').update(b.text).digest('hex'), budget: EXAMPLE_BUDGET, scan }
      }),
    })),
  }
  const mf = path.join(out, 'manifest.json')
  writeNew(mf, `${JSON.stringify(manifest, null, 2)}\n`)
  return { manifest: mf }
}
