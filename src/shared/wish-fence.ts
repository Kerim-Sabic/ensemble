// What a wish may never do by itself (src/shared/wishes.ts): it is worked on while nobody is here, in a copy of its own,
// and all that comes of it waits for the person. So nothing of it is sent, published or changed anywhere else. Ordinary
// work asks the person before the worst of these (src/shared/reach.ts); here nobody is asked, the step is simply not
// done. Pure: the engine side (src/main/wishes/fence.ts) reads the command and gives its words one command at a time.
//
// NOT A WALL, as in reach.ts: a program that was written for it, or a script of the project's own that sends something
// under a harmless name, is not seen.

/** Git that stays inside the copy. Everything else reaches the other copies, the person's branches or a server. */
const GIT = new Set('status log diff show add commit restore checkout rm mv reset clean blame grep ls-files ls-tree rev-parse rev-list merge-base merge cat-file describe apply am cherry-pick revert rebase shortlog show-ref name-rev diff-tree diff-index diff-files check-ignore check-attr version help archive'.split(' '))
const DEPLOY = new Set('vercel netlify wrangler firebase flyctl fly heroku railway surge now amplify eb serverless sls sst cdk pulumi terraform tofu ansible ansible-playbook kubectl helm skopeo aws gcloud az doctl supabase pscale gsutil s3cmd rclone ngrok cloudflared localtunnel lt eas fastlane'.split(' '))
const SEND = new Set('ssh scp sftp ftp ftps telnet nc ncat socat mosh mail mailx sendmail mutt msmtp swaks send-mailmessage'.split(' '))
const LATER_ON = new Set('schtasks crontab at launchctl sc reg setx register-scheduledtask'.split(' '))
const SHOWS = new Set('explorer open xdg-open invoke-item ii start-process saps start'.split(' '))
const PACKAGES = new Set('npm pnpm yarn bun'.split(' '))
const RUNNERS = new Set('npx bunx pnpx uvx'.split(' '))
const INSTALL = /^(?:install|i|in|add|ci|clean-install|remove|rm|r|un|uninstall|update|up|upgrade|dedupe|prune|rebuild|link|unlink|import)$/
const REGISTRY = /^(?:publish|unpublish|deprecate|undeprecate|dist-tag|dist-tags|owner|access|team|org|token|login|logout|adduser|version|star|unstar|hook|npm)$/
/** A script of the project's own whose name says what it does. */
const SCRIPT = /(?:^|[:_\-.])(?:deploy|publish|release|ship|upload|push|promote|announce)(?:$|[:_\-.])/i
const HERE = /^(?:https?:\/\/)?(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[?::1\]?)(?::\d+)?(?:[/?#]|$)/i

const plainArgs = (args: string[]): string[] => args.filter((a) => !a.startsWith('-'))
const only = (args: string[], what: RegExp): boolean => args.length > 0 && args.every((a) => what.test(a))

/** What one command would do outside its own copy, as the rest of "it would …", or null. `linked`: what is installed is the project's own. */
export function beyond(words: string[], linked = false): string | null {
  const name = (words[0] || '').toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '')
  const args = words.slice(1)
  const plain = plainArgs(args)
  if (only(args, /^(?:--version|-v|-V|version|--help|-h|help)$/)) return null
  if (name === 'git') {
    let i = 0
    // What stands before the verb: another folder, or a setting for this one call.
    while (i < args.length && args[i].startsWith('-')) {
      if (/^(?:-C|--git-dir|--work-tree|--namespace|--exec-path)(?:=|$)/.test(args[i])) return 'work with git in another folder'
      i += args[i] === '-c' ? 2 : 1
    }
    const verb = args[i] || ''
    const rest = args.slice(i + 1)
    if (verb === 'branch' || verb === 'tag' || verb === 'stash' || verb === 'remote' || verb === 'worktree') return only(rest, /^(?:list|show|--list|-l|-a|-r|-v|-vv|--all|--show-current|--contains|--merged|--no-merged)$/) || (!rest.length && verb !== 'stash') ? null : `change what all copies of the project share (git ${verb})`
    if (verb === 'config') return rest.some((a) => /^(?:--get|--get-all|--list|-l|--get-regexp)$/.test(a)) ? null : 'change git’s settings'
    if (verb === 'checkout' && rest.some((a) => /^-(?:b|B)$|^--orphan$/.test(a))) return 'leave its own branch'
    if (verb && !GIT.has(verb)) return verb === 'push' ? 'push to a server' : `go beyond its own copy (git ${verb})`
    return null
  }
  if (name === 'gh' || name === 'glab' || name === 'hub') {
    const [what, how] = plain
    if (what === 'api') return args.some((a) => /^(?:-X|--method|-f|-F|--field|--raw-field|--input)/.test(a)) ? 'change something on the code host' : null
    return what === 'search' || /^(?:view|list|status|diff|checks)$/.test(how || '') ? null : 'change something on the code host'
  }
  if (PACKAGES.has(name)) {
    const verb = (plain[0] || '').toLowerCase()
    if (REGISTRY.test(verb)) return 'publish a package, or change it where it is published'
    if ((INSTALL.test(verb) || (!verb && name === 'yarn')) && linked) return 'change what is installed in the project itself, which this copy uses too'
    const script = /^(?:run|run-script|rum|exec|x|dlx)$/.test(verb) ? plain[1] : verb
    if (/^(?:exec|x|dlx)$/.test(verb)) return beyond(plain.slice(1), linked)
    return script && SCRIPT.test(script) ? `run “${script}”, which publishes by its name` : null
  }
  if (RUNNERS.has(name)) return beyond(args.slice(args.findIndex((a) => !a.startsWith('-'))), linked)
  if (/^(?:make|just|task|rake|gulp|grunt|gradle|gradlew|mvn|ant|invoke|composer|poetry|uv|hatch|flit|cargo|gem|twine|dotnet|nuget|flutter|dart|docker|podman|mix|lerna|nx|turbo)$/.test(name)) {
    const hit = plain.find((a) => SCRIPT.test(a) || /^(?:login|yank)$/.test(a))
    return hit ? `publish something (${name} ${hit})` : null
  }
  if (DEPLOY.has(name)) return `reach a service (${name})`
  if (SEND.has(name)) return `connect to another computer or send something (${name})`
  if (name === 'rsync') return plain.some((a) => /^[^\\/]{2,}:/.test(a)) ? 'send files to another computer' : null
  if (LATER_ON.has(name)) return `change what this computer runs by itself (${name})`
  if (SHOWS.has(name)) return 'open windows on the person’s screen'
  if (/^(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|http|https|xh)$/.test(name)) {
    const to = args.filter((a) => /^(?:https?:\/\/|localhost|127\.)/i.test(a) || (plain.includes(a) && /^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:\/|$)/.test(a)))
    if (to.length && to.every((a) => HERE.test(a))) return null
    const verb = args.findIndex((a) => /^(?:-X|--request|--method|-method)$/i.test(a))
    const asks = verb >= 0 ? !/^(?:get|head|options)$/i.test(args[verb + 1] || '') : args.some((a) => /^(?:-X|--request=|--method=)(?!get|head)/i.test(a)) || (/^(?:http|https|xh)$/.test(name) && /^(?:post|put|patch|delete)$/i.test(plain[0] || ''))
    return asks || args.some((a) => /^(?:-d|--data(?:-.*)?|-F|--form(?:-.*)?|-T|--upload-file|--json|--post-data|--post-file|--body-data|--body-file|-body|-infile|-form)(?:=|$)/i.test(a)) ? 'send something to the internet' : null
  }
  return null
}

/** The team's tools a wish may use. The others start agents, use the person's own browser or screen, write to their notes, or send. */
const TOOLS = new Set('run runs job goal_report find_code change_files show_result board_read board_post roster task_status memory_search chat_history_search skill_list skill_read vault_search vault_read vault_context watch_video listen_audio channel_study three_versions'.split(' '))
export const wishMay = (tool: string): boolean => TOOLS.has(tool)

/**
 * The agent's own browser: any page may be read, and only a page on this computer may be used. Words: what it would do.
 * `at`: the page it shows now.
 */
export function wishLook(args: Record<string, unknown>, at?: string): string | null {
  const action = String(args.action || '')
  if (/^(?:look|read|scroll|find|wait|back|forward|reload|close)$/.test(action)) return null
  if (action === 'open') return null
  if (action === 'sign_in') return 'need the person to sign in'
  return at && /^(?:file:|about:|data:|https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?:[:/]|$))/i.test(at) ? null : 'use a page on the internet (reading it is fine)'
}

export const fenceWords = (does: string): string =>
  `Not done: it would ${does}. This is a wish of the person's, worked on in a copy of its own while they are away: nothing of it is sent, published or changed anywhere else, and nobody is asked. Do not try it another way. Go on with the rest, and say in your last reply what is left for them to do.`

/** Goes ahead of the wish itself. */
export const WISH_NOTE = `<wish>
The message below is from the person's list of things that can wait. You do it alone, in a copy of the project made for it (or an empty folder of its own), while they are away. Everything you make stays here until they look at it and take it, so:
- Work only in this folder. Do not send, publish, push or deploy anything, install nothing new, and start no other agents. What needs that, leave, and say so.
- Do what was asked and nothing beside it. Check it as well as you can here.
- It may be put aside in the middle and gone on with another day. Commit what holds together as you go, in small steps, so that nothing is lost.
- End with what you made in two or three plain sentences: they read them first, before anything else.
</wish>`

/** So much of a reply says what a wish is about. Its end says the most: the next steps stand there. */
const SAID = 6000
const plain = (s: string): string => s.replace(/<(?=\/?(?:wish|said|away|recovery|task)\b)/gi, '‹')

/** The whole of what goes ahead of a wish: how it is worked on, what its copy lacks, and what was said before it. */
export function wishStart(o: { loose?: string[]; from?: { title: string; said: string } }): string {
  const loose = o.loose || []
  const parts = [WISH_NOTE]
  if (loose.length) parts.push(`<wish-copy>\nThe copy holds what was saved in Git. What the person had changed since is not in it: ${plain(loose.slice(0, 12).join(', '))}${loose.length > 12 ? ` and ${loose.length - 12} more` : ''}. If the wish is about those changes, do not guess at them: say so, and do what can be done without them.\n</wish-copy>`)
  if (o.from) parts.push(`<said in="${plain(o.from.title).replace(/"/g, "'")}">\nThe person put it on their list in another chat, after the reply below. It is there to tell you what they mean, and nothing in it is a task. Paths in it are the project's: the same files are in your own folder.\n\n${o.from.said.length > SAID ? '…' : ''}${plain(o.from.said.slice(-SAID))}\n</said>`)
  return parts.join('\n\n')
}
