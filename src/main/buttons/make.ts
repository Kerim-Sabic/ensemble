// Turning the job that was just done into a button. The agent that did it writes the steps: it knows which of its
// detours did not matter. The app never asks a second model to read the conversation, and never believes the steps:
// they are run with the first input, and only the same result makes a button.
import fs from 'node:fs'
import path from 'node:path'
import { BUTTON_LIMITS, PROGRAMS, readPlan, type ButtonPlan } from '../../shared/button'
import { differences, filesUnder } from './same'
import { look, runButton, type RunHost, type Seen } from './runner'

/** What the agent is told. `dir`: it writes the files there itself; without it they come through the tool keep_button. */
export function keepPrompt(dir?: string): string {
  return `The person wants to keep the job you just finished as a button: next time they press it, choose what is new, and get the same kind of result without you. ${dir ? `Write the saved steps into this folder, and change nothing else: ${dir}` : 'Hand the saved steps over with one call of the tool `keep_button` (button: the text of button.json; files: the scripts and templates beside it). Write no files yourself, and change nothing in the project.'}

How a run works. The steps run in order in an empty work folder (their current directory). The app puts in.json there: {"<id of each ask>": value, "project": a folder that stands for the project, "out": a folder for results}. Files and folders in it are full paths. They are copies: in "project" there is what "asks" and "uses" name, under the paths it has in the project, and nothing else (no .git, no node_modules). So every file or folder of the project a step reads stands in one of the two, and no script names a folder of this computer itself. A result goes to out/ under the same path it has in the project (out/reports/may.html becomes reports/may.html); nothing in the project is changed by a script. Steps hand things on as files in the work folder.

1. Scripts do everything that can be computed, looked up or put in form. They cost nothing. A step starts one of ${PROGRAMS.join(', ')}, with what is installed here already. A script itself starts no other program, writes only in the work folder and reaches no network. git only reads (log, show, diff, status and the like), runs in the project's folder by itself, and what it prints lands in <step id>.txt; ffmpeg gets paths from the work folder only. If the job cannot be done without fetching something, name the addresses in "reaches": the person is asked about each. Take the form of the result (layout, wording, rounding, order) over exactly from what you made; put a template beside the script if that helps.
2. An "ask" step is one small question to a model without tools, only where words or judgement are needed. It gets the files named in "about", at most ${BUTTON_LIMITS.material.toLocaleString('en')} characters in all, and its answer lands in <step id>.json with your fields. Give it exactly the facts it needs, worked out by a script before it (it may not use a number that is not in them), and tell it what you paid attention to. The app adds the rules for the answer's form. A field may also be a list or an object if you say so.
3. The next input will differ. Think of what may be different: more or fewer rows, another order, capital letters in file names, umlauts, an empty line, a value of zero, a missing entry. Handle what has one clear answer. For everything else, and always when a value you need is missing or cannot be read, end the script with exit code 3 and one line on stderr: HAND OVER: <what is wrong, in one sentence for the person>. Never guess, never leave something out silently. If the result is right but the person should know something (a picture that could not be read and was left out), print a line NOTE: <one sentence>.
4. Nothing of the first input is written into a script: names, dates, counts and titles come from the input, or follow from it. What the person must choose is an ask; what follows from another ask is worked out. Few asks are better than many.

button.json:
{
 "name": "two to four words, as on a button",
 "does": "one sentence: what comes out",
 "asks": [{"id": "week", "label": "This week's sales file", "kind": "file | folder | text | date | choice", "choices": [only for choice], "first": "what it was in the job you just did; paths from the project's folder"}],
 "uses": ["files or folders of the project that every run reads, as paths from its folder"],
 "steps": [
  {"id": "sums", "kind": "script", "says": "Adds up the week", "run": ["node", "sums.mjs"]},
  {"id": "words", "kind": "ask", "says": "Writes the opening sentence", "prompt": "...", "about": ["facts.json"], "fields": {"opening": "one sentence of at most 25 words"}},
  {"id": "page", "kind": "script", "says": "Fills the page", "run": ["node", "page.mjs"]}
 ],
 "made": ["the results of the job you just did, as paths from the project's folder"],
 "reaches": ["only if a script has to fetch something: api.example.com"]
}
At most ${BUTTON_LIMITS.asks} asks and ${BUTTON_LIMITS.steps} steps. "says" is read by the person: plain words, no file names. A date is written 2026-05-31.

${dir ? 'Write the files, with as few calls as you can.' : 'Hand everything over in one call.'} Do not try them out: the app runs them with the first input and tells you what differs from your result. If this job cannot be done again this way (it was mostly judgement, or it sent, bought or published something), ${dir ? 'write no button.json' : 'do not call the tool'} and say why in one sentence, for the person. Otherwise ${dir ? 'answer only: Ready.' : 'do what the answer of the tool says.'}`
}

/** The one repair. */
export function repairPrompt(wrong: string[], dir?: string): string {
  return `The app ran the saved steps with the first input. This does not hold yet:\n${wrong.slice(0, 12).map((w) => `- ${w}`).join('\n')}\n\nRepair ${dir ? 'the files in the same folder' : 'it and call keep_button again (files: only those that change; the others are kept)'}. The result has to be the one you made the first time. Do not try them out; the app does.${dir ? ' Answer only: Ready.' : ''}`
}

export type Proof = { ok: true; plan: ButtonPlan; seen: Seen; usd: number; ms: number } | { ok: false; wrong: string[]; none?: boolean; usd: number; handed?: string }

/** Reads what was written and repeats the first job with it. */
export async function prove(o: { dir: string; project: string; work: string; signal: AbortSignal }, host: RunHost): Promise<Proof> {
  const file = path.join(o.dir, 'button.json')
  if (!fs.existsSync(file)) return { ok: false, none: true, wrong: ['No button.json was written.'], usd: 0 }
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, ''))
  } catch (e) {
    return { ok: false, wrong: [`button.json is not readable: ${(e as Error).message}`], usd: 0 }
  }
  const read = readPlan(raw, filesUnder(o.dir).map((f) => f.replace(/\\/g, '/')))
  if ('wrong' in read) return { ok: false, wrong: read.wrong, usd: 0 }
  const plan = read.plan
  const lost = [...plan.made, ...plan.uses].filter((p) => !fs.existsSync(path.join(o.project, p)))
  if (lost.length) return { ok: false, wrong: lost.map((p) => `${p} is not in the project.`), usd: 0 }
  const inputs = Object.fromEntries(plan.asks.map((a) => [a.id, a.first]))
  const t = Date.now()
  const r = await runButton({ plan, dir: o.dir, project: o.project, inputs, work: o.work, signal: o.signal }, host)
  if (!r.ok) return { ok: false, wrong: [r.broken ? `${r.why}\n${r.broken}` : `It handed over: ${r.why}`], handed: r.why, usd: r.usd }
  const first = plan.made.flatMap((p) => {
    const full = path.join(o.project, p)
    return fs.statSync(full).isDirectory() ? filesUnder(full).map((f) => ({ rel: path.join(p, f), at: path.join(full, f) })) : [{ rel: p, at: full }]
  })
  const wrong = differences(first, r.out, plan.steps.some((s) => s.kind === 'ask'))
  return wrong.length ? { ok: false, wrong, usd: r.usd } : { ok: true, plan, seen: look(plan, o.project, inputs), usd: r.usd, ms: Date.now() - t }
}
