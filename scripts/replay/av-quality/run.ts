// The file side of the audiovisual benchmark (the rules are in core.ts): write a blind folder and its separate key,
// and read returned answer forms. Nothing here ever overwrites or changes a file that exists: new folders and new
// files only.
import fs from 'node:fs'
import path from 'node:path'
import { randomInt } from 'node:crypto'
import { build, score, seedProblem, toleranceProblem, KEY_FORMAT, type Key, type Score } from './core.ts'

export class Refusal extends Error {}
const refuse = (msg: string): never => {
  throw new Refusal(msg)
}

/** Writes a file that must not exist yet. */
export function writeNew(file: string, data: string | Buffer): void {
  try {
    fs.writeFileSync(file, data, { flag: 'wx' })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') refuse('That file already exists. Choose a new one; this never overwrites.')
    throw e
  }
}

/**
 * Makes one benchmark in a new folder: `blind/` is everything a reviewer gets (clips, caption files, the blank
 * form, the instructions); `key/key.json` says what is really in the clips and stays with whoever scores.
 */
export function writeFixtures(dir: string, seed: number = randomInt(1, 2 ** 31)): { blind: string; keyFile: string; key: Key } {
  const out = path.resolve(dir)
  if (fs.existsSync(out)) refuse('The folder already exists. Choose a new one; this never writes into an existing folder.')
  if (seedProblem(seed)) refuse(seedProblem(seed))
  const { key, files } = build(seed)
  const blind = path.join(out, 'blind')
  const keyFile = path.join(out, 'key', 'key.json')
  fs.mkdirSync(path.join(blind, 'clips'), { recursive: true })
  fs.mkdirSync(path.dirname(keyFile))
  for (const [name, data] of files) writeNew(path.join(blind, name), data)
  writeNew(keyFile, `${JSON.stringify(key, null, 2)}\n`)
  return { blind, keyFile, key }
}

export function readKey(file: string): Key {
  let k: Key
  try {
    k = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return refuse('The key could not be read as JSON.')
  }
  if (!k || k.format !== KEY_FORMAT || typeof k.id !== 'string' || !Array.isArray(k.clips) || !Array.isArray(k.pairs)) refuse('This is not a key of this benchmark.')
  return k
}

/** Scores returned forms against the key, in the order given. The same run name twice is refused. */
export function scoreFiles(keyFile: string, answerFiles: string[], tolerance?: number): { key: Key; scores: Score[] } {
  const key = readKey(keyFile)
  if (!answerFiles.length) refuse('Give at least one returned answer form.')
  if (tolerance !== undefined && toleranceProblem(tolerance)) refuse(toleranceProblem(tolerance))
  const names = new Set<string>()
  const scores = answerFiles.map((file, i) => {
    let s: Score
    try {
      s = score(key, JSON.parse(fs.readFileSync(file, 'utf8')), tolerance)
    } catch (e) {
      return refuse(`Answers ${i + 1}: ${e instanceof SyntaxError ? 'the file could not be read as JSON.' : (e as NodeJS.ErrnoException).code ? 'the file could not be opened.' : (e as Error).message}`)
    }
    if (names.has(s.subject.toLowerCase())) refuse(`Answers ${i + 1}: the run name "${s.subject}" is used twice. Name each run in "subject".`)
    names.add(s.subject.toLowerCase())
    return s
  })
  return { key, scores }
}
