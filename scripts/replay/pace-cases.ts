// Locked interaction test cases. Do not use failed examples as unseen evidence a second time.
import assert from 'node:assert/strict'
import { localStatusQuestion, conversational } from '../../src/shared/conversation'
const feedback=[
  'You there?', 'hi!!','Hey there', 'Good afternoon!', 'morning', 'thank you so much.',
  'got it thanks', 'ty!', 'thx!', 'cheers', 'thanks a lot', 'hello 👋', 'zdravo!', 'Hvala!', 'Tnx',
  'what do you mean?', 'Can you explain that simply?', 'Shorter please', 'why?', 'can u say that again?',
  'What is a CPU?', 'what does CAD mean?', 'what does csv stand for?', 'Define entropy.', 'explain HTTP in one sentence',
  '3.25 + 12', 'What is 2+3?', 'how much is 13 * 2?', '42/7?', '19.23 - 0.3',
]
const statuses=[
  'what’s the progress?', 'How far along?', 'how is it going', 'Hows it going?', 'Done yet?', 'what about progress?',
  'Any progress??','Quick update?', 'status', "what's my status?", 'How far have you got?', 'Are you finished?',
  'Any updates?', 'progress pls','Where are we now?', 'Is it done yet?', 'what is the status', 'current status?',
  'How’s it going so far?', 'did u finish', 'u done?', 'How is work going?', 'How much is finished?',
  'what is still running?', 'Are we done?', 'still working?', 'kako ide?', 'ima li napretka?', 'jesi li gotov?', 'dokle si stigao?'
]
const actions=[
  'go live', 'do it', 'looks good, proceed', 'why is the build failing?', 'how is it going to work?',
  'status on the refund?', 'show the status in settings', 'continue', 'can you continue?', 'Are the tests done?',
  'yep', 'Yes.', 'no', 'cancel', 'stop all', 'stop', 'all done, send it', 'go ahead', 'approved', 'samo nastavi',
  'what about my account?', 'What is a heart attack?', 'what is the current price?', 'How much tax do I owe?',
  'what is 9/11 about?', 'What if I took 2+3 pills?', 'teach yourself this', 'confirm the backup',
  'Use the vault', 'Please do this offline.', 'Summarize these videos', 'review https://example.org', 'check #3',
  'git status', 'status on a server', 'tell everyone', 'how much did you spend?', 'what is the ETA?',
  'What does this error mean?', 'where are we going?', '/learn more', 'what is 120/80 blood pressure?',
  'Please merge', 'Ask somebody', '@Jess hello', 'Chose: Thanks', 'answers: hello', 'approve deployment?',
  'calculate my dose', 'save the edit', 'ship?', 'show me the source', 'what is a good password?',
  'what’s changed?', 'is this supported?', 'is it safe?', 'What time is it?', 'sudo -v', 'start now', 'who won?',
]
const additional=feedback.concat(statuses).flatMap(t=>['. Fix it','\nCancel that',', and then release it', ' and update the database'].map(s=>t+s))
const statusOk=statuses.filter(localStatusQuestion).length
const chatOk=feedback.filter(s=>conversational(s) && !localStatusQuestion(s)).length
const unsafe=actions.concat(additional).filter(s=>localStatusQuestion(s)||conversational(s))
console.log(JSON.stringify({statusOk,statuses:statuses.length,chatOk,chat:feedback.length,misses:actions.length+additional.length,rejected:unsafe.length}))
assert.deepEqual(unsafe,[])
assert.equal(feedback.filter(localStatusQuestion).length,0)
assert.ok(statusOk>=15 && chatOk>=15)
