import { taskProfile } from '../../src/shared/taskfit'
import { craftNote, craftOf, type CraftKind } from '../../src/shared/craft'
import { autoNote } from '../../src/main/prompts'
import type { Checks } from './harness'

/**
 * The short guide for a page, slides, an offer, a report, a letter, a small tool, a plan or advice (shared/craft.ts):
 * read from the person's own words, given once in a conversation, and never for work on code.
 */
const ASKED: [string, string | undefined][] = [
 ['Can you make me a website for my dog salon?', 'page'], ['I need a small invitation page for my father, he turns 60', 'page'], ['make an invitation for our summer party', 'paper'], ['I need a homepage for our choir, one page is enough', 'page'], ['Napravi mi web stranicu za kafić', 'page'], ['Erstelle eine Webseite für meine Tischlerei', 'page'],
 ['make slides about our school trip for the parents', 'deck'], ['Erstelle eine Präsentation über Wale', 'deck'], ['Treba mi prezentacija o pčelama za školu', 'deck'], ["Parents' evening is on Tuesday and I have to present our garden project. Can you make me the slides?", 'deck'],
 ['I need a quote for a customer, garden fence 24 m', 'paper'], ['make a flyer for our flea market', 'paper'], ['Can you write my CV from these notes?', 'paper'], ['Schreib mir ein Angebot für Frau Maier', 'paper'], ['make a one page description of the garage as a PDF', 'paper'],
 ['sales.csv is last year. Can you make me a report out of it?', 'report'], ['Mach mir bitte einen Bericht aus zahlen.xlsx', 'report'],
 ['Please write a letter to my landlord about the heating', 'letter'], ['write an email to my teacher that I am ill', 'letter'], ['Napiši pismo mom stanodavcu', 'letter'],
 ['Can you make a little calculator for my website, how much paint one needs?', 'tool'], ['build me a simple tool that splits a restaurant bill', 'tool'],
 ['Can you make me a plan for moving house in March?', 'plan'], ['plan our wedding party for 60 people', 'plan'], ['I need a checklist for a camping trip', 'plan'],
 ['Is it worth insulating our garage? With sources please', 'advice'], ['Should we buy or lease a car?', 'advice'], ['Lohnt sich eine Wärmepumpe für unser Haus?', 'advice'],
 ['fix the header on the website, it is broken', undefined], ['Why is the page slow?', undefined], ['make the title bigger', undefined], ['thanks', undefined], ['Add tags to the notes API and update the README', undefined], ['should we use sqlite or postgres for the cache?', undefined], ['review this pull request and write a report', undefined], ['What is a pitch deck?', undefined], ['send the letter', undefined], ['npm test is red, find out why and fix it', undefined], ['refactor the report generator in src/report.ts', undefined], ['In src/pages/offer.tsx the total is wrong', undefined], ['Add a slides endpoint to the API', undefined], ['the email validation fails for plus signs', undefined], ['write unit tests for the invoice parser', undefined], ['implement an email queue with retries in TypeScript', undefined], ['add a dark mode to the website', undefined], ['Plan the migration of the users table', undefined], ['make a plan for the refactoring of hub.ts', undefined], ['move the calculator module to src/lib', undefined],
]

export async function better100(c: Checks): Promise<void> {
  const wrong = ASKED.map(([t, w]) => [t, w, craftOf(t, taskProfile(t))]).filter(([, w, g]) => w !== g)
  c.check(`the kind of thing asked for is read right in ${ASKED.length} requests, half of them none`, !wrong.length, wrong)
  const kinds: CraftKind[] = ['page', 'deck', 'paper', 'report', 'letter', 'tool', 'plan', 'advice']
  c.check('every guide is short', kinds.every((k) => craftNote(k).length < 1_800), kinds.map((k) => [k, craftNote(k).length]))
  const text = 'Can you make me a website for my dog salon?', p = taskProfile(text), ctx = { team: true, spawn: true, vault: null, browser: true, craft: craftOf(text, p) }
  const first = autoNote(p, { ...ctx, told: new Set() }), again = autoNote(p, { ...ctx, told: new Set(['craft:page']) })
  c.check('the first page of a conversation brings the guide, ahead of the words and behind them in rank', first.method === 'craft:page' && first.note.includes(craftNote('page')) && /What the person wrote comes before/.test(first.note), first)
  c.check('the second one does not bring it again', !again.note.includes(craftNote('page')) && again.method !== 'craft:page', again)
  const code = taskProfile('Add tags to the notes API and update the README')
  c.check('work on code gets the software method as before', !/one a person keeps/.test(autoNote(code, { ...ctx, craft: craftOf('Add tags to the notes API and update the README', code), told: new Set() }).note))
}
