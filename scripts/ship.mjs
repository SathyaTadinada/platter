// Checks main, pushes and deploys it, then waits for the live site and CI.
// `npm run ship -- --dry-run` stops before anything leaves this computer.
// `npm run ship -- --one-step` is for when the live site is too broken to read, which the usual way needs.
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { release } from './release.mjs'
import { all, checks, main, quiet, run } from './run.mjs'

const SITE = 'https://platter.tadinada.com/'
const LIMIT = 5 * 60_000
const dryRun = process.argv.includes('--dry-run')
const oneStep = process.argv.includes('--one-step')

const bundle = (html) => html.match(/assets\/index-[\w-]+\.js/)?.[0]

// Asks every 2 seconds until there's an answer
async function until(what, ask) {
  const end = Date.now() + LIMIT
  while (Date.now() < end) {
    const answer = await ask().catch(() => null)
    if (answer) return answer
    await sleep(2000)
  }
  throw new Error(`Gave up waiting for ${what}`)
}

const deploy = (name, folder) => run(name, `npx wrangler deploy --assets "${folder}"`)

async function live() {
  const built = bundle(readFileSync('dist/index.html', 'utf8'))
  if (!built) throw new Error('No bundle in dist/index.html')
  await until('the live site', async () => {
    const page = await fetch(SITE, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    return bundle(await page.text()) === built
  })
  console.log(`✓ live site has ${built}`)
}

async function ci(commit) {
  const find = `gh run list --workflow ci.yml --branch main --commit ${commit} --json databaseId --jq ".[0].databaseId // empty"`
  const id = await until('CI to start', () => quiet(find))
  await run('CI', `gh run watch ${id} --exit-status --interval 3`)
}

main(async () => {
  if ((await quiet('git branch --show-current')) !== 'main' && !dryRun) throw new Error('Only main ships')
  if (await quiet('git status --porcelain')) throw new Error('Commit or put away your changes first')
  const commit = await quiet('git rev-parse HEAD')

  await all(checks())
  // the checks take a while, and what was built has to be what gets pushed
  if ((await quiet('git rev-parse HEAD')) !== commit || (await quiet('git status --porcelain')))
    throw new Error('Something changed during the checks. Run it again.')
  if (dryRun) return void (await run('deploy (dry run)', 'npx wrangler deploy --dry-run'))

  await run('push', 'git push origin main')
  await all([(oneStep ? deploy('deploy', 'dist') : release(SITE, 'dist', deploy)).then(live), ci(commit)])
})
