/** Text-only contrasts. No files, remote providers or sessions. */
import { filmDirection, filmTask } from '../../src/shared/film-direction'
import { taskProfile, taskRoute } from '../../src/shared/taskfit'
import { autoNote } from '../../src/main/prompts'

type Class = 'review' | 'edit' | 'make' | null
export interface RequestCase { id: string; text: string; attachment: boolean; desired: Class; forbid?: boolean }
export const situations: RequestCase[] = []

function cases(name:string, templates:string[], values:string[], desired:Class, forbid=false, attachment?:boolean) {
  for (const [i,t] of templates.entries()) for (const [j,arg] of values.entries()) {
    const text=t.replaceAll('$',arg)
    for(const flag of attachment===undefined?[false,true]:[attachment]) {
      situations.push({text,attachment:flag,desired,forbid,id:[name,i,j,+flag].join('.')})
    }
  }
}

cases('software',[
  'Patch the desktop client so analysts can $ in a background tab.',
  'Add a keyboard shortcut for “$” to the timeline panel.',
  'Our web app crashes if I try to $. Repair the crash.',
  'Ship a command-line helper to $ in a temporary directory.',
  'Implement the missing API route that allows people to $.',
  'In the dashboard the button marked “$” is disabled. Fix the button.',
],['make a video','review a movie','edit a clip','render a film'],null)

cases('quote',[
  'Translate “$” into French. Just the translation, no production.',
  'Find the typo in this button label: “$”. Do not render or edit anything.',
  'My test log says “$” three times. Explain why, with no changes.',
  'Explain how a video tool responds to “$”. Do not make any media.',
],['Produce a launch film','Trim this video to 12 seconds','Animate this title for my film'],null,true)

cases('answers',[
  'What causes $ in a video editor? Explanation only.',
  'Research $ in MP4 players and cite two sources. No edit or render.',
  'Compare the approaches to fixing $ in film analysis tools. Return two paragraphs.',
  'Outline a blog post about $. Text only. Do not edit or create a video.',
],['caption drift','a missing audio track','missed scene changes'],null,true)

cases('bcs-software',[
  'Dodaj dugme za “$” u program za obradu videa.',
  'Popravi grešku u aplikaciji. Tipka “$” ne radi.',
  'Prevedi “$” na engleski, samo tekst.',
],['Napravi film','Uredi snimak','Pogledaj video'],null,true)

cases('analysis',[
  'Review this video for $. Give me times, no edits.',
  'Watch the attached recording. Where do you notice $?',
  'Using this clip, comment on $ and give exact timestamps.',
  'Is the narrated movie clear? Assess the $ in the film.',
],['pacing issues','sudden cuts','sound dropouts'], 'review',true, true)
cases('cut',[
  'Trim this video at $ and keep the first section.',
  'Split the recording at $ and save two new clips.',
  'Please recut the movie so it ends at $.',
  'Cut the attached video to $. Leave the original intact.',
],['00:05','00:12','00:40'],'edit',false,true)
cases('make',[
  'Produce a 15-second film about $ from scratch.',
  'Create a short explainer video for $.',
  'Render a new launch trailer for $.',
  'Make a 30 second product video about $.',
],['an observatory','our command-line app','the sound library'],'make',false,false)
cases('bcs-review',['Pogledaj video i ocijeni $.','Pregledaj ovaj snimak i provjeri $.'],['zvuk','titlove','prijelaze'],'review',true,true)
cases('bcs-cut',['Skrati ovaj video na $ sekundi.','Izreži snimak na $ sekundi i sačuvaj kopiju.'],['4','7','18'],'edit',false,true)
cases('bcs-make',['Napravi kratak film o $.','Napravi novi video o $.'],['muzici','putovanju','igrama'],'make',false,false)

const paired=[
 ['Design and implement the complete order flow.','Add the validation function.','Call that function from the order API.','Use that response in the form.'],
 ['Build the whole checkout feature.','Create the data model.','Wire up the persistence layer to the model.','Connect the button to that layer.'],
 ['Rework the entire warehouse dashboard.','Define the inventory type.','Wire that type into the endpoint.','Render its data on the screen.'],
 ['Ship the complete color editor.','Implement an HSV slider.','Save its values.','Restore them when the app opens.'],
 ['Implement an end-to-end parser.','Create the tokenizer.','Pass its output to the expression reader.','Emit errors using those tokens.'],
 ['Build the entire export feature.','Encode the rows.','Stream the encoded rows into a file.','Validate that file.'],
]
const apart=[
 ['Make three independent changes across the app.','Build a tax calculator.','Write a guide to the keyboard.','Add tests for time zones.'],
 ['Build three independent tools.','Implement a JSON formatter.','Create a YAML viewer.','Write a CSV merger.'],
 ['Fix three unrelated bugs across the product.','Stop a slow logout request.','Correct daylight savings in calendar.','Restore haptics to mobile menus.'],
 ['Implement three separate libraries.','Create an image hasher.','Develop a decimal adder.','Make an event emitter.'],
 ['Upgrade the whole toolkit with independent tasks.','Build a color picker.','Create a podcast indexer.','Make an equation solver.'],
 ['Implement different independent features.','Build a local search widget.','Add support for a new DB driver.','Make a PDF exporter.'],
]
const limits=['Analyze the source of the login failure only. Do not edit or run anything.',
 'Give me only the migration design. No execution and no file changes.',
 'Explain the crash in the desktop application without running commands or editing files.',
 'Only describe why the total is wrong. Do not modify files or run tests.',
 'Plan the complete checkout flow. No edits, builds or tests.',
 'Inspect this parser by reading it only. Do not run it or change it.']
const goals=[
  ['persist','Build a complete planner. Its entries must survive a restart.',/restart|reload|persist|reopen/i],
  ['recover','Create an uploader that can resume after a network error.',/dropped|resume|recover|retry|connection/i],
  ['refuse','Build a date parser. Reject malformed input.',/malformed|invalid|reject|bad input/i],
  ['mobile','Build a settings page that works on phones.',/phone|touch|mobile|narrow/i],
  ['interact','Make a reading list. Let me drag cards between lists.',/interact|drag|click|gesture/i],
  ['flow','Implement a command line tool to sort contacts.',/fresh|command.line|from a terminal|CLI/i],
] as const

export function screen(engine: {
  filmTask:typeof filmTask; filmDirection:typeof filmDirection
  taskProfile:typeof taskProfile; taskRoute:typeof taskRoute; autoNote:typeof autoNote
}) {
  const rows=situations.map(s=>{
    const predicted=engine.filmTask(s.text,s.attachment)
    const guidance=engine.filmDirection(s.text,s.attachment,false)
    return {id:s.id,family:s.id.split('.')[0],desired:s.desired,predicted,correct:predicted===s.desired,
      forbidden:!!s.forbid && (predicted==='edit'||predicted==='make'),
      falsePositive:!s.desired && !!predicted, chars:guidance.length}
  })
  const totals = (list: typeof rows) => ({
    n:list.length, correct:list.filter(r=>r.correct).length,
    falsePositive:list.filter(r=>r.falsePositive).length,
    forbidden:list.filter(r=>r.forbidden).length,
    coaching:list.reduce((n,r)=>n+r.chars,0)
  })
  const byFamily=Object.fromEntries([...new Set(rows.map(r=>r.family))].map(f=>[f,totals(rows.filter(r=>r.family===f))]))
  const route=(t:string)=>{
    const profile=engine.taskProfile(t)
    const method=engine.taskRoute(profile,{hands:true})
    const note=engine.autoNote(profile,{team:true,spawn:true,told:new Set(['build','research'])}).note
    return {method,note}
  }
  const list=(g:string[][])=>g.map(a=>route(a.join('\n- ')))
  const code=[...list(paired),...list(apart),...limits.map(route),...goals.map(g=>route(g[1]))]
  return {rows,metrics:{all:totals(rows),negatives:totals(rows.filter(r=>!r.desired)),positive:totals(rows.filter(r=>r.desired!==null)),
    byFamily,software:{joinedSplit:list(paired).filter(r=>r.method==='split').length,
      independentSplit:list(apart).filter(r=>r.method==='split').length,
      limits:limits.map(l=>route(l).note), mentions:goals.map(([key,text,re])=>[key,re.test(route(text).note)]),
      charTotal:code.reduce((n,r)=>n+r.note.length,0)}}}
}
export const previous = screen({filmTask,filmDirection,taskProfile,taskRoute,autoNote})
