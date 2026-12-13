import { channelIntent, channelNote } from '../../src/shared/channel-study'
import { channelReport, channelTool } from '../../src/main/channel-study'
import type { Pending } from '../../src/main/session'
import type { Ctx } from './ctx'

export default async function channel63(c: Ctx) {
  const { check, same } = c
  for (const t of ['Learn everything from this YT chanel', 'Learn from this yt chanell', 'Study this YT channell', 'Study this chanell on YouTube', 'Learn about https://www.youtube.com/@sample', 'Study @sample on YouTube', 'please learn this YouTube channel', 'Nauči ovaj YouTube kanal', 'learn from this channel on YouTube'])
    same('study intent ' + t, channelIntent(t), 'learn')
  for (const t of ['Analyze this YT channel', 'Study the YouTube channel but do not save it', 'Review the YouTube channel, report only'])
    same('report only ' + t, channelIntent(t), 'analyze')
  for (const t of ['How do I study this YouTube channel?', 'Review this YouTube video', 'Fix my YouTube channel link', 'Learn photography', 'Learn how to build a YouTube channel', 'Do not analyze this YT channel', 'learn the Slack channel rules'])
    same('no channel study ' + t, channelIntent(t), undefined)
  check('offline study restricts sources', channelNote('learn','offline').includes('No online service'))
  for (const rule of ['Don’t go online', 'use only local exports', 'local-only', 'without the internet', 'do not browse']) {
    check('channel respects ' + rule, channelNote('learn',rule).includes('No online service'))
  }
  check('series comparisons preserve typical uploads', channelNote('learn','').includes('series and periods separately'))
  const observed = '2025-06-01'
  const uploads = [100,80,500,90,110,30000,6000,8500].map((views,i) => ({
    id:'video00000'+i, format:i===6?'short':'video', views, seconds:60,
    published:i===5?'2023-01-01':i===7?'2025-05-31':'2025-05-01',
  }))
  const first = channelReport({observed,uploads})
  const group = first.groups.find(g=>g.format==='video')!
  same('reach differs from a breakout',group.mostViewed[0].id,uploads[5].id)
  same('same age and format, excluding self and averaging the middle peers',group.breakouts,
    [{id:uploads[2].id, views:500, days:31, peers:4, median:95, multiple:5.26, compare:uploads[3].id}])
  same('short with no peers has no score', first.groups.find(g=>g.format==='short')?.unscored,1)
  same('young and very old excluded', group.unscored,2)
  same('order independent',channelReport({observed,uploads:[...uploads].reverse()}),first)
  same('a zero baseline is unknown',channelReport({observed,uploads:uploads.slice(0,5).map((u,i)=>({...u,views:i?0:40}))}).groups[0].unscored,5)
  const cue = {id:uploads[0].id,at:8.2,evidence:'audio',aspect:'sound',pattern:'cut-to-silence'}
  const second = channelReport({observed,uploads,cues:[cue,{...cue,at:2.7},{...cue,id:uploads[1].id},{...cue,id:uploads[6].id}]})
  same('different formats and repeated cues cannot inflate recurrence',second.recurring.map(r=>r.distinctVideos),[2])
  same('earliest cue gives a timed link',second.recurring[0].sources[0],{url:'https://youtu.be/video000000?t=2',at:2.7,evidence:'audio'})
  same('no claim about typical uploads when they lack annotations', second.comparisons, [])
  const hit = { ...cue, id: uploads[2].id }, peer = { ...cue, id: uploads[3].id }
  const paired = channelReport({observed, uploads, cues: [hit, peer,
    { ...hit, evidence:'playback', aspect:'animation', pattern:'spring' },
    { ...peer, evidence:'frame', aspect:'palette', pattern:'warm' }] })
  same('paired observations distinguish shared techniques and tags seen on one side', paired.comparisons, [{
    id: hit.id, compare: peer.id, shared:['video/sound/cut-to-silence'],
    taggedOnlyOnHit:['video/animation/spring'], taggedOnlyOnPeer:['video/palette/warm'], truncated:false,
  }])
  for (const [name,patch] of Object.entries({
    invalidDate:{observed:'2025-02-30'}, future:{observed:'2022-08-01'}, duplicate:{uploads:[uploads[0],uploads[0]]},
    badId:{uploads:[{...uploads[0],id:'private/path'}]}, fakeSound:{cues:[{...cue,evidence:'transcript'}]},
    fakeMotion:{cues:[{...cue,aspect:'animation',evidence:'frame'}]}, pastEnd:{cues:[{...cue,at:60}]},
    absent:{cues:[{...cue,id:'video999999'}]}, badCount:{uploads:[{...uploads[1],views:-1}]},
  })) {
    const result = await channelTool.run({observed,uploads,...patch})
    check('rejects '+name,typeof result!=='string' && result.isError)
  }
  const {hub}=await c.freshHub('channel63')
  try {
    const a=hub.accounts.accounts.find(a=>a.provider==='chatgpt')!
    const chat=hub.createChat({cwd:c.work})
    await hub.setChatLead(chat.id,a.id)
    const session=hub['session'](chat,a)
    const inputs: Pending[]=[]
    session.enqueue=p=>{inputs.push(p)}
    const send=(text:string,extra={})=>hub.send({chatId:chat.id,to:a.id,text,...extra})
    send('/learn https://www.youtube.com/@sample')
    send('Learn everything from this YT chanel',{mode:'direct'})
    send('Analyze this YouTube channel')
    send('Learn this YT channel',{fromControl:true})
    send('Learn about typography')
    send('Learn from this YouTube channel. Do not save anything.')
    send('Study this YouTube channel',{mode:'plan'})
    send('Learn everything from this YT chanel. No online services.',{ attachments:[{ name:'cut.mp4', path:'cut.mp4', kind:'file', nativeVideoFor:a.id, nativeVideoModel:'gpt-6.3-astra' }] })
    check('planning does not start a study', !inputs[6].text.includes('<channel-study>') && !inputs[6].text.includes('skill_propose'))
    check('local channel study keeps clips local', !inputs[7].nativeVideoFor && inputs[7].text.includes('No online service') && !inputs[7].text.includes('get_metadata'))
    check('slash and Direct get targeted, source-based study',inputs.slice(0,2).every(p=>p.text.includes('<channel-study>') && p.text.includes('skill_propose') && p.text.includes('channel_study') && !p.text.includes('mode="learn"')))
    check('reports do not request storage', [2,5].every(i=>inputs[i].text.includes('Analysis only')&&!inputs[i].text.includes('skill_propose')))
    check('generated controls cannot start channel study', !inputs[3].text.includes('<channel-study>'))
    check('generic learning preserved',inputs[4].text.includes('mode="learn"')&&!inputs[4].text.includes('<channel-study>'))
    let received = ''
    const original = session.steer
    try {
      Object.defineProperty(session, 'busy', { configurable: true, value: true })
      session.steer = text => { received = text; return true }
      const action = hub.steer({ chatId:chat.id, to:a.id, text:'And please learn from this YT channel' })
      check('a direct follow-up during work carries the channel workflow', action === 'steered' && received.includes('<channel-study>'))
    } finally {
      Reflect.deleteProperty(session, 'busy')
      session.steer = original
    }
    const tool = hub['toolsFor'](session).find(t=>t.name==='channel_study')
    const output=await tool?.run({observed,uploads})
    same('actual hub tool returns computed results',typeof output==='string'?JSON.parse(output):null,first)
  } finally {await hub.dispose()}
}
