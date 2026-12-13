import type { Ctx } from './ctx'
import { clock, findings, plannedCuts, shotTiming, timingDraft, timingLine, type PlanShot } from '../../src/shared/shot-timing'

// Shots against the plan (src/shared/shot-timing.ts): planned cuts, matching to measured cuts, drift,
// missed and extra cuts, partial scans, and a draft from measured findings only. Invented plans.
export default async function studio63Checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const S = (from: number, to: number, name: string, kind: PlanShot['cut']['kind'] = 'cut'): PlanShot => ({ from, to, name, cut: { kind, frames: kind === 'dissolve' ? 12 : 0 } })
  // 12 s at 30 fps: cuts into shot 2 at 2 s, 3 at 4.5 s, 4 at 7 s (a dissolve), 5 at 9.5 s.
  const shots = [S(0, 60, 'Open', 'open'), S(60, 135, 'Reveal'), S(135, 210, 'Prove it'), S(210, 285, 'Payoff', 'dissolve'), S(285, 360, 'Land')]
  same('timing: one planned cut into every shot after the first, soft ones marked', plannedCuts(shots, 30).map((p) => [p.at, p.shot, p.hard]), [[2, 2, true], [4.5, 3, true], [7, 4, false], [9.5, 5, true]])
  same('timing: no frame rate, no plan', plannedCuts(shots, 0), [])

  const scan = (cuts: number[], extra: Partial<{ duration: number; partial: boolean; cuts: number }> = {}) => ({ duration: 12, cuts: cuts.length, moments: cuts.map((at) => ({ kind: 'cut' as const, at })), ...extra })
  const exact = shotTiming(shots, 30, scan([2, 4.5, 9.5]))
  same('timing: cuts on the plan are on time; an unseen dissolve is soft, not missed', exact.matches.map((m) => m.status), ['on', 'on', 'soft', 'on'])
  same('timing: on time is within two frames', exact.tolerance, 0.07)
  same('timing: nothing to fix gives no findings and no draft', [findings(exact).length, timingDraft(exact)], [0, ''])

  const off = shotTiming(shots, 30, scan([2.03, 4.9, 8.2, 9.1]))
  same('timing: drift is measured, then early or late beyond tolerance', off.matches.map((m) => [m.status, m.drift ?? null]), [['on', 0.03], ['late', 0.4], ['soft', null], ['early', -0.4]])
  same('timing: a measured cut the plan does not have is extra', off.extra, [8.2])
  same('timing: findings in time order, said with the planned time', findings(off).map((f) => f.kind + ' ' + clock(f.at)), ['late 00:04.9', 'extra 00:08.2', 'early 00:09.1'])
  same('timing: the counts line', timingLine(off), '1 of 3 cuts on time · 1 early · 1 late · 1 extra')
  same('timing: a finding says where and by how much', findings(off)[0].line, '00:04.9: the cut into shot 3 (Prove it) comes 0.40 s late; the plan has it at 00:04.5.')

  const miss = shotTiming(shots, 30, scan([2, 9.5]))
  same('timing: a hard planned cut with nothing near it is missed', miss.matches.map((m) => m.status), ['on', 'missed', 'soft', 'on'])
  check('timing: a far cut is never matched to the wrong planned cut', shotTiming(shots, 30, scan([3.3])).matches.every((m) => m.actual === undefined) && shotTiming(shots, 30, scan([3.3])).extra[0] === 3.3)
  check('timing: matching keeps order (no crossing)', (() => { const t = shotTiming([S(0, 30, 'A'), S(30, 45, 'B'), S(45, 90, 'C')], 30, scan([1.2, 1.3], { duration: 3 })); return t.matches[0].actual === 1.2 && t.matches[1].actual === 1.3 })())

  const part = shotTiming(shots, 30, scan([2, 4.5], { partial: true }))
  same('timing: past what a partial scan measured, cuts are unmeasured, never missed', part.matches.map((m) => m.status), ['on', 'on', 'unmeasured', 'unmeasured'])
  check('timing: a partial scan says so in the draft', timingDraft(shotTiming(shots, 30, scan([2, 4.9], { partial: true }))).includes('Only the first 00:04.9 was measured'))
  same('timing: a scan that kept fewer cuts than it counted is partial too', shotTiming(shots, 30, scan([2], { cuts: 9 })).partial, true)

  same('the clock carries rounded seconds into the next minute', clock(59.98), '01:00.0')
  const d = timingDraft(off)
  check('timing: the draft asks for a copy and lists measured findings only', d.startsWith('Align the cuts with the shot plan, in a copy.') && d.split('\n').length === 4 && !/\.(mp4|mov|webm)|[A-Z]:\\/.test(d))
  check('timing: the draft is capped', timingDraft(shotTiming(shots, 30, scan([0.3, 1.1, 3.3, 5.6, 6.1, 8.2, 10.6, 11.4])), 3).split('\n').length === 5)
  same('timing: length against the plan', [shotTiming(shots, 30, scan([], { duration: 12.5 })).lengthDrift, shotTiming(shots, 30, scan([], { duration: 11 })).lengthDrift], [0.5, -1])
  check('timing: damaged measurements are ignored', shotTiming(shots, 30, { duration: NaN, cuts: 1, moments: [{ kind: 'cut', at: NaN }, { kind: 'cut', at: -1 }] as never }).extra.length === 0)
}
