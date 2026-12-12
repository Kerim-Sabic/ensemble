import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import { labJson, labMarkdown, labReport, readSample, signTest, verdict } from '../replay/lab57/report'

// Intelligence Lab: an offline report over saved paired parity runs. Invented inputs, plus a
// read-only pass over saved runs when they are on this computer. No model is called.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const ids = ['release', 'proof', 'conversion']
  const line = (o: Record<string, unknown>): string => JSON.stringify({ provider: o.model === 'sonnet' || o.model === 'opus' ? 'claude' : 'chatgpt', ms: 1000, tokens: 500, output: 20, chars: 100, ...o })
  /** A complete run: every task, both arms, both providers. `pass` decides each answer. */
  const run = (pass: (id: string, model: string, auto: boolean) => boolean, o: { ms?: (auto: boolean) => number; models?: string[] } = {}): string =>
    (o.models || ['gpt-6-luna', 'sonnet'])
      .flatMap((model) => ids.flatMap((id) => [false, true].map((auto) => line({ id, model, auto, pass: pass(id, model, auto), ms: o.ms ? o.ms(auto) : 1000 }))))
      .join('\n')

  // ----- a clean comparison -----
  const autoBetter = run((id, model, auto) => auto || id !== 'conversion', { ms: (auto) => (auto ? 900 : 1000) })
  const r = labReport([autoBetter, autoBetter, autoBetter], ids)
  same('complete runs: every pair scored, nothing missing', [r.pairs.length, r.problems.length, r.skipped.length], [18, 0, 0])
  const luna = r.models.find((m) => m.model === 'gpt-6-luna')!
  same('wins, ties and pass counts per model', [luna.pairs, luna.autoWins, luna.nativeWins, luna.bothPass, luna.bothMiss, luna.autoPass, luna.nativePass], [9, 3, 0, 6, 0, 9, 6])
  same('time differences are medians of Auto minus Native, from the observed values', [luna.msDelta, luna.tokensDelta], [-100, 0])
  const conv = r.cells.find((x) => x.id === 'conversion' && x.model === 'sonnet')!
  same('three wins out of three is a lead, but not one to call', [conv.autoWins, verdict(conv)], [3, 'Auto ahead 3–0 (too few pairs to call it)'])
  same('the sign test: 3 of 3 gives p = 0.25; 6 of 6 gives p ≈ 0.031; none gives null', [signTest(3, 3), Math.round(signTest(6, 6)! * 1000) / 1000, signTest(0, 0)], [0.25, 0.031, null])
  const six = labReport(Array.from({ length: 6 }, () => autoBetter), ids).cells.find((x) => x.id === 'conversion' && x.model === 'sonnet')!
  same('six of six is called', verdict(six), 'Auto ahead 6–0')
  same('all ties says so', verdict({ pairs: 4, autoWins: 0, nativeWins: 0, p: null }), 'tied on every pair')

  // ----- broken inputs: never scored, always named -----
  const lines = run(() => true).split('\n')
  const drop = (pred: (o: Record<string, unknown>) => boolean): string => lines.filter((l) => !pred(JSON.parse(l))).join('\n')
  const missingAuto = drop((o) => o.id === 'proof' && o.model === 'sonnet' && o.auto === true)
  const duplicate = [...lines, lines[0]].join('\n')
  const effort = lines.map((l) => (/"id":"release"/.test(l) && /"model":"gpt-6-luna"/.test(l) && /"auto":true/.test(l) ? l.replace('"auto":true', '"auto":true,"effort":"high"') : l)).join('\n')
  const badNumbers = lines.map((l, i) => (i === 2 ? l.replace('"ms":1000', '"ms":-5') : l)).join('\n')
  const oneProvider = drop((o) => o.model === 'sonnet')
  const broken = labReport([missingAuto, duplicate, effort, badNumbers, oneProvider, '{"at":"2026-12-12","action":"start"}', 'not json at all'], ids)
  const said = (run: number): string[] => broken.problems.filter((p) => p.run === run).map((p) => p.what)
  check('a missing arm: that pair is not scored and is named', said(1).some((w) => w === 'proof on sonnet: Auto answer missing, pair not scored'), said(1).join(' | '))
  check('duplicate answers: that pair is not scored', said(2).some((w) => /duplicate answers, pair not scored/.test(w)), said(2).join(' | '))
  check('different effort between the arms: not scored', said(3).some((w) => w === 'release on gpt-6-luna: Native and Auto ran at different effort, pair not scored'), said(3).join(' | '))
  check('an invalid number: the line is left out, and its pair then counts as missing', said(4).some((w) => /time or token counts missing or invalid/.test(w)) && said(4).some((w) => /answer missing, pair not scored/.test(w)), said(4).join(' | '))
  check('one provider only: flagged, its own pairs still scored', said(5).some((w) => /has no sonnet results in this run/.test(w)) && broken.pairs.some((p) => p.run === 5))
  same('files that are not parity results are skipped and named', broken.skipped, [6, 7])
  same('only complete pairs are scored: 5 + 5 + 5 + 5 + 3', broken.pairs.length, 23)
  same('a line for an unknown model or task is left out with a reason', [readSample(line({ id: 'release', model: 'gpt-9', auto: true, pass: true }), ids), readSample(line({ id: 'secret-task', model: 'sonnet', auto: true, pass: true }), ids)], ['a result for release on an unknown model', 'a result for an unknown task'])

  // ----- privacy: nothing but ids, models and numbers -----
  const leaky = lines.map((l, i) => (i === 0 ? l.replace('{', '{"answer":"the customer list of Harbor Audio","path":"C:/Users/ada/private/run.jsonl","prompt":"confidential",') : l)).join('\n')
  const md = labMarkdown(labReport([leaky], ids))
  const js = JSON.stringify(labJson(labReport([leaky], ids)))
  check('answers, paths and prompts in a line never reach the report', ![md, js].some((s) => /Harbor Audio|C:\/Users|confidential|private/.test(s)))
  same('an empty report says there is nothing to compare', /No complete pairs: nothing can be compared\./.test(labMarkdown(labReport([''], ids))), true)

  // ----- read-only: saved runs on this computer, when there are any -----
  const dir = path.join(process.env.USERPROFILE || process.env.HOME || '', 'ensemble-56-checks')
  const saved = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^round\d.*\.jsonl$|^parity.*\.jsonl$/.test(f)).sort() : []
  if (saved.length) {
    const texts = saved.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    const all = labReport(texts, ['release', 'proof', 'conversion', 'timeline', 'inventory'])
    const text = labMarkdown(all)
    check(`saved runs (${saved.length} files) report without error, with pairs scored and no path printed`, all.pairs.length > 0 && !text.includes(dir) && !/ensemble-56-checks|\.jsonl/.test(text), `${all.pairs.length} pairs`)
  } else check('no saved runs on this computer: the read-only pass is skipped', true)
}
