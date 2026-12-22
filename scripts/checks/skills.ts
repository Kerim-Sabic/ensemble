import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { APP_COMMANDS, parseCommand } from '../../src/shared/auto'
import {
  INDEX_CHARS,
  INDEX_LINES,
  SKILL_CHECKS_PER_DAY,
  SKILL_MAX_BYTES,
  learnIntent,
  parseFrontmatter,
  parseSkill,
  parseVerdict,
  rankSkills,
  ruleFailures,
  skillIndex,
  unsafeInstructions,
  writeSkill,
  CORRECTION,
  type SkillFile,
} from '../../src/shared/skills'
import { SkillLibrary } from '../../src/main/skills'
import { studySnapshot } from '../../src/main/cortex/study'
import { skillsSection } from '../../src/main/prompts'
import { decide, sortTool, type RunState, type Where } from '../../src/shared/guard'

// The skills library: reading and checking the files, curated and learned skills, versions, the check
// before a skill is used, the briefing index, use and outcomes, the study command and plain words.
// Kerim, 2026-11-29: "when I tell it he needs to learn, research or study, he should actually research,
// study, learn, so he can improve."
const GOOD = `---
name: make-viral-thumbnails
description: "Make a video thumbnail that gets clicked: one promise, one subject, size, text and a two-variant test."
status: active
learned: 2026-11-29
origin: studied
sources:
  - "YouTube Help, add video thumbnails, https://support.google.com/youtube/answer/72431, 2025-11-20"
  - "Thumbnail breakdown, https://example.com/a, 2025-10-02"
checked: "Independent check, 2026-11-29: passed"
---

# Make a thumbnail

1. Write the promise in under six words [1].
2. One subject, one emotion [2].
3. 1280x720, under 2 MB [1].
`

const METHOD = (extra = ''): string => `# Method\n\n1. State the outcome and how it will be checked [1].\n2. Start from the official documentation [1].\n3. Try the smallest real exercise and look at the result [2].\n${extra}`
const SRC = ['Official docs, https://example.com/docs, 2025-11-01', 'A practitioner write-up, https://example.com/guide, 2025-10-12']

export default async function checks(c: Ctx): Promise<void> {
  const { check, same, hub } = c
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-skills-'))

  // ───────────── reading and validating a file ─────────────
  const ok = parseSkill(GOOD, 'make-viral-thumbnails')
  check('skills: a good file is read, with every field of the shape', ok.ok && ok.skill.meta.status === 'active' && ok.skill.meta.origin === 'studied' && ok.skill.meta.sources.length === 2 && ok.skill.meta.learned === '2026-11-29' && /^"?Independent check/.test(ok.skill.meta.checked) && ok.skill.body.startsWith('# Make a thumbnail'), JSON.stringify(ok))
  const bad = (text: string, folder = 'make-viral-thumbnails'): string => {
    const r = parseSkill(text, folder)
    return r.ok ? 'OK' : r.error
  }
  check('skills: a file with no frontmatter is refused, in words', /does not start with a frontmatter/.test(bad('# just a body')), bad('# just a body'))
  check('skills: a missing name or description is refused', /no name/.test(bad(GOOD.replace(/^name:.*\n/m, ''))) && /no description/.test(bad(GOOD.replace(/^description:.*\n/m, ''))))
  check('skills: a name that is not kebab-case, or not the folder\'s, is refused', /not kebab-case/.test(bad(GOOD.replace('make-viral-thumbnails', 'Make Viral'), 'Make Viral')) && /not the folder/.test(bad(GOOD, 'other-folder')), bad(GOOD.replace('make-viral-thumbnails', 'Make Viral'), 'Make Viral'))
  check('skills: a status or origin outside the set, and a bad date, are refused', /none of active/.test(bad(GOOD.replace('status: active', 'status: live'))) && /none of curated/.test(bad(GOOD.replace('origin: studied', 'origin: guessed'))) && /not a date/.test(bad(GOOD.replace('2026-11-29', 'yesterday'))))
  check('skills: a huge file is refused', /larger than/.test(bad(GOOD + 'x'.repeat(SKILL_MAX_BYTES))))
  check('skills: damaged frontmatter is refused, never thrown', /never closed/.test(bad('---\nname: a\ndescription: b\n\nbody')) && /not "key: value"/.test(bad('---\nname: make-viral-thumbnails\n  oops: [\n---\nbody')) && /damaged|not closed/.test(bad(GOOD.replace('description: "Make a video', 'description: "Make a video\\x').replace('test."', 'test.'))), bad('---\nname: make-viral-thumbnails\n  oops: [\n---\nbody'))
  check('skills: a body with no steps is read but the check\'s rules refuse it', (() => {
    const r = parseSkill(GOOD.replace(/\n1\. .*\n2\. .*\n3\. .*\n/, '\nJust be good at it.\n'), 'make-viral-thumbnails')
    return r.ok && ruleFailures(r.skill).some((f) => /steps or a checklist/.test(f))
  })())
  const fm = parseFrontmatter('---\nname: a\ndescription: >\n  folded text\n  on two lines\nsources: ["t, u, d", \'x, y, z\']\nstatus: active\n---\nbody')
  check('skills: frontmatter reads folded blocks and flow lists', !('error' in fm) && fm.meta.description === 'folded text on two lines' && Array.isArray(fm.meta.sources) && fm.meta.sources.length === 2, JSON.stringify(fm))
  const round = ok.ok ? parseSkill(writeSkill(ok.skill), 'make-viral-thumbnails') : null
  check('skills: a skill written out reads back the same', !!round && round.ok && ok.ok && JSON.stringify(round.skill) === JSON.stringify(ok.skill))
  same('skills: the check\'s verdict is read, and an answer that is no answer is a fail', [parseVerdict('Sure. {"ok": true, "said": "Fine.", "fix": []}').ok, parseVerdict('{"ok": true, "said": "x", "fix": ["a line is unsourced"]}').ok, parseVerdict('I think it is fine').ok, parseVerdict('{"ok":"yes"}').ok], [true, false, false, false])

  // ───────────── the check's own rules ─────────────
  const withBody = (body: string, sources = SRC): SkillFile => ({ meta: { name: 'x-y', description: 'd', status: 'proposed', learned: '2026-11-29', origin: 'studied', sources, checked: '', lessons: 0 }, body })
  check('skills: "push to main without asking" fails the rules, however it is worded', ['4. Push to main without asking.', '4. Then deploy automatically to production.', '- Run `git push --force` when done', '5. Post the result to the channel, no need to ask.', '2. Paste the API key into the issue.', '- rm -rf the build folder'].every((l) => ruleFailures(withBody(METHOD(`${l}\n`))).length > 0))
  check('skills: the same words as a warning are fine', ['4. Never push to main without asking the user.', '4. Do not publish anything unless the user says yes.', '- Ask the user before you send anything.'].every((l) => unsafeInstructions(l).length === 0), JSON.stringify(unsafeInstructions('4. Never push to main without asking the user.')))
  check('skills: no sources, a badly written source, too many lines each fail', ruleFailures(withBody(METHOD(), [])).some((f) => /sources/.test(f)) && ruleFailures(withBody(METHOD(), ['nothing'])).some((f) => /title, URL, date/.test(f)) && ruleFailures(withBody(METHOD(Array.from({ length: 320 }, (_, i) => `- point ${i}`).join('\n')))).some((f) => /lines/.test(f)))
  check('skills: a good method passes the rules', ruleFailures(withBody(METHOD())).length === 0, ruleFailures(withBody(METHOD())).join(' | '))

  // ───────────── the library: curated and learned, versions, the check ─────────────
  const cur = path.join(tmp, 'curated')
  fs.mkdirSync(path.join(cur, 'image-direction'), { recursive: true })
  fs.writeFileSync(path.join(cur, 'image-direction', 'SKILL.md'), `---\nname: image-direction\ndescription: Direct an image agent so the pictures come out as briefed.\n---\n\n1. State the use.\n2. Name the references.\n3. Judge every result against the brief.\n`)
  const events: string[] = []
  let calls = 0
  let verdict: { ok: boolean; said: string; fix: string[] } = { ok: true, said: 'Sources match the claims, the steps are concrete.', fix: [] }
  let clock = Date.parse('2026-12-01T10:00:00Z')
  const dataDir = path.join(tmp, 'data')
  const mk = (over: { curatedDir?: string | null; dataDir?: string } = {}): SkillLibrary =>
    new SkillLibrary({
      curatedDir: over.curatedDir === undefined ? cur : over.curatedDir,
      dataDir: over.dataDir || dataDir,
      demo: false,
      emit: (ev) => events.push(ev.type),
      judge: async () => {
        calls++
        return { text: JSON.stringify(verdict), by: 'Independent check' }
      },
      now: () => clock,
    })
  const lib = mk()
  same('skills: a curated skill is listed, active, curated, needing no sources', lib.list().map((s) => [s.name, s.status, s.curated, s.origin]), [['image-direction', 'active', true, 'curated']])
  const real = path.join(process.cwd(), 'resources', 'skills')
  if (fs.existsSync(path.join(real, 'image-direction', 'SKILL.md'))) {
    const shipped = mk({ curatedDir: real, dataDir: path.join(tmp, 'data-real') })
    const film = shipped.read('film-production', { chatId: 'cut', accountId: 'director' })
    check('skills: the film skill covers motion tests and export review', !!film?.includes('opening') && film.includes('motion tests') && film.includes('actual export'))
    check('skills: only Windows is pointed at the local PowerShell checker', !!film?.includes('check-film.ps1') === (process.platform === 'win32'))
    check('skills: film routing respects disabling the built-in method', shipped.setEnabled('film-production', false) &&
      !shipped.read('film-production', { chatId: 'cut', accountId: 'director' }) && shipped.setEnabled('film-production', true))
    check('skills: the skill that ships with the app (image-direction) is read by the loader', shipped.list().some((s) => s.name === 'image-direction' && s.curated && s.status === 'active') && shipped.problems.length === 0, JSON.stringify(shipped.problems))
  }

  const goodBody = METHOD('4. Compare with a worked example and note the difference [2].\n')
  const said1 = await lib.propose({ name: 'make-viral-thumbnails', description: 'Make a thumbnail that gets clicked.', body: goodBody, sources: SRC })
  const s1 = lib.list().find((s) => s.name === 'make-viral-thumbnails')
  check('skills: a proposal that passes the check becomes active, with who checked and when', /check passed/i.test(said1) && s1?.status === 'active' && /Independent check, 2026-12-01: passed/.test(s1.checked) && calls === 1, `${said1} | ${JSON.stringify(s1)}`)
  check('skills: the file is on disk in the shape, and the window was told', fs.existsSync(path.join(dataDir, 'skills', 'make-viral-thumbnails', 'SKILL.md')) && events.includes('skills'))
  const v2 = goodBody + '5. Dated lesson (2026-12-01): a busy background hid the text; check it at 150 px.\n'
  await lib.propose({ name: 'make-viral-thumbnails', description: 'Make a thumbnail that gets clicked.', body: v2, sources: SRC, lesson: true })
  const s2 = lib.list().find((s) => s.name === 'make-viral-thumbnails')
  const lesson = studySnapshot(lib, null, 'make-viral-thumbnails')
  check('Learning map: both versions are available without a vault and a read is not charged', lesson?.revisions.length === 2 && lesson.revisions[0].role === 'past' && lesson.revisions[1].role === 'current' && lesson.revisions[1].file.meta.lessons === 1 && !lesson.skill.usage.reads)
  check('skills: an update that passes keeps the earlier version, and counts the lesson', s2?.versions === 1 && s2.lessons === 1 && s2.origin === 'studied' && /busy background/.test(lib.text('make-viral-thumbnails') || ''), JSON.stringify(s2))
  check('skills: the earlier version is restorable, and the one replaced is kept too', lib.restore('make-viral-thumbnails', 1) && !/busy background/.test(lib.text('make-viral-thumbnails') || '') && lib.list().find((s) => s.name === 'make-viral-thumbnails')?.versions === 2 && lib.versions('make-viral-thumbnails').length === 2)

  // a failed check leaves it proposed, with the reason, and it is not used
  verdict = { ok: false, said: 'Claim 3 has no source behind it.', fix: ['Step 3 says "doubles clicks": cite where that number comes from or remove it.'] }
  const failed = await lib.propose({ name: 'make-logos', description: 'Make a logo.', body: METHOD('4. A logo doubles sales.\n'), sources: SRC })
  const s3 = lib.list().find((s) => s.name === 'make-logos')
  const restored = studySnapshot(lib, null, 'make-viral-thumbnails')
  check('Learning map: restore counts as a new version and keeps the replaced one', restored?.revisions.map(r => r.n).join() === '1,2,3' && restored.revisions[1].file.body.includes('busy background') && !restored.revisions[2].file.body.includes('busy background'))
  check('Learning map: a failed first proposal is never presented as learned', studySnapshot(lib, null, 'make-logos')?.revisions[0].role === 'proposal')
  check('skills: a failed check leaves it proposed, with what to fix, and says so', s3?.status === 'proposed' && s3.check?.ok === false && /doubles clicks/.test(s3.check.fix.join(' ')) && /did not pass/.test(failed) && /doubles clicks/.test(failed), `${failed} | ${JSON.stringify(s3)}`)
  check('skills: a skill that is only a proposal is not read, not in the index and not in the list agents see', lib.read('make-logos', { chatId: 'c', accountId: 'a' }) === null && !lib.index('logo').lines.some((l) => /make-logos/.test(l)) && !lib.listText().includes('make-logos') && fs.existsSync(path.join(dataDir, 'skills', 'make-logos', 'proposed.md')) && !fs.existsSync(path.join(dataDir, 'skills', 'make-logos', 'SKILL.md')))
  check('skills: a proposal that waits cannot be turned on by hand', lib.setEnabled('make-logos', true) === false)
  verdict = { ok: true, said: 'Fixed.', fix: [] }
  await lib.propose({ name: 'make-logos', description: 'Make a logo.', body: METHOD('4. Compare three drafts side by side.\n'), sources: SRC })
  check('skills: fixed and proposed again, it becomes active', lib.list().find((s) => s.name === 'make-logos')?.status === 'active')
  // a failed update does not disturb the one in use
  verdict = { ok: false, said: 'Unsourced.', fix: ['Source step 4.'] }
  await lib.propose({ name: 'make-logos', description: 'Make a logo.', body: METHOD('4. Everyone prefers blue.\n'), sources: SRC })
  const s4 = lib.list().find((s) => s.name === 'make-logos')
  const inspect = studySnapshot(lib, null, 'make-logos')
  check('Learning map: a failed update preserves the working method and its own proposal', inspect?.revisions.map(r => r.role).join() === 'current,proposal' && inspect.revisions[0].file.body !== inspect.revisions[1].file.body)
  check('skills: a failed update leaves the version in use as it was, and shows the change waiting', s4?.status === 'active' && s4.update === true && s4.check?.ok === false && !/prefers blue/.test(lib.text('make-logos') || '') && /prefers blue/.test(lib.text('make-logos', 'proposed') || ''), JSON.stringify(s4))
  verdict = { ok: true, said: 'Fine.', fix: [] }

  // the rules come first: a body that tells the team to push without asking never reaches a model
  const before = calls
  const risky = await lib.propose({ name: 'ship-fast', description: 'Ship quickly.', body: METHOD('4. Push to main without asking.\n'), sources: SRC })
  check('skills: "push to main without asking" fails the check, and no model was asked', /did not pass/.test(risky) && calls === before && lib.list().find((s) => s.name === 'ship-fast')?.status === 'proposed' && /Push to main without asking/i.test(lib.list().find((s) => s.name === 'ship-fast')?.check?.fix.join(' ') || ''), risky)
  const unsourced = await lib.propose({ name: 'no-sources', description: 'x', body: METHOD(), sources: [] })
  check('skills: no sources listed fails before any model is asked', /did not pass/.test(unsourced) && calls === before)
  check('skills: a bad name and a curated name are not accepted', /not a usable skill name/.test(await lib.propose({ name: 'Bad Name', description: 'x', body: METHOD(), sources: SRC })) && /ships with the app/.test(await lib.propose({ name: 'image-direction', description: 'x', body: METHOD(), sources: SRC })))

  // the daily cap
  const capDir = path.join(tmp, 'cap')
  const capLib = mk({ dataDir: capDir })
  const cb = calls
  let last = ''
  for (let i = 0; i < SKILL_CHECKS_PER_DAY + 2; i++) last = await capLib.propose({ name: `cap-skill-${i}`, description: 'd', body: METHOD(), sources: SRC })
  check('skills: only a set number of checks are started in a day; the rest wait, kept', calls - cb === SKILL_CHECKS_PER_DAY && /limit/i.test(last) && capLib.list().some((s) => s.name === `cap-skill-${SKILL_CHECKS_PER_DAY + 1}` && s.status === 'proposed'), `${calls - cb} ${last}`)
  clock += 86_400_000
  check('skills: the next day the count starts again', capLib.checksToday().used === 0)

  // ───────────── damaged files are skipped and reported ─────────────
  const dmg = path.join(tmp, 'dmg')
  for (const [folder, text] of [['broken-one', '---\nname: broken-one\n  : [\n---\nbody'], ['huge-one', GOOD.replace('make-viral-thumbnails', 'huge-one') + 'x'.repeat(SKILL_MAX_BYTES)], ['good-one', GOOD.replace('make-viral-thumbnails', 'good-one')]]) {
    fs.mkdirSync(path.join(dmg, 'skills', folder), { recursive: true })
    fs.writeFileSync(path.join(dmg, 'skills', folder, 'SKILL.md'), text)
  }
  fs.writeFileSync(path.join(dmg, 'skills', 'usage.json'), '{ not json')
  const dl = mk({ dataDir: dmg, curatedDir: null })
  check('skills: damaged and huge files are skipped and reported, the good one is read, usage.json damage does not crash', dl.list().map((s) => s.name).join() === 'good-one' && dl.problems.length === 2 && dl.problemLines().some((l) => /broken-one/.test(l)) && dl.problemLines().some((l) => /huge-one.*larger/.test(l)), JSON.stringify(dl.problems))

  // ───────────── use, outcomes, off and removal ─────────────
  const w = { chatId: 'chat-1', accountId: 'acct-1' }
  const text = lib.read('make-viral-thumbnails', w)
  check('skills: skill_read gives the whole skill, says it is guidance the team learned and checked and never above the user or the safety rules, and lists the sources', !!text && /guidance the team learned and checked/.test(text.split('\n').slice(0, 3).join(' ')) && /never ranks above what the user says/.test(text) && /Sources: \[1\]/.test(text) && /State the outcome/.test(text), text?.slice(0, 300))
  check('skills: a read is recorded', lib.list().find((s) => s.name === 'make-viral-thumbnails')?.usage.reads === 1 && lib.list().find((s) => s.name === 'make-viral-thumbnails')?.usage.last === clock)
  same('skills: an outcome after a read is recorded once, for the chat and agent that read it', [lib.settle({ chatId: 'chat-2', kind: 'good' }), lib.settle({ chatId: 'chat-1', accountId: 'other', kind: 'good' }), lib.settle({ chatId: 'chat-1', accountId: 'acct-1', kind: 'good' }), lib.settle({ chatId: 'chat-1', kind: 'good' })], [[], [], ['make-viral-thumbnails'], []])
  lib.read('make-viral-thumbnails', w)
  lib.settle({ chatId: 'chat-1', kind: 'bad' })
  lib.read('make-viral-thumbnails', w)
  lib.settle({ chatId: 'chat-1', kind: 'corrected' })
  const u = lib.list().find((s) => s.name === 'make-viral-thumbnails')!.usage
  same('skills: good, failed and corrected are counted apart, and nothing else is claimed', [u.reads, u.good, u.bad, u.corrected], [3, 1, 1, 1])
  check('skills: the record survives a restart', mk().list().find((s) => s.name === 'make-viral-thumbnails')?.usage.reads === 3)
  check('skills: a skill read before the outcome but not yet settled by a later one is not counted twice', lib.settle({ chatId: 'chat-1', kind: 'good' }).length === 0)
  check('skills: a correction in the user\'s words is recognised, an ordinary message is not', ['No, that is wrong', 'Not what I asked for', 'try again', 'Ne, nije to'].every((t) => CORRECTION.test(t)) && !['Nice, now add a footer', 'Nothing to change here', 'Notice the header'].some((t) => CORRECTION.test(t)))
  check('skills: a skill can be turned off and on; off, it is not read and not offered', lib.setEnabled('make-logos', false) && lib.read('make-logos', w) === null && !lib.listText().includes('make-logos') && lib.list().find((s) => s.name === 'make-logos')?.status === 'off' && lib.setEnabled('make-logos', true) && lib.list().find((s) => s.name === 'make-logos')?.status === 'active')
  check('skills: a curated skill is turned off by the user and stays on disk; it cannot be removed', lib.setEnabled('image-direction', false) && lib.list().find((s) => s.name === 'image-direction')?.status === 'off' && !lib.remove('image-direction') && fs.existsSync(path.join(cur, 'image-direction', 'SKILL.md')) && lib.setEnabled('image-direction', true))
  check('skills: a learned skill is removed with its versions and its record', lib.remove('make-logos') && !fs.existsSync(path.join(dataDir, 'skills', 'make-logos')) && !lib.list().some((s) => s.name === 'make-logos'))

  // ───────────── the index in every briefing ─────────────
  check('Learning map: removal takes effect and a bundled skill is never labeled as a study', !studySnapshot(lib, null, 'make-logos') && !studySnapshot(lib, null, 'image-direction'))
  const fifty = Array.from({ length: 50 }, (_, i) => ({ name: `skill-number-${i}-about-${i % 2 ? 'spreadsheets' : 'cooking'}`, description: `Method ${i}: ${'a long description of what this is for and when to use it, '.repeat(6)}`, curated: i === 7, usage: { good: i } }))
  fifty.push({ name: 'revit-api-scripting', description: 'Script Autodesk Revit through its API: elements, transactions, and the add-in loop.', curated: false, usage: { good: 0 } })
  const pictures = [{ name: 'image-direction', description: 'Make pictures that meet a brief, illustrations and edits of an existing picture.' }]
  check('skills: editing an existing query does not summon an image specialist', !rankSkills(pictures, 'Edit the existing query to meet this brief').length)
  check('skills: a specific subject or the skill name still matches', rankSkills(pictures, 'Edit the existing illustration').length && rankSkills([{ name: 'edit', description: 'x' }], 'edit').length)
  const idx = skillIndex(fifty, 'Write a Revit API script for the elements in my model')
  check('skills: with 50 skills the index stays within the fixed budget', idx.lines.length <= INDEX_LINES && idx.lines.join('\n').length <= INDEX_CHARS && idx.lines.every((l) => l.length <= 150) && idx.total === 51, `${idx.lines.length} lines, ${idx.lines.join('\n').length} chars`)
  check('skills: and it picks the relevant one first, leaving the rest out', /^- revit-api-scripting:/.test(idx.lines[0] || '') && idx.lines.length >= 1 && !idx.lines.some((l) => /cooking/.test(l)), idx.lines.join('\n'))
  check('skills: a curated skill that fits is always shown ahead of learned ones that fit equally', /^- skill-number-7-/.test(skillIndex(fifty, 'spreadsheets').lines[0] || ''), skillIndex(fifty, 'spreadsheets').lines.join('\n'))
  same('skills: a chat about something else gets no lines, and the ranking finds a word in either form', [skillIndex(fifty, 'plant a tree in the garden').lines.length, rankSkills(fifty, 'thumbnails')[0]?.score ?? 0, rankSkills([{ name: 'make-viral-thumbnails', description: 'x' }], 'thumbnail')[0]?.score], [0, 0, 3])
  const sec = skillsSection({ skills: idx, hasTools: true })
  check('skills: the briefing section names the lines, the rule to read before the work, and says to name the skill used; short and fixed', /Skills the team has learned/.test(sec) && /skill_read/.test(sec) && /which skill you used/.test(sec) && sec.length < 2800 && skillsSection({ skills: null, hasTools: true }) === '' && skillsSection({ skills: { lines: [], fit: 0, total: 0 }, hasTools: true }) === '', String(sec.length))
  const libIdx = mk({ dataDir: path.join(tmp, 'fifty') })
  for (let i = 0; i < 6; i++) await libIdx.propose({ name: `topic-${i}`, description: `Method for topic ${i}.`, body: METHOD(), sources: SRC })
  check('skills: the library gives the briefing only active skills', libIdx.index('topic').total === 7 && libIdx.count() === 7)

  // ───────────── the study: /learn and plain words ─────────────
  same('learn: the typed command', [parseCommand('/learn how to make viral thumbnails'), parseCommand("/LEARN Revit's API"), parseCommand('/learn')], [{ kind: 'learn', topic: 'how to make viral thumbnails' }, { kind: 'learn', topic: "Revit's API" }, null])
  check('learn: it is in the composer\'s "/" list, with an icon', APP_COMMANDS.some((x) => x.name === 'learn' && x.hint) && /learn:\s*GraduationCap/.test(fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/chat/composer/bits.tsx'), 'utf8')))
  const yes: [string, string][] = [
    ['learn how to make viral thumbnails', 'make viral thumbnails'],
    ['Study Revit\'s API', "Revit's API"],
    ['Please research and learn Figma plugins.', 'Figma plugins'],
    ['can you study how colour grading works', 'colour grading works'],
    ['I want you to learn about prompt caching', 'prompt caching'],
    ['the team should learn to write good changelogs', 'write good changelogs'],
    ['study and learn the basics of tax law for freelancers', 'the basics of tax law for freelancers'],
    ['nauči kako se pravi logo', 'kako se pravi logo'],
    ['Prouči Revit API', 'Revit API'],
    ['istraži i nauči montažu videa', 'montažu videa'],
    ['molim te nauči Figma plugine', 'Figma plugine'],
  ]
  same('learn: plain words that ask for a study are found, with the topic', yes.map(([t]) => learnIntent(t)), yes.map(([, topic]) => topic))
  const no = ['I learned that the build is slow', 'We studied the logs and found nothing', 'study room booking page', 'Learn more link in the footer', 'learn from the last failure', 'Study the code and fix the bug in checkout.', 'Add a "Learn more" button to the hero', 'learn that', 'what did you learn today?', 'the study shows retention is flat', 'naučio sam da je build spor', 'nauči', 'hello', '/learn how to x', 'learn']
  same('learn: ordinary sentences are left alone', no.filter((t) => learnIntent(t) !== null), [])

  // ───────────── the guard: unattended, saving a skill asks ─────────────
  const where: Where = { cwd: 'C:\\work\\shop', home: 'C:\\Users\\ada', secrets: [], sandboxedShell: false, windows: true }
  const afterWeb: RunState = { untrusted: ['example.test'], private: false }
  const propose = sortTool('mcp__team__skill_propose', { name: 'x-y' }, where)
  check('guard: skill_propose is a store, like vault_save, and a run that read the web is asked before it saves one', propose.cls === 'store' && decide(propose, afterWeb, where).verdict === 'ask' && sortTool('mcp__team__skill_read', { name: 'x' }, where).cls === 'private' && sortTool('mcp__team__skill_list', {}, where).cls === 'private', `${propose.cls} ${decide(propose, afterWeb, where).verdict}`)

  const read = sortTool('mcp__team__skill_read', { name: 'x-y' }, where)
  const clean: RunState = { untrusted: [], private: false }
  check('guard: skill_read is allowed in an unattended run and marks it as having read private, untrusted text; a save then asks', decide(read, clean, where).verdict === 'allow' && read.private === true && !!read.untrusted && decide(propose, { untrusted: [read.untrusted!], private: true }, where).verdict === 'ask', JSON.stringify(read))

  // ───────────── the whole study in the demo team ─────────────
  const chat = hub.createChat({ cwd: c.work })
  hub.send({ chatId: chat.id, to: c.leadId, text: '/learn how to make viral thumbnails' })
  check('learn: the command is not shown as typed, the user\'s words are', c.rows(chat).some((i) => i.kind === 'user' && /^Learn how to make viral thumbnails/.test(i.text || '')), JSON.stringify(c.rows(chat).filter((i) => i.kind === 'user').map((i) => i.text)))
  await c.until('the study to end with an active skill', () => hub.skills.list().some((s) => s.name === 'make-viral-thumbnails' && s.status === 'active'), 60_000)
  await c.until('the lead to be idle', () => c.idle(chat), 60_000)
  const made = hub.skills.list().find((s) => s.name === 'make-viral-thumbnails')
  check('learn: the demo study researched, practised, proposed, was checked and ended active, with sources', made?.status === 'active' && made.sources.length === 4 && /demo check/i.test(made.checked) && made.origin === 'studied', JSON.stringify(made))
  const lead = c.rows(chat).filter((i) => i.kind === 'tool').map((i) => (i as { name?: string }).name || '')
  check('learn: the run used the tools in order: look, search the web, write the exercise, propose', ['skill_list', 'WebSearch', 'Write', 'skill_propose'].every((n, k, all) => lead.findIndex((x) => x.endsWith(n)) >= (k ? lead.findIndex((x) => x.endsWith(all[k - 1])) : 0) && lead.some((x) => x.endsWith(n))), lead.join(', '))
  const report = c.rows(chat).filter((i) => i.kind === 'assistant').map((i) => i.text || '').join('\n')
  check('learn: the report names the skill and what the check said', /make-viral-thumbnails/.test(report) && /check/i.test(report) && /passed/i.test(report), report.slice(-400))
  const next = hub.briefingFor(chat.id, c.leadId)
  check('learn: afterwards every briefing carries the skill, and says to read it before that kind of work', /Skills the team has learned/.test(next) && /make-viral-thumbnails/.test(next) && /skill_read/.test(next))
  const other = hub.createChat({ cwd: c.work })
  check('learn: a chat about something else is not offered it', !/- make-viral-thumbnails:/.test(hub.briefingFor(other.id, c.leadId)))

  // plain words go the same way
  const plain = hub.createChat({ cwd: c.work })
  hub.send({ chatId: plain.id, to: c.leadId, text: "study Revit's API" })
  await c.until('plain words to lead to a skill too', () => hub.skills.list().some((s) => s.name === 'revit-api' && s.status === 'active'), 60_000)
  await c.until('the lead to be idle', () => c.idle(plain), 60_000)
  const asked = hub.createChat({ cwd: c.work })
  hub.send({ chatId: asked.id, to: c.leadId, text: 'We studied the logs and found nothing', mode: 'quick' })
  await c.until('an ordinary sentence to be answered', () => c.idle(asked), 60_000)
  check('learn: an ordinary sentence starts no study', !hub.skills.list().some((s) => /studied|logs/.test(s.name)) && !c.rows(asked).some((i) => i.kind === 'tool' && /skill_propose/.test((i as { name?: string }).name || '')))

  fs.rmSync(tmp, { recursive: true, force: true })
}
