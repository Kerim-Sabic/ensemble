// Data-only regression witnesses for changes actually shipped in Ensemble.
// Every oracle is independent of the module under test. The public prompt
// contains only "question". A reference witness proves the case is runnable.
const contracts=[]
const test=(group,change,subject,fn,key,question,expect,read,sample)=>
  contracts.push({group,change,subject,fn,id:group+'-'+key,question,expect,read,sample})
const textOnly = (test,answer) => (s) => test.test(s) ? (typeof answer==='function'?answer(s):answer) : undefined
const receipt = (fn,x) => fn(x)
const command = (key,question,re,expected,read,sample,change='2b51b307') =>
  test('commands',change,'auto','parseCommand',key,question,textOnly(re,expected),(f,x)=>read(f(x)),sample)
command('quiet','Enter a single slash command to switch from Max to ordinary automatic routing without starting work. Use the newer Auto spelling. Assert the resulting on flag as a boolean.',
  /^\/auto$/i,false,c=>c?.on,'/AUTO')
command('max','Write a /max command with an English request of at least two words. Assert the mode slug. The mode is called ultra internally and the text must survive.',
  /^\/max [a-z]+(?: [a-z]+){1,7}$/i,'ultra',c=>c?.kind==='mode'&&c.text?.includes(' ')?c.mode:null,'/max Compare menus')
command('new','Ask Ensemble to learn a two-word topic using its slash command. Predict the exact topic string it should retain, without the command.',
  /^\/learn [a-z]+ [a-z]+$/i,s=>s.slice(7),c=>c?.kind==='learn'?c.topic:null,'/learn color theory','7f8d562a')
test('commands','2b51b307','auto','isSmallTalk','work',
  'Supply a short request under 40 characters beginning with Thanks, then an imperative to fix a concrete thing. Use English and one space between words. Assert whether it should count as small talk.',
  s=>s.length<40&&/^(thanks|great|nice|okay|ok|yes|perfect|cool|awesome|thank you|looks good|no|got it)[!,]? (please )?(fix|repair|correct|resolve) [a-z ]+[.!]?$/i.test(s)?false:undefined,
  receipt,'Thanks, fix the table')

const model = (commit,tag,question,re,goal,sample)=>test('catalog',commit,'budget','tierOfModel',tag,
  question+' Use only lowercase hyphen-separated words and version numbers in the model id. Tiers are top, strong, mid and light.',
  textOnly(re,goal),receipt,sample)
model('f5980525','high','Give a versioned Gemini Pro model id. Assert its highest capability tier.',
  /^gemini-\d+(?:\.\d+)?-pro$/,'top','gemini-2.5-pro')
model('f5980525','low','Choose a compact versioned Gemini Flash model id. Assert its cheapest capability tier.',
  /^gemini-\d+(?:\.\d+)?-flash$/,'light','gemini-2-flash')
model('e33e96c0','middle','Give a numbered GPT model with a Terra suffix, then assert its middle capability tier.',
  /^gpt-\d+(?:\.\d+)?-terra$/,'mid','gpt-6.1-terra')
test('catalog','462f3dd8','video-accounts','reviewers','order',
  'Give two comma-separated GPT Astra model IDs with the same major number and different one-digit minor versions. Older first. Use gpt-M.m-astra format, no spaces. With a text-only default and both video-capable, predict the exact selected id.',
  s=>{
    const v = /^gpt-(\d)\.(\d)-astra,gpt-\1\.(\d)-astra$/.exec(s)
    return v && +v[2]<+v[3] ? s.split(',')[1] : undefined
  },(f,s)=>f([{id:'test',provider:'chatgpt',enabled:true,model:'text'}],
      {test:{state:'ready',models:[{value:'text',inputModalities:['text'],isDefault:true},...s.split(',').map(value=>({value,inputModalities:['image','audio']}))]}}, {})[0]?.model?.value,
  'gpt-6.1-astra,gpt-6.3-astra')

for(const [key,mode,ask,sample] of [
  ['plain','plain','a Unix absolute path inside a nested folder, ending with .png','/home/editor/photo.png'],
  ['file','file','a local file URI on a Mac beginning with file:///Users/ and ending with .jpg','file:///Users/artist/paper.jpg'],
  ['space','encoded','an absolute Unix path with a single percent-encoded space in the image file name and extension .webp','/images/three%20birds.webp']
]) {
  const re = {plain:/^\/(?:[a-z]+\/){2,5}[a-z]+\.png$/i,file:/^file:\/\/\/Users\/(?:[a-z]+\/){1,5}[a-z]+\.jpg$/i,
    encoded:/^\/(?:[a-z]+\/){1,5}[a-z]+%20[a-z]+\.webp$/i}[mode]
  test('pictures','9bec506c','links','picturePathsIn',key,
    'Give '+ask+'. Use only Latin letters for folder and file words. Predict the first extracted local path, with spaces decoded and the URI prefix removed.',
    textOnly(re,s=>s.replace('file://','').replace('%20',' ')),(f,s)=>f(s)[0],sample)
}

test('channels','44917941','channel-study','channelIntent','follow',
  'Supply an English follow-up starting with And, instructing the app to study one YouTube channel by name. Predict learn, analyze or none. A direct study request should save a reusable method.',
  textOnly(/^and[!,]? (?:please )?(?:study|learn) (?:the |a )?(?:youtube channel [\w ]+|[\w ]+ youtube channel)[.!]?$/i,'learn'),receipt,'And study the YouTube channel Lagoon')
test('channels','45d37245','channel-study','channelIntent','spelling',
  'Write a direct request beginning with Analyze to inspect YouTube channels. Misspell channel by doubling the final l. Predict learn, analyze or none. Analysis should work despite this typo.',
  textOnly(/^analyze (?:the )?youtube channell(?:s)?(?: [\w ]+)?[.!]?$/i,'analyze'),receipt,'Analyze YouTube channells')

const film=(key,q,expect,sample,flag=false)=>test('film','3788fbad','film-direction','filmTask',key,
  q+' Predict the routing category as make, review, edit, or none. No actual footage is required.',expect,(f,s)=>f(s,flag)??'none',sample)
film('advice','Ask how to make a video in English, without requesting production or attaching a file. It should stay an ordinary question.',
  textOnly(/^how (?:do i|can i|to|should i) (?:make|create|render) (?:a |an )?(?:[a-z]+ ){0,3}video(?: [a-z ]+)?[?.!]?$/i,'none'),'How do I make a video?')
film('guide','With a clip attached, ask how to edit a video. Request advice only, so the existing clip can be reviewed without modifications.',
  textOnly(/^how (?:do i|can i|to|should i) (?:edit|trim|cut) (?:a|the|this|my) (?:video|clip)[?.!]?$/i,'review'),'How can I edit this video?',true)

const profile = (key,question,re,want,read,sample)=>test('scope','3788fbad','taskfit','taskProfile',key,
  question,textOnly(re,want),(f,s)=>read(f(s)),sample)
profile('scope','Write a short question about fixing a slow page and end with an explicit instruction not to edit. Assert the noEdit flag as a boolean.',
  /^(?=.*(?:slow|lag|performance))(?=.*(?:page|site|web))[^?]+\? (?:please )?(?:do not|don\'t) (?:edit|change)(?: anything| files| the code)?[.!]?$/i,true,p=>!!p.noEdit,
  'Why is this page slow? Do not edit anything.')
profile('advice','Ask for an explanation in English of why a button fails. Assert as a boolean whether this counts as advice. Do not ask for an edit.',
  /^why (?:does|is|doesn\'t) (?:the|my|this) (?:[a-z]+ ){0,3}button (?:fail|not work|broken|unresponsive|stop working)\?$/i,true,p=>!!p.advice,
  'Why does the save button fail?')

const word=(key,phrase,re,sample)=>test('skills','2b51b307','skills','rankSkills',key,
  'Write a short English request to '+phrase+'. The only skill is named orbit and its description is "Edit an existing brief to meet a goal". Predict how many skills should rank when generic words in descriptions are ignored.',
  textOnly(re,0),(f,s)=>f([{name:'orbit',description:'Edit an existing brief to meet a goal'}],s).length,sample)
word('edit','edit an image',/^(?:please )?edit (?:an |the |my |this )?(?:image|photo|picture)[.!]?$/i,'Edit an image')
word('brief','summarize a brief',/^(?:please )?summari[sz]e (?:a |the |my |this )?brief[.!]?$/i,'Summarize this brief')

const time=(key,question,expect,fn,read,sample)=>test('cuts','44917941','shot-timing',fn,key,question,expect,read,sample)
time('carry','Give a number of seconds as a string with two decimal places just below the first minute boundary. Predict the result rounded to the nearest tenth, formatted mm:ss.s. The display must roll over correctly.',
  textOnly(/^59\.9[6-9]$/,'01:00.0'),'clock',(f,s)=>f(+s),'59.98')
time('hours','Give a seconds value just below one hour with two decimal places, high enough to round up. Predict the result to the nearest tenth as mm:ss.s, keeping total minutes.',
  textOnly(/^3599\.9[6-9]$/,'60:00.0'),'clock',(f,s)=>f(+s),'3599.96')
time('caution','Choose a count of 2 to 9 unobserved cuts as a string. Predict the count and adjective in the summary as two words. The app uses undetected for a lack of measurement.',
  textOnly(/^[2-9]$/,s=>s+' undetected'),'timingLine',
  (f,s)=>f({matches:Array.from({length:+s},()=>({status:'missed'})),extra:[]}).split(' · ').at(-1),'4')

const summary=(key,spec,re,expected,tool,params,field,sample,change='249e820e')=>
  test('labels',change,'tools','describeTool',key,spec,textOnly(re,expected),(f,s)=>f(tool,params(s))[field],sample)
summary('window','Choose an integer from 1 to 8 as a string. A video tool step starts at that second and ends two seconds later. Predict the time range with a lowercase s after each number and an en dash between them.',
  /^[1-8]$/,s=>s+'s–'+(+s+2)+'s','mcp__codex_apps__video_understanding.video_view',s=>({start:+s,end:+s+2}),'target','2')
summary('source','Enter an MP4 filename with a one-word Latin stem and no path. Assert the target label shown for a clip details request on that file inside a subfolder. Expect only the file name.',
  /^[a-z]+\.mp4$/i,s=>s,'mcp__codex_apps__video_understanding.get_metadata',s=>({path:'drafts/'+s}),'target','draft.mp4')
summary('skill','Pick a two-word skill search in English and assert the target label shown on a skill search step. The exact search should be visible.',
  /^[a-z]+ [a-z]+$/i,s=>s,'mcp__team__skill_list',s=>({query:s}),'target','schedule races','7f8d562a')
summary('channel','Offer a count of 2 through 9 uploads as a string. Predict the channel study target label. Use the count and the word uploads.',
  /^[2-9]$/,s=>s+' uploads','mcp__team__channel_study',s=>({uploads:Array(+s).fill({})}),'target','6','462f3dd8')

const media = (key,question,expect,read,sample,fn='localVideoOnly',change='7d93a9fc')=>
  test('media',change,'astra',fn,key,question,expect,read,sample)
media('offline','Use a short English instruction of at most 8 words to keep a clip on this computer. Use the term computer rather than offline. Assert whether access must be local as a boolean.',
  textOnly(/^(?:please )?keep (?:this |the |my )?(?:clip|video|file|recording|it) on (?:this|my) computer[.!]?$/i,true),
  receipt,'Keep the clip on this computer')
media('processing','Use a three-word English instruction beginning with No that rules out remote processing. Assert whether access must be local as a boolean.',
  textOnly(/^no remote processing[.!]?$/i,true),receipt,'No remote processing')
media('page','Give a whole number from 1 through 60 as a string. A saved page marker and this frame rate must survive privacy masking twice. Predict the page flag, a boolean.',
  textOnly(/^(?:[1-9]|[1-5]\d|60)$/,true),(f,s)=>f('view',{page:true,fps:Number(s)}).page,'24','videoToolInput','264c2725')
media('counts','Choose a two-digit count. The saved activity line says Tool reported at least N frames (shortened record). Predict the exact line after loading it again. Preserve the final period.',
  textOnly(/^[1-9]\d$/,s=>'Tool reported at least '+s+' frames (shortened record).'),
  (f,s)=>f('view','Tool reported at least '+s+' frames (shortened record).',false),'12','videoToolOutput','264c2725')

test('traces','dee484f0','trace','redact','folders',
  'Give a temporary folder component with exactly twenty alternating lowercase letters and digits. It appears between /var/folders/ and /Notes/File.md. Predict the whole redacted path. Substitute [hidden] for just the opaque folder and keep the rest.',
  textOnly(/^(?:[a-z]\d){10}$/,'/var/folders/[hidden]/Notes/File.md'),
  (f,s)=>f('/var/folders/'+s+'/Notes/File.md'),'b1'.repeat(10))
export { contracts }
