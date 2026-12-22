import type { Checks } from './ctx'
import { conversational, localStatusQuestion, replyEffort, showLocalStatus, statusSnapshot } from '../../src/shared/conversation'
import type { RuntimeOptions } from '../../src/main/providers/types'
import type { SendRequest } from '../../src/shared/types'

const checkConversation: Checks = async c => {
  const req = { chatId: 'chat', to: 'me', text: 'How far along?' }
  c.check('Quick replies require opt in', !showLocalStatus(req, false))
  c.check('Explicit progress works without opt in', showLocalStatus({ ...req, text: '/PROGRESS' }, false))
  for (const keep of [
    { fromControl: true }, { mode: 'direct' }, { mode: 'ultra' }, { mode: 'plan' }, { goal: {} }, { loop: {} },
    { geminiReview: {} }, { work: {} }, { attachments: [{}] },
  ]) c.check('Do not redirect ' + JSON.stringify(keep), !showLocalStatus({ ...req, ...keep } as SendRequest, true))
  const serious = ['update', 'done', 'finished', 'hi, also ship it', 'thanks\napprove', 'status of my refund', 'check the invoice', 'yes', 'do it', 'OK', 'what do you mean by that error?', 'please stop', 'what is 50 divided by the local tax rate?', 'where are we on the plan?', 'are you done with the edits?']
  c.same('Actions and specific questions still reach the model', serious.filter(s => conversational(s) || localStatusQuestion(s)), [])
  c.same('Number pairs are ambiguous', ['10-4', '12/20', '9-11', '5+4', '120/80?'].filter(conversational), [])
  c.check('An idle local status never promises success', statusSnapshot([], 0, 0).includes('cannot confirm'))
  c.same('Keep an existing lighter effort', replyEffort({ value:'demo', label:'demo', efforts:['minimal', 'low'] }, 'minimal'), 'minimal')
  c.same('Only use advertised effort', replyEffort({ value:'demo', label:'demo', efforts:['max', 'high'] }), undefined)
  const { hub: h } = await c.freshHub('conversation8')
  try {
    h.contextInDemo = true
    const g = h.accounts.accounts.find(a => a.provider === 'gemini') || h.accounts.add({ provider:'gemini', name:'Gemini' })
    h.accounts.login(g.id)
    await h.accounts.refresh(g.id)
    h.updateSettings({ smartTitles:false, worktrees:false, smartModels:false })
    c.check('Quick replies is left unset by default', h.settings.quickReplies === undefined)
    const turns: { o: RuntimeOptions; text: string }[] = []
    const real = h.buildRuntime.bind(h)
    let steers = 0
    h.buildRuntime = (s, r) => {
      const demo = real(s,r)
      const o = (demo as unknown as { o: RuntimeOptions }).o
      demo.dispose()
      return {
        send(input) { turns.push({ o, text:input.text }) },
        steer() { steers++; return true },
        async interrupt() { o.host.emit({ type:'turn-end', status:'interrupted', durationMs:1, resultText:'' }) },
        dispose() {}
      }
    }
    const last = () => turns.at(-1)!.o
    function finish() {
      last().host.emit({ type:'turn-end', status:'done', resultText:'Checked', durationMs:1 })
    }
    for (const provider of ['chatgpt','gemini','claude']) {
      const a = h.accounts.accounts.find(a => a.provider === provider && a.enabled && !a.spawned)!
      const m = h.accounts.statuses.get(a.id)?.models?.find(m => m.value && m.efforts?.includes('low') && m.efforts.includes('high'))!
      h.updateAccount(a.id, { model:m.value, effort:'high' })
      const ch = h.createChat({ cwd:c.work, title:'Small talk' })
      ch.leadId = a.id
      const s = h['session'](ch, a)
      const q = { chatId:ch.id, to:a.id }
      const prefix = provider + ' '
      h.updateSettings({ quickReplies:false })
      h.send({ ...q, text:'hello' })
      const normal = last()
      c.check(prefix + 'regular hello on the original route', normal.effort === 'high' && normal.tools?.some(t => t.name === 'assign_task'))
      const sid = 'demo-' + provider
      normal.host.emit({ type:'session', sessionId:sid, model:m.value })
      finish()
      h.updateSettings({ quickReplies:true })
      // With no program running, a short conversation takes the short briefing (a running one is kept: fast83).
      s.recycle()
      h.send({ ...q, text:'hello' })
      const light = last()
      c.same(prefix + 'conversation id, chosen model and chosen effort stay the same', [light.resumeId, light.model, light.effort], [sid, m.value, 'high'])
      c.same(prefix + 'no handoffs, connectors or extra suggestions', [light.tools?.length, !!light.toolsUrl, Object.keys(light.connectors || {}).length, light.suggestions], [0,false,0,false])
      c.check(prefix + 'brief message cannot swallow a steer', !s.canSteer)
      const n = turns.length
      h.steer({ ...q, text:'Please fix the startup crash and run the checks.' })
      c.same(prefix + 'substantive follow-up waits its turn', [s.state.queued, steers], [1,0])
      finish()
      await c.until(prefix + 'work is sent', () => turns.length === n + 1)
      const full = last()
      c.same(prefix + 'full work gets original settings back', [full.resumeId, full.model, full.effort, full.direct, full.tools?.some(t => t.name === 'assign_task')], [sid,m.value,'high',false,true])
      const count = turns.length
      const snap = () => s.items.filter(i => i.kind === 'notice' && i.text.startsWith('Run status')).length
      h.steer({ ...q, text:'Any progress?' })
      h.send({ ...q, text:'/progress' })
      c.same(prefix + 'local status leaves the run untouched', [snap(),turns.length,steers,s.state.queued,s.busy], [2,count,0,0,true])
      h.send({ ...q, text:'/quick What is an API?' })
      const item = s.items.find(i => i.kind === 'user' && i.queued)!
      c.same(prefix + 'queued Quick cannot be steered onto a heavier run', await h.sendNow(ch.id,a.id,item.id),'needs-stop')
      finish()
      await c.until(prefix + 'Quick begins', () => turns.length === count + 1)
      c.same(prefix + 'explicit Quick uses low and the original model', [last().model,last().effort], [m.value,'low'])
      finish()
      h.updateSettings({ quickReplies:false })
      h.send({ ...q, text:'/progress' })
      c.same(prefix + 'idle progress is local too', [snap(),turns.length,s.busy], [3,count + 1,false])
      h.send({ ...q, text:'thanks', fromControl:true })
      c.same(prefix + 'ordinary message after Quick restores original effort', last().effort, 'high')
      finish()
      h.send({ ...q, text:'What else might break?', mode:'quick' })
      c.check(prefix + 'explicit quick answer may still verify facts but cannot delegate', last().tools?.length && !last().tools?.some(t => t.name === 'assign_task'))
      finish()
      c.same(prefix + 'account is unmodified', [a.model,a.effort], [m.value,'high'])
    }
  } finally { await h.dispose() }
}
export default checkConversation
