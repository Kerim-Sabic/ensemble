// Import this first in a script that installs, updates or uninstalls something. It ends the run before anything is built or
// written, unless this is one of GitHub's own machines, which are thrown away afterwards. There is no way around it.
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error('This check installs and removes programs, so it only runs on a GitHub-hosted machine (see "Windows setup" under Actions). Nothing was done.')
  process.exit(1)
}
