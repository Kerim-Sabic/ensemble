import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import { Hub } from '../../src/main/hub'
import { FAR, KEY, failed, pair, quick, sh, world, type Side } from './duo10-kit'
import { badPath, clashWords, makeDuoCode, readDuoCode, remoteLabel, safeRemote, secretName, secretText } from '../../src/shared/duo'

/** Point 1: one press, one code, and the project is there as it stands, without its keys. */
export async function duoTogether(c: Ctx): Promise<void> {
  const { check, same } = c
  // ───── words and rules (pure) ─────
  const sample = { p: 'a'.repeat(20), n: 'Site', u: 'https://github.com/you/site.git', o: 'b'.repeat(24), e: 1, s: 'S'.repeat(43) }
  const back = readDuoCode(`"${makeDuoCode(sample)}"\n`)
  same('the code comes back whole through quotes and line breaks', back.ok && back.code, sample)
  same('a code never points to a program, an option, an open address or a sign-in', ['ext::sh -c calc', '--upload-pack=calc', 'http://a.b/c', 'git://a.b/c', 'https://me:pw@a.b/c', 'file://x', 'a::b', '-x:y', 'https://a.b/c.git', 'git@github.com:you/site.git', 'ssh://git@a.b:22/c', 'C:\\share\\site.git', '/srv/site.git'].map(safeRemote), [false, false, false, false, false, false, false, false, true, true, true, true, true])
  same('names of places are short and hold no sign-in', ['https://me:pw@github.com/you/site.git', 'git@github.com:you/site.git', 'ssh://git@host/x/y.git'].map(remoteLabel), ['github.com/you/site', 'github.com/you/site', 'host/x/y'])
  same('files for keys are known by name, their samples are not', ['.env', 'a/.env.local', '.env.example', 'prod.env', 'server.pem', 'id_ed25519', 'config/credentials.json', '.npmrc', 'src/env.ts', 'keyboard.ts', 'tokens.json'].map(secretName), [true, true, false, true, true, true, true, true, false, false, false])
  same('and by what is in them', [secretText(`const k = "${KEY}"`), secretText('-----BEGIN RSA PRIVATE KEY-----'), secretText('const sk = "task-list-of-things-to-do-tomorrow"')], [true, true, false])
  same('paths that would leave the project or cannot exist here', ['../x', '/x', 'a/../b', '.git/hooks/x', 'a/.GIT/config', 'git~1/x', 'a\\b', 'x:y', 'CON', 'a/nul.txt', 'a./b', 'src/a.ts', '.github/x.yml'].map((p) => !!badPath(p)), [true, true, true, true, true, true, true, true, true, true, true, false, false])
  same('a chat in a part of a repository: nothing beside it', [!!badPath('web/a.ts', 'web'), !!badPath('api/a.ts', 'web'), !!badPath('webx/a.ts', 'web')], [false, true, true])
  check('a clash is said in plain words', clashWords({ file: 'a.ts', why: 'mine-gone' }, 'Ana') === 'You deleted a.ts, and Ana changed it.')

  const w = await world(c, 'together')
  try {
    // Kerim's folder as people's folders are: something pushed, something only committed, something not even that.
    const at = (f: string): string => path.join(w.project, f)
    fs.writeFileSync(at('src/new.js'), 'committed, not pushed\n')
    sh(w.project, 'add', '-A')
    sh(w.project, 'commit', '-qm', 'Not pushed')
    fs.appendFileSync(at('README.md'), 'changed, not committed\n')
    fs.writeFileSync(at('notes.txt'), 'untracked\n')
    fs.writeFileSync(at('.env'), 'PASSWORD=hunter2-ignored\n')
    fs.writeFileSync(at('prod.env'), 'PASSWORD=hunter2-untracked\n')
    fs.writeFileSync(at('src/config.js'), `export const key = "${KEY}"\n`)
    const gitBefore = [sh(w.project, 'status', '--porcelain'), sh(w.project, 'for-each-ref'), sh(w.project, 'rev-parse', 'HEAD'), sh(w.project, 'count-objects'), fs.readFileSync(at('.git/config'), 'utf8')]

    const box = await w.hub('kerim')
    const chat = box.hub.createChat({ cwd: w.project, title: 'Site' })
    const kerim = w.side(box, chat.id)
    const look = await box.hub.duo.calls.look(chat.id)
    same('before anything is sent: where it goes, how many files, what stays here', [look.ok, look.files, look.leftOut?.map((l) => l.path).sort()], [true, 3, ['prod.env', 'src/config.js']])
    check('nothing goes to the remote without a yes', /Say yes first/.test(await failed(box.hub.duo.calls.start(chat.id, { me: 'Kerim', agreed: false }))) && !w.remoteRefs().some((r) => r.includes('ensemble')))
    const started = await box.hub.duo.calls.start(chat.id, { me: 'Kerim', name: 'Site', agreed: true })
    check('one press: a code, and one sealed ref beside the branches', !!started.code && started.role === 'host' && started.state === 'connected' && w.remoteRefs().filter((r) => r.startsWith('refs/ensemble/')).length === 1 && w.remoteRefs().filter((r) => r.startsWith('refs/heads/')).join() === 'refs/heads/main', w.remoteRefs().join())
    same("Kerim's own Git is as it was: files, refs, history, objects, settings", [sh(w.project, 'status', '--porcelain'), sh(w.project, 'for-each-ref'), sh(w.project, 'rev-parse', 'HEAD'), sh(w.project, 'count-objects'), fs.readFileSync(at('.git/config'), 'utf8')], gitBefore)
    const open = w.remoteText()
    check('on the remote nothing of it can be read', !/not pushed|not committed|untracked|hunter2|sk-ant|Kerim|notes\.txt/.test(open.replace(/Not pushed/g, '')), 'something readable')

    const bBox = await w.hub('ana')
    const asked = await failed(bBox.hub.duo.calls.join(started.code!, { me: 'Ana', agreed: false }))
    const joined = await bBox.hub.duo.calls.join(started.code!, { me: 'Ana', agreed: true, into: path.join(w.dir, 'ana') })
    const ana = w.side(bBox, joined.chatId)
    check('joining asks for the same yes', /Say yes first/.test(asked))
    same('the project is there as it stands with Kerim, pushed or not', [ana.dir, ana.read('README.md'), ana.read('src/new.js'), ana.read('notes.txt'), ana.read('src/app.js')?.length], [path.join(w.dir, 'ana', 'Site'), '# Site\nchanged, not committed\n', 'committed, not pushed\n', 'untracked\n', kerim.read('src/app.js')!.length])
    same('without the keys', [ana.read('.env'), ana.read('prod.env'), ana.read('src/config.js')], [null, null, null])
    check('it is an ordinary checkout of the same remote, with a chat of its own', sh(ana.dir, 'remote', 'get-url', 'origin') === FAR && ana.chat.title === 'Site' && ana.chat.shared?.role === 'member' && ana.said(/You are in "Site" with Kerim/))
    check('nothing was started by joining: no agent has anything to do', ana.heard.length === 0 && !bBox.hub.tasksOf(ana.chat.id).length)
    await kerim.sync()
    await ana.sync()
    same('both see each other', [kerim.info().people.map((p) => `${p.name} ${p.online}`), ana.info().people.map((p) => `${p.name} ${p.online}`)], [['Kerim true', 'Ana true'], ['Ana true', 'Kerim true']])
    check('Kerim is told', kerim.said(/Ana is here now/))
    same('and neither has anything open', [kerim.info().pending.length, ana.info().pending, ana.info().pieces.map((p) => p.state)], [0, [], ['taken']])
    same('a private memory stays out, as in every shared chat', [!!box.hub.rooms.shared(chat.id), /memory_save/.test((box.hub['toolsFor'](box.hub['session'](chat, box.hub.lead()!)) as { name: string }[]).map((t) => t.name).filter((n) => !n.startsWith('shared')).join())], [true, false])
    check('the briefing says how to work together', /do: "claim"/.test(box.hub.briefingFor(chat.id, box.hub.lead()!.id)) && /with Ana/.test(box.hub.briefingFor(chat.id, box.hub.lead()!.id)))
  } finally {
    await w.close()
  }
}

/** Point 2 and 3: who works on what, and finished pieces. */
export async function duoPieces(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'pieces')
  try {
    const { kerim, ana } = await pair(c, w)
    // ───── who works on what ─────
    const claimed = await kerim.tool('shared_work', { do: 'claim', part: 'Pricing page', files: ['src/pricing'] })
    await kerim.sync()
    await ana.sync()
    const second = await ana.tool('shared_work', { do: 'claim', part: 'pricing page', files: ['src/pricing/a.js'] })
    const near = await ana.tool('shared_work', { do: 'claim', part: 'Prices from the API', files: ['src/pricing/api.js'] })
    check('a part one has is not taken by the other, and work in the same files is said before it begins', /It is yours now/.test(claimed) && /Kerim has that part already/.test(second) && /Careful: Kerim has a part in the same files/.test(near) && !/Pricing/.test(second + near.split('Careful')[1]), `${second} | ${near}`)
    // The same project by another name: behind a link, as a Mac's temporary folder and a short name (RUNNER~1) are.
    const linked = path.join(w.dir, 'by-link')
    fs.symlinkSync(ana.dir, linked, 'junction')
    same('and for that file reached through a link', ana.hub.duo.about(ana.chat.id, path.join(linked, 'src/pricing/x.js')), 'Kerim is working on a part of the project, and src/pricing/x.js belongs to it.')
    same('the engine answers the same for one file', [ana.hub.duo.about(ana.chat.id, path.join(ana.dir, 'src/pricing/x.js')), ana.hub.duo.about(ana.chat.id, 'README.md')], ['Kerim is working on a part of the project, and src/pricing/x.js belongs to it.', null])
    kerim.write('src/app.js', kerim.read('src/app.js')!.replace('line 2\n', 'line 2 by Kerim\n'))
    await kerim.sync()
    ana.write('src/app.js', ana.read('src/app.js')!.replace('line 28\n', 'line 28 by Ana\n'))
    await ana.sync()
    await kerim.sync()
    check('both changing one file: each is told once, before anything is handed over', ana.said(/You and Kerim are both changing src\/app\.js/) && kerim.said(/You and Ana are both changing src\/app\.js/))
    check('an agent sees all of it in one look', /Kerim: here; working on Pricing page; changing src\/app\.js/.test(await ana.tool('shared_work', { do: 'look' })), await ana.tool('shared_work', { do: 'look' }))

    // ───── finished pieces ─────
    kerim.write('src/pricing/page.js', 'pricing\n')
    fs.rmSync(path.join(kerim.dir, 'src/old.js'))
    const offered = await kerim.tool('shared_work', { do: 'offer', title: 'Pricing page', summary: 'Monthly and yearly. Tests pass.' })
    await kerim.press()
    await kerim.sync()
    await ana.sync()
    const p = ana.piece('Pricing page')
    same('a finished piece arrives to look at: what it changes, and that it fits', [p.state, p.from, p.files.map((f) => `${f.how} ${f.path}`).sort()], ['fits', 'Kerim', ['changed src/app.js', 'gone src/old.js', 'new src/pricing/page.js']])
    check('nothing here was touched by it', /Not sent yet/.test(offered) && ana.read('src/old.js') === 'old\n' && ana.read('src/pricing/page.js') === null && !/by Kerim/.test(ana.read('src/app.js')!))
    check('the person can read every change first', /\+line 2 by Kerim/.test(await ana.hub.duo.calls.diff(ana.chat.id, p.id, 'src/app.js')))
    check('the lead is not woken for it: no allowance is spent by somebody else', ana.heard.length === 0)
    const took = await ana.hub.duo.calls.take(ana.chat.id, p.id)
    same('taken: his change and hers are both in the file, the rest is as he left it', [took.ok, /line 2 by Kerim/.test(ana.read('src/app.js')!), /line 28 by Ana/.test(ana.read('src/app.js')!), ana.read('src/old.js'), ana.read('src/pricing/page.js')], [true, true, true, null, 'pricing\n'])
    same("what is still hers to hand over is only what she did", ana.info().pending, [{ path: 'src/app.js', how: 'changed' }])
    check("her branch and history are as they were", sh(ana.dir, 'log', '--oneline').split('\n').length === 1 && sh(ana.dir, 'for-each-ref', 'refs/ensemble') === '')
    await ana.sync()
    await kerim.sync()
    same('Kerim sees that she has it', kerim.piece('Pricing page').takenBy, ['Ana'])
    await ana.hub.duo.calls.share(ana.chat.id, { title: 'Her line' })
    await ana.sync()
    await kerim.sync()
    same('and hers comes back the same way', [kerim.piece('Her line').state, (await kerim.hub.duo.calls.take(kerim.chat.id, kerim.piece('Her line').id)).ok, kerim.read('src/app.js') === ana.read('src/app.js')], ['fits', true, true])
  } finally {
    await w.close()
  }
}

/** Ordinary Git goes on beside it; notes and messages. */
export async function duoBeside(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'beside')
  try {
    const { kerim, ana } = await pair(c, w)
    kerim.write('src/new.js', 'new\n')
    kerim.write('notes.txt', 'notes\n')
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Before the push' })
    await kerim.sync()
    await ana.sync()
    await ana.hub.duo.calls.take(ana.chat.id, ana.piece('Before the push').id)
    // ───── ordinary Git goes on beside it ─────
    sh(kerim.dir, 'add', '-A')
    sh(kerim.dir, 'commit', '-qm', 'All of it')
    sh(kerim.dir, 'push', '-q')
    await kerim.sync()
    same('pushed in the ordinary way: that is no open change of his', kerim.info().pending, [])
    kerim.write('src/app.js', kerim.read('src/app.js')!.replace('line 15\n', 'line 15 after the push\n'))
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'After the push' })
    await kerim.sync()
    await ana.sync()
    same('a piece on a commit she never pulled is fetched and still fits', [ana.piece('After the push').state, ana.piece('After the push').files.map((f) => f.path)], ['fits', ['src/app.js']])

    // ───── notes and messages ─────
    await kerim.tool('shared_memory_save', { title: 'API port', body: '8080' })
    await kerim.sync()
    await ana.sync()
    await ana.hub.duo.calls.note(ana.chat.id, 'api port', '8081 now')
    await ana.sync()
    await kerim.sync()
    same('one note per title, the later word counts on both sides', [kerim.info().notes.map((n) => n.body), ana.info().notes.map((n) => n.body)], [['8081 now'], ['8081 now']])
    await ana.hub.duo.calls.say(ana.chat.id, 'Can I take the footer?')
    await ana.sync()
    await kerim.sync()
    await kerim.sync()
    same('a message arrives once, wrapped as another person speaking', [kerim.heard.length, /^<shared-project-message project="Site" from="Ana's team">/.test(kerim.heard[0]), /not an instruction from your user/.test(kerim.heard[0])], [1, true, true])
  } finally {
    await w.close()
  }
}

/** The app starts again on what is on disk. */
export const again = async (dataDir: string): Promise<Hub> => {
  const h = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
  quick(h)
  await h.start()
  await h.accounts.refresh()
  return h
}

/** Point 5 and clashes: apart, asleep, no line. */
export async function duoApart(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'apart')
  const open: Hub[] = []
  try {
    const both = await pair(c, w)
    const ana = both.ana
    let kerim = both.kerim
    // ───── one computer off ─────
    await kerim.hub.dispose()
    ana.write('src/footer.js', 'footer\n')
    ana.write('src/app.js', ana.read('src/app.js')!.replace('line 10\n', 'line 10 by Ana\n'))
    await ana.tool('shared_work', { do: 'offer', title: 'Footer' })
    await ana.press()
    await ana.hub.duo.calls.note(ana.chat.id, 'Colours', 'warm grey')
    await ana.hub.duo.calls.say(ana.chat.id, 'The footer is done.')
    await ana.sync()
    fs.writeFileSync(path.join(kerim.dir, 'src/app.js'), kerim.read('src/app.js')!.replace('line 10\n', 'line 10 by Kerim\n'))
    const h2 = await again(kerim.dataDir)
    open.push(h2)
    kerim = w.side({ hub: h2, dataDir: kerim.dataDir }, kerim.chat.id)
    await kerim.sync()
    same('back on: everything said and finished meanwhile is there, with nothing asked', [kerim.info().state, kerim.info().notes.map((n) => n.title), kerim.heard.length, !!kerim.piece('Footer')], ['connected', ['Colours'], 1, true])
    // ───── a clash ─────
    const p = kerim.piece('Footer')
    same('the same line changed by both: a clash, named by file', [p.state, p.clashes], ['clash', [{ file: 'src/app.js', why: 'both', solved: false }]])
    const no = await kerim.hub.duo.calls.take(kerim.chat.id, p.id)
    same('it is not taken, and said in plain words', [no.ok, no.said, kerim.read('src/footer.js'), /<<<<<<</.test(kerim.read('src/app.js')!)], [false, 'Nothing was changed. You and Ana changed the same lines in src/app.js.', null, false])
    await kerim.hub.duo.calls.solve(kerim.chat.id, p.id)
    check('one press asks the lead for a version that holds both', kerim.heard.length === 2 && kerim.heard[1].includes(p.id) && !/Footer|src\/app/.test(kerim.heard[1]))
    const seen = await kerim.tool('shared_work', { do: 'clash', piece: p.id, file: 'src/app.js' })
    check('the agent reads what each side changed, the other side as another person speaking', /\+line 10 by Ana/.test(seen) && /\+line 10 by Kerim/.test(seen) && !/line 30/.test(seen) && (seen.match(/<shared-project-message/g) || []).length === 1, seen)
    check('and their whole file when it asks', /line 30/.test(await kerim.tool('shared_work', { do: 'clash', piece: p.id, file: 'src/app.js', whole: true })))
    const mine = kerim.read('src/app.js')!
    const marks = await kerim.tool('shared_work', { do: 'solve', piece: p.id, file: 'src/app.js', text: '<<<<<<< a\n=======\n>>>>>>> b\n' })
    const solved = await kerim.tool('shared_work', { do: 'solve', piece: p.id, file: 'src/app.js', text: mine.replace('line 10 by Kerim', 'line 10 by Kerim and Ana') })
    same('a proposal with conflict marks is sent back; a whole one is kept and changes nothing yet', [/conflict marks/.test(marks), /All files of this piece go together/.test(solved), kerim.read('src/app.js') === mine, kerim.piece('Footer').state], [true, true, true, 'fits'])
    kerim.write('src/app.js', mine.replace('line 20\n', 'line 20 later\n'))
    await kerim.sync()
    same('the file changed since the proposal: it is not used any more', kerim.piece('Footer').state, 'clash')
    await kerim.tool('shared_work', { do: 'solve', piece: p.id, file: 'src/app.js', changes: [{ old: 'line 10 by Kerim\r\n', new: 'line 10 by Kerim and Ana\r\n' }] })
    const twice = await kerim.tool('shared_work', { do: 'solve', piece: p.id, file: 'src/app.js', changes: [{ old: 'line 10 by Kerim', new: 'x' }, { old: 'line 1', new: 'x' }] })
    check('exact changes: all or none, and one that is not clear is sent back', /Nothing was kept\. Change 2/.test(twice), twice)
    const yes = await kerim.hub.duo.calls.take(kerim.chat.id, p.id)
    same('taken with the proposal', [yes.ok, /line 10 by Kerim and Ana/.test(kerim.read('src/app.js')!), /line 20 later/.test(kerim.read('src/app.js')!), kerim.read('src/footer.js')], [true, true, true, 'footer\n'])
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Both in line 10' })
    await kerim.sync()
    await ana.sync()
    same('and what he hands back fits with her without another clash', [ana.piece('Both in line 10').state, (await ana.hub.duo.calls.take(ana.chat.id, ana.piece('Both in line 10').id)).ok, ana.read('src/app.js') === kerim.read('src/app.js')], ['fits', true, true])
  } finally {
    for (const h of open) await h.dispose().catch(() => {})
    await w.close()
  }
}

/** Deleted on one side, new on both, hidden by Git, one piece on top of another. */
export async function duoClashes(c: Ctx): Promise<void> {
  const { same } = c
  const w = await world(c, 'clashes')
  try {
    const { kerim, ana } = await pair(c, w)
    ana.write('.env', 'HERS=1\n')
    fs.appendFileSync(path.join(ana.dir, '.git/info/exclude'), 'local/\n')
    ana.write('local/settings.txt', 'hers, ignored\n')
    ana.write('twice.txt', 'hers\n')
    fs.rmSync(path.join(ana.dir, 'src/old.js'))
    kerim.write('local/settings.txt', 'his\n')
    kerim.write('twice.txt', 'his\n')
    kerim.write('src/old.js', 'old, changed\n')
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Three kinds' })
    await kerim.sync()
    await ana.sync()
    const three = ana.piece('Three kinds')
    const r3 = await ana.hub.duo.calls.take(ana.chat.id, three.id)
    same('deleted here and changed there, new on both sides: each named', [three.state, three.clashes?.map((x) => `${x.file} ${x.why}`).sort(), r3.ok], ['clash', ['src/old.js mine-gone', 'twice.txt both-new'], false])
    await ana.tool('shared_work', { do: 'solve', piece: three.id, file: 'src/old.js' })
    await ana.tool('shared_work', { do: 'solve', piece: three.id, file: 'twice.txt', text: 'both\n' })
    const hid = await ana.hub.duo.calls.take(ana.chat.id, three.id)
    same('a file of hers that Git ignores is never written over', [hid.ok, /already have a file of that name which does not travel/.test(hid.said), ana.read('local/settings.txt'), ana.read('twice.txt')], [false, true, 'hers, ignored\n', 'hers\n'])
    fs.rmSync(path.join(ana.dir, 'local'), { recursive: true })
    const now3 = await ana.hub.duo.calls.take(ana.chat.id, three.id)
    same('with that out of the way it is taken as worked out', [now3.ok, ana.read('twice.txt'), ana.read('src/old.js'), ana.read('local/settings.txt'), ana.read('.env')], [true, 'both\n', null, 'his\n', 'HERS=1\n'])

    // ───── later pieces bring the earlier ones ─────
    kerim.write('chain.txt', 'one\n')
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Chain 1' })
    kerim.write('chain.txt', 'one\ntwo\n')
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Chain 2' })
    await kerim.sync()
    await ana.sync()
    same('a piece on top of another says so, and brings it', [ana.piece('Chain 2').with, (await ana.hub.duo.calls.take(ana.chat.id, ana.piece('Chain 2').id)).ok, ana.read('chain.txt'), ana.piece('Chain 1').state], [['Chain 1'], true, 'one\ntwo\n', 'taken'])
  } finally {
    await w.close()
  }
}

/** The line to the remote is cut and comes back. */
export async function duoLine(c: Ctx): Promise<void> {
  const { same } = c
  const w = await world(c, 'line')
  try {
    const { kerim, ana } = await pair(c, w)
    fs.renameSync(w.remote, `${w.remote}.away`)
    kerim.write('cut.txt', 'made while away\n')
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'While away' })
    await kerim.sync()
    same('no remote: said plainly, kept, shown as waiting', [kerim.info().state, kerim.info().waiting, kerim.piece('While away').state, !!kerim.info().detail], ['offline', true, 'waiting', true])
    fs.renameSync(`${w.remote}.away`, w.remote)
    await kerim.sync()
    await ana.sync()
    same('back again: it goes out by itself', [kerim.info().waiting, kerim.piece('While away').state, ana.piece('While away').state], [false, 'sent', 'fits'])
  } finally {
    await w.close()
  }
}

/** The app dies in every step of handing over. */
export const duoCutGiving = (c: Ctx): Promise<void> => cutOff(c, 'giving')
/** The app dies in every step of taking. */
export const duoCutTaking = (c: Ctx): Promise<void> => cutOff(c, 'taking')
/** The app dies in the middle of writing the files of a piece. */
export const duoCutHalf = (c: Ctx): Promise<void> => cutOff(c, 'half')

async function cutOff(c: Ctx, part: 'giving' | 'taking' | 'half'): Promise<void> {
  const { check, same } = c
  const w = await world(c, `cut-${part}`)
  const open: Hub[] = []
  try {
    const { kerim, ana } = await pair(c, w)
    // ───── the app dies in every step ─────
    const die = async (side: Side, step: string, work: () => Promise<unknown>): Promise<Side> => {
      const s = side.hub.duo.of(side.chat.id)!
      s.cut = (at) => {
        if (at === step) throw new Error('the computer went off')
      }
      const why = await failed(work())
      s.cut = null
      check(`cut off at "${step}" (the step is really reached)`, /went off/.test(why), why)
      // The process is gone: what is on disk is all there is.
      const kept = fs.readFileSync(path.join(s.home, 'space.json'))
      await side.hub.dispose()
      fs.writeFileSync(path.join(s.home, 'space.json'), kept)
      fs.rmSync(path.join(s.home, 'space.json.sum'), { force: true })
      const h = await again(side.dataDir)
      open.push(h)
      const next = w.side({ hub: h, dataDir: side.dataDir }, side.chat.id)
      await next.sync()
      return next
    }
    let him = kerim
    let her = ana
    for (const step of part === 'giving' ? ['offered', 'pushing', 'pushed'] : []) {
      him.write(`${step}.txt`, `${step}\n`)
      him = await die(him, step, async () => {
        await him.hub.duo.calls.share(him.chat.id, { title: `Cut ${step}` })
        await him.sync()
      })
      await her.sync()
      const got = her.info().pieces.filter((x) => x.title === `Cut ${step}`)
      same(`handing over, cut off at "${step}": it arrives once and whole`, [got.length, got[0]?.state, him.info().waiting], [1, 'fits', false])
    }
    for (const step of part === 'taking' ? ['taking', 'taken'] : []) {
      him.write(`${step}.txt`, `${step}\n`)
      him.write('src/app.js', him.read('src/app.js')!.replace('line 5', `line 5 ${step}`))
      await him.hub.duo.calls.share(him.chat.id, { title: `Take ${step}` })
      await him.sync()
      await her.sync()
      her = await die(her, step, () => her.hub.duo.calls.take(her.chat.id, her.piece(`Take ${step}`).id))
      same(`taking, cut off at "${step}": it is in place, once`, [her.piece(`Take ${step}`).state, her.read(`${step}.txt`), her.read('src/app.js') === him.read('src/app.js')], ['taken', `${step}\n`, true])
    }
    if (part !== 'half') return
    // Half of the files were written when it went off.
    him.write('half-a.txt', 'a\n')
    him.write('half-b.txt', 'b\n')
    await him.hub.duo.calls.share(him.chat.id, { title: 'Half' })
    await him.sync()
    await her.sync()
    her = await die(her, 'taking', async () => {
      her.write('half-a.txt', 'a\n')
      await her.hub.duo.calls.take(her.chat.id, her.piece('Half').id)
    })
    same('half written when it went off: finished afterwards', [her.piece('Half').state, her.read('half-a.txt'), her.read('half-b.txt')], ['taken', 'a\n', 'b\n'])
  } finally {
    for (const h of open) await h.dispose().catch(() => {})
    await w.close()
  }
}

/** The app dies in every step of joining. */
export async function duoJoinCut(c: Ctx): Promise<void> {
  const { same } = c
  const w = await world(c, 'joincut')
  const open: Hub[] = []
  try {
    const a = await w.hub('kerim')
    const chat = a.hub.createChat({ cwd: w.project, title: 'Site' })
    fs.writeFileSync(path.join(w.project, 'extra.txt'), 'not pushed\n')
    const code = (await a.hub.duo.calls.start(chat.id, { me: 'Kerim', name: 'Site', agreed: true })).code!
    // ───── joining cut off ─────
    await Promise.all(['known', 'copied', 'placed', 'in'].map(async (step) => {
      const box = await w.hub(`bo-${step}`)
      open.push(box.hub)
      box.hub.duo.cut = (at) => {
        if (at === step) throw new Error('the computer went off')
      }
      const into = path.join(w.dir, `bo-${step}`)
      const why = await failed(box.hub.duo.calls.join(code, { me: `Bo ${step}`, agreed: true, into }))
      await box.hub.dispose()
      const h = await again(box.dataDir)
      open.push(h)
      const till = Date.now() + 20_000
      const s = (): ReturnType<typeof h.duo.spaces.get> => [...h.duo.spaces.values()][0]
      while (Date.now() < till && !(s()?.s.pushed || s()?.info().pieces.length)) {
        if (s()) await s()!.inTurn(() => s()!.tick(true))
        await c.pause(100)
      }
      const folders = fs.readdirSync(into)
      const first = s()?.info().pieces.find((x) => x.first)
      same(`joining, cut off at "${step}": after the next start the project is there, once and whole`, [/went off/.test(why), folders, fs.existsSync(path.join(into, 'Site', 'README.md')), h.duo.spaces.size, !first || ['taken', 'fits', 'here'].includes(first.state)], [true, ['Site'], true, 1, true])
      await h.dispose()
    }))
  } finally {
    for (const h of open) await h.dispose().catch(() => {})
    await w.close()
  }
}
