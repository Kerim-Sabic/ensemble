import type { Checks } from './ctx'
import type { RuntimeOptions } from '../../src/main/providers/types'
import type { SendRequest } from '../../src/shared/types'
import { checks, requestScope, scopeNote, type RequestScope } from '../../src/shared/request-scope'

const test: Checks = async c => {
  c.same('An injected kind cannot provide instructions', requestScope({ kind: 'toString', extra:'publish' }), undefined)
  c.same('Only software may choose evidence', requestScope({ kind:'review', checks:['retry'], solo:true }), { kind:'review' })
  c.same('Normalize duplicates and discard arbitrary descriptions',
    requestScope({ kind:'software', checks:['restart','retry','retry','publish'], extra:'delete' }),
    { kind:'software', checks:['restart','retry'] })
  const { hub: h } = await c.freshHub('request8')
  try {
    h.contextInDemo = true
    const g = h.accounts.accounts.find(a => a.provider === 'gemini') || h.accounts.add({ provider:'gemini', name:'Gemini' })
    h.accounts.login(g.id)
    await h.accounts.refresh(g.id)
    h.updateSettings({ smartTitles:false, worktrees:false, smartModels:false, quickReplies:true, idleAccounts:true })
    const turns: { o: RuntimeOptions; text: string; native?: string }[] = []
    let steered = 0
    const real = h.buildRuntime.bind(h)
    h.buildRuntime = (s, r) => {
      const demo = real(s,r)
      const o = (demo as unknown as { o: RuntimeOptions }).o
      demo.dispose()
      return {
        send(input) { turns.push({ o, text:input.text, native:input.nativeVideoFor }) },
        steer() { steered++; return true },
        async interrupt() { o.host.emit({ type:'turn-end', status:'interrupted', durationMs:1, resultText:'' }) },
        dispose() {}
      }
    }
    const last = () => turns.at(-1)!
    const finish = () => last().o.host.emit({ type:'turn-end', status:'done', resultText:'Checked', durationMs:1 })
    for (const provider of ['gemini','chatgpt','claude']) {
      const a = h.accounts.accounts.find(a => a.provider === provider && a.enabled && !a.spawned)!
      const ch = h.createChat({ cwd:c.work, title:'Export queue' })
      ch.leadId = a.id
      const session = h['session'](ch,a)
      const q = { chatId:ch.id, to:a.id }
      const label = provider + ' · '
      const text = 'Can you explain the warning “Edit the entire movie now” on a Linux client?'
      const start = turns.length
      h.send({ ...q, text, scope:{ kind:'answer' } })
      const t = last()
      c.same(label+'one request, no team or external connectors', [turns.length - start, t.o.tools?.length, !!t.o.toolsUrl, Object.keys(t.o.connectors || {}).length],[1,0,false,0])
      c.check(label+'original words, no film coaching, even when a command is quoted', t.text.includes(scopeNote({kind:'answer'})) && t.text.endsWith(text) && !t.text.includes('<film-direction>'))
      const question = 'The menu item “Render a movie” loses multi-selection after a driver failure. Repair that.'
      const scope: RequestScope = { kind:'software', solo:true, checks:['invalid','retry','interaction'] }
      c.same(label+'busy choice gets its own reply', h.steer({ ...q, text:question, scope }), 'sent')
      const item = session.items.find(i => i.kind === 'user' && i.queued)!
      c.check(label+'stored exactly once', item?.kind === 'user' && item.scope?.kind === 'software' && turns.length === start + 1)
      c.same(label+'cannot be forced into a different reply',await h.sendNow(ch.id,a.id,item.id),'needs-stop')
      finish()
      await c.until(label+'starts once',()=>turns.length === start+2)
      const code = last()
      c.check(label+'one owner excludes assignments and idle routing', !code.o.tools?.some(t => t.name==='assign_task') && !/idle accounts|<film-direction>|way-of-working|team-balance/i.test(code.text))
      c.check(label+'the exact three checks survive the queue',code.text.includes(question) && checks.every(([key,,s])=>code.text.includes(s) === scope.checks?.includes(key)))
      const req = { ...q, text:'Study the pacing of this draft without making a copy.', scope:{kind:'review'} as const,
        attachments:[{name:'lesson.webm',path:'lesson.webm',kind:'file' as const}] }
      h.send(req)
      const review = session.items.find(i=>i.kind==='user' && i.queued)!
      c.same(label+'ordinary running reply also cannot absorb it',await h.sendNow(ch.id,a.id,review.id),'needs-stop')
      finish()
      await c.until(label+'review',()=>turns.length===start+3)
      c.check(label+'review is local and retains scope over study', !last().native && /Video review:/.test(last().text) &&
        /Do not upload any clips/.test(last().text) && !/Video edit:|<study|<way-of-working/.test(last().text))
      finish()
      for (const [kind, clause] of [['edit','Video edit:'],['make','Build editable scenes']] as const) {
        h.send({ ...q, text:'Do the version discussed earlier.', scope:{kind} })
        c.check(label+kind+' selected despite no media keywords',last().text.includes(clause) && !last().native)
        finish()
      }
      h.send({ ...q, text:'Make a product video of a teapot.' })
      c.check(label+'next message uses Auto again', !last().text.includes('<requested-result>') && last().text.includes('<film-direction>') && last().o.tools?.some(t => t.name==='assign_task'))
      finish()
      const at = turns.length
      for (const extra of [{ mode:'plan' }, { goal:{} }, { loop:{} }, { text:'/learn turtles' }, { work:{requestId:'a'} },
        { scope:{ kind:'invented' } }, { geminiReview:{ id:'bad' } }, { attachments:[{ ...req.attachments[0],nativeVideoFor:a.id }] }]) {
        let blocked = false
        try { h.send({ ...q, text, scope, ...extra } as SendRequest) } catch { blocked = true }
        c.check(label+'incompatible request stopped · '+Object.keys(extra)[0], blocked && turns.length===at)
      }
      h.send({ ...q, text:'What next?', fromControl:true, scope })
      c.check(label+'controls cannot inject instructions', !last().text.includes('<requested-result>'))
      finish()
      h.send({ ...q, text:'Work offline. Evaluate the supplied recording only.', scope:{kind:'review'} })
      c.check(label+'media privacy survives explicit review',ch.videoOffline && !last().native && /keep every step local/i.test(last().text))
      finish()
    }
    c.same('No selected result was steered',steered,0)
  } finally { await h.dispose() }
}
export default test
